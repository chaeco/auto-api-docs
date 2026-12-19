import { buildApiDoc, normalizeRoutes } from '../normalize-routes'
import { buildVersionManifest, generateVersionedDocs } from '../versions'

async function catalog() {
  const { operations } = await normalizeRoutes([
    { method: 'GET', path: '/books/:id', meta: { operationId: 'show book', tags: ['Books'], summary: 'One book' } },
  ], {})
  return [
    { id: 'v2', label: 'Next', doc: buildApiDoc(operations, { version: '2.0' }) },
    { id: 'v1.1', label: 'Current', aliases: ['stable'], doc: buildApiDoc(operations, { version: '1.1' }) },
  ]
}

describe('multi-version static documentation', () => {
  it('indexes each canonical endpoint once, keeping labels, aliases and URI-escaped deep links', async () => {
    const sources = await catalog()
    const manifest = buildVersionManifest(sources, { defaultVersion: 'stable' })
    expect(manifest.defaultVersion).toBe('v1.1')
    expect(manifest.versions).toEqual([
      { id: 'v2', label: 'Next', href: './v2.html', aliases: [] },
      { id: 'v1.1', label: 'Current', href: './v1.1.html', aliases: ['stable'] },
    ])
    expect(manifest.search).toHaveLength(2)
    expect(manifest.search[1]).toEqual({
      version: 'v1.1', method: 'GET', path: '/books/{id}', operationId: 'show book',
      summary: 'One book', tags: ['Books'], href: './v1.1.html#op-show%20book',
    })
    manifest.search[1].tags.push('Modified')
    expect(sources[1].doc.operations[0].tags).toEqual(['Books'])
  })

  it('renders deterministic sibling files offline and preserves the read-only mode on every alias', async () => {
    const sources = await catalog()
    const options = { defaultVersion: 'stable', tryIt: false }
    const { manifest, files } = generateVersionedDocs(sources, options)
    expect(JSON.parse(files['versions.json'])).toEqual(manifest)
    expect(Object.keys(files).sort()).toEqual(['index.html', 'stable.html', 'v1.1.html', 'v2.html', 'versions.json'])
    expect(files['index.html']).toBe(files['v1.1.html'])
    expect(files['stable.html']).toBe(files['v1.1.html'])
    expect(files['v2.html']).toContain('id="op-show book"')
    expect(files['v2.html']).toContain('./v1.1.html')
    for (const [name, html] of Object.entries(files)) {
      if (name.endsWith('.html')) expect(html).not.toMatch(/\bfetch\s*\(|id="request"/)
    }
    expect(generateVersionedDocs(sources, options)).toEqual({ manifest, files })
  })

  it('moves the entry point back to the previous version without mutating archived output', async () => {
    const sources = await catalog()
    const published = generateVersionedDocs(sources, { defaultVersion: 'v2' })
    const archive = JSON.stringify(published)
    const restored = generateVersionedDocs(sources, { defaultVersion: 'stable' })
    expect(restored.files['index.html']).toBe(published.files['v1.1.html'])
    expect(published.files['index.html']).toBe(published.files['v2.html'])
    for (const file of ['v2.html', 'v1.1.html', 'stable.html']) {
      expect(restored.files[file]).toBe(published.files[file])
    }
    const [next, previous] = sources
    const moved = generateVersionedDocs([
      { ...next, aliases: ['stable'] }, { ...previous, aliases: [] },
    ], { defaultVersion: 'stable' })
    expect(moved.files['stable.html']).toBe(moved.files['v2.html'])
    expect(moved.manifest.defaultVersion).toBe('v2')
    expect(JSON.stringify(published)).toBe(archive)
    expect(generateVersionedDocs(sources, { defaultVersion: 'v2' })).toEqual(published)
  })

  it('rejects missing defaults, empty collections, duplicate operation and ambiguous routes', async () => {
    const sources = await catalog()
    expect(() => buildVersionManifest([])).toThrow(/at least one/)
    expect(() => buildVersionManifest(sources, { defaultVersion: 'unreleased' })).toThrow(/known default/)
    for (const alias of ['INDEX', 'v2', 'Stable', 'doc/name', 'bad space', 'nul', '']) {
      expect(() => buildVersionManifest([{ ...sources[0], aliases: [alias] }, sources[1]])).toThrow(/manifest/)
    }
    const op = sources[0].doc.operations[0]
    sources[0].doc.operations.push(op)
    expect(() => buildVersionManifest(sources)).toThrow(/unique nonempty/)
  })
})
