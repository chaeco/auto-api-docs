/**
 * Same-origin, loopback-only companion to the static Library API preview.
 * Responses are fixtures. There is no account, persistence or upstream service.
 */
import { createServer } from 'node:http'
import { generateApiDocs } from '../dist/index.js'
import { libraryRoutes } from './library-routes.mjs'

const book = { id: 'b-42', title: 'The Secret Garden' }
let html = ''

function reply(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

async function serve(req, res) {
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(html)
  }

  if (req.method === 'GET' && pathname === '/books') {
    const query = (searchParams.get('q') || '').toLowerCase()
    // A deterministic slow response lets readers try cancellation.
    if (query === 'slow') await new Promise(resolve => setTimeout(resolve, 3000))
    const match = book.title.toLowerCase().includes(query)
    return reply(res, 200, match && searchParams.get('limit') !== '0' ? [book] : [])
  }

  if (req.method === 'GET' && pathname === '/books/' + book.id) {
    return reply(res, 200, book)
  }

  if (req.method === 'POST' && pathname === '/loans') {
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 4096) return reply(res, 413, { error: 'Use the small example body.' })
    }
    let loan
    try {
      loan = JSON.parse(body)
    } catch {
      return reply(res, 400, { error: 'Expected a JSON object.' })
    }
    if (loan?.bookId !== book.id) return reply(res, 409, { error: 'Use bookId b-42.' })
    return reply(res, 201, { id: 'loan-1', bookId: book.id, simulated: true })
  }

  if (req.method === 'DELETE' && pathname === '/loans/loan-1') {
    res.writeHead(204)
    return res.end()
  }
  return reply(res, 404, { error: 'No matching example.' })
}

const server = createServer((req, res) => {
  serve(req, res).catch(() => {
    if (!res.headersSent) reply(res, 500, { error: 'Could not render example.' })
    else res.end()
  })
})

// Reserve an ephemeral port before generating the page so requests stay on the
// same origin. Publish the URL only when the response is ready to serve.
server.listen(0, '127.0.0.1', async () => {
  try {
    const baseUrl = 'http://127.0.0.1:' + server.address().port
    // The public preview illustrates protected operations. This local fixture
    // has no accounts, so its UI should not ask for authentication.
    const routes = libraryRoutes.map(route => ({ ...route, requiresAuth: false }))
    const docs = await generateApiDocs(routes, {
      title: 'Local Library API',
      description: 'Local fixtures only. No credentials needed. Requests do not change any data.',
      formats: { html: true },
      baseUrl,
    })
    if (!docs.html || docs.warnings.length) throw new Error('Invalid example: ' + docs.warnings.join('; '))
    html = docs.html
    console.log('Open ' + baseUrl + '/ (Ctrl+C to stop)')
  } catch (error) {
    server.close()
    console.error(error)
    process.exitCode = 1
  }
})
