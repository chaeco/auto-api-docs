#!/usr/bin/env node
/**
 * init-skills — Copy auto-api-docs AI skills into the target project.
 *
 * Usage:
 *   npx @chaeco/auto-api-docs init-skills            # copies to cwd
 *   npx @chaeco/auto-api-docs init-skills ./my-app   # copies to ./my-app
 *   npx @chaeco/auto-api-docs init-skills --force    # refresh existing copies
 *   npx @chaeco/auto-api-docs init-skills --dir ./my-app --force
 *
 * Copies:
 *   .claude/skills/auto-api-docs/  →  <target>/.claude/skills/auto-api-docs/
 *   .codex/skills/auto-api-docs/   →  <target>/.codex/skills/auto-api-docs/
 */

import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILL_NAME = 'auto-api-docs'
const PLATFORMS = ['.claude', '.codex']

/**
 * `npx <pkg> init-skills` forwards the subcommand as an argument, and npm
 * scripts may forward their own name — neither is a target directory.
 */
const SUBCOMMAND_WORDS = new Set(['init-skills', 'init', 'skills', 'install'])

const args = process.argv.slice(2)
let force = false
let targetArg
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--force' || arg === '-f' || arg === '--update') {
    force = true
    continue
  }
  if (arg === '--dir') {
    targetArg = args[++i] ?? targetArg
    continue
  }
  if (SUBCOMMAND_WORDS.has(arg)) continue
  if (!arg.startsWith('-') && targetArg === undefined) targetArg = arg
}

/** Path to the installed package root (where package.json lives). */
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const pkgRoot = resolve(__dirname, '..')

/** Target project root — CLI arg or cwd. */
const targetRoot = resolve(targetArg ?? process.cwd())

for (const platform of PLATFORMS) {
  const src = join(pkgRoot, platform, 'skills', SKILL_NAME)
  const dest = join(targetRoot, platform, 'skills', SKILL_NAME)

  if (!existsSync(src)) {
    console.warn(`⚠  Source not found: ${src} — skipping ${platform}`)
    continue
  }

  if (existsSync(dest)) {
    if (!force) {
      console.log(`⏭  ${platform} skill already exists: ${dest} (use --force to refresh)`)
      continue
    }
    rmSync(dest, { recursive: true, force: true })
  }

  mkdirSync(join(targetRoot, platform, 'skills'), { recursive: true })
  cpSync(src, dest, { recursive: true })

  const files = ['SKILL.md', 'REFERENCE.md', 'EXAMPLES.md']
    .filter(f => existsSync(join(dest, f)))
    .join(', ')

  console.log(`✅ ${platform}/skills/${SKILL_NAME}/ → ${dest}  (${files})`)
}

console.log('\nDone. AI tools in this project can now use the auto-api-docs skill.')
