import { lintOpenApi, diffOpenApi, snapshotOpenApi, checkOpenApi } from '../quality'
import type { ContractReport } from '../quality'

const codes = (report: ContractReport) => report.diagnostics.map(d => d.code)
const schema = (type: string) => ({ type })

function spec() {
  return {
    openapi: '3.0.3',
    info: { title: 'Library', version: '1' },
    paths: {
      '/books/{id}': {
        parameters: [{ name: 'id', in: 'path', required: true, schema: schema('integer') }],
        post: {
          operationId: 'editBook',
          parameters: [{ name: 'lang', in: 'query', required: false, schema: schema('string') }],
          requestBody: {
            required: false,
            content: { 'application/json': {
              schema: { $ref: '#/components/schemas/Book' },
              examples: { first: { $ref: '#/components/examples/Book' } },
            } },
          },
          responses: { '200': { description: 'Updated', content: {
            'application/json': { schema: { $ref: '#/components/schemas/Book' } },
          } } },
        },
      },
    },
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
      schemas: { Book: { type: 'object', required: ['title'], properties: {
        title: { type: 'string', minLength: 1 },
        related: { type: 'array', items: { $ref: '#/components/schemas/Book' } },
      } } },
      examples: { Book: { value: { title: 'Maps' } } },
    },
  }
}

const op = (doc: ReturnType<typeof spec>) => doc.paths['/books/{id}'].post
const body = (doc: ReturnType<typeof spec>) => op(doc).requestBody.content['application/json']

describe('offline quality gate', () => {
  it('accepts recursive components and inherited path parameters without mutating either input', () => {
    const s = spec()
    const raw = JSON.stringify(s)
    expect(lintOpenApi(s)).toEqual({ ok: true, errors: 0, warnings: 0, coverage: 'offline-subset', diagnostics: [] })
    expect(diffOpenApi(s, spec()).ok).toBe(true)
    expect(JSON.stringify(s)).toBe(raw)
  })

  it('supports 3.1 webhooks, nullable unions and boolean schemas', () => {
    expect(lintOpenApi({
      openapi: '3.1.0', info: spec().info, webhooks: { created: { post: { responses: { default: { description: 'ok' } } } } },
      components: { schemas: { Yes: true, Title: { type: ['string', 'null'], examples: [null, 'a'] } } },
    }).ok).toBe(true)
  })

  it('reports malformed roots, syntax and invalid baseline separately', () => {
    expect(codes(lintOpenApi(null))).toContain('lint.document')
    expect(codes(diffOpenApi({}, spec()))).toContain('baseline.lint.version')
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(codes(lintOpenApi(circular))).toEqual(['lint.invalid-json'])
    expect(() => snapshotOpenApi({ bad: NaN })).toThrow('JSON')
    expect(codes(lintOpenApi({openapi: '3.2.0', paths: [], components: []}))).toEqual(
      expect.arrayContaining(['lint.version', 'lint.paths', 'lint.components', 'lint.info']))
  })

  it('sorts snapshot keys recursively; arrays and trailing LF are significant', () => {
    expect(snapshotOpenApi({ a: { b: 1, c: 2 }, z: [2, 1] })).toBe(snapshotOpenApi({ z: [2, 1], a: { c: 2, b: 1 } }))
    expect(snapshotOpenApi({ a: [1,2] })).not.toBe(snapshotOpenApi({ a: [2,1] }))
    const snapshot = snapshotOpenApi(spec())
    expect(snapshot.endsWith('\n')).toBe(true)
    expect(checkOpenApi(spec(), { snapshot }).ok).toBe(true)
    expect(codes(checkOpenApi(spec(), { snapshot: snapshot.trim() }))).toEqual(['snapshot.stale'])
  })

  it('distinguishes escaped local references, external refs and ordinary payload data', () => {
    const s = spec()
    Object.assign(s.components.schemas, { 'Book/Info~title': schema('object') })
    body(s).schema.$ref = '#/components/schemas/Book~1Info~0title'
    Object.assign(s.components.examples.Book.value, { $ref: '#/not/a/reference' })
    expect(lintOpenApi(s).ok).toBe(true)
    body(s).schema.$ref = 'https://example.invalid/Book'
    const result = lintOpenApi(s)
    expect(result.ok).toBe(true)
    expect(result.warnings).toBe(1)
    expect(checkOpenApi(s, { failOnWarnings: true }).ok).toBe(false)
    body(s).schema.$ref = '#/components/schemas/Nope'
    expect(lintOpenApi(s).diagnostics[0]).toMatchObject({
      code: 'lint.unresolved-ref',
      pointer: '/paths/~1books~1{id}/post/requestBody/content/application~1json/schema/$ref',
    })
    Object.assign(s.components.schemas, { A: { $ref: '#/components/schemas/A' } })
    expect(codes(lintOpenApi(s))).toContain('lint.ref-cycle')
  })

  it('reports malformed path, duplicate parameters and undeclared security', () => {
    const s = spec()
    s.paths['/books/{id}'].parameters[0].name = 'item'
    s.paths['/books/{id}'].parameters[0].required = false
    op(s).parameters.push(op(s).parameters[0])
    Object.assign(op(s), { security: [{ unknown: [] }] })
    Object.assign(s.paths, { '/books/{item}': { post: { ...op(s), responses: {} } } })
    expect(codes(lintOpenApi(s))).toEqual(expect.arrayContaining([
      'lint.missing-path-param', 'lint.unused-path-param', 'lint.path-required', 'lint.duplicate-path',
      'lint.duplicate-parameter', 'lint.operation-id', 'lint.security-scheme', 'lint.responses',
    ]))
  })

  it.each([
    [{}, 'required'], [{ title: 42 }, 'type'], [{ title: '' }, 'minLength'],
    [{ title: 'Maps', related: [{title: false}] }, 'type'],
  ])('checks nested named example %p', (value, expected) => {
    const s = spec()
    Object.assign(s.components.examples.Book, { value })
    expect(lintOpenApi(s).diagnostics[0]).toMatchObject({
      code: 'lint.example-mismatch', message: expect.stringContaining(expected),
    })
  })

  it('checks invalid schema declarations, examples and reference object positions', () => {
    const s = spec()
    Object.assign(s.components.schemas, {
      A: { type: 'array', required: 'x', enum: [] },
      B: { type: 'bogus' }, C: { type: 'integer', enum: [1], example: 2 },
      D: { type: 'object', allOf: [{ $ref: '#/components/schemas/Nope' }] },
    })
    Object.assign(body(s), { example: {title: 'Body'} })
    Object.assign(op(s).responses, { '900': {}, default: { $ref: '#/components/responses/Unknown' } })
    expect(codes(lintOpenApi(s))).toEqual(expect.arrayContaining([
      'lint.schema-type', 'lint.schema-required', 'lint.schema-items', 'lint.schema-enum',
      'lint.example-mismatch', 'lint.examples', 'lint.unresolved-ref', 'lint.partial-schema',
      'lint.status', 'lint.response-description',
    ]))
  })
})

describe('consumer compatibility', () => {
  it('reports removed operations even if snapshot checking also failed', () => {
    const next = { ...spec(), paths: {} }
    const report = checkOpenApi(next, { baseline: spec(), snapshot: snapshotOpenApi(spec()) })
    expect(codes(report)).toEqual(['snapshot.stale', 'breaking.operation-removed'])
  })

  it('detects request changes and new auth requirements, including a global default', () => {
    const next = spec()
    op(next).parameters[0].required = true
    op(next).requestBody.required = true
    Object.assign(next, { security: [{ bearer: [] }] })
    expect(codes(diffOpenApi(spec(), next))).toEqual(expect.arrayContaining([
      'breaking.body-required', 'breaking.parameter-required', 'breaking.security',
    ]))
    Object.assign(op(next), { security: [] })
    expect(codes(diffOpenApi(spec(), next))).not.toContain('breaking.security')
  })

  it('accepts a wider input but rejects a narrower request type and new enum limits', () => {
    const next = spec()
    Object.assign(op(next).parameters[0].schema, { type: 'integer', enum: [1, 2] })
    expect(codes(diffOpenApi(spec(), next))).toEqual(expect.arrayContaining(['breaking.schema-type', 'breaking.schema-enum']))
    const before = spec()
    Object.assign(op(before).parameters[0].schema, { type: 'integer', enum: [1] })
    expect(diffOpenApi(before, next).ok).toBe(true)
    op(before).parameters[0].schema.type = 'integer'
    op(next).parameters[0].schema.type = 'number'
    expect(diffOpenApi(before, next).ok).toBe(true)
  })

  it('follows renamed response guarantees and compares common recursive schemas', () => {
    const next = spec()
    next.components.schemas.Book.required = []
    next.components.schemas.Book.properties.title.minLength = 0
    expect(codes(diffOpenApi(spec(), next))).toEqual(expect.arrayContaining(['breaking.schema-required', 'breaking.schema-bound']))
    op(next).parameters = []
    Object.assign(op(next).responses['200'], { content: { 'text/plain': {} } })
    expect(codes(diffOpenApi(spec(), next))).toEqual(expect.arrayContaining(['breaking.parameter-removed', 'breaking.media-removed']))
    Object.assign(op(next), { responses: { '204': { description: 'No content' } } })
    expect(codes(diffOpenApi(spec(), next))).toContain('breaking.response-removed')
  })

  it('does not reject additive operations or optional parameters', () => {
    const next = spec()
    op(next).parameters.push({ in: 'query', name: 'preview', required: false, schema: schema('boolean') })
    Object.assign(next.paths, { '/new': { get: { responses: { '200': {description: 'ok'} } } } })
    expect(diffOpenApi(spec(), next).ok).toBe(true)
  })
})

describe('document boundaries and diagnostics', () => {
  it('validates only scheme declarations, not credentials', () => {
    const current = spec()
    Object.assign(current.components.securitySchemes, {
      token: { type: 'apiKey', in: 'body' }, session: { type: 'http' }, login: { type: 'openIdConnect' },
      oauth: { type: 'oauth2' }, tls: { type: 'mutualTLS' },
    })
    Object.assign(current, { security: [42, { token: [false] }] })
    expect(codes(lintOpenApi(current))).toEqual(expect.arrayContaining([
      'lint.api-key', 'lint.http-scheme', 'lint.discovery-url', 'lint.oauth-flows',
      'lint.security-type', 'lint.security', 'lint.security-scopes',
    ]))
  })

  it('compares security transport without treating header case as a break', () => {
    const before = spec()
    Object.assign(before.components.securitySchemes, { bearer: { type: 'apiKey', name: 'X-Token', in: 'header' } })
    const next = spec()
    Object.assign(next.components.securitySchemes, { bearer: { type: 'apiKey', name: 'x-token', in: 'header' } })
    expect(diffOpenApi(before, next).ok).toBe(true)
    Object.assign(next.components.securitySchemes.bearer, { in: 'query' })
    expect(codes(diffOpenApi(before, next))).toContain('breaking.security-transport')
  })

  it('checks callback and component declarations without following recursive callback links forever', () => {
    const ref = { $ref: '#/components/callbacks/notified' }
    const request = { name: 'view', in: 'query', content: { 'application/json': { schema: schema('integer') } } }
    const response = { description: 'ok', headers: { etag: { schema: schema('string') } }, links: { read: { operationId: 'editBook' } } }
    const s = spec()
    s.openapi = '3.1.0'
    Object.assign(s.components, {
      callbacks: { notified: { url: { post: { callbacks: { again: ref }, responses: { default: response } } } } },
      responses: { done: response }, requestBodies: { input: op(s).requestBody },
      parameters: { view: request }, headers: { etag: response.headers.etag },
      pathItems: { books: { get: { parameters: [request], responses: { '200': response } } } },
    })
    Object.assign(op(s), { callbacks: { notify: ref } })
    expect(lintOpenApi(s).ok).toBe(true)
    Object.assign(s, { webhooks: 'bad', paths: false })
    expect(codes(lintOpenApi(s))).toEqual(expect.arrayContaining(['lint.webhooks', 'lint.paths']))
  })

  it('skips opaque samples and warns on unsupported example material', () => {
    const s = spec()
    Object.assign(body(s).examples, {
      source: { externalValue: 'https://example.invalid' },
      mixed: { value: 1, externalValue: 'https://example.invalid' },
    })
    Object.assign(op(s).responses['200'], { content: { 'x': false } })
    Object.assign(s.components, { schemas: { ...s.components.schemas, Bad: { properties: [], oneOf: [] } }, parameters: [] })
    Object.assign(op(s), { parameters: [{name: '', in: 'wrong'}] })
    expect(codes(lintOpenApi(s))).toEqual(expect.arrayContaining([
      'lint.external-example', 'lint.examples', 'lint.media', 'lint.schema-map', 'lint.schema-list',
      'lint.component-map', 'lint.parameter', 'lint.parameter-schema',
    ]))
  })

  it('detects nested array constraints and nullable 3.0 examples', () => {
    const s = spec()
    Object.assign(s.components.schemas, {
      Nullable: { type: 'string', nullable: true, example: null },
      Units: { type: 'array', items: schema('integer'), example: [true] },
      Quantity: { type: 'integer', minimum: 3, example: 0 },
      Size: { type: 'integer', maximum: 3, example: 4 },
      Text: { type: 'string', maxLength: 2, example: 'text' },
      Format: { type: 'string', const: 'ok', example: 'unknown' },
      Many: { type: 'array', items: schema('integer'), minItems: 1, example: [] },
      Few: { type: 'array', items: schema('integer'), maxItems: 0, example: [1] },
      One: { type: 'object', additionalProperties: false, example: { extra: 1 } },
    })
    expect(lintOpenApi(s).diagnostics.filter(d => d.code === 'lint.example-mismatch')).toHaveLength(8)
  })

  it('classifies response enum widening and changed webhook contracts', () => {
    const before = spec()
    const after = spec()
    before.openapi = after.openapi = '3.1.0'
    const response = (values: string[]) => ({ content: { 'application/json': { schema: {type: 'string', enum: values} } } })
    Object.assign(op(before).responses['200'], response(['foo']))
    Object.assign(op(after).responses['200'], response(['foo', 'bar']))
    Object.assign(after, { webhooks: { bookCreated: { post: { responses: { '204': { description: 'OK' } } } } } })
    expect(codes(diffOpenApi(before, after))).toEqual(expect.arrayContaining(['breaking.schema-enum', 'review.webhooks']))
  })

  it('handles recursive arrays when the item constraint is removed', () => {
    const before = spec()
    const after = spec()
    before.openapi = after.openapi = '3.1.0'
    Object.assign(before.components.schemas, { Cyclic: { type: 'array', items: { $ref: '#/components/schemas/Cyclic' } } })
    Object.assign(after.components.schemas, { Cyclic: { type: 'array' } })
    for (const s of [before, after]) {
      op(s).responses['200'].content['application/json'].schema.$ref = '#/components/schemas/Cyclic'
    }
    expect(codes(diffOpenApi(before, after))).toContain('breaking.schema-type')
  })
})
