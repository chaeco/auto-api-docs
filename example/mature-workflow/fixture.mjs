/** A single loopback-only, same-origin fixture. No accounts or persistent storage. */
import { once } from 'node:events'
import { createServer } from 'node:http'
import { generateApiDocs } from '../../dist/index.js'
import { book, credits, options, routes } from './contract.mjs'

// A public test marker, never part of generated documentation or stored state.
export const marker = 'fixture-only'
export const auth = { Authorization: 'Bearer ' + marker }

function reply(res, status, value, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(typeof value === 'string' ? value : JSON.stringify(value))
}

async function update(req, res, current) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply(res, 415, { error: 'Expected application/json' })
  }
  let text = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    text += chunk
    if (Buffer.byteLength(text) > 4096) return reply(res, 413, { error: 'Body exceeds 4096 bytes' })
  }
  let input
  try {
    input = JSON.parse(text)
  } catch {
    input = null
  }
  if (typeof input?.title !== 'string' || !input.title.trim() || [...input.title].length > 80 ||
    !Number.isSafeInteger(input.revision) || input.revision < 1 || Object.keys(input).length !== 2) {
    return reply(res, 400, { error: 'Expected a title and positive revision' })
  }
  if (input.revision !== current.revision) return reply(res, 409, { error: 'Reload the current revision' })
  current.title = input.title
  current.revision++
  reply(res, 200, current)
}

export async function startFixture() {
  const current = { ...book }
  const pages = new Map()
  let origin

  async function handle(req, res) {
    if (!origin) return reply(res, 503, { error: 'Starting' })
    if (req.headers.origin && req.headers.origin !== origin) {
      return reply(res, 403, { error: 'Open the local page on this origin' })
    }
    const url = new URL(req.url, origin)
    if (req.method === 'GET' && pages.has(url.pathname)) {
      return reply(res, 200, ...pages.get(url.pathname))
    }
    const path = url.pathname.replace(/^\/preview\//, '/')
    if (path === '/health' && req.method === 'GET') {
      if (req.headers.authorization) return reply(res, 400, { error: 'Public request must omit authorization' })
      return reply(res, 200, { ready: true })
    }
    if (!/^\/books\/[^/]+$/.test(path) || !['GET', 'PATCH'].includes(req.method)) {
      return reply(res, 404, { error: 'Unknown fixture route' })
    }
    if (req.headers.authorization !== auth.Authorization) {
      return reply(res, 401, { error: 'Use the synthetic bearer value' })
    }
    if (path !== '/books/' + current.id) return reply(res, 404, { error: 'Book not found' })
    if (req.method === 'PATCH') return update(req, res, current)
    const include = url.searchParams.get('includeCredits') ?? 'false'
    if (!['true', 'false'].includes(include)) return reply(res, 400, { error: 'Expected true or false' })
    reply(res, 200, include === 'true' ? { ...current, ...credits } : current)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) reply(res, 500, { error: 'Fixture failed' })
      else res.end()
    })
  })
  const close = () => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections?.()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    // Same input produces the same bytes. Only the interactive instance needs a fresh port.
    const baseUrl = 'http://127.0.0.1:' + server.address().port
    const settings = options(baseUrl)
    const docs = await generateApiDocs(routes, settings)
    const preview = await generateApiDocs(routes, { ...settings, htmlTryIt: false, formats: { html: true } })
    const warnings = [...docs.warnings, ...preview.warnings]
    if (warnings.length) throw new Error(warnings.join('; '))
    pages.set('/', [docs.html, 'text/html'])
    pages.set('/reference', [preview.html, 'text/html'])
    pages.set('/openapi.json', [docs.openapi.json, 'application/json'])
    pages.set('/openapi.yaml', [docs.openapi.yaml, 'application/yaml'])
    pages.set('/postman.json', [docs.postman, 'application/json'])
    pages.set('/guide.md', [docs.markdown, 'text/markdown'])
    origin = baseUrl
    return { baseUrl, docs, close }
  } catch (error) {
    await close()
    throw error
  }
}
