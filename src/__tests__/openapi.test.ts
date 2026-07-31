import { parse } from 'yaml'
import { normalizeRoutes, buildApiDoc } from '../normalize-routes.js'
import { buildOpenApiSpec, generateOpenApi } from '../openapi.js'
import { basicRoutes, richRoutes, edgeRoutes, protectedRoutes, publicRoutes } from './fixtures.js'

async function docFor(routes: typeof basicRoutes, options: Record<string, unknown> = {}) {
  const { operations } = await normalizeRoutes(routes, options)
  return buildApiDoc(operations, options)
}

describe('openapi', () => {
  it('builds the spec root with info and servers', async () => {
    const doc = await docFor(basicRoutes, { title: 'My API', version: '2.0.0', description: 'Desc', baseUrl: 'http://api.test' })
    const spec = buildOpenApiSpec(doc)
    expect(spec.openapi).toBe('3.0.3')
    expect(spec.info).toEqual({ title: 'My API', version: '2.0.0', description: 'Desc' })
    expect(spec.servers).toEqual([{ url: 'http://api.test' }])
    expect(spec.paths).toBeDefined()
  })

  it('groups multiple methods under one path', async () => {
    const doc = await docFor(basicRoutes)
    const spec = buildOpenApiSpec(doc)
    const users = spec.paths['/api/users'] as Record<string, unknown>
    expect(Object.keys(users).sort()).toEqual(['get', 'post'])
  })

  it('adds securitySchemes only when a route requires auth', async () => {
    const prot = await docFor(protectedRoutes)
    const pub = await docFor(publicRoutes)

    const protSpec = buildOpenApiSpec(prot)
    expect((protSpec.components as Record<string, unknown>).securitySchemes).toEqual({
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    })
    const adminOp = (protSpec.paths['/api/admin'] as Record<string, unknown>).get as Record<string, unknown>
    expect(adminOp.security).toEqual([{ bearerAuth: [] }])

    const pubSpec = buildOpenApiSpec(pub)
    expect(pubSpec.components).toEqual({})
    const healthOp = (pubSpec.paths['/api/health'] as Record<string, unknown>).get as Record<string, unknown>
    expect(healthOp.security).toEqual([])
  })

  it('emits parameters with path then query order', async () => {
    const doc = await docFor(richRoutes)
    const spec = buildOpenApiSpec(doc)
    const login = (spec.paths['/api/login'] as Record<string, unknown>).post as Record<string, unknown>
    expect(login.parameters).toEqual([
      { name: 'remember', in: 'query', required: false, description: 'Keep session alive', schema: { type: 'boolean' } },
    ])

    const posts = (spec.paths['/api/users/{userId}/posts'] as Record<string, unknown>).get as Record<string, unknown>
    expect(posts.parameters).toEqual([
      { name: 'userId', in: 'path', required: true, description: 'The user ID', schema: { type: 'integer' } },
    ])
  })

  it('emits requestBody with content type', async () => {
    const doc = await docFor(richRoutes)
    const spec = buildOpenApiSpec(doc)
    const login = (spec.paths['/api/login'] as Record<string, unknown>).post as Record<string, unknown>
    expect(login.requestBody).toMatchObject({
      required: true,
      description: 'Credentials',
      content: { 'application/json': { schema: { type: 'object', required: ['username', 'password'] } } },
    })
  })

  it('emits responses from meta', async () => {
    const doc = await docFor(richRoutes)
    const spec = buildOpenApiSpec(doc)
    const login = (spec.paths['/api/login'] as Record<string, unknown>).post as Record<string, unknown>
    expect(Object.keys(login.responses).sort()).toEqual(['200', '401'])
    expect((login.responses['200'] as Record<string, unknown>).description).toBe('Login succeeded')
  })

  it('marks deprecated operations', async () => {
    const doc = await docFor(basicRoutes)
    const spec = buildOpenApiSpec(doc)
    const del = (spec.paths['/api/users/{userId}'] as Record<string, unknown>).delete as Record<string, unknown>
    expect(del.deprecated).toBe(true)
  })

  it('keeps explicit operationId and sets tags', async () => {
    const doc = await docFor(basicRoutes)
    const spec = buildOpenApiSpec(doc)
    const byId = (spec.paths['/api/users/{userId}'] as Record<string, unknown>).get as Record<string, unknown>
    expect(byId.operationId).toBe('getUserById')
    expect(byId.tags).toEqual(['Users'])
  })

  it('uses meta.summary over description for summary', async () => {
    const doc = await docFor(richRoutes)
    const spec = buildOpenApiSpec(doc)
    const login = (spec.paths['/api/login'] as Record<string, unknown>).post as Record<string, unknown>
    expect(login.summary).toBe('User login')
    expect(login.description).toBe('Authenticates a user and returns a token.')
  })

  it('serializes to deterministic JSON', async () => {
    const doc = await docFor(basicRoutes)
    const { json } = generateOpenApi(doc)
    expect(JSON.parse(json).openapi).toBe('3.0.3')
    // Double-serialize determinism
    const { json: json2 } = generateOpenApi(doc)
    expect(json2).toBe(json)
  })

  it('serializes to valid YAML that round-trips', async () => {
    const doc = await docFor(richRoutes)
    const { yaml } = generateOpenApi(doc)
    const parsed = parse(yaml)
    expect(parsed.openapi).toBe('3.0.3')
    expect((parsed.paths['/api/login'] as Record<string, unknown>).post).toBeDefined()
  })
})
