/** Strict checks for the integrated build. Missing features are never silently skipped. */
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import * as api from '../../dist/index.js'
import { book, credits, edit, options, routes, updated } from './contract.mjs'
import { auth, startFixture } from './fixture.mjs'

const json = 'application/json'
const path = '/books/{id}'

function verifyPostman(items, spec) {
  for (const route of routes) {
    const item = items.find(entry => entry.name === route.meta.summary)
    if (route.requiresAuth) {
      assert.equal(item.request.url.variable.find(p => p.key === 'id').value, book.id)
    }
    if (route.meta.operationId === 'getBook') {
      assert.equal(item.request.url.query.find(p => p.key === 'includeCredits').value, 'true')
    }
    const op = spec.paths[route.path.replace(':id', '{id}')][route.method.toLowerCase()]
    assert.equal(item.response.length, Object.keys(op.responses).length)
    for (const [status, response] of Object.entries(op.responses)) {
      const saved = item.response.find(example => example.code === Number(status))
      assert.ok(saved, route.meta.operationId + ' Postman response ' + status)
      assert.deepEqual(JSON.parse(saved.body), response.content[json].example)
    }
  }
}

async function verifyImports() {
  // Fixed, never requested. The same reference build can be compared across machines.
  const settings = options('http://127.0.0.1:8080')
  const { apiDoc, warnings } = await api.buildContract(routes, settings)
  assert.deepEqual(warnings, [])
  for (const openapiVersion of ['3.0.3', '3.1.0']) {
    const docs = await api.generateApiDocs(routes, { ...settings, openapiVersion, formats: { openapi: true } })
    assert.deepEqual(docs.warnings, [])
    for (const input of [docs.openapi.json, docs.openapi.yaml]) {
      const imported = api.importOpenApi(input)
      assert.deepEqual(imported.warnings, [])
      const spec = api.buildOpenApiSpec(imported.apiDoc)
      assert.equal(spec.openapi, openapiVersion)
      assert.deepEqual(spec.servers, settings.servers)
      assert.deepEqual(spec.paths[path].patch.requestBody.content[json].example, edit)
      assert.deepEqual(spec.paths[path].patch.responses[409].content[json].example, {
        error: 'Reload the current revision',
      })
      assert.deepEqual(spec.paths[path].get.security, [{ bearerAuth: [] }])
      assert.deepEqual(spec.paths['/health'].get.security, [])
    }
  }

  // Split one schema out of our own generated document; never read external project files.
  const folder = await mkdtemp(join(tmpdir(), 'catalog-contract-'))
  try {
    const main = join(folder, 'catalog.json')
    const split = structuredClone(api.buildOpenApiSpec(apiDoc))
    const media = split.paths[path].patch.requestBody.content[json]
    await writeFile(join(folder, 'body.json'), JSON.stringify({ Change: media.schema }))
    media.schema = { $ref: './body.json#/Change' }
    await writeFile(main, JSON.stringify(split))
    const imported = await api.importOpenApiFile(main, { allowedRoots: [folder] })
    assert.deepEqual(imported.warnings, [])
    const bundled = api.buildOpenApiSpec(imported.apiDoc)
    const body = bundled.paths[path].patch.requestBody.content[json].schema
    assert.match(body.$ref, /^#\/components\/schemas\//)
    assert.deepEqual(bundled.components.schemas[body.$ref.split('/').at(-1)].example, edit)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
  return apiDoc
}

function verifyReview(apiDoc) {
  const baseline = api.buildOpenApiSpec(apiDoc)
  const snapshot = api.snapshotOpenApi(baseline)
  const clean = api.checkOpenApi(baseline, { baseline, snapshot })
  assert.equal(clean.ok, true, JSON.stringify(clean.diagnostics))
  // A deliberately incompatible candidate. The real fixture still exposes PATCH.
  const candidate = structuredClone(baseline)
  candidate.info.version = '2.0.0'
  delete candidate.paths[path].patch
  const changed = api.importOpenApi(candidate).apiDoc
  const review = api.buildReviewBundle(changed, apiDoc)
  assert.equal(review.report.ok, false)
  assert.ok(review.report.diagnostics.some(finding => finding.code.startsWith('breaking.')))
  assert.equal(JSON.parse(review.files['review.json']).ok, false)
  assert.ok(review.files['review.md'].length > 0)
  assert.ok(!JSON.parse(review.files['openapi.json']).paths[path].patch)

  const versions = api.generateVersionedDocs([
    { id: 'v1', aliases: ['stable'], doc: apiDoc },
    { id: 'v2', doc: changed },
  ], { defaultVersion: 'stable', tryIt: false })
  assert.equal(versions.manifest.defaultVersion, 'v1')
  assert.equal(versions.files['index.html'], versions.files['v1.html'])
  assert.equal(versions.files['stable.html'], versions.files['v1.html'])
  assert.match(versions.files['v1.html'], /id="op-renameBook"/)
  assert.doesNotMatch(versions.files['v2.html'], /id="op-renameBook"/)
  assert.equal(JSON.parse(versions.files['versions.json']).search.length, 5)
  for (const [name, html] of Object.entries(versions.files)) {
    if (name.endsWith('.html')) assert.doesNotMatch(html, /id="(?:request|send|credentials)"|\bfetch\s*\(/)
  }
}

async function verifySdk(apiDoc) {
  // Only execute the SDK generated from the fixed catalog above. Never accept CLI source files.
  const source = api.generateTypeScriptSdk(apiDoc)
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  })
  const { createClient } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'))
  const fixture = await startFixture()
  try {
    const client = createClient(fixture.baseUrl, (url, init) => {
      assert.equal(new URL(url).origin, fixture.baseUrl)
      return fetch(url, { ...init, redirect: 'error' })
    })
    const args = { path: { id: book.id }, headers: auth }
    const read = await client.request('getBook', { ...args, query: { includeCredits: 'true' } })
    assert.equal(read.status, 200)
    assert.deepEqual(await read.json(), { ...book, ...credits })
    const patch = () => client.request('renameBook', { ...args, body: edit })
    const saved = await patch()
    assert.equal(saved.status, 200)
    assert.deepEqual(await saved.json(), updated)
    const stale = await patch()
    assert.equal(stale.status, 409)
    assert.deepEqual(await stale.json(), { error: 'Reload the current revision' })
  } finally {
    await fixture.close()
  }
}

export async function verifyPipeline({ items, spec }) {
  const expected = [
    'buildContract', 'importOpenApi', 'importOpenApiFile', 'snapshotOpenApi', 'checkOpenApi',
    'buildReviewBundle', 'generateVersionedDocs', 'generateTypeScriptSdk',
  ]
  const missing = expected.filter(name => typeof api[name] !== 'function')
  assert.equal(missing.length, 0, 'Rebuild the integrated package. Missing exports: ' + missing.join(', '))
  verifyPostman(items, spec)
  const apiDoc = await verifyImports()
  console.log('PASS: Postman saved responses, OpenAPI 3.0.3/3.1.0 imports and local schema bundling')
  verifyReview(apiDoc)
  console.log('PASS: static version aliases and review correctly rejecting removed PATCH')
  await verifySdk(apiDoc)
  console.log('PASS: generated SDK read, update and revision conflict over loopback')
}
