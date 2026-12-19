import { createHash } from 'node:crypto'
import { buildApiDoc, normalizeRoutes } from '../normalize-routes'
import { buildReviewBundle } from '../review'
import { buildOpenApiSpec } from '../openapi'
import { snapshotOpenApi } from '../quality'

async function getDoc(version: string, paths: string[]) {
  const { operations } = await normalizeRoutes(
    paths.map(path => ({ path, method: 'GET', meta: { summary: 'Example' } })), {},
  )
  return buildApiDoc(operations, { version })
}

describe('buildReviewBundle', () => {
  it('does not claim a compatibility pass without a baseline', async () => {
    const current = await getDoc('v2', ['/status'])
    const bundle = buildReviewBundle(current)
    expect(bundle.files['openapi.json']).toBe(snapshotOpenApi(buildOpenApiSpec(current)))
    expect(JSON.parse(bundle.files['review.json'])).toMatchObject({
      version: 'v2', baseline: null, operationCount: 1, breakingChanges: null,
      comparison: 'not-requested', baselineSha256: null,
      snapshotSha256: createHash('sha256').update(bundle.files['openapi.json']).digest('hex'),
    })
    expect(bundle.files['review.md']).toContain('compatibility was not checked')
    expect(buildReviewBundle(current)).toEqual(bundle)
  })

  it('reports a removed operation against the supplied contract without writing files', async () => {
    const before = await getDoc('v1', ['/status', '/books'])
    const after = await getDoc('v2', ['/status'])
    const bundle = buildReviewBundle(after, before)
    const review = JSON.parse(bundle.files['review.json'])
    expect(review.baseline).toBe('v1')
    expect(review.ok).toBe(false)
    expect(review.comparison).toBe('compared')
    expect(review.baselineSha256).toBe(JSON.parse(buildReviewBundle(before).files['review.json']).snapshotSha256)
    expect(review.diagnostics).toEqual(bundle.report.diagnostics)
    expect(review.breakingChanges).toBeGreaterThan(0)
    expect(bundle.files['review.md']).toContain('breaking.')
    expect(bundle.files['review.md']).toContain('Gate: fail')
    expect(Object.keys(bundle.files).sort()).toEqual(['openapi.json', 'review.json', 'review.md'])
  })

  it('distinguishes a skipped comparison from zero breaking changes', async () => {
    const invalid = await getDoc('v1', ['/status'])
    invalid.info.title = ''
    const { files } = buildReviewBundle(await getDoc('v2', ['/status']), invalid)
    expect(JSON.parse(files['review.json'])).toMatchObject({
      ok: false, comparison: 'skipped', breakingChanges: null,
    })
    expect(files['review.md']).toContain('Comparison skipped')
  })

  it('keeps the Markdown checklist independent of API title formatting', async () => {
    const doc = await getDoc('v1', ['/status'])
    doc.info.title = 'Product <alpha>\n@team'
    const { files } = buildReviewBundle(doc)
    expect(files['review.md']).not.toContain('<alpha>')
    expect(files['review.md']).not.toContain('@team')
    expect(JSON.parse(files['review.json']).title).toBe(doc.info.title)
  })
})
