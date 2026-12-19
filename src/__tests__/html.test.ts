import { normalizeRoutes, buildApiDoc } from '../normalize-routes'
import { generateHtml } from '../html'
import { basicRoutes, richRoutes, edgeRoutes } from './fixtures'

async function docFor(routes: typeof basicRoutes, options: Record<string, unknown> = {}) {
  const { operations } = await normalizeRoutes(routes, options)
  return buildApiDoc(operations, options)
}

describe('html', () => {
  it('produces a full HTML document', async () => {
    const doc = await docFor(basicRoutes, { title: 'My API' })
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('<html')
    expect(html).toContain('My API')
  })

  it('is self-contained — no external resources', async () => {
    const doc = await docFor(richRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).not.toMatch(/src="https?:\/\//)
    expect(html).not.toMatch(/href="https?:\/\//)
    expect(html).not.toContain('@import')
    expect(html).not.toContain('cdn.')
    expect(html).not.toContain('fonts.googleapis')
    expect(html).toContain('<style>')
    expect(html).toContain('<script>')
  })

  it('does not embed a duplicate JSON copy of every operation', async () => {
    const doc = await docFor(basicRoutes)
    const html = generateHtml(doc, 'tag')
    // The payload was never read by the page and accounted for ~1/3 of the file.
    expect(html).not.toContain('const API =')
    // Search text is rendered once, straight into the markup.
    expect(html).toContain('data-search="get /api/users list all users')
  })

  it('keeps method text explicit and theme-aware in the endpoint index', async () => {
    const doc = await docFor(edgeRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('data-method="GET">GET</span>')
    expect(html).toMatch(/data-method="(HEAD|OPTIONS)">\1<\/span>/)
    expect(html).toContain('.badge[data-method=GET]{color:var(--accent)}')
    expect(html).toContain('.badge[data-method=POST]{color:var(--post)}')
    expect(html).not.toContain('class="badge" style=')
  })

  it('renders search input, theme toggle, and tag chips', async () => {
    const doc = await docFor(richRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('id="search"')
    expect(html).toContain('id="theme"')
    expect(html).toContain('data-tag="Auth"')
    expect(html).toContain('data-tag="Posts"')
    expect(html).toContain('data-tag="__all__"')
  })

  it('only renders chips for groups that actually own a section', async () => {
    const doc = await docFor([
      { method: 'GET', path: '/api/users', meta: { tags: ['Users', 'CRUD'] } },
      { method: 'GET', path: '/api/health' },
    ])
    const html = generateHtml(doc, 'tag')
    const chips = [...html.matchAll(/class="chip[^"]*" data-tag="([^"]*)"/g)].map(m => m[1])
    expect(chips).toEqual(['__all__', 'Users', 'Default'])
    expect(html).not.toContain('data-tag="CRUD"')
  })

  it('restores the persisted theme / OS preference before first paint', async () => {
    const doc = await docFor(basicRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).toContain("localStorage.getItem('api-docs-theme')")
    expect(html).toContain('prefers-color-scheme')
    expect(html).toContain('<body>')
  })

  it('uses tabular-nums for the stats row', async () => {
    const doc = await docFor(basicRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('font-variant-numeric:tabular-nums')
  })

  it('renders operation details with params and responses', async () => {
    const doc = await docFor(richRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('class="op"')
    expect(html).toContain('<h4>Parameters</h4>')
    expect(html).toContain('<h4>Responses</h4>')
    expect(html).toContain('Request body')
    expect(html).toContain('userId')
  })

  it('escapes user content', async () => {
    const doc = await docFor([
      {
        method: 'GET',
        path: '/api/x',
        requiresAuth: false,
        meta: { summary: 'A <b>bold</b> & "quoted" summary' },
      },
    ])
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('A &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot; summary')
    expect(html).not.toContain('<b>bold</b>')
  })

  it('shows Default group for untagged routes', async () => {
    const doc = await docFor(edgeRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('data-group="Default"')
  })
})
