/** Opt-in browser acceptance. Requires the local Ego Lite CLI; no install or fallback. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { book, credits, edit, updated } from './contract.mjs'
import { marker, startFixture } from './fixture.mjs'

// Serialized into Ego's Node runtime. Only the fixed catalog and this run's loopback URL cross over.
async function exercise(p, base, sample) {
  const assert = (await import('node:assert/strict')).default
  await p.cdp('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  })
  await p.goto(base + '/')
  await p.waitForSelector('#sidebar a[href="#op-getBook"]')
  const shown = await p.evaluate(() => {
    const examples = {}
    for (const op of document.querySelectorAll('details.op')) {
      const byStatus = {}
      for (const row of op.querySelectorAll('tr')) {
        const example = row.querySelector('[data-example]')
        const status = row.cells[0]?.textContent
        if (example && /^[1-5]\d\d$/.test(status)) byStatus[status] = JSON.parse(example.textContent)
      }
      examples[op.id.slice(3)] = byStatus
    }
    return examples
  })
  assert.deepEqual(shown, sample.examples)

  const value = selector => p.evaluate(s => document.querySelector(s)?.value, selector)
  const open = async id => {
    const root = '#op-' + id
    await p.click('#sidebar a[href="' + root + '"]')
    await p.click(root + ' .try')
    assert.equal(await value('#server'), base)
  }
  const close = async () => {
    await p.click('#request .close')
    await p.waitForFunction(() => !document.querySelector('#request').open)
  }
  const authorize = async () => {
    await p.selectOption('#scheme', { label: 'bearerAuth (Bearer)' })
    await p.fill('#credentials input', sample.marker)
    await p.fill('#params [data-key=id]', sample.book.id)
  }
  const preview = async (method, suffix, protectedOp) => {
    await p.click('#curl')
    const curl = await value('#snippet')
    assert.ok(curl.startsWith("curl -X '" + method + "' '" + base + suffix + "'"))
    assert.equal(curl.includes('authorization: REDACTED'), protectedOp)
    assert.equal(curl.includes('content-type: application/json'), method === 'PATCH')
    const payload = /--data-raw '([^']+)'/.exec(curl)
    if (method === 'PATCH') {
      assert.ok(payload)
      const redacted = Object.fromEntries(Object.keys(sample.edit).map(key => [key, 'REDACTED']))
      assert.deepEqual(JSON.parse(payload[1]), redacted)
    } else assert.equal(payload, null)
    assert.ok(!curl.includes(sample.marker) && !curl.includes(sample.book.id) && !curl.includes(sample.edit.title))
  }
  const send = async (status, expected) => {
    await p.click('#send')
    await p.waitForFunction(code => document.querySelector('#outcome').textContent.startsWith('HTTP ' + code + ' '), status)
    const data = await p.evaluate(() => JSON.parse(document.querySelector('#output').textContent))
    assert.deepEqual(data, expected)
  }

  await open('getBook')
  await authorize()
  await p.selectOption('#environment', { label: 'Preview alias' })
  assert.equal(await value('#credentials input'), '')
  assert.equal(await value('#server'), base + '/preview')
  await p.fill('#credentials input', sample.marker)
  await p.selectOption('#params [data-key=includeCredits]', 'true')
  await preview('GET', '/preview/books/REDACTED?includeCredits=REDACTED', true)
  await send(200, { ...sample.book, ...sample.credits })
  await close()
  await open('health')
  assert.equal(await p.evaluate(() => document.querySelectorAll('#credentials input').length), 0)
  await preview('GET', '/health', false)
  await send(200, { ready: true })
  await close()
  await open('renameBook')
  await authorize()
  await p.selectOption('#example', { value: '0' })
  assert.equal(await value('#body-fields [data-key=title]'), sample.edit.title)
  assert.equal(await value('#body-fields [data-key=revision]'), String(sample.edit.revision))
  await preview('PATCH', '/books/REDACTED', true)
  await send(200, sample.updated)
  await send(409, { error: 'Reload the current revision' })
  await close()
  await p.goto(base + '/reference')
  await p.waitForSelector('#op-renameBook')
  assert.equal(await p.evaluate(() => document.querySelectorAll('#send,#request,.try').length), 0)
}

async function ego(code) {
  try {
    const { stdout, stderr } = await promisify(execFile)('ego-browser', ['nodejs', '-e', code], { timeout: 60000 })
    // Ego Lite may emit script console output on stderr even on success.
    return [stdout, stderr].join('\n').trim()
  } catch (error) {
    throw new Error(error.stderr?.trim() || 'Install Ego Lite locally and put ego-browser on PATH.')
  }
}

const fixture = await startFixture()
try {
  const examples = {}
  for (const path of Object.values(fixture.docs.openapiSpec.paths)) {
    for (const op of Object.values(path)) {
      examples[op.operationId] = Object.fromEntries(Object.entries(op.responses).map(([status, res]) =>
        [status, res.content['application/json'].example],
      ))
    }
  }
  const sample = { marker, book, credits, edit, updated, examples }
  const base = JSON.stringify(fixture.baseUrl)
  const spaceName = JSON.stringify('Local catalog ' + fixture.baseUrl)
  const result = await ego(
    'const t=await createTaskSpace(' + spaceName + ');' +
    'await (' + exercise.toString() + ')(t.page("p1"),' + base + ',' + JSON.stringify(sample) + ');' +
    'console.log("CATALOG_OK " + t.spaceId)',
  )
  const id = /^CATALOG_OK (\d+)$/m.exec(result)?.[1]
  assert.ok(id, 'Ego did not report a completed catalog check')
  await ego('const t=await useTaskSpace(' + spaceName + ');await t.finish({keep:[]})')
  console.log('PASS: HTML status examples, redacted cURL, auth reset, public GET, update, conflict and read-only reference')
} finally {
  await fixture.close()
}
