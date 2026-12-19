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

  it('switches between explicit and system themes, including restores', async () => {
    const doc = await render()
    const root = doc.documentElement
    const choose = (mode: string) => doc.querySelector('#theme button[data-mode="' + mode + '"]').click()
    expect(root.dataset.mode).toBe('system')
    expect(['light', 'dark']).toContain(root.dataset.theme)

    choose('dark')
    expect(root.dataset.theme).toBe('dark')
    expect(g.localStorage.getItem('api-docs-theme')).toBe('dark')
    expect((await render()).documentElement.dataset.theme).toBe('dark')
    choose('light')
    expect(doc.documentElement.dataset.theme).toBe('light')
    choose('system')
    expect(g.localStorage.getItem('api-docs-theme')).toBe('system')
    expect(doc.querySelector('#theme [aria-pressed="true"]').dataset.mode).toBe('system')
  })

  it('expands visible endpoints only and preserves the other groups', async () => {
    const doc = await render()
    const expand = doc.getElementById('expand')
    doc.querySelector('[data-tag="Users"]').click()
    expect(doc.getElementById('results').textContent).toBe('2 endpoints')
    expand.click()
    expect(doc.querySelectorAll('details[open]')).toHaveLength(2)
    expect(expand.textContent).toBe('Collapse all')
    input(doc, 'create')
    expect(doc.querySelector('section[data-group="Users"] .count').textContent).toBe('1 endpoint')
    expand.click()
    expect(doc.querySelectorAll('details[open]')).toHaveLength(1)
    input(doc, 'no matches')
    expect(expand.disabled).toBe(true)
    doc.getElementById('reset').click()
    expect(visibleOps(doc)).toHaveLength(4)
    expect(doc.querySelector('.chip[aria-pressed="true"]').dataset.tag).toBe('__all__')
    expect(doc.activeElement).toBe(doc.getElementById('search'))
  })

  it('supports keyboard search, escape and restored searches', async () => {
    const doc = await render()
    const search = doc.getElementById('search')
    doc.dispatchEvent(new g.KeyboardEvent('keydown', { key: '/' }))
    expect(doc.activeElement).toBe(search)
    search.value = 'session'
    g.dispatchEvent(new g.Event('pageshow'))
    expect(visibleOps(doc)).toHaveLength(1)
    search.dispatchEvent(new g.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(visibleOps(doc)).toHaveLength(4)
  })

  it('shows fallback captions only once without losing search matches', async () => {
    const { operations } = await normalizeRoutes([
      { method: 'GET', path: '/items' },
      { method: 'POST', path: '/items', meta: { description: 'Create an item' } },
    ], {})
    const doc = g.document
    doc.open()
    doc.write(generateHtml(buildApiDoc(operations, {}), 'tag'))
    doc.close()
    expect(doc.querySelectorAll('.op-summary')).toHaveLength(1)
    expect(doc.querySelector('.op-summary').textContent).toBe('Create an item')
    expect(doc.querySelector('.op-desc')).toBeNull()
    input(doc, 'get /items')
    expect(visibleOps(doc)).toHaveLength(1)
    input(doc, 'create an item')
    expect(visibleOps(doc)).toHaveLength(1)
  })

  it('distinguishes an actual group named __all__ from the reset button', async () => {
    const { operations } = await normalizeRoutes([
      { method: 'GET', path: '/special', meta: { tags: ['__all__'] } },
      { method: 'GET', path: '/ordinary', meta: { tags: ['constructor'] } },
    ], {})
    const doc = g.document
    doc.open()
    doc.write(generateHtml(buildApiDoc(operations, {}), 'tag'))
    doc.close()
    const controls = doc.querySelectorAll('button[data-tag="__all__"]')
    controls[1].click()
    expect(visibleOps(doc)).toHaveLength(1)
    expect(visibleOps(doc)[0]).toContain('/special')
    expect(doc.querySelector('section[data-group="constructor"]').style.display).toBe('none')
  })
})
