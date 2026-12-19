#!/usr/bin/env node
/** Local files only. Use stdout redirection to create snapshots after human review. */
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { checkOpenApi, snapshotOpenApi } from '../dist/index.js'

const usage = 'Usage: node scripts/check-contract.mjs CURRENT [--baseline PREVIOUS] [--snapshot EXPECTED] [--fail-on-warnings] [--json] [--print-snapshot]'
const args = process.argv.slice(2)
const json = args.includes('--json')

function options() {
  const flags = new Set()
  const files = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (!arg.startsWith('-') && files.current === undefined) files.current = arg
    else if (flags.has(arg)) throw Error(usage)
    else if (arg === '--baseline' || arg === '--snapshot') {
      const file = args[++i]
      if (!file || file.startsWith('-')) throw Error(usage)
      files[arg.slice(2)] = file
      flags.add(arg)
    } else if (['--json', '--print-snapshot', '--fail-on-warnings'].includes(arg)) flags.add(arg)
    else throw Error(usage)
  }
  if (!files.current || (flags.has('--print-snapshot') && (json || files.snapshot))) throw Error(usage)
  return { files, flags }
}

function read(file) {
  return readFileSync(file, 'utf8')
}

function parseFile(file) {
  const value = parse(read(file), { maxAliasCount: 100, uniqueKeys: true, prettyErrors: false })
  if (value === undefined || value === null) throw Error('Empty document.')
  return value
}

if (args.length === 1 && args[0] === '--help') console.log(usage)
else try {
  const { files, flags } = options()
  const current = parseFile(files.current)
  const report = checkOpenApi(current, {
    baseline: files.baseline ? parseFile(files.baseline) : undefined,
    snapshot: files.snapshot ? read(files.snapshot) : undefined,
    failOnWarnings: flags.has('--fail-on-warnings'),
  })
  if (json) console.log(JSON.stringify(report, null, 2))
  else {
    for (const d of report.diagnostics) {
      console.error('%s %s %s: %s', d.severity, d.code, JSON.stringify(d.pointer), JSON.stringify(d.message))
    }
    console.error('Offline subset: %d error(s), %d warning(s).', report.errors, report.warnings)
    if (report.ok && flags.has('--print-snapshot')) process.stdout.write(snapshotOpenApi(current))
  }
  if (!report.ok) process.exitCode = 1
} catch (err) {
  // Avoid echoing source context or token-bearing examples from a YAML parser.
  const message = err?.message === usage ? usage : 'Check the local input files and JSON/YAML syntax.'
  if (json) console.log(JSON.stringify({ok: false, error: 'input', message}))
  else console.error(message)
  process.exitCode = 2
}
