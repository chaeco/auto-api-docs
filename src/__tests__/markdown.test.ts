import { normalizeRoutes, buildApiDoc } from '../normalize-routes.js'
import { generateMarkdown } from '../markdown.js'
import { basicRoutes, richRoutes } from './fixtures.js'

async function docFor(routes: typeof basicRoutes, options: Record<string, unknown> = {}) {
  const { operations } = await normalizeRoutes(routes, options)
  return buildApiDoc(operations, options)
}

describe('markdown', () => {
  it('starts with the title and stats', async () => {
    const doc = await docFor(basicRoutes, { title: 'My API' })
    const md = generateMarkdown(doc, 'tag')
    expect(md.startsWith('# My API')).toBe(true)
    expect(md).toContain('*Total 4 · Public 1 · Protected 3*')
    expect(md).toContain('Base URL: `http://localhost:3000`')
  })

  it('groups by tag with a contents list', async () => {
    const doc = await docFor(richRoutes)
    const md = generateMarkdown(doc, 'tag')
    expect(md).toContain('## Contents')
    expect(md).toContain('- [Auth](#auth)')
    expect(md).toContain('## Auth')
    expect(md).toContain('## Posts')
  })

  it('renders method headings and summary', async () => {
    const doc = await docFor(richRoutes)
    const md = generateMarkdown(doc, 'tag')
    expect(md).toContain('#### `POST /api/login`')
    expect(md).toContain('> User login')
    expect(md).toContain('Authenticates a user and returns a token.')
  })

  it('renders parameters and query tables', async () => {
    const doc = await docFor(richRoutes)
    const md = generateMarkdown(doc, 'tag')
    expect(md).toContain('| Name | In | Required | Description | Schema |')
    expect(md).toContain('| remember | query | No | Keep session alive |')
    expect(md).toContain('| userId | path | Yes | The user ID |')
  })

  it('renders a request-body JSON code block', async () => {
    const doc = await docFor(richRoutes)
    const md = generateMarkdown(doc, 'tag')
    expect(md).toContain('**Request body**')
    expect(md).toContain('```json')
    expect(md).toContain('"type": "object"')
  })

  it('renders a responses table', async () => {
    const doc = await docFor(richRoutes)
    const md = generateMarkdown(doc, 'tag')
    expect(md).toContain('| Status | Description | Schema |')
    expect(md).toContain('| 200 | Login succeeded |')
    expect(md).toContain('| 401 | Invalid credentials |')
  })

  it('uses Default section for untagged routes', async () => {
    const doc = await docFor(basicRoutes)
    // All basic routes are tagged Users; add an untagged one.
    const { operations } = await normalizeRoutes(
      [...basicRoutes, { method: 'GET', path: '/api/health', requiresAuth: false }],
      {},
    )
    const doc2 = buildApiDoc(operations, {})
    const md = generateMarkdown(doc2, 'tag')
    expect(md).toContain('## Default')
    expect(md).toContain('#### `GET /api/health`')
  })

  it('renders deprecated and auth markers', async () => {
    const doc = await docFor(basicRoutes)
    const md = generateMarkdown(doc, 'tag')
    expect(md).toContain('DELETE /api/users/:userId` ~~(deprecated)~~ 🔒')
  })
})
