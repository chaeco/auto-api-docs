import { normalizeRoutes, buildApiDoc } from '../normalize-routes'
import { buildPostmanCollection, generatePostman } from '../postman'
import { basicRoutes, richRoutes } from './fixtures'

async function docFor(routes: typeof basicRoutes, options: Record<string, unknown> = {}) {
  const { operations } = await normalizeRoutes(routes, options)
  return buildApiDoc(operations, options)
}

describe('postman', () => {
  it('builds collection info and baseUrl variable', async () => {
    const doc = await docFor(basicRoutes, { title: 'My API', version: '1.0.0', baseUrl: 'http://api.test' })
    const collection = buildPostmanCollection(doc, 'tag')
    expect(collection.info).toMatchObject({ name: 'My API', version: '1.0.0' })
    expect(collection.variable).toEqual([
      { key: 'baseUrl', value: 'http://api.test', type: 'string' },
      { key: 'token', value: '', type: 'string' },
    ])
  })

  it('groups folders by tag with untagged last', async () => {
    const doc = await docFor(basicRoutes)
    const collection = buildPostmanCollection(doc, 'tag')
    const items = collection.item as Array<{ name: string; item: unknown[] }>
    expect(items.map(i => i.name)).toEqual(['Users'])
    expect(items[0].item).toHaveLength(4)
  })

  it('groups folders by path segment', async () => {
    const doc = await docFor(basicRoutes)
    const collection = buildPostmanCollection(doc, 'path')
    const items = collection.item as Array<{ name: string }>
    // '/api' is shared, so folders use the next path segment.
    expect(items.map(i => i.name)).toEqual(['users'])
  })

  it('adds bearer auth to protected requests', async () => {
    const doc = await docFor(basicRoutes)
    const collection = buildPostmanCollection(doc, 'tag')
    const items = collection.item as Array<{ name: string; item: Array<{ name: string; request: Record<string, unknown> }> }>
    const post = items[0].item.find(i => i.name === 'Create a user')!
    expect(post.request.auth).toEqual({
      type: 'bearer',
      bearer: [{ key: 'token', value: '{{token}}', type: 'string' }],
    })
    const get = items[0].item.find(i => i.name === 'List all users')!
    expect(get.request.auth).toBeUndefined()
  })

  it('includes raw JSON body for requests with a body', async () => {
    const doc = await docFor(richRoutes)
    const collection = buildPostmanCollection(doc, 'tag')
    const items = collection.item as Array<{ name: string; item: Array<{ name: string; request: Record<string, unknown> }> }>
    const login = items.find(i => i.name === 'Auth')!.item.find(i => i.name === 'User login')!
    expect(login.request.body.mode).toBe('raw')
    expect(login.request.body.options.raw.language).toBe('json')
    // A body derived from the schema, not the JSON Schema itself.
    const body = JSON.parse(login.request.body.raw) as Record<string, unknown>
    expect(Object.keys(body)).toHaveLength(2)
    expect(body.username).toBe('')
    expect(Object.values(body).every(value => value === '')).toBe(true)
    expect(login.request.body.raw).not.toContain('"type": "object"')
    expect(login.request.header).toContainEqual({ key: 'Content-Type', value: 'application/json' })
  })

  it('captures path params as URL variables', async () => {
    const doc = await docFor(basicRoutes)
    const collection = buildPostmanCollection(doc, 'tag')
    const items = collection.item as Array<{ name: string; item: Array<{ name: string; request: Record<string, unknown> }> }>
    const get = items[0].item.find(i => i.name === 'GET /api/users/:userId')!
    const url = get.request.url as Record<string, unknown>
    expect(url.raw).toBe('{{baseUrl}}/api/users/:userId')
    expect(url.variable).toEqual([{ key: 'userId', value: '', description: undefined }])
  })

  it('marks query params as disabled when optional', async () => {
    const doc = await docFor(richRoutes)
    const collection = buildPostmanCollection(doc, 'tag')
    const items = collection.item as Array<{ name: string; item: Array<{ name: string; request: Record<string, unknown> }> }>
    const login = items.find(i => i.name === 'Auth')!.item.find(i => i.name === 'User login')!
    const url = login.request.url as Record<string, unknown>
    expect(url.query).toEqual([{ key: 'remember', value: '', description: 'Keep session alive', disabled: true }])
  })

  it('serializes to valid JSON', async () => {
    const doc = await docFor(richRoutes)
    const { json } = generatePostman(doc, 'tag')
    expect(JSON.parse(json).info.schema).toContain('postman.com/json/collection/v2.1.0')
  })
})
