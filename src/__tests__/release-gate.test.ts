import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('offline release gate validates the actual tarball name/version and the exact nonempty changelog section', () => {
  const root = mkdtempSync(join(tmpdir(), 'release-gate-'))
  try {
    mkdirSync(join(root, 'scripts'))
    const script = join(root, 'scripts/check-release.mjs')
    copyFileSync(join(process.cwd(), 'scripts/check-release.mjs'), script)
    const manifest = { name: '@local/example', version: '1.0.1' }
    writeFileSync(join(root, 'package.json'), JSON.stringify(manifest))
    writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ ...manifest, packages: { '': manifest } }))
    const notes = (s: string) => writeFileSync(join(root, 'CHANGELOG.md'), s)
    const run = (tag = 'v1.0.1', name = manifest.name, version = manifest.version) =>
      execFileSync(process.execPath, [script, tag, name, version], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    notes('## [1.0.10]\nother version\n')
    expect(() => run()).toThrow()
    notes('## [1.0.1]\n\n## [1.0.0]\nolder notes')
    expect(() => run()).toThrow()
    notes('## [1.0.1] - 2026-01-01\n\nThe verified release notes.\n')
    expect(run().trim()).toBe('The verified release notes.')
    expect(() => run('main')).toThrow()
    expect(() => run('v1.0.1', '@local/wrong')).toThrow()
    expect(() => run('v1.0.1', manifest.name, '1.0.0')).toThrow()
    writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ ...manifest, version: '1.0.0', packages: { '': manifest } }))
    expect(() => run()).toThrow()
    writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ ...manifest, packages: { '': { ...manifest, version: '1.0.0' } } }))
    expect(() => run()).toThrow()
  } finally { rmSync(root, { recursive: true, force: true }) }
})
