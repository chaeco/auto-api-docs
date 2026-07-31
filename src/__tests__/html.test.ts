import { normalizeRoutes, buildApiDoc } from '../normalize-routes.js'
import { generateHtml } from '../html.js'
import { basicRoutes, richRoutes, edgeRoutes } from './fixtures.js'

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

  it('embeds route data as JSON', async () => {
    const doc = await docFor(basicRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('const API = {')
    expect(html).toContain('/api/users')
    expect(html).toContain('List all users')
  })

  it('renders method badges with distinct colors', async () => {
    const doc = await docFor(edgeRoutes)
    const html = generateHtml(doc, 'tag')
    expect(html).toContain('background:#10b981') // GET
    expect(html).toContain('background:#64748b') // HEAD/OPTIONS
    expect(html).toContain('>GET</span>')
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
