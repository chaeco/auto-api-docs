/**
 * @jest-environment jsdom
 *
 * Exercise the emitted single file. Only the dialog primitives and network
 * transport are simulated; target building, validation and rendering run as-is.
 */

import { TextDecoder } from 'node:util'
import { generateHtml } from '../html'
import { buildApiDoc, normalizeRoutes } from '../normalize-routes'

const g = globalThis as any
const routes = [
  { method: 'GET', path: '/books/:id', meta: {
    operationId: 'book by id', tags: ['Books'],
    queryParams: { q: { type: 'string' }, limit: { type: 'integer', required: true } },
  } },
  { method: 'POST', path: '/loans', requiresAuth: true, meta: {
    tags: ['Loans'], requestBody: { schema: { type: 'object' } },
  } },
  { method: 'DELETE', path: '/loans/{id}', meta: { tags: ['Loans'] } },
  { method: 'HEAD', path: '/info' },
  { method: 'TRACE', path: '/info' },
  { method: 'PATCH', path: '/books/:id', meta: {
    tags: ['Books'], requestBody: { schema: { type: 'string' }, contentType: 'text/plain', required: false },
  } },
]

const by = (selector: string): any => g.document.querySelector(selector)
const click = (selector: string): void => by(selector).click()

function response(status: number, body: string) {
  const bytes = Buffer.from(body)
  let read = false
  return {
    status, ok: status < 400, statusText: 'Fixture',
    headers: new g.Headers({ 'content-type': 'application/json', 'x-reference': '1234' }),
    body: body ? { getReader: () => ({
      read: async () => {
        if (read) return { done: true }
        read = true
        return { done: false, value: bytes }
      },
      cancel: async () => {},
    }) } : null,
  }
}

async function render(tryIt = true, mobile = false) {
  const { operations } = await normalizeRoutes(routes, {})
  const html = generateHtml(buildApiDoc(operations, { baseUrl: 'http://127.0.0.1:3000/api/' }), 'tag', { tryIt })
  g.matchMedia = (query: string) => ({ matches: mobile && query.includes('max-width') })
  g.TextDecoder = TextDecoder
  g.document.open()
  g.document.write(html)
  g.document.close()
  for (const dialog of g.document.querySelectorAll('dialog')) {
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => {
      dialog.open = false
      dialog.dispatchEvent(new g.Event('close'))
    }
  }
  return html
}

function open(method: string) {
  const item = [...g.document.querySelectorAll('details.op')].find(el => el.querySelector('.badge').textContent === method)
  item.open = true
  item.querySelector('.try').click()
}

describe('generated request workbench', () => {
  const sent: Array<{ url: string; options: any }> = []
  beforeEach(() => {
    g.history.replaceState(null, '', '/')
    g.localStorage.clear()
    g.sessionStorage.clear()
    sent.length = 0
    g.fetch = async (url: string, options: any) => {
      sent.push({ url, options })
      return response(200, '{"value":"<b>text only</b>"}')
    }
  })

  it('omits the console and network code from read-only pages but keeps navigation', async () => {
    const html = await render(false)
    expect(html).not.toContain('fetch(')
    expect(html).not.toContain('Try it')
    expect(by('#request, .try, #send, textarea')).toBeNull()
    expect(by('nav a')).not.toBeNull()
    click('#menu')
    expect(by('#sidebar').hidden).toBe(true)
    expect(by('#menu').getAttribute('aria-expanded')).toBe('false')
    click('#menu')
    expect(by('#sidebar').hidden).toBe(false)
    click('.fold')
    expect(by('nav').hidden).toBe(true)
    expect(g.document.querySelectorAll('nav')[1].hidden).toBe(false)
  })

  it('keeps mobile navigation dismissible and opens direct links without sending', async () => {
    g.history.replaceState(null, '', '/#op-book%20by%20id')
    await render(true, true)
    expect(by('details[open] .path').textContent).toBe('/books/:id')
    expect(by('nav a[aria-current]').hash).toBe('#op-book%20by%20id')
    click('#menu')
    expect(by('#drawer').open).toBe(true)
    click('#drawer .close')
    expect(by('#drawer').open).toBe(false)
    click('#menu')
    click('[data-tag="Loans"]')
    expect(by('#drawer').open).toBe(false)
    expect(by('#results').textContent).toBe('2 endpoints')
    expect(sent).toHaveLength(0)
  })

  it('sends only on demand, preserving URL prefixes, escaping path segments and encoding query values', async () => {
    await render()
    open('GET')
    expect(by('#payload').hidden).toBe(true)
    expect(by('#server').value).toBe('http://127.0.0.1:3000/api')
    await by('#send').onclick()
    expect(sent).toHaveLength(0)
    expect(by('#outcome').textContent).toContain('id')
    by('[data-key="id"]').value = 'a/b ?'
    by('[data-key="q"]').value = 'A&B'
    by('[data-key="limit"]').value = '0'
    by('#headers').value = 'X-Example: A:B'
    await by('#send').onclick()
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('http://127.0.0.1:3000/api/books/a%2Fb%20%3F?q=A%26B&limit=0')
    expect(sent[0].options).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
    expect(sent[0].options.headers.get('x-example')).toBe('A:B')
    expect(sent[0].options.body).toBeUndefined()
    expect(by('#outcome').textContent).toMatch(/HTTP 200 .* ms/)
    expect(by('#output').textContent).toContain('\n  "value": "<b>text only</b>"')
    expect(by('#output b')).toBeNull()
    expect(by('#metadata pre').textContent).toContain('x-reference: 1234')
    click('#request .close')
    expect(by('#headers').value).toBe('')
    expect(by('#params').childElementCount).toBe(0)
    expect(by('#output').textContent).toBe('')
    expect(g.localStorage.length + g.sessionStorage.length).toBe(0)
  })

  it('rejects unsupported targets, invalid fields and missing or malformed JSON before sending', async () => {
    await render()
    open('POST')
    expect(by('#notice').textContent).toContain('Protected')
    await by('#send').onclick()
    expect(by('#outcome').textContent).toContain('required')
    by('#body').value = '{'
    await by('#send').onclick()
    expect(by('#outcome').textContent).toContain('JSON')
    by('#body').value = '{"bookId":"b-42"}'
    for (const server of ['file:///tmp', 'https://name@localhost/', 'http://localhost?key=value', '//example.org']) {
      by('#server').value = server
      await by('#send').onclick()
      expect(by('#outcome').textContent).toContain('HTTP(S)')
    }
    by('#server').value = 'http://127.0.0.1:3000/v2/'
    for (const line of ['not a header', 'Cookie: disabled', 'Content-Type: text/plain']) {
      by('#headers').value = line
      await by('#send').onclick()
    }
    expect(sent).toHaveLength(0)
    by('#headers').value = ''
    await by('#send').onclick()
    expect(sent[0].url).toBe('http://127.0.0.1:3000/v2/loans')
    expect(sent[0].options.body).toBe('{"bookId":"b-42"}')
    expect(sent[0].options.headers.get('content-type')).toBe('application/json')
  })

  it('accepts declared text bodies, prevents path traversal and keeps extension methods read-only where required', async () => {
    await render()
    open('PATCH')
    by('[data-key="id"]').value = '..'
    by('#body').value = 'text / value'
    await by('#send').onclick()
    expect(sent).toHaveLength(0)
    by('[data-key="id"]').value = 'b-42'
    await by('#send').onclick()
    expect(sent[0].options.body).toBe('text / value')
    expect(sent[0].options.headers.get('content-type')).toBe('text/plain')
    click('#request .close')
    open('HEAD')
    expect(by('#payload').hidden).toBe(true)
    expect(by('details[data-search^="trace "] .try')).toBeNull()
  })

  it('distinguishes non-2xx status, empty, bounded and unavailable responses', async () => {
    await render()
    open('DELETE')
    by('[data-key="id"]').value = 'loan-1'
    g.fetch = async () => response(409, '{"error":"conflict"}')
    await by('#send').onclick()
    expect(by('#outcome.error').textContent).toContain('HTTP 409')
    expect(by('#output').textContent).toContain('conflict')
    g.fetch = async () => response(204, '')
    await by('#send').onclick()
    expect(by('#output').textContent).toBe('Empty response body.')
    g.fetch = async () => response(200, 'a'.repeat(512 * 1024 + 10))
    await by('#send').onclick()
    expect(by('#output').textContent).toContain('512 KiB')
    g.fetch = async () => { throw Error('unavailable') }
    await by('#send').onclick()
    expect(by('#outcome.error').textContent).toContain('CORS')
    expect(by('#output').hidden).toBe(true)
  })

  it('cancels a request without letting its stale response overwrite the next result', async () => {
    await render()
    open('POST')
    by('#body').value = '{}'
    let signal: any
    let resolve!: (value: any) => void
    g.fetch = (_: string, options: any) => {
      signal = options.signal
      return new Promise(done => { resolve = done })
    }
    const first = by('#send').onclick()
    expect(by('#send').disabled).toBe(true)
    click('#cancel')
    expect(signal.aborted).toBe(true)
    expect(by('#outcome').textContent).toContain('cancelled')
    g.fetch = async () => response(201, '{"value":"current"}')
    await by('#send').onclick()
    resolve(response(200, '{"value":"previous"}'))
    await first
    expect(by('#outcome').textContent).toContain('201')
    expect(by('#output').textContent).toContain('current')
  })
})
