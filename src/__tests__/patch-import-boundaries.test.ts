import { mkdtempSync, rmSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildContract, buildOpenApiSpec, generateApiDocs, importOpenApi, importOpenApiFile } from '../index'
import type { Schema } from '../index'

function spec(paths: Schema = {}, rest: Schema = {}) {
  return { openapi: '3.1.0', info: { title: 'Catalog', version: '1' }, paths, ...rest }
}
const get = { responses: { 200: { description: 'OK' } } }

test.each([
  ['malformed YAML', 'paths: [', 'invalid JSON/YAML'],
  ['duplicate YAML keys', 'openapi: 3.1.0\nopenapi: 3.0.3', 'invalid JSON/YAML'],
  ['missing response description', spec({ '/items': { get: { responses: { 200: {} } } } }), 'expected response description'],
  ['only vendor response extensions', spec({ '/items': { get: { responses: { 'x-internal': true } } } }), 'missing responses'],
  ['3.0 webhooks', spec({}, { openapi: '3.0.3', webhooks: {} }), 'webhooks require OpenAPI 3.1'],
  ['invalid path key', spec({ items: { get } }), 'path must start with /'],
  ['non-string title', spec({}, { info: { title: null, version: '1' } }), 'expected title and version strings'],
  ['bad server list', spec({}, { servers: { url: 'https://service.invalid' } }), 'expected a server array'],
  ['empty server URL', spec({}, { servers: [{ url: '  ' }] }), 'expected a server URL'],
  ['server variable without default', spec({}, {
    servers: [{ url: 'https://{host}', variables: { host: { enum: ['test.invalid'] } } }],
  }), 'missing server variable default'],
  ['invalid auth scope', spec({ '/items': { get: { ...get, security: [{ key: 'scope' }] } } }), 'array of security requirements'],
  ['unsupported parameter kind', spec({ '/items': { get: {
    ...get, parameters: [{ name: 'key', in: 'session', schema: {} }],
  } } }), 'invalid parameter'],
  ['malformed parameter list', spec({ '/items': { get: { ...get, parameters: {} } } }), 'expected a parameter array'],
  ['duplicate parameters', spec({ '/items': { get: { ...get, parameters: [
    { name: 'key', in: 'query', schema: {} }, { name: 'key', in: 'query', schema: {} },
  ] } } }), 'duplicate parameter'],
  ['ambiguous parameter encoding', spec({ '/items': { get: {
    ...get, parameters: [{ name: 'key', in: 'query', schema: {}, content: { 'text/plain': {} } }],
  } } }), 'both content and schema'],
  ['missing parameter schema', spec({ '/items': { get: { ...get, parameters: [{ name: 'key', in: 'query' }] } } }), 'missing parameter schema'],
  ['mixed example styles', spec({ '/items': { get: { responses: { 200: {
    description: 'OK', content: { 'application/json': { example: 0, examples: { sample: { value: 0 } } } },
  } } } } }), 'use example or examples, not both'],
])('rejects %s before rendering', (_label, input, reason) => {
  expect(() => importOpenApi(input)).toThrow(reason)
})

test.each([
  ['https://offline.invalid/spec.yaml#/x', 'expected a bundled local reference'],
  ['#/components/responses/missing', 'unresolved reference'],
  ['#/components/responses/%', 'unresolved reference'],
  ['#/components/responses/~2', 'unresolved reference'],
  ['#/components/responses/loop', 'cyclic container reference'],
])('rejects unsafe or nonconcrete references %s', ($ref, message) => {
  const components = { responses: { loop: { $ref: '#/components/responses/loop' } } }
  expect(() => importOpenApi(spec({ '/items': { get: { responses: { 200: { $ref } } } } }, { components }))).toThrow(message)
})

test('dereferences response and named-example containers; preserves extensions and merges path inheritance', async () => {
  const components = {
    responses: { Success: { description: 'original', content: { 'application/json': {
      schema: true, examples: { item: { $ref: '#/components/examples/name~1with~0' } },
    } } } },
    examples: { 'name/with~': { value: 'one' } },
  }
  const root = spec({
    '/': {
      summary: 'root summary', servers: [{ url: 'https://{host}/', variables: { host: { default: 'staging.invalid' } } }],
      unusual: 7,
      get: { responses: { 611: { $ref: '#/components/responses/Success', description: 'overridden' }, 'x-source': 'fixture' } },
    },
    '/idle/{id}': { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }] },
    'x-order': ['/idle/{id}', '/'],
  }, { components })
  const { apiDoc, warnings } = importOpenApi(root)
  expect(warnings).toEqual(expect.arrayContaining([
    expect.stringContaining('unrecognized path field preserved'), expect.stringContaining('unsupported response status'),
  ]))
  expect(apiDoc.operations).toHaveLength(1)
  const op = apiDoc.operations[0]
  expect(op).toMatchObject({ operationId: 'get_root', responseExtensions: { 'x-source': 'fixture' } })
  expect(op.responses[0]).toMatchObject({ status: '611', description: 'overridden', content: {
    'application/json': { schema: {}, examples: { item: { value: 'one' } } },
  } })
  expect(buildOpenApiSpec(apiDoc).paths).toMatchObject({ 'x-order': ['/idle/{id}', '/'],
    '/idle/{id}': { parameters: [{ name: 'id', in: 'path', required: true }] } })
  const { postmanCollection } = await generateApiDocs(apiDoc, { formats: { postman: true } })
  expect(postmanCollection?.variable).toContainEqual(expect.objectContaining({ value: 'https://staging.invalid' }))
  expect(root.paths['/']).toBeDefined()
})

test('filtered imported contracts update stats, remove orphaned path metadata and do not mutate input', async () => {
  const original = importOpenApi(spec({
    '/books': { summary: 'books heading', get: { ...get, tags: ['catalog'] } },
    '/users': { summary: 'users heading', get: { ...get, tags: ['admin'] } },
  })).apiDoc
  const built = await buildContract(original, {
    includePaths: ['GET /books'], excludeTags: ['admin'], baseUrl: 'https://preview.invalid/v2/',
    title: 'Preview', version: 'fixture', description: 'preview docs',
  })
  expect(built.apiDoc.pathMetadata).toEqual({ '/books': { summary: 'books heading' } })
  expect(built.apiDoc.stats).toMatchObject({ total: 1, tags: ['catalog'] })
  expect(built.apiDoc.info).toEqual({ title: 'Preview', version: 'fixture', description: 'preview docs' })
  expect(built.apiDoc.servers).toEqual([{ url: 'https://preview.invalid/v2' }])
  expect(original.operations).toHaveLength(2)
  await expect(buildContract(original, { excludePaths: ['GET /books', 'GET /users'] }))
    .resolves.toMatchObject({ warnings: ['All operations were filtered out.'], apiDoc: { operations: [] } })
  await expect(buildContract(original, { openapiVersion: '3.0.3' })).rejects.toThrow('cannot convert its OpenAPI dialect')
  await expect(buildContract(original, { servers: [] })).rejects.toThrow('set servers on the input document')
})

test('local bundler rejects outbound, outside-root, dangling, too deep, and non-file dependencies', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'contract-boundaries-'))
  try {
    const root = join(dir, 'trusted')
    mkdirSync(root)
    const file = join(root, 'api.json')
    const writeRef = ($ref: string) => writeFileSync(file, JSON.stringify(spec({
      '/books': { get: { responses: { 200: { $ref } } } },
    })))
    const options = { allowedRoots: [root] }
    writeFileSync(join(root, 'parts.json'), JSON.stringify({}))
    writeFileSync(join(dir, 'outside.json'), JSON.stringify({ response: { description: 'never load' } }))
    writeRef('./parts.json#/unused')
    await expect(importOpenApiFile(file)).rejects.toThrow('explicit allowedRoots')
    await expect(importOpenApiFile(file, options)).rejects.toThrow('unresolved local reference')
    writeRef('https://unreachable.invalid/parts.yaml#/unused')
    await expect(importOpenApiFile(file, options)).rejects.toThrow('no remote requests')
    writeRef('../outside.json#/response')
    await expect(importOpenApiFile(file, options)).rejects.toThrow('outside allowedRoots')
    if (process.platform !== 'win32') {
      symlinkSync(join(dir, 'outside.json'), join(root, 'alias.json'))
      writeRef('./alias.json#/response')
      await expect(importOpenApiFile(file, options)).rejects.toThrow('outside allowedRoots')
    }
    await expect(importOpenApiFile(root, options)).rejects.toThrow('expected at most 32 local files')
    writeFileSync(join(root, 'parts.json'), JSON.stringify({ response: { $ref: 'parts.json#/response' } }))
    writeRef('./parts.json#/response')
    await expect(importOpenApiFile(file, options)).rejects.toThrow('reference tree exceeds import limits')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('local bundler reuses recursive schema targets and leaves literal references in samples untouched', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'contract-recursive-'))
  try {
    const schemaRef = { $ref: 'schema.json#/Node' }
    const file = join(dir, 'api.json')
    writeFileSync(join(dir, 'schema.json'), JSON.stringify({
      Node: { type: 'object', properties: { child: { $ref: '#/Node' } } },
    }))
    writeFileSync(file, JSON.stringify(spec({ '/books': { post: {
      requestBody: { content: { 'application/json': { schema: schemaRef } } },
      responses: { 200: { description: 'OK', content: {
        'application/json': { schema: schemaRef, example: { $ref: 'https://unreachable.invalid/data' } },
      } } },
    } } }, { components: { schemas: { Node: { type: 'string' } } } })))
    const { apiDoc } = await importOpenApiFile(file, { allowedRoots: [dir] })
    const lifted = { $ref: '#/components/schemas/Node_2' }
    expect(apiDoc.schemas).toEqual({
      Node: { type: 'string' },
      Node_2: { type: 'object', properties: { child: lifted } },
    })
    expect(apiDoc.operations[0].requestBody?.content['application/json'].schema).toEqual(lifted)
    expect(apiDoc.operations[0].responses[0].content?.['application/json']).toEqual({
      schema: lifted, example: { $ref: 'https://unreachable.invalid/data' },
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Postman request samples follow schema-local references without treating a declaration as a payload', async () => {
  const input = spec({ '/new': { post: { ...get, requestBody: { content: {
    'application/json': { schema: { $ref: '#/components/schemas/BookPayload' } },
  } } } } }, { components: { schemas: {
    BookPayload: { type: 'object', properties: {
      title: { type: 'string', examples: ['Draft', 'Published'] },
      owner: { $ref: '#/components/schemas/Name' },
      backLink: { $ref: '#/components/schemas/Missing' },
    } },
    Name: { type: 'string', const: 'Owner' },
  } } })
  const { postman, warnings } = await generateApiDocs(input, { formats: { postman: true } })
  expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining('unresolved schema reference #/components/schemas/Missing')]))
  const request = JSON.parse(postman!).item[0].item[0].request
  expect(JSON.parse(request.body.raw)).toEqual({ title: 'Draft', owner: 'Owner', backLink: null })
})
