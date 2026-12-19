/**
 * @jest-environment jsdom
 *
 * Exercise the generated workbench with a declarative synthetic contract.
 * Requests and clipboard writes stay inside this test.
 */

import { generateHtml } from '../html'
import { buildApiDoc, normalizeRoutes } from '../normalize-routes'

const g = globalThis as any
const by = (selector: string): any => g.document.querySelector(selector)
const click = (selector: string): void => by(selector).click()
const choose = (selector: string, value: string): void => {
  const field = by(selector)
  field.value = value
  field.dispatchEvent(new g.Event('change', { bubbles: true }))
}

const assets = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    material: { type: 'string', enum: ['paper', 'cloth'], default: 'cloth' },
    copies: { type: 'integer', minimum: 1, default: 2 },
    archive: { type: 'boolean', default: false },
    tags: { type: 'array', items: { type: 'integer' }, default: [1, 2] },
    identifier: { type: 'string', readOnly: true },
  },
  required: ['title', 'material'],
}

async function fixture(){
  const { operations } = await normalizeRoutes([
    { method: 'POST', path: '/items/:id', meta: { operationId: 'add', summary: 'Create an item', tags: ['Library'] } },
    { method: 'GET', path: '/simple', meta: { operationId: 'simple', summary: 'Latest item' } },
  ], {})
  const result = buildApiDoc(operations, { baseUrl: 'http://127.0.0.1:3000', version: '2' })
  const op = operations.find(item => item.method === 'POST')!
  Object.assign(op, {
    security: [{ token: [] }, { key: [] }, { interactive: ['read'] }],
    parameters: [
      ...op.parameters,
      { in: 'query', name: 'tag', schema: { type: 'array', items: { type: 'string' } }, examples: { names: { value: ['one', 'two'] } } },
      { in: 'header', name: 'X-Mode', required: true, schema: { type: 'string', enum: ['public', 'private'], default: 'public' } },
      { in: 'cookie', name: 'session', schema: { type: 'string' } },
    ],
    requestBody: { required: true, content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/Asset' },
        examples: {
          paperback: { value: { title: 'Atlas', material: 'paper' }, summary: 'Paperback' },
          note: { externalValue: 'https://unused.example/item' },
        },
      },
      'text/plain': { schema: { type: 'string' }, example: 'Issue 9' },
      'multipart/form-data': { schema: { type: 'object', required: ['cover'],
        properties: { cover: { type: 'string', format: 'binary' }, caption: { type: 'string' } } } },
      'application/x-www-form-urlencoded': { schema: { type: 'object', properties: { title: { type: 'string' } } } },
    } },
    responses: [{ status: '201', description: 'Created', headers: { Vary: {} }, content: {
      'application/json': { schema: { type: 'object' }, examples: { saved: { value: { name: 'New resource' } } } },
      'text/plain': { schema: { type: 'string' }, example: 'OK' },
    } }],
  })
  return Object.assign(result, {
    servers: [
      { url: 'http://127.0.0.1:3000/{root}', variables: { root: { default: 'v1', enum: ['v1','v2'] } } },
      { url: 'http://127.0.0.1:3001', description: 'Staging' },
    ],
    schemas: { Asset: assets },
    securitySchemes: {
      token: { type: 'http', scheme: 'bearer' },
      key: { type: 'apiKey', in: 'header', name: 'X-Project-Key' },
      interactive: { type: 'oauth2' },
    },
  })
}

const versions = {
  defaultVersion: 'v2',
  versions: [
    { id: 'v2', label: 'Latest', href: './v2.html', aliases: ['current'] },
    { id: 'v1', label: 'Previous', href: './v1.html', aliases: ['legacy'] },
    { id: 'bad', label: 'Unsupported', href: 'data:,ignored', aliases: [] },
  ],
  search: [{ version: 'v1', method: 'GET', path: '/archive', operationId: 'archive',
    summary: 'Archived items', tags: ['Library'], href: './v1.html#op-archive' }],
}

const sent: Array<{ url: string; options: any }> = []
async function render(tryIt = true) {
  const html = generateHtml(await fixture(), 'tag', { tryIt, versions, currentVersion: 'v2' })
  g.document.open()
  g.document.write(html)
  g.document.close()
  const dialog = by('#request')
  if (dialog) {
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new g.Event('close')) }
    click('#op-add .try')
    by('[data-key="id"]').value = 'asset-001'
  }
  return html
}

describe('contract-aware workbench', () => {
  beforeEach(() => {
    sent.length = 0
    g.localStorage.clear()
    g.sessionStorage.clear()
    g.fetch = async (url: string, options: any) => {
      sent.push({ url, options })
      return { status: 204, ok: true, headers: new g.Headers(), statusText: 'No content', body: null }
    }
  })

  it('keeps legacy protected flags usable without an explicit scheme declaration', async () => {
    const {operations} = await normalizeRoutes([{ method: 'GET', path: '/account', requiresAuth: true }], {})
    const doc = buildApiDoc(operations, {})
    delete doc.securitySchemes
    delete operations[0].security
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('bearerAuth (Bearer)')
    expect(html).not.toContain('bearerAuth (external')
  })

  it('shows named examples and searches schemas and versions without requiring a sender', async () => {
    const html = await render(false)
    expect(html).not.toContain('fetch(')
    expect(html).not.toContain('id="credentials"')
    expect(html).not.toContain('id="snippet"')
    expect(html).toContain('New resource')
    expect(html).toContain('External example not loaded')
    expect(html).not.toContain('unused.example')
    expect(by('.versions [aria-current]').textContent).toBe('Latest')
    expect(g.document.querySelectorAll('.versions a')).toHaveLength(2)
    function find(value: string) {
      by('#search').value = value
      by('#search').dispatchEvent(new g.Event('input'))
    }
    find('legacy archived')
    expect(by('#versions-found').hidden).toBe(false)
    expect(by('#versions-found a').getAttribute('href')).toBe('./v1.html#op-archive')
    expect(by('#empty').hidden).toBe(true)
    find('copies')
    expect(by('#schemas').hidden).toBe(false)
    find('post multipart')
    expect(by('#results').textContent).toBe('1 endpoint')
    expect(sent).toHaveLength(0)
  })

  it('uses labelled native menus and reports the selected code preview until the next edit', async () => {
    await render()
    const heading = by('#request-title')
    expect(heading.textContent).toBe('POST /items/{id}')
    for (const id of ['environment', 'scheme', 'content-type', 'example', 'body-mode']) {
      const menu = by('#' + id)
      expect(menu.tagName).toBe('SELECT')
      expect(menu.labels).toHaveLength(1)
      expect(menu.hasAttribute('tabindex')).toBe(false)
    }
    choose('#example', '0')
    click('#curl')
    expect(by('#curl').getAttribute('aria-pressed')).toBe('true')
    click('#fetch-code')
    expect(by('#curl').getAttribute('aria-pressed')).toBe('false')
    expect(by('#fetch-code').getAttribute('aria-pressed')).toBe('true')
    choose('#environment', '1')
    expect(by('#code-view').hidden).toBe(true)
    expect(by('#fetch-code').getAttribute('aria-pressed')).toBe('false')
    expect(sent).toHaveLength(0)
  })

  it('keeps the complete selection available when narrow menu labels are truncated', async () => {
    await render()
    const env = by('#environment')
    expect(env.title).toBe(env.selectedOptions[0].label)
    choose('#environment', '1')
    expect(env.title).toBe('Staging')
    choose('#example', '0')
    expect(by('#example').title).toBe('Paperback')
    expect(by('select[data-key="material"]').title).toBe('paper')
    choose('#body-mode', 'raw')
    expect(by('#body-mode').title).toBe('JSON')
    expect(sent).toHaveLength(0)
  })

  it('renders typed fields, local refs, scalar defaults and arrays with no implicit request', async () => {
    await render()
    expect(by('#server').value).toBe('http://127.0.0.1:3000/v1')
    expect(by('[data-key="material"]').value).toBe('cloth')
    expect(by('[data-key="archive"]').value).toBe('false')
    expect(by('[data-key="identifier"]')).toBeNull()
    expect(by('[data-key="session"]')).toBeNull()
    expect(by('#scheme option[disabled]').textContent).toContain('documentation only')
    expect(by('#content-type').options).toHaveLength(4)
    await by('#send').onclick()
    expect(by('#outcome').textContent).toContain('title')
    choose('#example', '0')
    expect(by('[data-key="title"]').value).toBe('Atlas')
    by('[data-key="tag"]').value = '["A&B","中文"]'
    by('[data-key="tags"]').value = '[1,"wrong"]'
    await by('#send').onclick()
    expect(sent).toHaveLength(0)
    by('[data-key="tags"]').value = '[2,3]'
    await by('#send').onclick()
    expect(sent[0].url).toBe('http://127.0.0.1:3000/v1/items/asset-001?tag=A%26B&tag=%E4%B8%AD%E6%96%87')
    expect(sent[0].options.headers.get('x-mode')).toBe('public')
    expect(JSON.parse(sent[0].options.body)).toEqual({
      title: 'Atlas', material: 'paper', copies: 2, archive: false, tags: [2,3],
    })
  })

  it('round-trips typed fields and raw JSON, then changes media without carrying stale content', async () => {
    await render()
    choose('#example','0')
    choose('#body-mode','raw')
    expect(JSON.parse(by('#body').value).material).toBe('paper')
    by('#body').value = '{"title":"Revised","material":"cloth","copies":0,"extra":true}'
    await by('#send').onclick()
    expect(sent).toHaveLength(0)
    choose('#body-mode','fields')
    by('[data-key="copies"]').value = '3'
    await by('#send').onclick()
    expect(JSON.parse(sent[0].options.body).extra).toBe(true)
    choose('#content-type','text/plain')
    expect(by('#output').hidden).toBe(true)
    expect(by('#body').value).toBe('')
    choose('#example','0')
    await by('#send').onclick()
    expect(sent[1].options.body).toBe('Issue 9')
    expect(sent[1].options.headers.get('content-type')).toBe('text/plain')
    choose('#content-type','application/x-www-form-urlencoded')
    by('[data-key="title"]').value = 'A & B'
    await by('#send').onclick()
    expect(sent[2].options.body.toString()).toBe('title=A+%26+B')
  })

  it('uses explicit header auth, masks snippets and forgets credentials on destination changes', async () => {
    await render()
    choose('#example','0')
    choose('#scheme','0')
    const auth = by('#credentials input')
    expect(auth.type).toBe('password')
    auth.value = 'synthetic-marker'
    by('#headers').value = 'X-Sample: private-value'
    by('[data-key="tag"]').value = '["personal"]'
    click('#curl')
    const snippet = by('#snippet')
    expect(snippet.value).toContain('curl -X')
    expect(snippet.value).toContain('authorization: REDACTED')
    expect(snippet.value).toContain('"material":"REDACTED"')
    expect(snippet.value).not.toMatch(/asset-001|synthetic-marker|private-value|personal|Atlas/)
    click('#fetch-code')
    expect(snippet.value).toContain('await fetch(')
    expect(snippet.value).not.toMatch(/asset-001|synthetic-marker|private-value|personal|Atlas/)
    let copied = ''
    Object.defineProperty(g.navigator, 'clipboard', { configurable: true,
      value: { writeText: async (text: string) => { copied = text } } })
    await by('#copy-code').onclick()
    expect(copied).toBe(snippet.value)
    expect(sent).toHaveLength(0)
    await by('#send').onclick()
    expect(sent[0].options.headers.get('Authorization')).toBe('Bearer synthetic-marker')
    choose('#scheme','1')
    by('#credentials input').value = 'fixture-only'
    await by('#send').onclick()
    expect(sent[1].options.headers.get('X-Project-Key')).toBe('fixture-only')
    choose('#environment','1')
    expect(by('#server').value).toBe('http://127.0.0.1:3001')
    expect(by('#credentials input').value).toBe('')
    expect(by('#headers').value).toBe('')
    expect(by('#snippet').value).toBe('')
    click('#request .close')
    expect(by('#credentials input')).toBeNull()
    expect(g.localStorage.length + g.sessionStorage.length).toBe(0)
  })

  it('uses a hand-selected multipart file only, with browser-owned boundaries and redacted previews', async () => {
    await render()
    choose('#content-type','multipart/form-data')
    await by('#send').onclick()
    expect(sent).toHaveLength(0)
    const file = by('[data-key="cover"]')
    expect(file.type).toBe('file')
    Object.defineProperty(file,'files',{ value:[new g.File(['demo'],'cover.txt')] })
    by('[data-key="caption"]').value = 'Private caption'
    click('#curl')
    expect(by('#snippet').value).not.toMatch(/cover.txt|Private caption/)
    expect(by('#snippet').value).toContain('--form-string')
    await by('#send').onclick()
    expect(sent[0].options.body.get('cover').name).toBe('cover.txt')
    expect(sent[0].options.headers.has('content-type')).toBe(false)
    click('#request .close')
    expect(by('input[type="file"]')).toBeNull()
  })
})
