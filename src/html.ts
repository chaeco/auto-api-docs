/**
 * Self-contained static HTML documentation generator.
 * 自包含的静态 HTML 文档生成器。
 *
 * The output is a single file with zero external resources: inline `<style>`
 * and `<script>`, system font stack, dark/light theme, search, and tag filters.
 */

import type { ApiDoc, ApiOperation, ApiParam } from './types.js'
import { groupOperations } from './group-routes.js'

/** Method badge colors (PATCH purple, HEAD/OPTIONS slate, etc.). */
const METHOD_COLORS: Record<string, string> = {
  GET: '#10b981',
  POST: '#3b82f6',
  PUT: '#f59e0b',
  DELETE: '#ef4444',
  PATCH: '#8b5cf6',
  HEAD: '#64748b',
  OPTIONS: '#64748b',
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function methodBadge(method: string): string {
  const color = METHOD_COLORS[method.toUpperCase()] ?? '#64748b'
  return `<span class="badge" style="background:${color}">${method.toUpperCase()}</span>`
}

function schemaJson(schema: Record<string, unknown>): string {
  try {
    return JSON.stringify(schema, null, 2)
  } catch {
    return String(schema)
  }
}

function paramTable(parameters: ApiParam[]): string {
  if (parameters.length === 0) return ''
  const rows = parameters
    .map(
      p =>
        `<tr><td><code>${esc(p.name)}</code></td><td>${p.in}</td><td>${p.required ? 'Yes' : 'No'}</td>` +
        `<td>${p.description ? esc(p.description) : ''}</td><td><code>${esc(JSON.stringify(p.schema))}</code></td></tr>`,
    )
    .join('')
  return `<h4>Parameters</h4><table><thead><tr><th>Name</th><th>In</th><th>Required</th><th>Description</th><th>Schema</th></tr></thead><tbody>${rows}</tbody></table>`
}

function requestBodyBlock(op: ApiOperation): string {
  if (!op.requestBody) return ''
  const mediaType = Object.keys(op.requestBody.content)[0] ?? 'application/json'
  const schema = op.requestBody.content[mediaType]?.schema
  const body = schema ? schemaJson(schema) : '{}'
  const description = op.requestBody.description
    ? `<p class="muted">${esc(op.requestBody.description)}</p>`
    : ''
  const required = op.requestBody.required ? '' : ' <span class="muted">(optional)</span>'
  return `${description}<h4>Request body${required} · <code>${esc(mediaType)}</code></h4><pre>${esc(body)}</pre>`
}

function responsesTable(op: ApiOperation): string {
  const rows = op.responses
    .map(r => {
      const mediaType = r.content ? Object.keys(r.content)[0] : undefined
      const schema = mediaType ? r.content![mediaType].schema : undefined
      const schemaCell = schema ? `<code>${esc(JSON.stringify(schema))}</code>` : ''
      return `<tr><td>${esc(r.status)}</td><td>${esc(r.description)}</td><td>${schemaCell}</td></tr>`
    })
    .join('')
  return `<h4>Responses</h4><table><thead><tr><th>Status</th><th>Description</th><th>Schema</th></tr></thead><tbody>${rows}</tbody></table>`
}

function renderOperation(op: ApiOperation, group: string): string {
  const auth = op.requiresAuth ? ' 🔒' : ''
  const deprecated = op.deprecated ? ' <span class="deprecated">deprecated</span>' : ''
  const description = op.description ? `<p class="op-desc">${esc(op.description)}</p>` : ''

  return `<details class="op" data-group="${esc(group)}" data-search="${esc(
    `${op.method} ${op.path} ${op.summary} ${op.description ?? ''} ${op.tags.join(' ')}`.toLowerCase(),
  )}">
  <summary><span class="row"><span class="badge" style="background:${METHOD_COLORS[op.method] ?? '#64748b'}">${op.method}</span><code class="path">${esc(op.path)}</code><span class="op-summary">${esc(op.summary)}</span>${auth}${deprecated}</span></summary>
  <div class="op-body">${description}${paramTable(op.parameters)}${requestBodyBlock(op)}${responsesTable(op)}</div>
</details>`
}

const CSS = `:root{
  --bg:#ffffff;--bg-soft:#f8fafc;--bg-code:#f1f5f9;--text:#0f172a;--text-2:#475569;
  --text-3:#64748b;--border:#e2e8f0;--accent:#10b981;--accent-2:#059669;--danger:#b91c1c;
}
[data-theme="dark"]{
  --bg:#020617;--bg-soft:#0f172a;--bg-code:#0f172a;--text:#f1f5f9;--text-2:#cbd5e1;
  --text-3:#94a3b8;--border:#334155;--accent:#10b981;--accent-2:#34d399;--danger:#ef4444;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.6 system-ui,-apple-system,'Segoe UI',sans-serif}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
pre{background:var(--bg-code);border:1px solid var(--border);border-radius:6px;padding:12px;overflow-x:auto;font-size:13px;color:var(--text-2)}
a{color:var(--accent-2);text-decoration:none}
header{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--border);padding:16px 24px;display:flex;align-items:center;gap:16px;z-index:10}
header h1{font-size:18px;font-weight:600;margin:0;flex:1}
header .version{color:var(--text-3);font-size:13px}
#search{width:260px;padding:7px 12px;border:1px solid var(--border);border-radius:6px;background:var(--bg-soft);color:var(--text);font-size:14px}
#search:focus{outline:none;border-color:var(--accent)}
#theme{background:var(--bg-soft);border:1px solid var(--border);border-radius:6px;color:var(--text-2);padding:6px 10px;cursor:pointer;font-size:13px}
main{max-width:980px;margin:0 auto;padding:24px}
.stats{display:flex;gap:32px;padding:12px 0;border-bottom:1px solid var(--border);font-variant-numeric:tabular-nums}
.stats .num{font-weight:600;font-size:16px}
.stats .label{color:var(--text-3);font-size:13px}
.chips{display:flex;flex-wrap:wrap;gap:8px;padding:12px 0}
.chip{background:var(--bg-soft);border:1px solid var(--border);border-radius:999px;padding:4px 12px;font-size:13px;color:var(--text-2);cursor:pointer}
.chip.active{background:var(--accent);border-color:var(--accent);color:#fff}
section.tag{margin-top:24px;padding-top:16px;border-top:1px solid var(--border)}
section.tag h2{font-size:16px;font-weight:600;margin:0 0 4px}
section.tag .count{color:var(--text-3);font-size:13px}
.path-group{margin-top:12px}
.path-group h3{font-size:14px;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--text-2);margin:12px 0 4px}
details.op{border:1px solid var(--border);border-radius:6px;margin:6px 0;background:var(--bg-soft)}
details.op summary{cursor:pointer;padding:8px 12px;list-style:none}
details.op summary::-webkit-details-marker{display:none}
details.op[open]{background:var(--bg)}
.row{display:flex;align-items:center;gap:10px}
.badge{color:#fff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;padding:2px 8px;border-radius:6px;font-weight:600}
code.path{font-weight:600;font-size:13px}
.op-summary{color:var(--text-2);font-size:14px}
.deprecated{color:var(--danger);font-size:12px}
.op-body{padding:4px 12px 12px}
.op-body h4{margin:12px 0 6px;font-size:13px;font-weight:600;color:var(--text-2)}
.muted{color:var(--text-3);font-size:13px}
table{width:100%;border-collapse:collapse;font-size:13px;margin:4px 0 8px}
th,td{text-align:left;padding:6px 10px;border:1px solid var(--border)}
th{background:var(--bg-code);font-weight:600;color:var(--text-2)}
.empty{color:var(--text-3);padding:16px;text-align:center}
footer{padding:24px;color:var(--text-3);font-size:12px;text-align:center;border-top:1px solid var(--border);margin-top:40px}`

const SCRIPT = `(function(){
  var api = typeof API !== 'undefined' ? API : {groups:[]};
  var activeTag = null, query = '';
  var ops = Array.prototype.slice.call(document.querySelectorAll('details.op'));
  function apply(){
    var q = query.toLowerCase();
    ops.forEach(function(op){
      var group = op.getAttribute('data-group');
      var text = op.getAttribute('data-search');
      var matchesTag = !activeTag || group === activeTag;
      var matchesQuery = !q || text.indexOf(q) !== -1;
      op.style.display = (matchesTag && matchesQuery) ? '' : 'none';
    });
    document.querySelectorAll('section.tag').forEach(function(sec){
      var group = sec.getAttribute('data-group');
      var visible = ops.some(function(op){
        return op.getAttribute('data-group') === group && op.style.display !== 'none';
      });
      sec.style.display = visible ? '' : 'none';
    });
  }
  var search = document.getElementById('search');
  if (search) search.addEventListener('input', function(){ query = search.value; apply(); });
  var chips = document.querySelectorAll('.chip');
  chips.forEach(function(chip){
    chip.addEventListener('click', function(){
      chips.forEach(function(c){ c.classList.remove('active'); });
      chip.classList.add('active');
      activeTag = chip.getAttribute('data-tag') === '__all__' ? null : chip.getAttribute('data-tag');
      apply();
    });
  });
  document.getElementById('theme').addEventListener('click', function(){
    var root = document.documentElement;
    var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('api-docs-theme', next); } catch(e){}
  });
})();`

/** Generate the self-contained HTML document for the given ApiDoc. */
export function generateHtml(apiDoc: ApiDoc, groupBy: 'tag' | 'path'): string {
  const groups = groupOperations(apiDoc.operations, groupBy)
  const stats = apiDoc.stats

  const data = {
    info: apiDoc.info,
    baseUrl: apiDoc.baseUrl,
    stats,
    groups,
  }

  const chips = ['<span class="chip active" data-tag="__all__">All</span>']
  for (const tag of stats.tags) {
    chips.push(`<span class="chip" data-tag="${esc(tag)}">${esc(tag)}</span>`)
  }

  const sections = groups
    .map(group => {
      const body = group.operations
        .map(op => renderOperation(op, group.name))
        .join('')
      return `<section class="tag" data-group="${esc(group.name)}"><h2>${esc(group.name)}</h2>` +
        `<div class="count">${group.operations.length} endpoint${group.operations.length === 1 ? '' : 's'}</div>` +
        `<div class="path-group">${body}</div></section>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(apiDoc.info.title)} — API Documentation</title>
<meta name="description" content="API documentation for ${esc(apiDoc.info.title)}">
<style>${CSS}</style>
</head>
<body data-theme="light">
<header>
  <h1>${esc(apiDoc.info.title)} <span class="version">v${esc(apiDoc.info.version)}</span></h1>
  <input id="search" type="search" placeholder="Search endpoints…" aria-label="Search endpoints">
  <button id="theme" type="button">Toggle theme</button>
</header>
<main>
  <div class="stats">
    <div><div class="num">${stats.total}</div><div class="label">Endpoints</div></div>
    <div><div class="num">${stats.public}</div><div class="label">Public</div></div>
    <div><div class="num">${stats.protected}</div><div class="label">Protected</div></div>
  </div>
  <div class="chips">${chips.join('')}</div>
  ${sections}
</main>
<footer>Base URL: <code>${esc(apiDoc.baseUrl)}</code> · Generated with @chaeco/auto-api-docs</footer>
<script>const API = ${JSON.stringify(data).replace(/</g, '\\u003c')};</script>
<script>${SCRIPT}</script>
</body>
</html>
`
}
