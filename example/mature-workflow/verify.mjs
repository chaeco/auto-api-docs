/** Repository smoke check, not an installed command. No upstream services. */
import assert from 'node:assert/strict'
import { parse } from 'yaml'
import { generateApiDocs } from '../../dist/index.js'
import { auth, marker, startFixture } from './fixture.mjs'
import { book, edit, options, routes, updated } from './contract.mjs'

const json = 'application/json'
const basic = process.argv[2] === '--basic'
if (process.argv.length > (basic ? 3 : 2)) throw new Error('Usage: node example/mature-workflow/verify.mjs [--basic]')

async function verifyArtifacts({ docs, baseUrl }) {
  const again = await generateApiDocs(routes, options(baseUrl))
  const files = data => ({
    '/': data.html, '/openapi.json': data.openapi.json, '/openapi.yaml': data.openapi.yaml,
    '/postman.json': data.postman, '/guide.md': data.markdown,
  })
  assert.deepEqual(files(docs), files(again), 'Stable bytes for the same input')
  for (const [path, expected] of Object.entries(files(docs))) {
    const response = await fetch(baseUrl + path, { redirect: 'error' })
    assert.equal(response.status, 200, path)
    assert.equal(await response.text(), expected, path)
    assert.ok(!expected.includes(marker), 'No fixture marker in ' + path)
  }
  const spec = JSON.parse(docs.openapi.json)
  assert.deepEqual(parse(docs.openapi.yaml), spec)
  assert.equal(spec.openapi, '3.0.3')
  assert.equal(spec.servers[0].url, baseUrl)
  assert.equal(spec.components.securitySchemes.bearerAuth.scheme, 'bearer')
  assert.deepEqual(spec.paths['/health'].get.security, [])
  const { get, patch } = spec.paths['/books/{id}']
  for (const operation of [get, patch]) {
    assert.deepEqual(operation.security, [{ bearerAuth: [] }])
    const id = operation.parameters.find(p => p.name === 'id' && p.in === 'path')
    assert.equal(id.required, true)
    assert.equal(id.example ?? id.schema.example, book.id)
    const ref = operation.responses[200].content[json].schema.properties.editor.$ref
    assert.match(ref, /^#\/components\/schemas\//)
    assert.equal(spec.components.schemas[ref.split('/').at(-1)].type, 'string')
  }
  const query = get.parameters.find(p => p.in === 'query' && p.name === 'includeCredits')
  assert.equal(query.example ?? query.schema.example, 'true')
  assert.deepEqual(patch.requestBody.content[json].schema.example, edit)
  assert.equal(patch.requestBody.required, true)
  for (const { path, method, meta } of routes) {
    const op = spec.paths[path.replace(':id', '{id}')][method.toLowerCase()]
    assert.equal(op.operationId, meta.operationId)
    assert.deepEqual(Object.keys(op.responses), Object.keys(meta.responses))
    assert.ok(docs.html.includes(meta.summary) && docs.markdown.includes(meta.summary))
    for (const [status, response] of Object.entries(meta.responses)) {
      const media = op.responses[status].content[json]
      assert.deepEqual(media.example ?? media.schema.example, response.example, meta.operationId + ' ' + status)
      assert.ok(docs.html.includes(response.description), response.description)
    }
  }
  assert.match(docs.html, /id="request"/)
  assert.match(docs.html, /Revised atlas/)
  const preview = await fetch(baseUrl + '/reference', { redirect: 'error' })
  assert.equal(preview.status, 200)
  const reference = await preview.text()
  assert.match(reference, /Read the current revision/)
  assert.doesNotMatch(reference, /id="(?:request|send|credentials)"|\bfetch\s*\(/)
  assert.ok(!reference.includes(marker))

  const collection = JSON.parse(docs.postman)
  assert.match(collection.info.schema, /collection\/v2\.1\.0/)
  const items = collection.item.flatMap(group => group.item)
  assert.equal(items.length, routes.length)
  const requestFor = summary => items.find(item => item.name === summary).request
  const health = requestFor('Check the public endpoint')
  assert.ok(!health.auth || health.auth.type === 'noauth')
  assert.ok(!health.header.some(h => h.key.toLowerCase() === 'authorization'))
  const read = requestFor('Read the current revision')
  const write = requestFor('Rename a book once per revision')
  for (const req of [read, write]) {
    assert.equal(req.auth.type, 'bearer')
    assert.equal(req.auth.bearer.find(field => field.key === 'token').value, '{{token}}')
    assert.ok(req.url.variable.some(v => v.key === 'id'))
    assert.deepEqual(req.url.path, ['books', ':id'])
  }
  assert.equal(read.method, 'GET')
  assert.ok(read.url.query.some(p => p.key === 'includeCredits'))
  assert.equal(write.method, 'PATCH')
  assert.deepEqual(JSON.parse(write.body.raw), edit)
  const contentType = write.header.find(h => h.key.toLowerCase() === 'content-type').value
  assert.equal(contentType, json)
  return { spec, items, body: write.body.raw, contentType }
}

async function verifyHttp({ baseUrl }, { spec, body, contentType }) {
  // Compare real fixture replies to the *serialized* contract, including rejected writes.
  async function check(path, status, init = {}) {
    const response = await fetch(baseUrl + path, { redirect: 'error', ...init })
    const label = (init.method ?? 'GET') + ' ' + path
    assert.equal(response.status, status, label)
    assert.equal(response.headers.has('access-control-allow-origin'), false)
    const value = await response.json()
    const route = path === '/health' ? '/health' : '/books/{id}'
    const op = spec.paths[route][(init.method ?? 'GET').toLowerCase()]
    const media = op.responses[status].content[json]
    assert.deepEqual(value, media.example ?? media.schema.example, label + ' ' + status)
  }
  const path = '/books/' + book.id
  const read = { headers: auth }
  const write = { method: 'PATCH', headers: { ...auth, 'Content-Type': contentType }, body }
  await check('/health', 200)
  await check('/health', 400, read)
  await check(path, 401)
  await check(path + '?includeCredits=true', 200, read)
  await check(path + '?includeCredits=other', 400, read)
  await check('/books/missing', 404, read)
  await check(path, 401, { method: 'PATCH', body })
  await check('/books/missing', 404, write)
  await check(path, 415, { ...write, headers: auth })
  await check(path, 400, { ...write, body: '{}' })
  await check(path, 413, { ...write, body: ' '.repeat(4097) })
  await check(path, 200, write)
  await check(path, 409, write)
  const final = await fetch(baseUrl + '/preview' + path, { ...read, redirect: 'error' })
  assert.equal(final.status, 200)
  assert.deepEqual(await final.json(), updated, 'Rejected writes must leave the revision unchanged')
}

const instance = await startFixture()
try {
  const artifacts = await verifyArtifacts(instance)
  await verifyHttp(instance, artifacts)
  console.log('PASS: five artifacts, read-only HTML, bearer and public routes, 14 local HTTP outcomes')
  if (basic) console.log('BASIC ONLY: advanced contract, SDK, versions and review checks not run')
  else {
    const { verifyPipeline } = await import('./pipeline.mjs')
    await verifyPipeline(artifacts)
  }
} finally {
  await instance.close()
}
