import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parse, stringify } from 'yaml'
import { snapshotOpenApi } from '../quality'
import { buildContract, generateApiDocs } from '../generate'
import { importOpenApi } from '../import-openapi'
import { importOpenApiFile } from '../import-openapi-file'
import { buildOpenApiSpec, generateOpenApi } from '../openapi'
import { buildPostmanCollection } from '../postman'
import { generateMarkdown } from '../markdown'

const responses = { '204': { description: 'Stored' } }
const signal = { post: { responses } }
const itemRef = { $ref: '#/components/schemas/Item' }
const content = {
  'application/json': {
    schema: itemRef,
    examples: { small: { value: { name: 'Pocket' } }, large: { value: { name: 'Atlas' } } },
  },
  'text/plain': { schema: { type: 'string' }, example: 'Summary' },
}
const servers = [{ url: 'https://{env}.example/v1/', variables: { env: { default: 'docs' } } }]
const schemes = { client: { type: 'apiKey', in: 'header', name: 'X-Client' } }
const security = [{ client: [] }]
const components = {
  securitySchemes: schemes,
  schemas: { Item: { type: 'object', properties: { name: { type: 'string' }, parent: itemRef } } },
}
const callbacks = { ready: { '{$request.body#/url}': signal } }
const webhooks = { changed: signal }
const base = { openapi: '3.1.0', info: { title: 'Test', version: '2' } }

function source() {
  return {
    ...base, servers, security, webhooks, 'x-internal': 'kept',
    components: {
      ...components,
      parameters: { id: { name: 'id', in: 'path', required: true, schema: { type: 'string' }, example: 'a1' } },
      examples: { conflict: { value: { reason: 'Exists' } } },
      responses: {
        Failed: { description: 'Conflict', content: {
          'application/json': { schema: { type: 'object' }, examples: {
            busy: { $ref: '#/components/examples/conflict' },
          } },
        } },
      },
    },
    paths: {
      '/items/{id}': {
        parameters: [
          { $ref: '#/components/parameters/id' },
          { name: 'keep', in: 'query', schema: { type: 'boolean' }, example: false },
        ],
        get: { operationId: 'readItem', security: [], responses },
        put: {
          operationId: 'updateItem', summary: 'Edit', callbacks, servers: [{ url: 'https://write.example' }],
          parameters: [
            { name: 'keep', in: 'query', schema: { type: 'boolean' }, example: true },
            { name: 'Accept-Language', in: 'header', schema: { type: 'string' }, example: 'en' },
          ],
          requestBody: { required: true, content },
          responses: { ...responses, '409': { $ref: '#/components/responses/Failed' }, default: { description: 'Other' } },
        },
      },
    },
  }
}

describe('contract adapters and projections', () => {
  it('makes the default generated object as snapshot-ready as both serializations', async () => {
    const docs = await generateApiDocs([{ method: 'GET', path: '/a', requiresAuth: true }])
    expect(snapshotOpenApi(docs.openapiSpec)).toBe(snapshotOpenApi(JSON.parse(docs.openapi!.json)))
    expect(snapshotOpenApi(docs.openapiSpec)).toBe(snapshotOpenApi(parse(docs.openapi!.yaml)))
    const { apiDoc } = await buildContract([{ method: 'GET', path: '/a' }], { servers: [] })
    expect(apiDoc.baseUrl).toBe('/')
    const mirrored = await buildContract([{ method: 'GET', path: '/a' }], { servers, baseUrl: 'https://docs.example/v1' })
    expect(mirrored.apiDoc.servers).toEqual(servers)
    await expect(buildContract([{ method: 'GET', path: '/a' }], { servers, baseUrl: '/' })).rejects.toThrow(/either/)
  })

  it.each([['parsed', source()], ['JSON', JSON.stringify(source())], ['YAML', stringify(source())]])(
    'normalizes %s without mutating the caller or flattening recursive schemas',
    (_, input) => {
      const before = structuredClone(input)
      const { apiDoc, warnings } = importOpenApi(input)
      expect(input).toEqual(before)
      expect(warnings).toEqual([])
      expect(apiDoc.baseUrl).toBe('https://docs.example/v1')
      expect(apiDoc.stats).toMatchObject({ total: 2, protected: 1, public: 1 })
      const [get, put] = apiDoc.operations
      expect(get.security).toEqual([])
      expect(put.security).toEqual(security)
      expect(put.parameters).toHaveLength(3)
      expect(put.parameters[1].example).toBe(true)
      expect(get.parameters[1].example).toBe(false)
      expect(put.requestBody?.content).toEqual(content)
      expect(put.responses.find(r => r.status === '409')?.content?.['application/json'].examples?.busy.value).toEqual({ reason: 'Exists' })
      const { spec, json, yaml } = generateOpenApi(apiDoc)
      expect(JSON.parse(json)).toEqual(parse(yaml))
      expect(spec).toMatchObject({ ...base, 'x-internal': 'kept', security, webhooks, components,
        paths: { '/items/{id}': { put: { callbacks, security }, get: { security: [] } } } })
      expect(importOpenApi(json).apiDoc.operations).toEqual(apiDoc.operations)
    })

  it('provides consistent MIME types and examples to Postman and Markdown', () => {
    const { apiDoc } = importOpenApi(source())
    const collection = buildPostmanCollection(apiDoc, 'tag') as any
    const [get, small, large, text] = collection.item[0].item
    expect(get.request.auth).toBeUndefined()
    expect(small.request.auth.type).toBe('apikey')
    expect(small.request.url.host).toEqual(['{{server_1}}'])
    expect(small.request.url.raw).toBe('{{server_1}}/items/:id')
    expect(small.request.url.variable[0].value).toBe('a1')
    expect(small.request.url.query[0].value).toBe('true')
    expect(JSON.parse(small.request.body.raw)).toEqual({ name: 'Pocket' })
    expect(JSON.parse(large.request.body.raw)).toEqual({ name: 'Atlas' })
    expect(text.request.body.raw).toBe('Summary')
    expect(small.response.map((entry: any) => entry.code)).toEqual([204, 409])
    expect(JSON.parse(small.response[1].body)).toEqual({ reason: 'Exists' })
    expect(small.description).toContain('default: Other')
    const md = generateMarkdown(apiDoc, 'tag')
    for (const label of ['small', 'Pocket', 'large', 'Atlas', 'text/plain', 'Exists', 'ready', 'changed', 'Item']) {
      expect(md).toContain(label)
    }
  })

  it('accepts route metadata and explicit 3.1 without changing the 3.0.3 default', async () => {
    const routes = [
      { method: 'POST', path: '/items', meta: { requestBody: { content }, callbacks,
        headerParams: { language: { type: 'string', example: 'en' } },
        cookieParams: { locale: { type: 'string' } },
        responses: { '201': { description: 'Created', content, headers: { ETag: { schema: { type: 'string' } } } } } } },
      { method: 'GET', path: '/public', meta: { security: [] } },
      { method: 'GET', path: '/optional', meta: { security: [{}, ...security] } },
    ]
    const { apiDoc, warnings } = await buildContract(routes, {
      openapiVersion: '3.1.0', components, security, servers, webhooks,
    })
    expect(warnings).toEqual([])
    expect(apiDoc.stats).toMatchObject({ total: 3, public: 2, protected: 1 })
    expect(apiDoc.operations.find(op => op.method === 'POST')?.parameters.map(p => p.in)).toEqual(['header', 'cookie'])
    expect(buildOpenApiSpec(apiDoc)).toMatchObject({ openapi: '3.1.0', webhooks, security, components,
      paths: { '/items': { post: { security, callbacks, requestBody: { content }, responses: {
        '201': { content, headers: { ETag: { schema: { type: 'string' } } } },
      } } }, '/optional': { get: { security: [{}, ...security] } } } })
    expect((await generateApiDocs(routes, { formats: { openapi: true }, components })).openapiSpec?.openapi).toBe('3.0.3')
    await expect(buildContract(routes, { webhooks })).rejects.toThrow(/3.1.0/)
  })

  it('applies filters and format allowlists to both the object and IR adapters', async () => {
    for (const input of [source(), importOpenApi(source()).apiDoc]) {
      const out = await generateApiDocs(input, { includePaths: ['GET /items/{id}'], formats: { openapi: true } })
      expect(out.stats.total).toBe(1)
      expect(out.html).toBeUndefined()
      expect(out.openapi?.json).not.toContain('updateItem')
      expect(out.openapi?.json).toContain('readItem')
      await expect(buildContract(input, { openapiVersion: '3.0.3' })).rejects.toThrow(/cannot convert/)
    }
  })

  it('keeps $schema and lifts loose local $defs for 3.1, ignoring example data', async () => {
    const schema = {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $defs: { Child: { type: 'string' } }, properties: { value: { $ref: '#/$defs/Child' } },
      examples: [{ $ref: 'sample-data' }],
    }
    const { apiDoc, warnings } = await buildContract([{ method: 'POST', path: '/a', meta: { requestBody: schema } }],
      { openapiVersion: '3.1.0' })
    expect(warnings).toEqual([])
    expect(apiDoc.operations[0].requestBody?.content['application/json'].schema).toMatchObject({
      $schema: schema.$schema, properties: { value: { $ref: '#/components/schemas/Child' } }, examples: schema.examples,
    })
    expect(schema.properties.value.$ref).toBe('#/$defs/Child')
  })

  it('surfaces unknown data, missing path parameters and unresolved schema dependencies', () => {
    const { warnings, apiDoc } = importOpenApi({
      ...base, futureFlag: true, security, paths: { '/a/{id}': { get: { future: true, responses } } },
      components: { schemas: { A: { $ref: '#/components/schemas/B' }, C: { $ref: 'local.yaml#/Item' } } },
    })
    const notes = warnings.join('\n')
    for (const expected of ['futureFlag', 'future', 'missing path parameter', 'undefined security scheme',
      'unresolved schema', 'external schema']) expect(notes).toContain(expected)
    expect(buildOpenApiSpec(apiDoc).futureFlag).toBe(true)
  })

  it.each([
    [{ openapi: '2.0' }, 'openapi'],
    [{ ...base, info: {}, paths: {} }, '#/info'],
    [{ ...base, paths: { '/a': { get: { responses: {} } } } }, 'responses'],
    [{ ...base, paths: { '/a': { get: { responses: { '200': { $ref: '#/missing' } } } } } }, 'unresolved'],
    [{ ...base, paths: { '/a': { get: { responses, security: {} } } } }, 'security'],
  ])('rejects unusable inputs with context (%#)', (value, message) => {
    expect(() => importOpenApi(value)).toThrow(String(message))
  })

  it('requires opt-in for local JSON/YAML references and bundles recursive schemas and default responses', async () => {
    const root = await mkdtemp(join(tmpdir(), 'contract-import-'))
    try {
      const main = join(root, 'api.json')
      await writeFile(main, JSON.stringify({ ...base, paths: { '/a': {
        get: { responses: { default: { $ref: './shared.yaml#/Failure' } } },
      } } }))
      await writeFile(join(root, 'shared.yaml'), stringify({
        Failure: { description: 'Error', content: { 'application/json': {
          schema: { $ref: '#/Node' }, example: { $ref: 'data.json' },
        } } },
        Node: { type: 'object', properties: { value: { $ref: '#/Node' } } },
      }))
      await expect(importOpenApiFile(main)).rejects.toThrow(/allowedRoots/)
      const out = await importOpenApiFile(main, { allowedRoots: [root] })
      expect(out.warnings).toEqual([])
      expect(out.apiDoc.schemas?.Node).toMatchObject({ properties: { value: { $ref: '#/components/schemas/Node' } } })
      expect(out.apiDoc.operations[0].responses[0].content?.['application/json']).toMatchObject({
        schema: { $ref: '#/components/schemas/Node' }, example: { $ref: 'data.json' },
      })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
