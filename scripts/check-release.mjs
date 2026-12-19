#!/usr/bin/env node
/** Offline preflight: the pushed tag, locked manifest, packed artifact and actual release notes must agree. */
import { readFileSync } from 'node:fs'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const [tag, packedName, packedVersion] = process.argv.slice(2)
if (tag !== 'v' + pkg.version || packedVersion !== pkg.version || packedName !== pkg.name ||
    lock.name !== pkg.name || lock.version !== pkg.version ||
    lock.packages?.['']?.version !== pkg.version || lock.packages?.['']?.name !== pkg.name) {
  throw new Error('Release blocked: tag, lockfile and packed package name/version must match ' + pkg.name + '@' + pkg.version)
}
const lines = read('CHANGELOG.md').split(/\r?\n/)
const index = lines.findIndex(line => /^##\s+\[?([^\]\s]+)\]?(?:\s|$)/.exec(line)?.[1] === pkg.version)
const rest = lines.slice(index + 1)
const boundary = rest.findIndex(line => /^##\s/.test(line))
const notes = rest.slice(0, boundary < 0 ? undefined : boundary).join('\n').trim()
if (index < 0 || !notes) throw new Error('Release blocked: add nonempty CHANGELOG.md notes for ' + pkg.version)
console.log(notes)
