/**
 * Pure static multi-version references. Each page is independent; the embedded
 * search index consists only of public operation metadata, never request values.
 */
import { generateHtml } from './html'
import type { ApiDoc, GroupBy } from './types'

export interface VersionSource {
  /** Portable route stem, not a path. Example: v1.2. */
  id: string
  doc: ApiDoc
  label?: string
  aliases?: readonly string[]
}

export interface VersionOptions {
  /** ID or alias; the first supplied source is the default when omitted. */
  defaultVersion?: string
  groupBy?: GroupBy
  tryIt?: boolean
}

export interface VersionManifest {
  defaultVersion: string
  versions: Array<{ id: string; label: string; href: string; aliases: string[] }>
  search: Array<{
    version: string
    method: string
    path: string
    operationId: string
    summary: string
    tags: string[]
    href: string
  }>
}

export interface VersionBundle {
  manifest: VersionManifest
  /** Flat relative filenames, ready for the caller to write or serve. */
  files: Record<string, string>
}

function invalid(message: string): never {
  throw new Error('[auto-api-docs] Version manifest: ' + message)
}

/** Reserve names case-insensitively, including on case-sensitive build hosts. */
function reserve(routes: Map<string, string>, name: string, canonical: string): void {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(name) ||
      name.endsWith('.') || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
    invalid('use an alphanumeric ID or alias with only dot, dash or underscore (1–80 characters)')
  }
  const key = name.toLowerCase()
  if (key === 'index' || routes.has(key)) {
    invalid('choose a unique ID or alias other than index: ' + name)
  }
  routes.set(key, canonical)
}

/**
 * Index every canonical document exactly once, retaining caller-defined order.
 * Aliases resolve to canonical routes rather than producing duplicate hits.
 */
export function buildVersionManifest(
  sources: readonly VersionSource[],
  options: VersionOptions = {},
): VersionManifest {
  if (!sources.length) invalid('provide at least one document')
  const routes = new Map<string, string>()
  const search: VersionManifest['search'] = []
  const versions = sources.map(({ id, doc, label, aliases = [] }) => {
    reserve(routes, id, id)
    for (const alias of aliases) reserve(routes, alias, id)
    const href = './' + id + '.html'
    const ids = new Set<string>()
    for (const op of doc.operations) {
      if (!op.operationId || ids.has(op.operationId)) {
        invalid('assign each operation a unique nonempty operationId in ' + id)
      }
      ids.add(op.operationId)
      search.push({
        version: id,
        method: op.method,
        path: op.openapiPath,
        operationId: op.operationId,
        summary: op.summary,
        tags: [...op.tags],
        href: href + '#op-' + encodeURIComponent(op.operationId),
      })
    }
    return { id, label: label?.trim() || id, href, aliases: [...aliases] }
  })
  const selected = options.defaultVersion ?? sources[0].id
  const defaultVersion = routes.get(selected.toLowerCase())
  if (!defaultVersion) invalid('choose a known default ID or alias: ' + selected)
  return { defaultVersion, versions, search }
}

/**
 * Render sibling HTML files. Aliases and the default index share canonical page
 * bytes so deep links work offline, without server redirects or startup fetches.
 */
export function generateVersionedDocs(
  sources: readonly VersionSource[],
  options: VersionOptions = {},
): VersionBundle {
  const manifest = buildVersionManifest(sources, options)
  const files: Record<string, string> = { 'versions.json': JSON.stringify(manifest, null, 2) + '\n' }
  for (const { id, doc, aliases = [] } of sources) {
    const html = generateHtml(doc, options.groupBy ?? 'tag', {
      tryIt: options.tryIt,
      versions: manifest,
      currentVersion: id,
    })
    files[id + '.html'] = html
    if (manifest.defaultVersion === id) files['index.html'] = html
    for (const alias of aliases) files[alias + '.html'] = html
  }
  return { manifest, files }
}
