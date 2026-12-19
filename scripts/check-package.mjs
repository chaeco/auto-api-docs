/** Install the exact release tarball in a clean project before publishing it. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = process.env.npm_execpath
assert.ok(cli, 'Run via npm run test:package -- /path/to/package.tgz')
assert.equal(process.argv.length, 3, 'Pass one packed artifact as the only argument')
const archive = resolve(process.argv[2])
const hash = () => createHash('sha256').update(readFileSync(archive)).digest('hex')
const before = hash()
const temp = mkdtempSync(join(tmpdir(), 'api-docs-consumer-'))
const run = (...args) => execFileSync(process.execPath, args, { cwd: temp, stdio: 'inherit' })
try {
  writeFileSync(join(temp, 'package.json'), '{"private":true,"type":"module"}\n')
  run(cli, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', archive)
  const installed = join(temp, 'node_modules/@chaeco/auto-api-docs')
  for (const file of ['CHANGELOG.md', 'README.md', 'README-zh.md', 'llms.txt', 'llms-full.txt',
    'docs/publishing.md', 'docs/contract-checks.md', 'docs/mature-workflow.md', 'dist/route-meta-augmentation.d.ts']) {
    assert.ok(existsSync(join(installed, file)), 'Missing published file ' + file)
  }
  assert.equal(JSON.parse(readFileSync(join(installed, 'package.json'))).version,
    JSON.parse(readFileSync(join(root, 'package.json'))).version)
  run(join(installed, 'scripts/init-skills.js'), 'init-skills', '--dir', temp)
  for (const platform of ['.codex', '.claude']) {
    for (const file of ['SKILL.md', 'REFERENCE.md', 'EXAMPLES.md']) {
      assert.deepEqual(readFileSync(join(temp, platform, 'skills/auto-api-docs', file)),
        readFileSync(join(root, platform, 'skills/auto-api-docs', file)))
    }
  }
  writeFileSync(join(temp, 'check.mjs'), `import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { generateApiDocs, importOpenApi, generateTypeScriptSdk } from '@chaeco/auto-api-docs'
const routes = [{ method: 'GET', path: '/ready', meta: { operationId: 'getReady' } }]
for (const version of ['3.0.3', '3.1.0']) {
  const docs = await generateApiDocs(routes, { openapiVersion: version, htmlTryIt: false })
  assert.equal(docs.openapiSpec.openapi, version)
  assert.ok(docs.html && docs.postman && docs.markdown)
  assert.equal(importOpenApi(docs.openapi.yaml).apiDoc.operations[0].operationId, 'getReady')
  writeFileSync('sdk.ts', generateTypeScriptSdk(importOpenApi(docs.openapi.json).apiDoc))
}
`)
  run('check.mjs')
  writeFileSync(join(temp, 'consumer.ts'), `import { generateApiDocs } from '@chaeco/auto-api-docs'
import { createClient } from './sdk.js'
void generateApiDocs([{ method: 'GET', path: '/ready' }])
const { request } = createClient('https://example.invalid')
void request('getReady', {})
// @ts-expect-error operation does not exist
void request('missing', {})
`)
  run(join(root, 'node_modules/typescript/bin/tsc'), '--strict', '--noEmit', '--target', 'ES2022',
    '--module', 'nodenext', '--lib', 'es2022,dom', 'consumer.ts')
  assert.equal(hash(), before)
  console.log('Installed public types, SDK, docs, agent skills and runtime verified: SHA-256 ' + before)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
