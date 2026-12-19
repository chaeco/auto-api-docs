/**
 * @jest-environment jsdom
 */
import { buildContract, generateHtml, generateTypeScriptSdk, generateVersionedDocs, type ApiDoc, type ApiOperation } from '../index'

const route = { method: 'GET', path: '/book/:id', meta: { operationId: 'readBook' } }
async function doc() {
  return (await buildContract([route], { description: 'Local catalog' })).apiDoc
}
function edit(base: ApiDoc, changes: Partial<ApiOperation>): ApiDoc {
  return { ...base, operations: [{ ...base.operations[0], ...changes }] }
}

test('read-only demo has no whitespace-only indent on absent sections; complete references retain their optional regions', async () => {
  const base = await doc()
  const basic = generateHtml(base, 'tag', { tryIt: false })
  expect(basic.split('\n').filter(line => /^[\t ]+$/.test(line))).toEqual([])
  const dom = new DOMParser()
  const basicPage = dom.parseFromString(basic, 'text/html')
  expect(basicPage.querySelector('.versions, #versions-found, #schemas, #request')).toBeNull()

  const empty = generateHtml({ ...base, operations: [], stats: { total: 0, public: 0, protected: 0, tags: [] } }, 'tag', { tryIt: false })
  expect(empty.split('\n').filter(line => /^[\t ]+$/.test(line))).toEqual([])
  const complete = await buildContract([{ ...route, meta: { ...route.meta, deprecated: true, responses: {
    200: { description: 'OK', content: { 'application/json': {
      schema: { type: 'string' }, examples: { x: { externalValue: 'https://offline.invalid/example.json' } },
    } } },
  } } }], { description: 'Local catalog', servers: [{ url: 'https://docs.invalid' }], components: { schemas: { Book: { type: 'object' } } } })
  const rendered = generateVersionedDocs([{ id: 'old', doc: base }, { id: 'current', doc: complete.apiDoc }],
    { defaultVersion: 'current', tryIt: false }).files['index.html']
  expect(rendered.split('\n').filter(line => /^[\t ]+$/.test(line))).toEqual([])
  const main = dom.parseFromString(rendered, 'text/html')
  expect(main.querySelector('.versions a[aria-current="page"]')?.textContent).toBe('current')
  expect(main.querySelector('#versions-found a')?.getAttribute('href')).toBe('./old.html#op-readBook')
  expect(main.querySelector('#schemas summary')?.textContent).toBe('Book')
  expect(main.querySelector('.deprecated')?.textContent).toBe('deprecated')
  expect(main.querySelector('#request')).toBeNull()
  expect(main.body.textContent).toContain('External example not loaded: x')
  expect([...main.querySelectorAll('summary')].some(el => el.textContent === 'Servers')).toBe(true)
})

test('read-only version rendering drops invalid destinations from caller-supplied link metadata', async () => {
  const src = await doc()
  const entries = [
    { id: 'old', href: './old.html', label: 'Old version', aliases: [] },
    { id: 'net', href: '//unknown.invalid', label: 'Network path label', aliases: [] },
    { id: 'query', href: './id.html?raw=true', label: 'Query link label', aliases: [] },
    { id: 'invalid', href: 'https://[broken', label: 'Broken URL label', aliases: [] },
    { id: 'relative', href: './release<.html', label: 'Escaped filename label', aliases: [] },
  ]
  const rendered = generateHtml(src, 'path', { tryIt: false, versions: { defaultVersion: 'old', versions: entries, search: [] } })
  expect(rendered).not.toContain('Network path label')
  expect(rendered).not.toContain('Query link label')
  expect(rendered).not.toContain('Broken URL label')
  expect(rendered).toContain('href="./release&lt;.html"')
})

test('SDK emits literals, nullable scalars, records and conservative recursive references', async () => {
  const result = await buildContract([{
    ...route,
    meta: { ...route.meta, responses: { 200: {
      description: 'OK', content: { 'application/json': { schema: {
        type: 'object', additionalProperties: false,
        properties: {
          dict: { type: 'object', additionalProperties: { type: 'boolean' } },
          empty: { type: 'object', additionalProperties: false },
          literal: { const: 'approved' },
          choice: { enum: ['a', 'a', 'b'] },
          union: { type: ['string', 'null'] },
          numbers: { type: 'array', items: { type: 'integer' } },
          intersection: { allOf: [{ type: 'object', properties: { part: { type: 'boolean' } } }, { type: 'object' }] },
          recursive: { $ref: '#/components/schemas/Node' },
          missing: { $ref: '#/components/schemas/DoesNotExist' },
        },
      } } },
    } } },
  }], {
    openapiVersion: '3.1.0', components: { schemas: { Node: { type: 'object', properties: { child: { $ref: '#/components/schemas/Node' } } } } },
  })
  const client = generateTypeScriptSdk(result.apiDoc)
  expect(client).toContain('"dict"?: Record<string, boolean>')
  expect(client).toContain('"empty"?: Record<string, never>')
  expect(client).toContain('"literal"?: "approved"')
  expect(client).toContain('"choice"?: ("a" | "b")')
  expect(client).toContain('"union"?: (string | null)')
  expect(client).toContain('"numbers"?: ReadonlyArray<number>')
  expect(client).toContain('"part"?: boolean')
  expect(client).toContain('"child"?: unknown')
  expect(client).toContain('"missing"?: unknown')
})

test('SDK fails closed for contract forms it cannot serialize, naming the affected operation', async () => {
  const base = await doc()
  const row = base.operations[0]
  const p = row.parameters[0]
  const cases: [Partial<ApiOperation>, string][] = [
    [{ method: 'TRACE' }, 'method unsupported by Fetch'],
    [{ openapiPath: '/unbound/{id}/{missing}' }, 'unbound path placeholder'],
    [{ openapiPath: '/wrong/{id}?preview=true' }, 'expected an absolute pathname'],
    [{ openapiPath: '/invalid/../{id}' }, 'relative path segment'],
    [{ parameters: [{ ...p, required: false }] }, 'path parameter missing its required placeholder'],
    [{ parameters: [p, p] }, 'missing or duplicate parameter'],
    [{ parameters: [p, { ...p, in: 'cookie' }] }, 'cookie parameters are not supported'],
    [{ parameters: [p, { ...p, in: 'query', style: 'deepObject' }] }, 'unsupported style'],
    [{ parameters: [p, { ...p, in: 'query', extra: { allowReserved: true } }] }, 'custom serialization'],
    [{ parameters: [p, { ...p, in: 'query', schema: { type: 'object', properties: { x: { type: 'string' } } } }] }, 'complex parameter'],
    [{ method: 'POST', requestBody: { required: true, content: { 'multipart/form-data': { schema: {} } } } }, 'unsupported request media type'],
    [{ requestBody: { required: true, content: {} } }, 'invalid request body'],
    [{ responses: [row.responses[0], row.responses[0]] }, 'missing or duplicate response status'],
  ]
  for (const [change, reason] of cases) {
    expect(() => generateTypeScriptSdk(edit(base, change))).toThrow(expect.objectContaining({
      message: expect.stringContaining('readBook — ' + reason),
    }))
  }
})
