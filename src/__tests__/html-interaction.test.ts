/**
 * @jest-environment jsdom
 *
 * Functional test for the generated page: the inline script must actually wire
 * up search, tag chips and the theme toggle.
 */

import { generateHtml } from '../html'
import { normalizeRoutes, buildApiDoc } from '../normalize-routes'

const g = globalThis as any

const routes = [
  { method: 'GET', path: '/api/users', requiresAuth: false, meta: { tags: ['Users'], summary: 'List users' } },
  { method: 'POST', path: '/api/users', requiresAuth: true, meta: { tags: ['Users'], summary: 'Create user' } },
  { method: 'GET', path: '/api/auth/session', requiresAuth: false, meta: { tags: ['Auth'], summary: 'Session' } },
  { method: 'GET', path: '/api/health', requiresAuth: false, meta: { summary: 'Health' } },
]

async function render(): Promise<any> {
  const { operations } = await normalizeRoutes(routes, {})
  const html = generateHtml(buildApiDoc(operations, {}), 'tag')
  g.document.open()
  g.document.write(html)
  g.document.close()
  return g.document
}

function visibleOps(doc: any): string[] {
  return [...doc.querySelectorAll('details.op')]
    .filter((el: any) => el.style.display !== 'none')
    .map((el: any) => el.getAttribute('data-search'))
}

function input(doc: any, value: string): void {
  const search = doc.getElementById('search')
  search.value = value
  search.dispatchEvent(new g.Event('input'))
}

describe('generated HTML interactions', () => {
  beforeEach(() => {
    g.localStorage.clear()
  })

  it('runs the inline script and filters by search text', async () => {
    const doc = await render()
    expect(doc.querySelectorAll('details.op')).toHaveLength(4)

    // The script removed the stale empty state.
    expect(doc.getElementById('empty').hidden).toBe(true)

    input(doc, 'create')
    expect(visibleOps(doc)).toHaveLength(1)
    expect(visibleOps(doc)[0]).toContain('create user')

    input(doc, 'zzz-no-match')
    expect(visibleOps(doc)).toHaveLength(0)
    expect(doc.getElementById('empty').hidden).toBe(false)

    input(doc, '')
    expect(visibleOps(doc)).toHaveLength(4)
  })

  it('filters sections by tag chip', async () => {
    const doc = await render()
    const auth = [...doc.querySelectorAll('.chip')].find((c: any) => c.getAttribute('data-tag') === 'Auth')!
    auth.dispatchEvent(new g.Event('click'))

    expect(visibleOps(doc)).toHaveLength(1)
    const sections = [...doc.querySelectorAll('section.tag')] as any[]
    const visibleSections = sections.filter(s => s.style.display !== 'none').map(s => s.getAttribute('data-group'))
    expect(visibleSections).toEqual(['Auth'])
  })

  it('toggles and persists the theme', async () => {
    const doc = await render()
    const root = doc.documentElement
    const initial = root.getAttribute('data-theme')
    expect(['light', 'dark']).toContain(initial)

    doc.getElementById('theme').dispatchEvent(new g.Event('click'))
    const next = root.getAttribute('data-theme')
    expect(next).not.toBe(initial)
    expect(g.localStorage.getItem('api-docs-theme')).toBe(next)
  })
})
