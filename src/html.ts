/**
 * Self-contained static HTML documentation generator.
 * 自包含的静态 HTML 文档生成器。
 *
 * The output is a single file with zero external resources: inline `<style>`
 * and `<script>`, system font stack, system/light/dark themes, endpoint navigation and an optional request console.
 */

import type { ApiDoc, ApiOperation, ApiParam } from './types'
import { groupOperations } from './group-routes'
import type { VersionManifest } from './versions'
import { CSS, SCRIPT, THEME_INIT } from './html-view'
import { requestAssets } from './html-request'

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function schemaJson(schema: unknown): string {
  try {
    return JSON.stringify(schema, null, 2) ?? String(schema)
  } catch {
    return String(schema)
  }
}

/** Keep wide tables keyboard-scrollable without forcing the whole page wider. */
function table(title: string, headings: string[], rows: string): string {
  const columns = headings.map(label => `<th scope="col">${label}</th>`).join('')
  return `<h4>${title}</h4><div class="table-wrap" role="region" aria-label="${title}" tabindex="0">` +
    `<table><thead><tr>${columns}</tr></thead><tbody>${rows}</tbody></table></div>`
}

/** Build offline links only. Do not fetch other versions or external examples. */
function versionLinks(manifest: VersionManifest | undefined, current?: string): [string, string] {
  if (!manifest) return ['', '']
  function safe(href: string) {
    if (!href || /[\u0000-\u0020\\?]/.test(href) || href.startsWith('//')) return false
    try {
      const url = new URL(href, 'https://docs.invalid/')
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
    } catch { return false }
  }
  const active = current ?? manifest.defaultVersion
  const links = manifest.versions.filter(v => safe(v.href)).map(v =>
    `<a href="${esc(v.href)}"${v.id === active ? ' aria-current="page"' : ''}>${esc(v.label)}</a>`,
  ).join('')
  const results = manifest.search.filter(entry => entry.version !== active && safe(entry.href)).map(entry => {
    const version = manifest.versions.find(v => v.id === entry.version)
    const label = [version?.label || entry.version, entry.method, entry.path, entry.summary].filter(Boolean).join(' · ')
    const index = [label, entry.version, entry.operationId, ...entry.tags, ...(version?.aliases ?? [])].join(' ').toLowerCase()
    return `<a hidden data-index="${esc(index)}" href="${esc(entry.href)}">${esc(label)}</a>`
  }).join('')
  return [links ? `<div class="versions" role="navigation" aria-label="Versions">Versions ${links}</div>` : '',
    results ? `<section id="versions-found" hidden><h3>Other versions</h3>${results}</section>` : '']
}

function additionalData(title: string, value: unknown): string {
  if (!value || typeof value !== 'object' || !Object.keys(value).length) return ''
  return `<details class="aux"><summary>${title}</summary><pre tabindex="0">${esc(schemaJson(value))}</pre></details>`
}

function definitions(doc: ApiDoc): string {
  const rows = Object.entries(doc.schemas ?? {}).map(([name, schema]) =>
    `<details data-index="${esc(name.toLowerCase())}">` +
    `<summary>${esc(name)}</summary><pre data-schema="${esc(name)}" tabindex="0">${esc(schemaJson(schema))}</pre></details>`,
  )
  return (rows.length ? `<section id="schemas"><h3>Schemas</h3>${rows.join('')}</section>` : '') +
    additionalData('Webhooks', doc.webhooks) + additionalData('Security schemes', doc.securitySchemes)
}

interface ExampleSource {
  example?: unknown
  examples?: Record<string, { value?: unknown; summary?: string; externalValue?: string }>
}

/** Keep example payloads inert. External example URLs are informational only. */
function examples(source: ExampleSource): string {
  const entries = Object.entries(source.examples ?? {})
  if (source.example !== undefined) entries.unshift(['Example', { value: source.example }])
  return entries.map(([name, example]) => {
    if (!example || example.value === undefined) return '<p class="muted">External example not loaded: ' + esc(name) + '</p>'
    const label = example.summary || name
    return `<details class="aux"><summary>${esc(label)}</summary>` +
      `<pre data-example="${esc(label)}" tabindex="0">${esc(schemaJson(example.value))}</pre></details>`
  }).join('')
}

function paramTable(parameters: ApiParam[]): string {
  if (parameters.length === 0) return ''
  const rows = parameters.map(p => {
    const attrs = [`data-in="${esc(p.in)}"`, p.required ? 'data-required' : '']
    if ('explode' in p && p.explode === false) attrs.push('data-joined')
    return `<tr ${attrs.filter(Boolean).join(' ')}><td><code>${esc(p.name)}</code></td><td>${esc(p.in)}</td>` +
      `<td>${p.required ? 'Yes' : 'No'}</td><td>${esc(p.description ?? '')}</td>` +
      `<td><code>${esc(schemaJson(p.schema))}</code>${examples(p)}</td></tr>`
  }).join('')
  return table('Parameters', ['Name', 'In', 'Required', 'Description', 'Schema'], rows)
}

function requestBodyBlock(op: ApiOperation): string {
  if (!op.requestBody) return ''
  const description = op.requestBody.description ? `<p class="muted">${esc(op.requestBody.description)}</p>` : ''
  const required = op.requestBody.required ? '' : ' <span class="muted">(optional)</span>'
  const blocks = Object.entries(op.requestBody.content).map(([type, item]) =>
    `<div data-media="${esc(type)}"><code class="media-name">${esc(type)}</code>` +
    `<pre tabindex="0">${esc(schemaJson(item.schema ?? {}))}</pre>${examples(item)}</div>`,
  )
  return `<h4>Request body${required}</h4>${description}${blocks.join('')}`
}

function responsesTable(op: ApiOperation): string {
  const single = op.responses[0]
  if (op.responses.length === 1 && single.status === 'default' && !single.content && !single.headers && !single.links) {
    return `<h4>Responses</h4><p><code>default</code> · ${esc(single.description)}</p>`
  }
  const rows = op.responses.map(r => {
    const schemas = Object.entries(r.content ?? {}).map(([type, item]) =>
      `<code class="media-name">${esc(type)}</code><code>${esc(schemaJson(item.schema ?? {}))}</code>${examples(item)}`,
    ).join('')
    return `<tr><td>${esc(r.status)}</td><td>${esc(r.description)}` +
      additionalData('Headers', r.headers) + additionalData('Links', r.links) + `</td><td>${schemas}</td></tr>`
  }).join('')
  return table('Responses', ['Status', 'Description', 'Schema'], rows)
}

function securityInfo(op: ApiOperation, doc: ApiDoc, tryIt: boolean): string {
  const security = op.security ?? doc.security ?? (op.requiresAuth ? [{ bearerAuth: [] }] : [])
  if (!security?.length) return ''
  const alternatives = security.map(requirement => Object.entries(requirement).map(([id, scopes]) => {
    const scheme = doc.securitySchemes?.[id] ?? (id === 'bearerAuth' ? { type: 'http', scheme: 'bearer' } : undefined)
    const type = scheme?.type === 'http' && String(scheme.scheme).toLowerCase() === 'bearer' ? 'bearer'
      : scheme?.type === 'apiKey' && scheme.in === 'header' && typeof scheme.name === 'string' ? 'header' : 'unsupported'
    const key = type === 'header' ? String(scheme?.name) : 'Authorization'
    const description = type === 'unsupported' ? String(scheme?.type ?? 'external') + ' · documentation only'
      : type === 'header' ? key : 'Bearer'
    const text = id + ' (' + description + ')' + (scopes.length ? ': ' + scopes.join(', ') : '')
    return { type, key, text }
  }))
  const text = alternatives.map(set => set.map(s => s.text).join(' + ') || 'Anonymous').join(' or ')
  const attrs = tryIt ? ' data-security="' + esc(JSON.stringify(alternatives)) + '"' : ''
  return `<p class="auth-info muted"${attrs}>Authentication: ${esc(text)}</p>`
}

function renderOperation(op: ApiOperation, doc: ApiDoc, tryIt: boolean): string {
  const auth = op.requiresAuth ? '<span class="lock" role="img" aria-label="Protected" title="Protected"></span>' : ''
  const deprecated = op.deprecated ? ' <span class="deprecated">deprecated</span>' : ''
  const method = op.method.toUpperCase()
  // Normalization falls back to the method + path, which this row already shows.
  const summary = op.summary === `${method} ${op.path}` ? '' : op.summary
  const caption = summary ? `<span class="op-summary">${esc(summary)}</span>` : ''
  const detail = op.description === summary ? '' : op.description
  const description = detail ? `<p class="op-desc">${esc(detail)}</p>` : ''
  const search = [method, op.path, summary, detail, ...op.tags, op.operationId, op.openapiPath].filter(Boolean).join(' ')

  let attrs = ''
  if (tryIt) {
    if (op.openapiPath !== op.path) attrs += ` data-route="${esc(op.openapiPath)}"`
    if (op.requestBody?.required) attrs += ' data-body-required'
    if (op.servers?.length) attrs += ` data-servers="${esc(JSON.stringify(op.servers))}"`
  }
  return `<details class="op" id="op-${esc(op.operationId)}"${attrs} data-search="${esc(search.toLowerCase())}">
  <summary><span class="row"><span class="badge" data-method="${esc(method)}">${esc(method)}</span><code class="path${summary ? '' : ' full'}">${esc(op.path)}</code>${caption}<span class="flags">${auth}${deprecated}</span></span></summary>
  <div class="op-body">${description}${securityInfo(op, doc, tryIt)}${additionalData('Operation servers', op.servers)}${paramTable(op.parameters)}${requestBodyBlock(op)}${responsesTable(op)}${additionalData('Callbacks', op.callbacks)}</div>
</details>`
}

const indentOptional = (markup: string): string => markup ? '    ' + markup : ''

/** Generate self-contained HTML. Set `tryIt: false` for a read-only reference. */
export function generateHtml(
  apiDoc: ApiDoc,
  groupBy: 'tag' | 'path',
  options: { tryIt?: boolean; versions?: VersionManifest; currentVersion?: string } = {},
): string {
  const tryIt = options.tryIt !== false
  const [versions, results] = versionLinks(options.versions, options.currentVersion)
  const request = tryIt ? requestAssets(apiDoc) : { ui: '', css: '', script: '' }
  const servers = tryIt && apiDoc.servers?.length ? ` data-servers="${esc(JSON.stringify(apiDoc.servers))}"` : ''
  const groups = groupOperations(apiDoc.operations, groupBy)
  const stats = apiDoc.stats

  // Chips must mirror the rendered sections. Using `stats.tags` here would add
  // chips for secondary tags that never own a section, so they filter to nothing.
  const chips = [`<button class="chip active" data-tag="__all__">All endpoints<span>${stats.total}</span></button>`]
  for (const group of groups) {
    chips.push(`<button class="chip" data-tag="${esc(group.name)}">${esc(group.name)}<span>${group.operations.length}</span></button>`)
  }

  const sections = groups
    .map(group => {
      const body = group.operations.map(op => renderOperation(op, apiDoc, tryIt)).join('')
      return `<section class="tag" data-group="${esc(group.name)}"><h3>${esc(group.name)} ` +
        `<span class="count">${group.operations.length} endpoint${group.operations.length === 1 ? '' : 's'}</span></h3>` +
        `<div class="path-group">${body}</div></section>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<title>${esc(apiDoc.info.title)} — API Documentation</title>
<meta name="description" content="API documentation for ${esc(apiDoc.info.title)}">
<script>${THEME_INIT}</script>
<style>${CSS}${request.css}</style>
<noscript><style>#theme,.toolbar,aside,#menu{display:none}.layout{display:block}</style></noscript>
</head>
<body>
<header><div class="bar">
  <button id="menu" aria-label="Show navigation" aria-controls="sidebar">
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
      <rect x="2" y="3" width="16" height="14" rx="2"/><path d="M7 3v14"/>
    </svg>
  </button>
  <h1>${esc(apiDoc.info.title)} <span class="version">v${esc(apiDoc.info.version)}</span></h1>
  <div id="theme" role="group" aria-label="Color theme">
    <button data-mode="system">System</button><button data-mode="light">Light</button><button data-mode="dark">Dark</button>
  </div>
</div></header>
<div class="layout">
  <aside id="sidebar"><div class="groups"><strong>Groups</strong><div class="chips" role="group" aria-label="Filter by group">${chips.join('')}</div></div></aside>
  <main>
${indentOptional(versions)}
    <div class="intro">
      <h2>Endpoint reference</h2>
      <div class="stats"><span><b>${stats.total}</b> endpoint${stats.total === 1 ? '' : 's'}</span><span><b>${stats.public}</b> public</span><span><b>${stats.protected}</b> protected</span></div>
    </div>
    <p class="base"${servers}>Base URL <code>${esc(apiDoc.baseUrl)}</code></p>
${indentOptional(additionalData('Servers', apiDoc.servers))}
    ${apiDoc.info.description ? `<p class="description">${esc(apiDoc.info.description)}</p>` : ''}
    <div class="toolbar">
      <label class="search">
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input id="search" type="search" placeholder="Search APIs, types, versions…" aria-label="Search endpoints" aria-keyshortcuts="/">
        <kbd aria-hidden="true">/</kbd>
      </label>
      <span id="results" role="status"></span>
      <button id="expand">Expand all</button>
    </div>
    <div id="empty" class="empty" hidden>No endpoints match your search. <button id="reset">Reset filters</button></div>
${indentOptional(results)}
${indentOptional(sections)}
${indentOptional(definitions(apiDoc))}
    <footer>Generated with @chaeco/auto-api-docs</footer>
  </main>
</div>
<dialog id="drawer" aria-label="Endpoint navigation"><button class="close" aria-label="Close navigation" autofocus>×</button></dialog>
${request.ui}
<script>${SCRIPT}</script>
${request.script}
</body>
</html>
`
}
