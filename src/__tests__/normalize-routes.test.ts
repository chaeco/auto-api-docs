import { normalizeRoutes, buildApiDoc } from '../normalize-routes.js'
import { basicRoutes, richRoutes, edgeRoutes } from './fixtures.js'

describe('normalizeRoutes', () => {
  it('maps routes to operations with defaults', async () => {
    const { operations } = await normalizeRoutes(basicRoutes, {})
    expect(operations).toHaveLength(4)

    const getUsers = operations.find(o => o.method === 'GET' && o.path === '/api/users')!
    expect(getUsers.summary).toBe('List all users')
    expect(getUsers.tags).toEqual(['Users'])
    expect(getUsers.requiresAuth).toBe(false)
    expect(getUsers.openapiPath).toBe('/api/users')
    expect(getUsers.parameters).toEqual([])
    expect(getUsers.responses).toEqual([{ status: 'default', description: 'OK' }])
  })

  it('derives summary fallback from path', async () => {
    const { operations } = await normalizeRoutes(edgeRoutes, {})
    const health = operations.find(o => o.method === 'GET' && o.path === '/api/health')!
    expect(health.summary).toBe('GET /api/health')
  })

  it('derives operationId and de-duplicates', async () => {
    const { operations } = await normalizeRoutes(basicRoutes, {})
    const ids = operations.map(o => o.operationId)
    expect(ids).toContain('getApiUsers')        // derived
    expect(ids).toContain('postApiUsers')       // derived
    expect(ids).toContain('getUserById')        // explicit meta
    expect(ids).toContain('deleteApiUsersUserId') // derived, not colliding
  })

  it('extracts path params with defaults and pathParams enrichment', async () => {
    const { operations } = await normalizeRoutes(richRoutes, {})
    const posts = operations.find(o => o.method === 'GET' && o.path === '/api/users/:userId/posts')!
    expect(posts.parameters).toHaveLength(1)
    expect(posts.parameters[0]).toMatchObject({
      name: 'userId',
      in: 'path',
      required: true,
      description: 'The user ID',
      schema: { type: 'integer' },
    })
  })

  it('normalizes query params and request body', async () => {
    const { operations } = await normalizeRoutes(richRoutes, {})
    const login = operations.find(o => o.path === '/api/login')!
    expect(login.requestBody).toMatchObject({
      required: true,
      content: { 'application/json': { schema: { type: 'object' } } },
    })
    const remember = login.parameters.find(p => p.name === 'remember')
    expect(remember).toMatchObject({ in: 'query', required: false, schema: { type: 'boolean' } })
  })

  it('normalizes responses from meta', async () => {
    const { operations } = await normalizeRoutes(richRoutes, {})
    const login = operations.find(o => o.path === '/api/login')!
    expect(login.responses).toEqual([
      { status: '200', description: 'Login succeeded', content: { 'application/json': { schema: { type: 'object', properties: { token: { type: 'string' } } } } } },
      { status: '401', description: 'Invalid credentials' },
    ])
  })

  it('filters by includeTags and excludeTags', async () => {
    const onlyUsers = await normalizeRoutes(basicRoutes, { includeTags: ['Users'] })
    expect(onlyUsers.operations).toHaveLength(4)

    const noUsers = await normalizeRoutes(basicRoutes, { excludeTags: ['Users'] })
    expect(noUsers.operations).toHaveLength(0)
  })

  it('filters by includePaths and excludePaths patterns', async () => {
    const included = await normalizeRoutes(basicRoutes, { includePaths: ['GET /api/users'] })
    expect(included.operations).toHaveLength(1)
    expect(included.operations[0].method).toBe('GET')

    const excluded = await normalizeRoutes(basicRoutes, { excludePaths: ['/api/users/:userId'] })
    expect(excluded.operations).toHaveLength(2)
  })

  it('dedupes identical method+path routes, keeping the first', async () => {
    const dupes = [
      ...basicRoutes,
      { method: 'GET', path: '/api/users', requiresAuth: false, meta: { summary: 'Dup' } },
    ]
    const { operations, warnings } = await normalizeRoutes(dupes, {})
    expect(operations).toHaveLength(4)
    expect(warnings.some(w => w.includes('Duplicate route'))).toBe(true)
  })

  it('sorts paths asc, methods in HTTP order', async () => {
    const { operations } = await normalizeRoutes(basicRoutes, {})
    const paths = operations.map(o => `${o.method} ${o.path}`)
    expect(paths).toEqual([
      'GET /api/users',
      'POST /api/users',
      'GET /api/users/:userId',
      'DELETE /api/users/:userId',
    ])
  })

  it('does not sort when sort: false', async () => {
    const reversed = [...basicRoutes].reverse()
    const { operations } = await normalizeRoutes(reversed, { sort: false })
    expect(operations[0].path).toBe('/api/users/:userId')
  })
})

describe('buildApiDoc', () => {
  it('computes stats', async () => {
    const { operations } = await normalizeRoutes(basicRoutes, {})
    const doc = buildApiDoc(operations, { title: 'Test', version: '1.2.3', baseUrl: 'http://x.test' })
    expect(doc.info).toEqual({ title: 'Test', version: '1.2.3', description: undefined })
    expect(doc.baseUrl).toBe('http://x.test')
    expect(doc.stats).toEqual({ total: 4, public: 1, protected: 3, tags: ['Users'] })
  })

  it('collects all tags sorted', async () => {
    const { operations } = await normalizeRoutes(richRoutes, {})
    const doc = buildApiDoc(operations, {})
    expect(doc.stats.tags).toEqual(['Auth', 'Posts'])
  })
})
