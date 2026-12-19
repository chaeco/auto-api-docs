/**
 * Normalize JSON Schema `$ref`s so the emitted OpenAPI 3.0 document is
 * self-contained and valid.
 * 将 JSON Schema 的 `$ref` 归一化，保证产出的 OpenAPI 3.0 文档自包含且合法。
 *
 * Converters such as `zod-to-json-schema` express recursion with *local*
 * pointers (`$ref: '#/properties/root'`). A `$ref` is resolved against the
 * OpenAPI **document** root, not the schema it lives in, so such a pointer is
 * dangling once the schema is embedded under `paths/...`. We lift the target
 * into `components.schemas` and rewrite the pointer to `#/components/schemas/X`.
 */

import type { Schema } from './types'

export type SchemaRegistry = Map<string, Schema>

/** Resolve a local JSON pointer (`#/a/b`) against a schema root. */
function resolvePointer(root: Schema, ref: string): unknown {
  const path = ref.slice(2)
  if (path === '') return root
  let current: unknown = root
  for (const rawToken of path.split('/')) {
    const token = rawToken.replace(/~1/g, '/').replace(/~0/g, '~')
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, token)) return undefined
    current = (current as Record<string, unknown>)[token]
    if (current === undefined) return undefined
  }
  return current
}

function lastToken(ref: string): string {
  const parts = ref.split('/')
  const raw = parts[parts.length - 1] ?? ''
  const decoded = raw.replace(/~1/g, '/').replace(/~0/g, '~')
  const cleaned = decoded.replace(/[^\w]+/g, ' ').trim()
  const pascal = cleaned
    .split(' ')
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
  return pascal || 'Schema'
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * Rewrite local `$ref`s inside `schema` into `#/components/schemas/...`
 * references, registering the targets in `registry`.
 *
 * `schema` is cloned; the caller's object is never mutated.
 */
export function liftLocalRefs(schema: Schema, registry: SchemaRegistry, warnings?: string[]): Schema {
  let clone: Schema
  try {
    clone = deepClone(schema)
  } catch {
    // Not JSON-serializable (e.g. a converter returned live functions) — leave as-is.
    return schema
  }

  // `$schema` is a JSON Schema dialect marker, not part of the OpenAPI 3.0
  // Schema Object; several validators reject it.
  delete clone.$schema

  const componentsByName = new Map<string, string>() // JSON of target -> component name
  const queue: unknown[] = [clone]
  const visited = new Set<unknown>()
  const literalMaps = new Set<unknown>()

  while (queue.length > 0) {
    const node = queue.pop()
    if (node === null || typeof node !== 'object') continue
    if (visited.has(node)) continue
    visited.add(node)

    if (Array.isArray(node)) {
      queue.push(...node)
      continue
    }

    const record = node as Record<string, unknown>
    const ref = literalMaps.has(node) ? undefined : record.$ref
    if (typeof ref === 'string' && ref.startsWith('#/') && !ref.startsWith('#/components/')) {
      const target = resolvePointer(clone, ref)
      if (target !== undefined && target !== null && typeof target === 'object') {
        const key = safeStringify(target) ?? ref
        let name = componentsByName.get(key)
        if (name === undefined) {
          name = uniqueName(lastToken(ref), registry)
          componentsByName.set(key, name)
          registry.set(name, target as Schema)
        }
        record.$ref = `#/components/schemas/${name}`
      } else {
        warnings?.push(`Could not resolve schema $ref "${ref}"; it was left unchanged.`)
      }
    }

    for (const [key, value] of Object.entries(record)) {
      if (!literalMaps.has(node)) {
        if (['example', 'examples', 'enum', 'default', 'const'].includes(key)) continue
        if (['properties', 'patternProperties', '$defs', 'definitions'].includes(key)) literalMaps.add(value)
      }
      if (value !== null && typeof value === 'object') queue.push(value)
    }
  }

  return clone
}

function safeStringify(value: unknown): string | undefined {
  try {
    return JSON.stringify(value)
  } catch {
    return undefined
  }
}

function uniqueName(base: string, registry: SchemaRegistry): string {
  if (!registry.has(base)) return base
  let suffix = 2
  while (registry.has(`${base}-${suffix}`)) suffix++
  return `${base}-${suffix}`
}

/** Create a fresh registry for one generated document. */
export function createSchemaRegistry(): SchemaRegistry {
  return new Map()
}
