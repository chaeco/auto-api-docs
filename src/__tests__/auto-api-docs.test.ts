import { mkdtempSync, readFileSync, existsSync, readdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { parse } from 'yaml'
import { autoApiDocs } from '../auto-api-docs'
import { createMockApp, basicRoutes } from './fixtures'

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'auto-api-docs-test-'))
}

describe('autoApiDocs plugin', () => {
  it('writes all four formats to the output directory', async () => {
    const outDir = makeTempDir()
    const { app } = createMockApp(basicRoutes)
    await autoApiDocs({ outDir, baseUrl: 'http://test.local' })(app as never)

    expect(existsSync(join(outDir, 'openapi.json'))).toBe(true)
    expect(existsSync(join(outDir, 'openapi.yaml'))).toBe(true)
    expect(existsSync(join(outDir, 'index.html'))).toBe(true)
    expect(existsSync(join(outDir, 'postman-collection.json'))).toBe(true)
    expect(existsSync(join(outDir, 'api.md'))).toBe(true)

    const spec = JSON.parse(readFileSync(join(outDir, 'openapi.json'), 'utf-8'))
    expect(spec.openapi).toBe('3.0.3')
    expect(spec.servers[0].url).toBe('http://test.local')

    const yaml = parse(readFileSync(join(outDir, 'openapi.yaml'), 'utf-8'))
    expect(yaml.openapi).toBe('3.0.3')

    const collection = JSON.parse(readFileSync(join(outDir, 'postman-collection.json'), 'utf-8'))
    expect(collection.variable[0].value).toBe('http://test.local')

    const html = readFileSync(join(outDir, 'index.html'), 'utf-8')
    expect(html).toContain('<!DOCTYPE html>')

    const md = readFileSync(join(outDir, 'api.md'), 'utf-8')
    expect(md).toContain('List all users')
  })

  it('writes a read-only HTML artifact when htmlTryIt is false', async () => {
    const outDir = makeTempDir()
    const { app } = createMockApp(basicRoutes)
    await autoApiDocs({ outDir, formats: { html: true }, htmlTryIt: false, logging: false })({
      $routes: { all: app.$routes.all },
    })
    const html = readFileSync(join(outDir, 'index.html'), 'utf-8')
    expect(html).toContain('List all users')
    expect(html).not.toContain('id="request"')
    expect(html).not.toMatch(/\bfetch\s*\(/)
    expect(readdirSync(outDir)).toEqual(['index.html'])
  })

  it('honors outputs overrides and false to skip', async () => {
    const outDir = makeTempDir()
    const { app } = createMockApp(basicRoutes)
    await autoApiDocs({
      outDir,
      outputs: {
        openapi: { json: 'custom-spec.json', yaml: false },
        html: 'custom.html',
        postman: false,
        markdown: false,
      },
    })(app as never)

    expect(existsSync(join(outDir, 'custom-spec.json'))).toBe(true)
    expect(existsSync(join(outDir, 'custom.html'))).toBe(true)
    expect(existsSync(join(outDir, 'postman-collection.json'))).toBe(false)
    expect(existsSync(join(outDir, 'api.md'))).toBe(false)

    const files = readdirSync(outDir)
    expect(files).toContain('custom-spec.json')
    expect(files).not.toContain('openapi.yaml')
  })

  it('writes only openapi when other formats skipped', async () => {
    const outDir = makeTempDir()
    const { app } = createMockApp(basicRoutes)
    await autoApiDocs({
      outDir,
      outputs: { html: false, postman: false, markdown: false },
    })(app as never)
    const files = readdirSync(outDir)
    expect(files).toEqual(expect.arrayContaining(['openapi.json', 'openapi.yaml']))
    expect(files).not.toContain('index.html')
  })

  it('throws when app.$routes is missing', async () => {
    await expect(autoApiDocs({})({} as never)).rejects.toThrow(
      'app.$routes.all is missing',
    )
  })

  it('throws when app is null', async () => {
    await expect(autoApiDocs()(null as never)).rejects.toThrow(
      'Auto API docs plugin requires an application instance',
    )
  })

  it('forwards logs to onLog', async () => {
    const outDir = makeTempDir()
    const { app } = createMockApp(basicRoutes)
    const messages: string[] = []
    await autoApiDocs({
      outDir,
      onLog: (level, message) => messages.push(`[${level}] ${message}`),
    })(app as never)
    expect(messages.some(m => m.includes('API documentation generated'))).toBe(true)
    expect(messages.some(m => m.includes('openapi.json'))).toBe(true)
  })
})
