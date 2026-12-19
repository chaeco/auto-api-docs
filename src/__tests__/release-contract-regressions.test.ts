import { existsSync, mkdtempSync, linkSync, symlinkSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { autoApiDocs } from '../auto-api-docs'
import { generateApiDocs } from '../generate'
import { importOpenApi } from '../import-openapi'
import { normalizeRoutes } from '../normalize-routes'
import { checkOpenApi, diffOpenApi, lintOpenApi } from '../quality'

test('explicit SDK names and generated collision suffixes stay stable across route ordering and tag filters', async () => {
  const routes = [
    { method: 'GET', path: '/x.a', meta: { tags: ['public'] } },
    { method: 'GET', path: '/xa', meta: { tags: ['admin'] } },
    { method: 'GET', path: '/named', meta: { operationId: 'getXa' } },
  ]
  const all = await normalizeRoutes(routes, {})
  const reverse = await normalizeRoutes([...routes].reverse(), {})
  expect(all).toEqual(reverse)
  expect(all.operations.filter(o => o.path !== '/named').every(o => o.operationId.startsWith('getXa-'))).toBe(true)
  expect(all.warnings.filter(w => w.includes('operationId collision'))).toHaveLength(2)
  for (const tag of ['public', 'admin']) {
    const filtered = await normalizeRoutes(routes, { includeTags: [tag] })
    expect(filtered.operations[0].operationId).toBe(all.operations.find(o => o.tags.includes(tag))!.operationId)
  }
  const colliding = routes.map(r => ({ ...r, meta: { ...r.meta, operationId: 'getXa' } }))
  for (const input of [colliding, [...colliding].reverse()]) {
    await expect(normalizeRoutes(input, { includeTags: ['public'] })).rejects.toThrow('on GET /named and GET /x.a')
  }
})

test('a raw Worker dispatch manifest fails explicitly, including when mixed with valid descriptors', async () => {
  for (const routes of [[{ method: 'GET', pattern: '/x', handler: () => null }],
    [{ method: 'GET', path: '/ok' }, { method: 'GET', pattern: '/x', handler: () => null }]]) {
    await expect(generateApiDocs(routes as never)).rejects.toThrow('Worker dispatch manifest')
  }
})

test('colliding outputs fail before truncating or creating any artifact', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-output-'))
  try {
    const target = join(dir, 'entry')
    writeFileSync(target, 'keep')
    const plugin = autoApiDocs({ outDir: dir, logging: false,
      outputs: { openapi: { json: 'entry', yaml: 'nested/../entry' } } })
    await expect(plugin({ $routes: { all: [{ method: 'GET', path: '/r' }] } })).rejects.toThrow('conflicting output paths')
    expect(readFileSync(target, 'utf8')).toBe('keep')
    expect(existsSync(join(dir, 'index.html'))).toBe(false)
    expect(existsSync(join(dir, 'nested'))).toBe(false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('aliases of an existing file cannot silently overwrite another format', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-alias-'))
  try {
    const target = join(dir, 'saved')
    writeFileSync(target, 'keep')
    linkSync(target, join(dir, 'alias'))
    const write = (alias: string) => autoApiDocs({ outDir: dir, logging: false,
      outputs: { openapi: { json: 'saved', yaml: alias } } })({ $routes: { all: [{ method: 'GET', path: '/r' }] } })
    await expect(write('alias')).rejects.toThrow('conflicting output paths')
    await expect(write('SAVED')).rejects.toThrow('conflicting output paths')
    expect(readFileSync(target, 'utf8')).toBe('keep')
    if (process.platform !== 'win32') {
      // Creating a file symlink is privilege-gated on Windows.
      symlinkSync(join(dir, 'missing'), join(dir, 'dangling'))
      await expect(write('dangling')).rejects.toThrow('dangling output symlink')
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

const document = (openapi: string, id: string, content: Record<string, unknown>) => ({
  openapi, info: { title: 'Example', version: '1' }, paths: { '/books': { get: {
    operationId: id, responses: { '200': { description: 'OK' } },
    parameters: [{ name: 'data', in: 'query', content }],
  } } },
})
test.each(['3.0.3', '3.1.0'])('lint and import agree on parameter media cardinality for %s', version => {
  const media = { schema: { type: 'string' } }
  const valid = document(version, 'before', { 'application/json': media })
  const changed = document(version, 'after', { 'application/json': media })
  const invalid = document(version, 'before', { 'application/json': media, 'text/plain': media })
  expect(lintOpenApi(valid).ok).toBe(true)
  expect(() => importOpenApi(valid)).not.toThrow()
  expect(lintOpenApi(invalid).diagnostics).toContainEqual(expect.objectContaining({ code: 'lint.parameter-content' }))
  expect(() => importOpenApi(invalid)).toThrow('exactly one parameter content type')
  expect(diffOpenApi(valid, changed).diagnostics).toContainEqual(expect.objectContaining({ code: 'review.sdk-operation-id', severity: 'warning' }))
  expect(checkOpenApi(changed, { baseline: valid, failOnWarnings: true }).ok).toBe(false)
})
