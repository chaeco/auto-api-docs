import { checkOpenApi, diffOpenApi, lintOpenApi, snapshotOpenApi } from '../index'
import type { Schema } from '../index'

const make = (paths: Schema = {}, more: Schema = {}) => ({
  openapi: '3.1.0', info: { title: 'Catalog', version: '1.0' }, paths, ...more,
})
const post = (schema: unknown) => ({ '/books': { post: {
  requestBody: { content: { 'application/json': { schema } } },
  responses: { 200: { description: 'OK' } },
} } })
const get = (schema: unknown) => ({ '/books': { get: {
  responses: { 200: { description: 'OK', content: { 'application/json': { schema } } } },
} } })

test('changed response contracts report status removals, nested constraints and changed opaque composition at escaped pointers', () => {
  const before = make({ '/x~y': { get: { responses: {
    200: { description: 'OK', content: { 'application/json': { schema: {
      type: 'object', required: ['id'], properties: {
        id: { type: 'string', pattern: '^a' },
        'status/a~': { type: 'integer', enum: [0, 1] },
      },
    } } } },
    304: { description: 'Not modified' },
    'x-Internal': {},
  } } } })
  const after = structuredClone(before)
  after.paths['/x~y'].get.responses[200].content['application/json'].schema.properties.id.pattern = '^b'
  after.paths['/x~y'].get.responses[200].content['application/json'].schema.properties['status/a~'].enum.push(2)
  Reflect.deleteProperty(after.paths['/x~y'].get.responses, '304')
  Reflect.deleteProperty(after.paths['/x~y'].get.responses, 'x-Internal')
  expect(diffOpenApi(before, after).diagnostics).toEqual([
    expect.objectContaining({ severity: 'warning', code: 'baseline.lint.partial-schema' }),
    expect.objectContaining({ severity: 'warning', code: 'lint.partial-schema' }),
    expect.objectContaining({ severity: 'warning', code: 'review.schema', pointer: '/paths/~1x~0y/get/responses/200/content/application~1json/schema/properties/id/pattern' }),
    expect.objectContaining({ severity: 'error', code: 'breaking.schema-enum', pointer: '/paths/~1x~0y/get/responses/200/content/application~1json/schema/properties/status~1a~0/enum' }),
    expect.objectContaining({ severity: 'error', code: 'breaking.response-removed', pointer: '/paths/~1x~0y/get/responses/304' }),
  ])
})

test('boolean schema compatibility depends on direction and request example can fail without exposing its value', () => {
  expect(diffOpenApi(make(post(true)), make(post(false))).diagnostics).toContainEqual(expect.objectContaining({ code: 'breaking.schema' }))
  expect(diffOpenApi(make(post(false)), make(post(true))).ok).toBe(true)
  expect(diffOpenApi(make(get(false)), make(get(true))).ok).toBe(false)
  expect(diffOpenApi(make(get(true)), make(get(false))).ok).toBe(true)
  expect(diffOpenApi(make(get(false)), make(get(false))).ok).toBe(true)

  const marker = 'private sample should not be printed'
  const report = lintOpenApi(make({}, { components: { schemas: {
    Example: { type: 'object', properties: { title: false }, examples: [{ title: marker }] },
  } } }))
  expect(report.diagnostics).toContainEqual(expect.objectContaining({
    pointer: '/components/schemas/Example/examples/0', code: 'lint.example-mismatch',
  }))
  expect(JSON.stringify(report)).not.toContain(marker)
})

test('skips directional required properties without suppressing nested field removals and new constraints', () => {
  const original = { type: 'object', required: ['shared'], properties: {
    shared: { type: 'number' }, server: { readOnly: true, type: 'string' }, old: { type: 'string' },
  }, additionalProperties: false }
  const candidate = { type: 'object', required: ['shared', 'server'], properties: {
    shared: { type: 'integer' }, server: { readOnly: true, type: 'string' },
  }, additionalProperties: false }
  const report = diffOpenApi(make(post(original)), make(post(candidate)))
  expect(report.diagnostics.map(item => item.code)).toEqual(['breaking.property-removed', 'breaking.schema-type'])
})

test('preserves diagnostics for malformed components, incomplete responses and contradictory examples', () => {
  const report = lintOpenApi(make({ '/books': { get: {
    security: { bogus: [] },
    parameters: [null, { name: '', in: 'session' }, { name: 'q', in: 'query', schema: { type: 'str' } }],
    responses: { 601: null, 200: { headers: {
      Used: { content: { 'text/plain': { schema: { type: 'string' }, example: 'x', examples: { y: { value: 'y' } } } } },
    } } },
  } } }, { components: { parameters: [true], responses: { Bad: false }, securitySchemes: {
    Invalid: true, Valid: { type: 'mutualTLS' },
  } } }))
  expect(report.diagnostics.map(d => d.code)).toEqual(expect.arrayContaining([
    'lint.component-map', 'lint.object', 'lint.security', 'lint.parameter', 'lint.parameter-schema',
    'lint.schema-type', 'lint.status', 'lint.response-description', 'lint.examples',
  ]))
  expect(lintOpenApi(make({}, { components: [] })).diagnostics).toContainEqual(expect.objectContaining({ code: 'lint.components' }))
  expect(lintOpenApi(make({}, { security: [{ ApiKey: 'not an array' }], components: {
    securitySchemes: { ApiKey: { type: 'apiKey', in: 'header', name: 'X-Key' } },
  } })).diagnostics).toContainEqual(expect.objectContaining({ code: 'lint.security-scopes' }))
})

test.each(['#/x-list/01', '#/x-list/%', '#/x-list/~2', '#/x-list/-1', '#/components/schemas/toString'])(
  'rejects malformed or inherited JSON Pointer target %s without resolving references outside the document',
  $ref => {
    const input = make(get({ $ref }), { 'x-list': [{ type: 'string' }], components: { schemas: {} } })
    expect(checkOpenApi(input).diagnostics).toContainEqual(expect.objectContaining({
      code: 'lint.unresolved-ref', pointer: '/paths/~1books/get/responses/200/content/application~1json/schema/$ref',
    }))
    expect(lintOpenApi(make(get({ $ref: '#/x-list/0' }), { 'x-list': [{ type: 'string' }] })).ok).toBe(true)
  },
)

test('snapshots reject non-JSON examples and preserve null-prototype records as ordinary JSON', () => {
  const schema = Object.assign(Object.create(null) as Schema, { type: 'object', properties: {} })
  const input = make(get(schema))
  expect(JSON.parse(snapshotOpenApi(input))).toEqual(input)
  for (const sample of [new Date(0), { invalid: NaN }, [undefined]]) {
    const invalid = make({}, { 'x-sample': sample })
    expect(() => snapshotOpenApi(invalid)).toThrow('finite, acyclic JSON')
    expect(lintOpenApi(invalid).diagnostics).toContainEqual(expect.objectContaining({ code: 'lint.invalid-json' }))
  }
})

test('external anchors remain warnings while changed header authentication transport blocks compatibility', () => {
  const auth = (inValue: string, name: string) => make({}, {
    components: { securitySchemes: { access: { type: 'apiKey', in: inValue, name } }, schemas: {
      Pending: { $ref: '#an-anchor' },
    } },
  })
  const baseline = auth('header', 'X-Key')
  expect(diffOpenApi(baseline, auth('header', 'x-key')).ok).toBe(true)
  expect(diffOpenApi(baseline, auth('query', 'key')).diagnostics).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: 'lint.unsupported-ref', severity: 'warning' }),
    expect.objectContaining({ code: 'breaking.security-transport', severity: 'error' }),
  ]))
  expect(checkOpenApi(auth('header', 'x-key'), { failOnWarnings: true }).ok).toBe(false)
})

test('a null schema example never passes a 3.0 primitive unless explicitly nullable', () => {
  const example = (schema: Schema) => make({}, {
    openapi: '3.0.3', components: { schemas: { MaybeCount: { ...schema, example: null } } },
  })
  expect(lintOpenApi(example({ type: 'integer', nullable: true })).ok).toBe(true)
  expect(lintOpenApi(example({ type: 'integer' })).diagnostics).toContainEqual(expect.objectContaining({
    code: 'lint.example-mismatch', pointer: '/components/schemas/MaybeCount/example',
  }))
  const advanced = lintOpenApi(make({}, { components: { schemas: {
    Invalid: { type: 'object', required: ['name', 'name'], oneOf: [], properties: [] },
  } } }))
  expect(advanced.diagnostics.map(d => d.code)).toEqual(expect.arrayContaining([
    'lint.schema-required', 'lint.schema-map', 'lint.schema-list', 'lint.partial-schema',
  ]))
})
