#!/usr/bin/env node
/**
 * build-llms — concatenate the documentation files into `llms-full.txt`.
 *
 * Zero dependencies, Node ESM only. The file list below is fixed and ordered,
 * so two runs on the same sources produce byte-identical output:
 * there are no timestamps, no sizes, no absolute paths and no hashes.
 *
 * Usage:
 *   node scripts/build-llms.mjs          # write llms-full.txt
 *   node scripts/build-llms.mjs --check  # exit 1 if llms-full.txt is stale
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Package root — this file lives in `<root>/scripts/`. */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Concatenation order. Every entry is a path relative to the package root. */
const FILES = [
  'llms.txt',
  'README.md',
  'README-zh.md',
  'AGENTS.md',
  'example/README.md',
  'docs/contract-checks.md',
  'docs/publishing.md',
  'docs/mature-workflow.md',
  'CHANGELOG.md',
]

/** Output path, also relative to the package root. */
const OUTPUT = 'llms-full.txt'

/** Marker written before each file. Forward slashes, root-relative. */
const marker = relPath => `# ===== FILE: ${relPath} =====`

/** Read a source file as LF-only text with trailing blank lines removed. */
function readSource(relPath) {
  const raw = readFileSync(join(ROOT, relPath), 'utf-8')
  return raw.replace(/\r\n/g, '\n').replace(/\s+$/, '')
}

/** Build the full document: marker, body, two blank lines between files. */
function build() {
  const blocks = FILES.map(relPath => `${marker(relPath)}\n${readSource(relPath)}`)
  return `${blocks.join('\n\n\n')}\n`
}

const content = build()
const outPath = join(ROOT, OUTPUT)

if (process.argv.includes('--check')) {
  let current = ''
  try {
    current = readFileSync(outPath, 'utf-8')
  } catch {
    console.error(`${OUTPUT} is missing — run: npm run docs:llms`)
    process.exit(1)
  }
  if (current !== content) {
    console.error(`${OUTPUT} is stale — run: npm run docs:llms`)
    process.exit(1)
  }
  console.log(`${OUTPUT} is up to date (${FILES.length} files).`)
  process.exit(0)
}

writeFileSync(outPath, content, 'utf-8')
console.log(`${OUTPUT} written: ${FILES.length} files, ${content.split('\n').length} lines.`)
