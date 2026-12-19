import { generateApiDocs } from '../generate'
import { basicRoutes, richRoutes, createMockApp } from './fixtures'

describe('generateApiDocs', () => {
  it('accepts a bare RouteInfo[] and returns all four artifacts', async () => {
    const docs = await generateApiDocs(basicRoutes, { title: 'My API' })
    expect(docs.openapi).toBeDefined()
    expect(docs.openapi!.json).toContain('"openapi": "3.0.3"')
    expect(docs.openapi!.yaml).toContain('openapi: 3.0.3')
    expect(docs.html).toContain('<!DOCTYPE html>')
    expect(docs.postman).toContain('postman.com/json/collection/v2.1.0')
    expect(docs.markdown).toContain('# My API')
    expect(docs.openapiSpec).toBeDefined()
    expect(docs.postmanCollection).toBeDefined()
    expect(docs.warnings).toEqual([])
  })

  it('accepts an app-like object with $routes.all', async () => {
    const { app } = createMockApp(basicRoutes)
    const docs = await generateApiDocs(app)
    expect(docs.markdown).toContain('List all users')
  })

  it('honors formats to limit output', async () => {
    const docs = await generateApiDocs(basicRoutes, { formats: { html: true } })
    expect(docs.html).toBeDefined()
    expect(docs.openapi).toBeUndefined()
    expect(docs.postman).toBeUndefined()
    expect(docs.markdown).toBeUndefined()
  })

  it('omits the request UI and transport only from read-only HTML', async () => {
    const interactive = await generateApiDocs(basicRoutes)
    const readOnly = await generateApiDocs(basicRoutes, { htmlTryIt: false })
    expect(interactive.html).toContain('id="request"')
    expect(readOnly.html).not.toContain('id="request"')
    expect(readOnly.html).not.toMatch(/\bfetch\s*\(/)
    expect(readOnly.html).toContain('id="search"')
    expect(readOnly).toEqual({ ...interactive, html: readOnly.html })
  })

  it('does not force HTML output when manual requests are enabled', async () => {
    const docs = await generateApiDocs(basicRoutes, { htmlTryIt: true, formats: { openapi: true } })
    expect(docs.openapi).toBeDefined()
    expect(docs.html).toBeUndefined()
  })

  it('passes groupBy to html/markdown/postman', async () => {
    const docs = await generateApiDocs(basicRoutes, { formats: { markdown: true }, groupBy: 'path' })
    // '/api' is shared by every route, so grouping starts at the next segment.
    expect(docs.markdown).toContain('## users')
  })

  it('collects warnings for duplicate routes', async () => {
    const dupes = [...basicRoutes, { method: 'GET', path: '/api/users', requiresAuth: false }]
    const docs = await generateApiDocs(dupes, { formats: { html: true } })
    expect(docs.warnings.some(w => w.includes('Duplicate route'))).toBe(true)
  })

  it('throws when no routes are provided', async () => {
    await expect(generateApiDocs([])).rejects.toThrow(
      'auto-api-docs: no routes found',
    )
  })

  it('throws when app has no $routes', async () => {
    await expect(generateApiDocs({})).rejects.toThrow('auto-api-docs: no routes found')
  })

  it('throws when $routes.all is empty', async () => {
    await expect(generateApiDocs({ $routes: { all: [] } })).rejects.toThrow(
      'auto-api-docs: no routes found',
    )
  })
})
