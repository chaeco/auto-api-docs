# Auto API Docs — Examples

Sections 1–9 show application fragments. For a standalone, in-memory example see section 10. Examples using the contract APIs require @chaeco/auto-api-docs 0.1.0 or later.

## 1. Minimal setup

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

const app = new YourFramework()
app.extend(autoRouter({ dir: './controllers', prefix: '/api' }))
app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
```

Output: `docs/openapi.json`, `docs/openapi.yaml`, `docs/index.html`, `docs/postman-collection.json`, `docs/api.md`.

For a public read-only preview, keep HTML enabled and set `htmlTryIt: false`:

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'

const preview = await generateApiDocs(app, { formats: { html: true }, htmlTryIt: false })
```

In a built checkout, run `node example/try-it.mjs` to try the interactive version locally. Use GET /books/b-42 and POST /loans with `{"bookId":"b-42"}`. No credentials required.

## 2. zod body + responses

```typescript
import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

const LoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
})

export default createHandler(
  async (ctx) => {
    const result = LoginSchema.safeParse(ctx.req?.body ?? {})
    if (!result.success) { ctx.res.status = 400; return }
    ctx.res.body = { token: 'jwt' }
  },
  {
    summary: 'User login',
    tags: ['Auth'],
    requestBody: { schema: LoginSchema, description: 'Credentials' },
    responses: {
      '200': { description: 'OK', schema: z.object({ token: z.string() }) },
      '400': { description: 'Validation failed' },
      '401': { description: 'Invalid credentials' },
    },
  },
)
```

## 3. Path + query params

```typescript
export default createHandler(
  async (ctx) => { /* ... */ },
  {
    summary: 'List posts',
    tags: ['Posts'],
    pathParams: {
      userId: { type: 'integer', description: 'The user ID' },
    },
    queryParams: {
      limit: { type: 'integer', description: 'Page size', default: 20 },
      tag: { type: 'string', description: 'Filter by tag' },
    },
    responses: {
      '200': { description: 'Posts', schema: { type: 'array', items: { type: 'object' } } },
    },
  },
)
```

## 4. Auth triggers bearerAuth

Use `meta.requiresAuth: true` for documentation with auto-router 0.4+. A legacy route-level `requiresAuth` flag takes precedence if present. Neither setting enforces access. The generated documents include:

- OpenAPI: `components.securitySchemes.bearerAuth` + per-op `security: [{ bearerAuth: [] }]`.
- Postman: per-request bearer auth using `{{token}}`.
- HTML: accessible Protected marker; Markdown: 🔒.

## 5. Filtering

```typescript
// Only Auth-tagged endpoints outside the admin subtree (not an access rule):
app.extend(autoApiDocs({
  includeTags: ['Auth'],
  excludePaths: ['/api/admin/*'],
}))
```

## 6. Pure function usage

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'

const docs = await generateApiDocs(app.$routes.all, { formats: { openapi: true } })
serveSpec(docs.openapiSpec)   // programmatic access to the raw spec
```

## 7. Custom zod conversion

```typescript
import { z } from 'zod' // Zod 3
import { zodToJsonSchema } from 'zod-to-json-schema'

app.extend(autoApiDocs({
  zodToJsonSchema: (schema) => zodToJsonSchema(schema as z.ZodTypeAny),
}))
```

## 8. Custom output paths

```typescript
app.extend(autoApiDocs({
  outputs: {
    openapi: { json: 'spec.json', yaml: false },
    html: 'api.html',
  },
}))
```

## 9. Form uploads and zod param shorthand

```typescript
import { z } from 'zod'

export default createHandler(handler, {
  summary: 'Upload avatar',
  tags: ['Files'],
  pathParams: { userId: z.string().uuid() },          // bare zod = { schema }
  queryParams: { overwrite: z.boolean().optional() },
  requestBody: {
    contentType: 'multipart/form-data',
    schema: { type: 'object', properties: { file: { type: 'string' } } },
  },
  responses: { '201': { description: 'Created' } },
})
```

`multipart/form-data` and `application/x-www-form-urlencoded` become real Postman form fields (`formdata` / `urlencoded`); JSON bodies become a JSON example; anything else is raw text.

## 10. Import, verify and review a 3.1 candidate

Run as an ES module with a build that includes the contract exports. The candidate deliberately removes `GET /health`. A successful run means that the offline subset **caught** the removal and the static homepage still selects the previous version. No files are written, no service is contacted and no version is approved.

```js
import assert from 'node:assert/strict'
import {
  buildContract, buildReviewBundle, checkOpenApi, generateApiDocs,
  generateTypeScriptSdk, generateVersionedDocs, importOpenApi,
} from '@chaeco/auto-api-docs'

const routes = [{
  method: 'GET', path: '/books/:id',
  meta: {
    operationId: 'getBook', summary: 'Book title',
    security: [{ catalogKey: [] }],
    responses: {
      '200': {
        description: 'Title',
        content: {
          'application/json': {
            schema: { type: 'string' },
            examples: { short: { value: 'Atlas' } },
          },
        },
      },
    },
  },
}]
const built = await buildContract(routes, {
  openapiVersion: '3.1.0',
  securitySchemes: { catalogKey: { type: 'apiKey', in: 'header', name: 'X-Catalog-Key' } },
})
assert.deepEqual(built.warnings, [])
const next = await generateApiDocs(built.apiDoc, { htmlTryIt: false })
assert.deepEqual(next.warnings, [])
assert.equal(next.openapiSpec.openapi, '3.1.0')
assert.equal(checkOpenApi(next.openapiSpec, { failOnWarnings: true }).ok, true)
const imported = importOpenApi(next.openapi.yaml)
assert.deepEqual(imported.warnings, [])

const previous = await buildContract([{ method: 'GET', path: '/health' }], { openapiVersion: '3.1.0' })
assert.deepEqual(previous.warnings, [])
const review = buildReviewBundle(imported.apiDoc, previous.apiDoc)
assert.equal(JSON.parse(review.files['review.json']).comparison, 'compared')
assert.equal(review.report.ok, false)
assert.ok(review.report.diagnostics.some(d => d.code === 'breaking.operation-removed'))

const site = generateVersionedDocs([
  { id: 'v1', doc: previous.apiDoc, aliases: ['stable'] },
  { id: 'v2', doc: imported.apiDoc },
], { defaultVersion: 'stable', tryIt: false })
assert.equal(site.files['index.html'], site.files['v1.html'])
const clientSource = generateTypeScriptSdk(imported.apiDoc)
assert.ok(clientSource.includes('getBook'))
```

Keep the sibling files from `site.files` together. The generated client is TypeScript source, not a running service. Compile and type-check it in the consumer project; check HTTP status and validate response bodies. Explicitly supply required headers at runtime rather than storing keys in the spec.

To load a trusted multi-file document instead, use a narrow root. Inspect warnings before generating. The importer preserves the dialect; it is not a 3.0-to-3.1 converter.

```js
import { importOpenApiFile, generateApiDocs } from '@chaeco/auto-api-docs'

const result = await importOpenApiFile('./contracts/openapi.yaml', { allowedRoots: ['./contracts'] })
if (result.warnings.length) throw new Error(result.warnings.join('\n'))
const docs = await generateApiDocs(result.apiDoc, { htmlTryIt: false })
if (docs.warnings.length) throw new Error(docs.warnings.join('\n'))
```

## 11. Gate a generated OpenAPI file

From the repository root with locked development dependencies and a current build, choose the command that matches the task. Use a self-contained JSON/YAML file. The checker does not fetch external references.

```sh
# Inspect the current document.
node scripts/check-contract.mjs current.yaml --json
# Print a proposed snapshot for separate review. Do not overwrite an approved file.
node scripts/check-contract.mjs current.yaml --print-snapshot
# Once you have a reviewed baseline and approved snapshot, gate the candidate.
node scripts/check-contract.mjs current.yaml --baseline released.json --snapshot approved.snapshot.json --fail-on-warnings --json
```

Use the Node command directly when capturing stdout as JSON. Exit codes: 0 pass, 1 failed check, 2 usage or input error. A snapshot checks byte drift, including descriptions and examples; a baseline check looks for common compatibility changes. Neither proves full standards compliance. The package binaries install skills, not contracts.

## 12. Verify the generated workbench

From the built repository run `node example/mature-workflow/verify.mjs` for the integrated fixture. Run `node example/mature-workflow/serve.mjs` separately to inspect the printed loopback URL. Test public `GET /health`, then `GET /books/:id` with `b-42` and the fixture marker `fixture-only` in the bearer field. Check that changing the environment clears the marker. Inspect named examples and masked cURL/fetch previews. At `/reference`, confirm there are no send controls. Never supply real credentials.

## 13. Shipping the AI skills

These commands install the package's bundled guides. Check the package version first; use `--force` only after reviewing any local edits because it replaces existing skill directories.

```bash
npx @chaeco/auto-api-docs init-skills            # into the current project
npx @chaeco/auto-api-docs init-skills ./my-app   # into another folder
npx @chaeco/auto-api-docs init-skills --force    # refresh after an upgrade
```
