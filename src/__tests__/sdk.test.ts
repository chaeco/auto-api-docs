import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { buildApiDoc, normalizeRoutes } from '../normalize-routes'
import { sdkType } from '../sdk-types'
import { generateTypeScriptSdk } from '../sdk'
import type { ApiDoc } from '../types'

const compiler = createRequire(import.meta.url).resolve('typescript/bin/tsc')

async function sample(): Promise<ApiDoc> {
  const { operations } = await normalizeRoutes([
    { method: 'GET', path: '/books/:id', meta: {
      operationId: 'getBook', queryParams: {
        format: { enum: ['pdf', 'audio'], required: true },
        author: { schema: { type: 'array', items: { type: 'string' } } },
      },
      responses: { 200: { description: 'Book', schema: { $ref: '#/components/schemas/Book' } } },
    } },
    { method: 'PATCH', path: '/books/:id', meta: {
      operationId: 'updateBook',
      requestBody: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
    } },
    { method: 'POST', path: '/notes', meta: {
      operationId: 'sendNote', requestBody: { schema: { type: 'string' }, contentType: 'text/plain' },
    } },
    { method: 'GET', path: '/ready', meta: { operationId: 'getReady' } },
  ], {})
  return buildApiDoc(operations, {}, {
    Book: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
  })
}

describe('TypeScript Fetch SDK', () => {
  it('emits deterministic data-only route descriptors; names never become identifiers', async () => {
    const doc = await sample()
    doc.operations[0].operationId = 'find "a book"'
    const generated = generateTypeScriptSdk(doc)
    expect(generated).toEqual(generateTypeScriptSdk(doc))
    expect(generated).toContain(JSON.stringify('find "a book"'))
    expect(generated).not.toContain(doc.baseUrl)
  })

  it('typechecks the generated client plus consumer and executes it on a recording Fetch transport', async () => {
    const doc = await sample()
    const ready = doc.operations.find(o => o.operationId === 'getReady')!
    ready.parameters.push(
      { in: 'query', name: 'cols', schema: { type: 'array', items: { type: 'string' } }, explode: false, required: false },
      { in: 'header', name: 'X-Source', required: true, schema: { type: 'string' } },
    )
    const dir = mkdtempSync(join(tmpdir(), 'chaeco-sdk-'))
    try {
      const path = join(dir, 'sdk.ts')
      writeFileSync(path, generateTypeScriptSdk(doc) + `
async function verify() {
  const recorded: Array<[string, RequestInit]> = []
  const { request } = createClient('http://127.0.0.1:3000/v1/', async (url, init) => {
    recorded.push([String(url), init ?? {}])
    return new Response(null, { status: 204 })
  })
  if (false) {
    // @ts-expect-error - missing required parameter group
    await request('getBook')
    // @ts-expect-error - omitted required body field
    await request('updateBook', {path:{id:'42'}, body:{}})
    // @ts-expect-error - not a declared enum member
    await request('getBook', {path:{id:'42'}, query:{format:'print'}})
    // @ts-expect-error - operation IDs are constrained
    await request('missing')
    // @ts-expect-error - explicit required header
    await request('getReady', {headers:{}})
    const book: ResponseBodies['getBook'][200] = { title: 'Title' }
    const title: string = book.title
  }
  const ctrl = new AbortController()
  const response = await request('getBook', {
    path: {id: 'a b/c'}, query: {format:'pdf', author:['A&B','C']}, signal: ctrl.signal,
  })
  await request('updateBook', {path:{id:'42'}, body:{title:'New'}, headers:{'X-Trace':'trace'}})
  await request('sendNote', {body:'hello'})
  await request('getReady', {headers:{'X-Source':'local'}, query:{cols:['a','b']}})
  for (const [id, value] of [
    ['getBook', {}], ['getBook', {path: {id:'x'}}], ['updateBook',{path:{id:'42'}}],
    ['sendNote',{body:123}], ['getReady',{}], ['missing',{}],
  ] as const) {
    try {
      await (request as Function)(id, value)
      throw new Error('invalid request reached the transport')
    } catch (err) { if (!(err instanceof TypeError)) throw err }
  }
  console.log(JSON.stringify({
    status: response.status, signalPassed: recorded[0]![1].signal === ctrl.signal,
    requests: recorded.map(([url,r]) => [
      url, r.method, r.credentials, r.body, new Headers(r.headers).get('Content-Type'),
      new Headers(r.headers).get('X-Trace'),
    ]),
  }))
}
verify().catch(err => { console.error(err); throw err })
`, { flag: 'wx' })
      execFileSync(process.execPath, [
        compiler, '--target', 'ES2022', '--module', 'commonjs', '--strict', '--skipLibCheck',
        '--noUncheckedIndexedAccess', '--exactOptionalPropertyTypes', '--lib', 'es2022,dom', '--typeRoots', join(dir, 'no-external-types'), path,
      ], { cwd: dir })
      const result = JSON.parse(execFileSync(process.execPath, [join(dir, 'sdk.js')], { cwd: dir, encoding: 'utf8' }))
      expect(result).toEqual({ status: 204, signalPassed: true, requests: [
        ['http://127.0.0.1:3000/v1/books/a%20b%2Fc?format=pdf&author=A%26B&author=C', 'GET', 'omit', null, null, null],
        ['http://127.0.0.1:3000/v1/books/42', 'PATCH', 'omit', '{"title":"New"}', 'application/json', 'trace'],
        ['http://127.0.0.1:3000/v1/notes', 'POST', 'omit', 'hello', 'text/plain', null],
        ['http://127.0.0.1:3000/v1/ready?cols=a%2Cb', 'GET', 'omit', null, null, null],
      ] })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)

  it('rejects unsupported parameter encodings and relative path segments before client use', async () => {
    const doc = await sample()
    const ready = doc.operations.find(o => o.operationId === 'getReady')!
    doc.schemas = { Filter: { type: 'object', properties: { name: { type: 'string' } } } }
    ready.parameters = [{
      in: 'query', name: 'filter', required: false, schema: { $ref: '#/components/schemas/Filter' },
    }]
    expect(() => generateTypeScriptSdk(doc)).toThrow(/complex parameter/)
    ready.parameters[0].schema = { type: 'string' }
    ready.parameters[0].extra = { allowReserved: true }
    expect(() => generateTypeScriptSdk(doc)).toThrow(/custom serialization/)
    ready.parameters = []
    ready.openapiPath = '/%2e./status'
    expect(() => generateTypeScriptSdk(doc)).toThrow(/relative path segment/)
  })

  it('bounds shared reference expansion and stops recursive schemas', () => {
    const ref = (i: number) => ({ $ref: '#/components/schemas/T' + i })
    const schemas = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [
      'T' + i, { type: 'object', properties: { a: ref(i+1), b: ref(i+1), c: ref(i+1) } },
    ]))
    expect(() => sdkType(ref(0), schemas)).toThrow(/4096/)
    expect(sdkType(ref(0), { T0: ref(0) })).toBe('unknown')
  })

  it('rejects duplicate operation IDs and unsupported request representations', async () => {
    const doc = await sample()
    const op = doc.operations[0]
    expect(() => generateTypeScriptSdk({ ...doc, operations: [op, op] })).toThrow(/unique operationId/)
    const send = doc.operations.find(o => o.operationId === 'sendNote')!
    send.requestBody!.content = { 'multipart/form-data': { schema: {} } }
    expect(() => generateTypeScriptSdk(doc)).toThrow(/unsupported request media type/)
  })
})
