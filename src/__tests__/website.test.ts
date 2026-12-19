/**
 * @jest-environment jsdom
 *
 * Exercise the project homepage, not the standalone pages generated for an API.
 */
import { readFileSync } from 'node:fs'

const html = readFileSync('website/index.html', 'utf8')
const script = readFileSync('website/app.js', 'utf8')
const g = globalThis as any

function render() {
  const doc = g.document
  doc.open()
  doc.write(html.replace('<script src="app.js"></script>', () => '<script>' + script + '</script>'))
  doc.close()
  return doc
}

function chooseTheme(doc: any, value: string) {
  const select = doc.querySelector('.theme')
  select.value = value
  select.dispatchEvent(new g.Event('change'))
}

describe('GitHub Pages', () => {
  beforeEach(() => {
    g.localStorage.clear()
  })

  it('keeps the quick start and every local section reachable', () => {
    const doc = render()
    for (const link of doc.querySelectorAll('a[href^="#"]')) {
      expect(doc.getElementById(link.hash.slice(1))).not.toBeNull()
    }
    expect(doc.querySelector('#demo code')).not.toBeNull()
    expect(doc.querySelector('.hero a[href="./example.html"]')).not.toBeNull()
  })

  it('restores a chosen theme before rendering and can return to system mode', () => {
    let doc = render()
    chooseTheme(doc, 'dark')
    expect(doc.documentElement.dataset.theme).toBe('dark')
    doc = render()
    expect(doc.querySelector('.theme').value).toBe('dark')
    chooseTheme(doc, 'light')
    expect(doc.documentElement.dataset.theme).toBe('light')
    chooseTheme(doc, 'system')
    expect(doc.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(g.localStorage.getItem('chaeco:theme')).toBeNull()
  })

  it('allows keyboard navigation and changes examples only on demand', () => {
    const doc = render()
    const [first, second] = doc.querySelectorAll('[role="tab"]')
    first.dispatchEvent(new g.KeyboardEvent('keydown', { key: 'ArrowRight' }))
    expect(doc.activeElement).toBe(second)
    expect(second.getAttribute('aria-selected')).toBe('true')
    expect(doc.getElementById(first.getAttribute('aria-controls')).hidden).toBe(true)
    const before = doc.getElementById('terminalCode').textContent
    doc.querySelector('.terminal__next').click()
    expect(doc.getElementById('terminalCode').textContent).not.toBe(before)
  })
})
