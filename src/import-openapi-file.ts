/** Opt-in, bounded local-file bundler. Nothing here performs network I/O. */
import { readFile, realpath, stat } from 'node:fs/promises'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import type { ContractResult, OpenApiFileOptions, Schema } from './types'
import { importOpenApi, parseDocument } from './import-openapi'
import { objectAt, pointer, record } from './contract-values'

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

/** Import a trusted local spec. Only supplied allowedRoots enable sibling references. */
export async function importOpenApiFile(file: string, options: OpenApiFileOptions = {}): Promise<ContractResult> {
  const roots = await Promise.all((options.allowedRoots ?? []).map(root => realpath(root)))
  const main = await realpath(file)
  const files = new Map<string, Schema>()
  let total = 0

  async function document(path: string): Promise<Schema> {
    const known = files.get(path)
    if (known) return known
    const details = await stat(path)
    total += details.size
    if (!details.isFile() || files.size >= 32 || total > 16 * 1024 * 1024) {
      throw new TypeError('auto-api-docs: expected at most 32 local files and 16 MiB total')
    }
    const doc = parseDocument(await readFile(path, 'utf8'), 'local OpenAPI file')
    files.set(path, doc)
    return doc
  }

  const root = await document(main)
  const names = new Map<string, string>()
  const bundled: Schema = {}
  const existing = record(root.components) && record(root.components.schemas) ? root.components.schemas : {}
  let visits = 0
  // Literal map keys such as "default" (responses) and "value" (properties)
  // may themselves hold a Reference Object, not an example payload.
  const mapKeys = new Set(['properties', 'patternProperties', 'schemas', 'responses', 'examples',
    'headers', 'parameters', 'requestBodies', 'securitySchemes', 'content', 'links', 'callbacks',
    'paths', 'webhooks', '$defs', 'definitions', 'dependentSchemas'])

  async function walk(node: unknown, path: string, schema: boolean, depth: number, map = false): Promise<unknown> {
    if (depth > 120 || ++visits > 250000) throw new TypeError('auto-api-docs: reference tree exceeds import limits')
    if (Array.isArray(node)) {
      const result = []
      for (const item of node) result.push(await walk(item, path, schema, depth + 1))
      return result
    }
    if (!record(node)) return node
    const result: [string, unknown][] = []
    for (const [key, value] of Object.entries(node)) {
      // Example payloads are user data, not reference-bearing specification nodes.
      if (!map && (['example', 'value', 'enum', 'default', 'const'].includes(key) ||
          (key === 'examples' && schema) || key.startsWith('x-'))) {
        result.push([key, value])
        continue
      }
      if (map || key !== '$ref' || typeof value !== 'string' || (value.startsWith('#') && path === main)) {
        result.push([key, await walk(value, path,
          schema || (!map && (key === 'schema' || key === 'schemas')), depth + 1, !map && mapKeys.has(key))])
        continue
      }

      const [location, fragment = ''] = value.split('#', 2)
      if (!roots.length) throw new TypeError('auto-api-docs: file references require explicit allowedRoots')
      const target = decodeURIComponent(location)
      if (/^[a-z][a-z0-9+.-]*:|^[/\\]/i.test(target) || (target && !/^\.(?:json|ya?ml)$/i.test(extname(target)))) {
        throw new TypeError('auto-api-docs: only relative JSON/YAML references are supported; no remote requests')
      }
      const candidate = target ? resolve(dirname(path), target) : path
      if (!roots.some(dir => isInside(dir, candidate))) throw new TypeError('auto-api-docs: reference outside allowedRoots')
      const source = await realpath(candidate)
      if (!roots.some(dir => isInside(dir, source))) throw new TypeError('auto-api-docs: reference outside allowedRoots')
      const identity = source + '#' + fragment
      const targetNode = pointer(await document(source), '#' + fragment)
      if (targetNode === undefined) throw new TypeError('auto-api-docs: unresolved local reference ' + value)
      if (schema) {
        let name = names.get(identity)
        if (!name) {
          const base = (fragment.split('/').pop() || target.split('/').pop() || 'External').replace(/[^\w.-]/g, '_')
          name = base
          let n = 1
          while (Object.hasOwn(existing, name) || Object.hasOwn(bundled, name) || name === '__proto__') name = base + '_' + ++n
          names.set(identity, name)
          bundled[name] = {}
          bundled[name] = await walk(targetNode, source, true, depth + 1)
        }
        result.push(['$ref', '#/components/schemas/' + name])
      } else {
        const item = objectAt(await walk(targetNode, source, false, depth + 1), value)
        result.push(...Object.entries(item))
      }
    }
    return Object.fromEntries(result)
  }

  const spec = objectAt(await walk(root, main, false, 0), 'document')
  if (Object.keys(bundled).length) {
    const components = objectAt(spec.components ?? {}, 'components')
    spec.components = { ...components, schemas: { ...objectAt(components.schemas ?? {}, 'schemas'), ...bundled } }
  }
  return importOpenApi(spec)
}
