import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizeRoutes, buildApiDoc } from '../normalize-routes'
import { buildOpenApiSpec } from '../openapi'
import { generateMarkdown } from '../markdown'
import { generateHtml } from '../html'
import { generateApiDocs } from '../generate'
import { autoApiDocs } from '../auto-api-docs'
import { convertPath, extractPathParams } from '../parse-path'
import { matchesFilter } from '../matches-filter'
import { groupByPath } from '../group-routes'
import { buildPostmanCollection } from '../postman'
import { z } from 'zod'

async function specFor(routes: Parameters<typeof normalizeRoutes>[0], options = {}) {
  const { operations, warnings } = await normalizeRoutes(routes, options)
  return { spec: buildOpenApiSpec(buildApiDoc(operations, options)), operations, warnings }
}

describe('queryParams classification', () => {
  it('expands a plain JSON Schema into individual query parameters', async () => {
    const { operations } = await normalizeRoutes(
      [
        {
          method: 'GET',
          path: '/api/search',
          meta: {
            queryParams: {
              type: 'object',
              required: ['q'],
              properties: { q: { type: 'string' }, page: { type: 'integer' } },
            },
          },
        },
      ],
      {},
    )
    expect(operations[0].parameters).toEqual([
      { name: 'q', in: 'query', required: true, schema: { type: 'string' } },
      { name: 'page', in: 'query', required: false, schema: { type: 'integer' } },
    ])
  })

  it('keeps treating a param map whose parameter is named "type" as a map', async () => {
    const { operations } = await normalizeRoutes(
      [
        {
          method: 'GET',
          path: '/api/items',
          meta: { queryParams: { type: { type: 'string', required: true }, page: { type: 'integer' } } },
        },
      ],
      {},
    )
    expect(operations[0].parameters).toEqual([
      { name: 'type', in: 'query', required: true, schema: { type: 'string' } },
      { name: 'page', in: 'query', required: false, schema: { type: 'integer' } },
    ])
  })

  it('warns when a query schema has no properties', async () => {
    const { operations, warnings } = await normalizeRoutes(
      [{ method: 'GET', path: '/api/x', meta: { queryParams: { type: 'object' } } }],
      {},
    )
    expect(operations[0].parameters).toEqual([])
    expect(warnings.some(w => w.includes('no "properties"'))).toBe(true)
  })
})

describe('meta handling', () => {
  it('never leaks requiresAuth into the OpenAPI operation', async () => {
    const { spec } = await specFor([
      { method: 'GET', path: '/api/x', requiresAuth: true, meta: { requiresAuth: true, description: 'd' } },
    ])
    const op = spec.paths['/api/x'].get
    expect(op.security).toEqual([{ bearerAuth: [] }])
    expect(op.requiresAuth).toBeUndefined()
  })

  it('honors meta.requiresAuth when the bare array has no route-level flag', async () => {
    const { operations } = await normalizeRoutes(
      [{ method: 'GET', path: '/api/x', meta: { requiresAuth: true } }],
      {},
    )
    expect(operations[0].requiresAuth).toBe(true)
  })

  it('passes only x- extension keys through and warns about the rest', async () => {
    const { spec, warnings } = await specFor([
      { method: 'GET', path: '/api/x', meta: { 'x-scopes': ['read'], permissions: ['admin'], parameters: [] } },
    ])
    expect(spec.paths['/api/x'].get['x-scopes']).toEqual(['read'])
    expect(spec.paths['/api/x'].get.permissions).toBeUndefined()
    expect(spec.paths['/api/x'].get.parameters).toBeUndefined()
    expect(warnings.some(w => w.includes('permissions'))).toBe(true)
  })

  it('does not mutate a schema object shared between routes', async () => {
    const shared = { type: 'string' }
    await normalizeRoutes(
      [
        { method: 'GET', path: '/api/a/:id', meta: { pathParams: { id: { schema: shared, format: 'uuid' } } } },
        { method: 'GET', path: '/api/b/:id', meta: { pathParams: { id: { schema: shared } } } },
      ],
      {},
    )
    expect(shared).toEqual({ type: 'string' })
  })
})

describe('route shape handling', () => {
  it.each([true, false])('names the actual OpenAPI winner after sort=%s', async sort => {
    const { spec, warnings } = await specFor([
      { method: 'GET', path: '/u/{id}', meta: { summary: 'braces' } },
      { method: 'GET', path: '/u/:id', meta: { summary: 'colon' } },
    ], { sort })
    expect(spec.paths['/u/{id}'].get.summary).toBe(sort ? 'colon' : 'braces')
    const winner = sort ? '/u/:id' : '/u/{id}'
    expect(warnings).toContainEqual(expect.stringContaining('collides with "GET ' + winner + '"'))
  })

  it('warns about paths that collide after OpenAPI conversion and keeps the first', async () => {
    const { spec, warnings } = await specFor([
      { method: 'GET', path: '/api/u/:id', meta: { summary: 'by :id' } },
      { method: 'GET', path: '/api/u/{id}', meta: { summary: 'by {id}' } },
    ])
    expect(spec.paths['/api/u/{id}'].get.summary).toBe('by :id')
    expect(warnings.some(w => w.includes('collides'))).toBe(true)
  })

  it('rejects a single route object with an actionable error', async () => {
    await expect(generateApiDocs({ method: 'GET', path: '/x' } as never)).rejects.toThrow(
      'got a single route object',
    )
  })

  it('rejects non-route input with the documented error', async () => {
    await expect(generateApiDocs('nope' as never)).rejects.toThrow('no routes found')
    await expect(generateApiDocs(42 as never)).rejects.toThrow('no routes found')
  })

  it('warns when every route is filtered out', async () => {
    const docs = await generateApiDocs(
      [{ method: 'GET', path: '/api/x', meta: { tags: ['Internal'] } }],
      { includeTags: ['Public'], formats: { openapi: true } },
    )
    expect(docs.stats.total).toBe(0)
    expect(docs.openapiSpec!.paths).toEqual({})
    expect(docs.warnings.some(w => w.includes('filtered out'))).toBe(true)
  })

  it('sorts case-sensitively and deterministically (no localeCompare)', async () => {
    const { operations } = await normalizeRoutes(
      [
        { method: 'GET', path: '/api/z' },
        { method: 'GET', path: '/api/A' },
      ],
      {},
    )
    expect(operations.map(o => o.path)).toEqual(['/api/A', '/api/z'])
  })
})

describe('path conversion', () => {
  it('collects mixed placeholders once in path order, not regex quantifiers', () => {
    expect(extractPathParams('/{org}/*/:year(\\d{4})/:name([a-z]*)/:org')).toEqual([
      'org', 'wildcard', 'year', 'name',
    ])
  })

  it('rewrites the same parameters to usable Postman URL variables', async () => {
    const docs = await generateApiDocs([
      { method: 'GET', path: '/{org}/:year(\\d{4})/:id?/*' },
    ])
    const request = JSON.parse(docs.postman!).item[0].item[0].request
    expect(request.url.raw).toBe('{{baseUrl}}/:org/:year/:id/:wildcard')
    expect(request.url.path).toEqual([':org', ':year', ':id', ':wildcard'])
    expect(request.url.variable.map(({ key }: { key: string }) => key)).toEqual([
      'org', 'year', 'id', 'wildcard',
    ])
  })

  it('handles optional, constrained, brace and splat parameters', () => {
    expect(convertPath('/api/u/:id?')).toBe('/api/u/{id}')
    expect(convertPath('/api/u/:id(\\d+)')).toBe('/api/u/{id}')
    expect(convertPath('/api/u/{id}')).toBe('/api/u/{id}')
    expect(convertPath('/api/files/*')).toBe('/api/files/{wildcard}')
    expect(extractPathParams('/api/u/:id?/:other(\\d+)/{third}/*')).toEqual([
      'id',
      'other',
      'third',
      'wildcard',
    ])
  })
})

describe('filters', () => {
  it('matches braces and colons symmetrically, including method-specific subpaths', () => {
    expect(matchesFilter('/users/{id}', 'GET', '/users/{id}')).toBe(true)
    expect(matchesFilter('/users/{id}', 'GET', '/users/:id')).toBe(true)
    expect(matchesFilter('/users/{id}/posts/', 'GET', 'GET /users/:id/*')).toBe(true)
    expect(matchesFilter('/users/{id}/posts', 'POST', 'GET /users/:id/*')).toBe(false)
    expect(matchesFilter('/users/{id}', 'GET', '/users/:other')).toBe(false)
    expect(matchesFilter('/', 'GET', '/*')).toBe(false)
    expect(matchesFilter('/users', 'GET', '/*')).toBe(true)
  })

  it('ignores a trailing slash', () => {
    expect(matchesFilter('/api/users/', 'GET', '/api/users')).toBe(true)
    expect(matchesFilter('/api/users', 'GET', '/api/users/')).toBe(true)
    expect(matchesFilter('/api/admin/a', 'GET', '/api/admin/*')).toBe(true)
    expect(matchesFilter('/api/admin', 'GET', '/api/admin/*')).toBe(false)
    expect(matchesFilter('/api/users', 'post', 'POST /api/users')).toBe(true)
    expect(matchesFilter('/api/users/:id', 'GET', '/api/users/{id}')).toBe(true)
    expect(matchesFilter('/api/users/:id', 'GET', '  /api/users/:id  ')).toBe(true)
  })
})

describe('path grouping', () => {
  it('ignores a shared first segment so groups are meaningful', () => {
    const ops = [
      { path: '/api/users' },
      { path: '/api/auth/login' },
      { path: '/api', method: 'GET' },
    ] as never
    const groups = groupByPath(
      ops.map((o: any) => ({
        method: 'GET',
        path: o.path,
        openapiPath: o.path,
        summary: '',
        tags: [],
        operationId: '',
        deprecated: false,
        requiresAuth: false,
        parameters: [],
        responses: [],
      })),
    )
    // '/api' has no second segment, so it lands in the documented 'Default' group.
    expect(groups.map(g => g.name).sort()).toEqual(['Default', 'auth', 'users'])
  })
})

describe('markdown output', () => {
  const doc = (routes: Parameters<typeof normalizeRoutes>[0]) =>
    normalizeRoutes(routes, {}).then(({ operations }) => buildApiDoc(operations, {}))

  it('escapes table-breaking characters', async () => {
    const md = generateMarkdown(
      await doc([
        {
          method: 'GET',
          path: '/api/p',
          meta: {
            queryParams: { q: { type: 'string', description: 'a | b\nline2' } },
            responses: { '200': { description: 'ok | fine' } },
          },
        },
      ]),
      'tag',
    )
    expect(md).toContain('| q | query | No | a \\| b<br>line2 |')
    expect(md).toContain('| 200 | ok \\| fine |')
    // No unescaped pipe may split the row.
    expect(md).not.toContain('| a | b')
  })

  it('builds working anchors for CJK headings', async () => {
    const md = generateMarkdown(
      await doc([{ method: 'GET', path: '/api/报表', meta: { tags: ['报表'] } }]),
      'tag',
    )
    expect(md).toContain('## 报表')
    expect(md).toContain('- [报表](#报表)')
    expect(md).not.toContain('](#)')
  })
  it('keeps a single operation heading per method even when paths repeat', async () => {
    const md = generateMarkdown(
      await doc([
        { method: 'GET', path: '/api/users', meta: { tags: ['Users'] } },
        { method: 'POST', path: '/api/users', meta: { tags: ['Users'] } },
      ]),
      'tag',
    )
    expect(md).toContain('#### `GET /api/users`')
    expect(md).toContain('#### `POST /api/users`')
    // Path headings would duplicate the path shown in every operation heading.
    expect(md).not.toContain('### /api/users')
  })
})

describe('html output', () => {
  it('does not duplicate the document as a JSON payload', async () => {
    const { operations } = await normalizeRoutes(
      Array.from({ length: 50 }, (_, i) => ({ method: 'GET', path: `/api/u/${i}` })),
      {},
    )
    const html = generateHtml(buildApiDoc(operations, {}), 'tag')
    expect(html).not.toContain('const API =')
    // 50 operations × ~200 bytes of markup; a duplicated payload would double it.
    expect(html.length).toBeLessThan(50 * 1200)
  })
})

describe('writes', () => {
  it('creates nested directories for custom output paths', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'aad-nested-'))
    await autoApiDocs({
      outDir,
      outputs: { markdown: 'nested/deep/api.md', openapi: { json: 'spec/api.json', yaml: false }, html: false, postman: false },
    })({ $routes: { all: [{ method: 'GET', path: '/api/x' }] } })
    expect(existsSync(join(outDir, 'nested', 'deep', 'api.md'))).toBe(true)
    expect(existsSync(join(outDir, 'spec', 'api.json'))).toBe(true)
  })

  it('logs post-filter stats and warnings', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'aad-log-'))
    const messages: string[] = []
    await autoApiDocs({
      outDir,
      includeTags: ['Public'],
      onLog: (level, message) => messages.push(`[${level}] ${message}`),
    })({
      $routes: { all: [{ method: 'GET', path: '/api/x', meta: { tags: ['Internal'] } }] },
    })
    expect(messages.some(m => m.includes('[warn]') && m.includes('filtered out'))).toBe(true)
    expect(messages.some(m => m.includes('Total: 0 endpoints'))).toBe(true)
  })

  it('only builds the formats that will be written', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'aad-formats-'))
    const messages: string[] = []
    await autoApiDocs({
      outDir,
      outputs: { html: false, postman: false, markdown: false },
      onLog: (_level, message) => messages.push(message),
    })({ $routes: { all: [{ method: 'GET', path: '/api/x' }] } })

    const formatsLine = messages.find(m => m.includes('Formats:'))
    expect(formatsLine).toContain('openapi')
    expect(formatsLine).not.toContain('html')
    expect(formatsLine).not.toContain('postman')
  })

  it('skips OpenAPI generation when both files are disabled', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'aad-openapi-off-'))
    const messages: string[] = []
    await autoApiDocs({
      outDir,
      outputs: { openapi: { json: false, yaml: false }, postman: false, markdown: false },
      onLog: (_level, message) => messages.push(message),
    })({ $routes: { all: [{ method: 'GET', path: '/api/x' }] } })

    const formatsLine = messages.find(m => m.includes('Formats:'))
    expect(formatsLine).toContain('html')
    expect(formatsLine).not.toContain('openapi')
  })

  it('falls back to the conventional filename for a blank custom path', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'aad-blank-path-'))
    await autoApiDocs({
      outDir,
      outputs: { markdown: '   ', html: false, postman: false, openapi: false },
    })({ $routes: { all: [{ method: 'GET', path: '/api/x' }] } })
    expect(existsSync(join(outDir, 'api.md'))).toBe(true)
  })

  it('reports the path when the output directory cannot be created', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aad-bad-out-'))
    const file = join(dir, 'not-a-directory')
    writeFileSync(file, 'x', 'utf-8')
    await expect(
      autoApiDocs({ outDir: file })({ $routes: { all: [{ method: 'GET', path: '/api/x' }] } }),
    ).rejects.toThrow(/failed to create output directory/)
  })
})

describe('init-skills bin', () => {
  const repoRoot = process.cwd()

  it('does not treat its own subcommand as the target directory', () => {
    const target = mkdtempSync(join(tmpdir(), 'aad-skills-'))
    execFileSync(process.execPath, [join(repoRoot, 'scripts', 'init-skills.js'), 'init-skills'], {
      cwd: target,
      stdio: 'pipe',
    })
    expect(existsSync(join(target, '.claude', 'skills', 'auto-api-docs', 'SKILL.md'))).toBe(true)
    expect(existsSync(join(target, 'init-skills'))).toBe(false)
  })

  it('refreshes existing copies with --force', () => {
    const target = mkdtempSync(join(tmpdir(), 'aad-skills-force-'))
    const args = [join(repoRoot, 'scripts', 'init-skills.js'), '--force']
    execFileSync(process.execPath, args, { cwd: target, stdio: 'pipe' })

    const skillFile = join(target, '.claude', 'skills', 'auto-api-docs', 'SKILL.md')
    const original = readFileSync(skillFile, 'utf-8')
    writeFileSync(skillFile, 'stale', 'utf-8')

    execFileSync(process.execPath, args, { cwd: target, stdio: 'pipe' })
    expect(readFileSync(skillFile, 'utf-8')).toBe(original)
  })
})


describe('recursive schemas', () => {
  it('lifts converter-local $refs into components.schemas and drops $schema', async () => {
    const node = z.lazy(() => z.object({ name: z.string(), children: z.array(node).optional() }))
    const docs = await generateApiDocs(
      [{ method: 'POST', path: '/api/tree', meta: { requestBody: z.object({ root: node }) } }],
      { formats: { openapi: true, markdown: true } },
    )

    const spec = docs.openapiSpec as any
    const schema = spec.paths['/api/tree'].post.requestBody.content['application/json'].schema
    expect(schema.$schema).toBeUndefined()

    const ref = schema.properties.root.properties.children.items.$ref
    expect(ref).toMatch(/^#\/components\/schemas\//)
    const name = ref.split('/').pop()
    const lifted = spec.components.schemas[name]
    expect(lifted).toBeDefined()
    // The component keeps the recursion, now document-relative.
    expect(lifted.properties.children.items.$ref).toBe(`#/components/schemas/${name}`)
    expect(JSON.stringify(spec)).not.toContain('"#/properties/')
  })
})

describe('document metadata', () => {
  it('normalizes baseUrl and falls back for empty title/version', async () => {
    const { operations } = await normalizeRoutes([{ method: 'GET', path: '/api/x' }], {})
    const doc = buildApiDoc(operations, { baseUrl: 'https://api.test/', title: '   ', version: '' })
    expect(doc.baseUrl).toBe('https://api.test')
    expect(doc.info.title).toBe('API Documentation')
    expect(doc.info.version).toBe('1.0.0')
  })

  it('keeps a baseUrl path prefix and drops only trailing slashes', () => {
    expect(buildApiDoc([], { baseUrl: 'https://api.test/v1/' }).baseUrl).toBe('https://api.test/v1')
    expect(buildApiDoc([], { baseUrl: '/' }).baseUrl).toBe('http://localhost:3000')
  })
})

describe('response statuses', () => {
  it('trims valid codes and warns about codes OpenAPI does not allow', async () => {
    const { operations, warnings } = await normalizeRoutes(
      [{ method: 'GET', path: '/api/x', meta: { responses: { ' 200 ': { description: 'ok' }, ok: { description: 'bad' } } } }],
      {},
    )
    expect(operations[0].responses.map(r => r.status)).toEqual(['200', 'ok'])
    expect(warnings.some(w => w.includes('"ok"') && w.includes('not a valid OpenAPI status'))).toBe(true)
  })
})

describe('prototype-safe copying', () => {
  it('ignores __proto__ and constructor keys in author metadata', async () => {
    const query = JSON.parse('{"__proto__":{"polluted":true},"q":{"type":"string"},"constructor":{"type":"string"}}')
    const { operations } = await normalizeRoutes(
      [{ method: 'GET', path: '/api/x', meta: { queryParams: query, 'x-ok': 1 } }],
      {},
    )
    expect(operations[0].parameters.map(p => p.name)).toEqual(['q'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(operations[0].extra).toEqual({ 'x-ok': 1 })
  })
})

describe('postman body modes', () => {
  it('uses the MIME type independently of charset and boundary parameters', async () => {
    const form = await collectionFor('Application/X-Www-Form-Urlencoded; charset=UTF-8', {
      type: 'object', properties: { name: { type: 'string', example: 'Ada' } },
    })
    expect(form.body).toEqual({
      mode: 'urlencoded', urlencoded: [{ key: 'name', value: 'Ada', type: 'text' }],
    })
    const upload = await collectionFor('multipart/form-data; boundary=json-parts', { type: 'object' })
    expect(upload.body.mode).toBe('formdata')
    expect(upload.header).toEqual([])
  })

  const collectionFor = async (contentType: string, schema: Record<string, unknown>) => {
    const { operations } = await normalizeRoutes(
      [{ method: 'POST', path: '/api/x', meta: { requestBody: { schema, contentType } } }],
      {},
    )
    const collection = buildPostmanCollection(buildApiDoc(operations, {}), 'tag')
    return (collection.item as any[])[0].item[0].request
  }

  it('uses urlencoded fields for form bodies', async () => {
    const request = await collectionFor('application/x-www-form-urlencoded', {
      type: 'object',
      properties: { name: { type: 'string' }, age: { type: 'integer' } },
    })
    expect(request.body).toEqual({
      mode: 'urlencoded',
      urlencoded: [
        { key: 'name', value: '', type: 'text' },
        { key: 'age', value: '0', type: 'text' },
      ],
    })
    expect(request.header).toEqual([])
  })

  it('uses formdata without a manual Content-Type for multipart bodies', async () => {
    const request = await collectionFor('multipart/form-data', {
      type: 'object',
      properties: { file: { type: 'string' } },
    })
    expect(request.body.mode).toBe('formdata')
    expect(request.header).toEqual([])
  })

  it('turns binary multipart properties into file fields', async () => {
    const request = await collectionFor('multipart/form-data', {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' }, caption: { type: 'string' } },
    })
    expect(request.body.formdata).toEqual([
      { key: 'file', type: 'file', src: [] },
      { key: 'caption', value: '', type: 'text' },
    ])
  })

  it('uses raw text for non-JSON media types', async () => {
    const request = await collectionFor('text/plain', { type: 'string' })
    expect(request.body).toEqual({ mode: 'raw', raw: '', options: { raw: { language: 'text' } } })
    expect(request.header).toContainEqual({ key: 'Content-Type', value: 'text/plain' })
  })

  it('uses the first union branch for a JSON example', async () => {
    const request = await collectionFor('application/json', {
      oneOf: [{ type: 'object', properties: { a: { type: 'string' } } }, { type: 'string' }],
    })
    expect(JSON.parse(request.body.raw)).toEqual({ a: '' })
  })
})

describe('route method hygiene', () => {
  it('trims method/path and warns about non-standard methods', async () => {
    const { operations, warnings } = await normalizeRoutes(
      [
        { method: ' get ', path: ' /api/x ' },
        { method: 'PROPFIND', path: '/api/y' },
      ],
      {},
    )
    expect(operations.map(o => `${o.method} ${o.path}`)).toEqual(['GET /api/x', 'PROPFIND /api/y'])
    expect(warnings.some(w => w.includes('Non-standard HTTP method'))).toBe(true)
  })
})

describe('injected zod converter', () => {
  it('rejects a converter that does not return a JSON Schema object', async () => {
    await expect(
      normalizeRoutes(
        [{ method: 'POST', path: '/api/x', meta: { requestBody: z.object({}) } }],
        { zodToJsonSchema: (() => 'not-a-schema') as never },
      ),
    ).rejects.toThrow(/must return a JSON Schema object/)
  })
})

describe('zod param shorthand', () => {
  it('accepts a bare zod schema for path and query params', async () => {
    const { operations } = await normalizeRoutes(
      [
        {
          method: 'GET',
          path: '/api/x/:id',
          meta: { pathParams: { id: z.string().uuid() }, queryParams: { q: z.string().uuid() } },
        },
      ],
      {},
    )
    expect(operations[0].parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      { name: 'q', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
    ])
  })
})
