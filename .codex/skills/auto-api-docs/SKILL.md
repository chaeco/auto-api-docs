---
name: auto-api-docs
description: Generate API references from Node.js route metadata or OpenAPI 3.0/3.1. Use for import, HTML request controls, Postman, Markdown, compatibility checks, versioned sites, TypeScript clients or local review artifacts.
---

# Auto API Docs

The contract workflow requires @chaeco/auto-api-docs 0.1.0 or later; the 0.0.x generator does not expose these APIs.

Choose the entry point by the input and whether files should be written:

- **Route registry, write files:** run `autoApiDocs(options)` after `@chaeco/auto-router` populates `app.$routes.all`.
- **Generate in memory:** `await generateApiDocs(input, options)` takes a route array, registry-bearing app, parsed OpenAPI document or normalized `ApiDoc`. Read `warnings` and `stats` even when only one format is requested.
- **Reuse a contract:** `await buildContract(input, options)` returns `{ apiDoc, warnings }`. Use this model for versioned references, client generation and review.
- **Import a specification:** `importOpenApi(objectOrText)` handles parsed objects and JSON/YAML text. Use `await importOpenApiFile(file, { allowedRoots: [trustedDir] })` only for trusted local files with relative references. Neither importer fetches URLs. Preserve the imported dialect; this is not an upgrade converter.

## Quick start

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoRouter({ dir: './controllers', prefix: '/api' }))
app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
// → docs/openapi.json, docs/openapi.yaml, docs/index.html,
//   docs/postman-collection.json, docs/api.md
```

Pure form (no app, no files):

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'
const routes = [{ method: 'GET', path: '/books/:id', meta: { operationId: 'getBook' } }]
const docs = await generateApiDocs(routes, {
  openapiVersion: '3.1.0',
  formats: { openapi: true },
})
```

## Core rules

### Route schema meta (via auto-router `createHandler`)

| Field | Shape | Purpose |
|-------|-------|---------|
| `summary` | string | Short operation title (falls back to `description`, then `"METHOD path"`) |
| `description` | string | Longer description |
| `tags` | string[] | Logical grouping (Auth, Users, …) |
| `requestBody` | JSON Schema, Zod, `{ schema, contentType? }` or `{ content }` | Request body |
| `queryParams` | `{ name: ParamSpec \| zod }` map or object schema | Query parameters |
| `pathParams` | `{ name: ParamSpec \| zod }` map | Path parameter metadata |
| `headerParams`, `cookieParams` | name → parameter specification | Document extra input locations |
| `responses` | status → description, schema or content, optional headers and links | Response schemas and examples |
| `servers`, `security`, `callbacks` | OpenAPI declarations | Operation-level behavior |
| `operationId` | string | Explicit OpenAPI operationId |
| `deprecated` | boolean | Marks the operation deprecated |
| `requiresAuth` | boolean | Docs-only protection marker (auto-router 0.4+ no longer resolves auth) |

Parameters can carry `schema`, `style`, `explode`, and either `example` or named `examples`. A bare Zod schema is shorthand for `{ schema }` in route parameter maps. Use the bare path parameter name, not `:id`.

For route metadata, a Zod body can be supplied directly: `requestBody: z.object({...})`. They are duck-typed (`_def` + `safeParse` + `parse`) and converted with the consumer's `zod-to-json-schema` for Zod 3. For Zod 4, inject the native `z.toJSONSchema` converter. **Never import zod in this package's source.**

### Output formats

| Format | Default file | Notes |
|--------|-------------|-------|
| OpenAPI | `openapi.json` + `openapi.yaml` | Routes default to 3.0.3; select `openapiVersion: '3.1.0'` for webhooks. Imports retain their version. |
| HTML | `index.html` | Single self-contained file, no CDN/external deps, System/Light/Dark, schema and endpoint search, collapsible navigation and examples. Set `htmlTryIt: false` to omit manual HTTP requests. |
| Postman | `postman-collection.json` | Collection 2.1; base URL and credential variables; JSON, form or text bodies |
| Markdown | `api.md` | Tag or path grouping, escaped tables and anchors |

For a public reference prefer `htmlTryIt: false` (or `tryIt: false` for versioned pages). This removes request controls, **not** private examples, schemas or URLs. Inspect the output before sharing. Try it sends real browser requests directly to the selected service only on manual submission. Browser CORS applies. Use synthetic data on an authorized test origin; never put secrets in specs, examples or snapshots.

### Filtering

`includeTags` / `excludeTags` filter by tag intersection; `includePaths` / `excludePaths` use auto-router filter patterns (`'/api/users'`, `'GET /api/users'`, `'/api/admin/*'`).

## Workflows

### Adding request/response schemas to a route

1. Edit `controllers/post-login.ts`, wrap with `createHandler(handler, meta)`.
2. Add `requestBody: { schema: z.object({...}) }` and `responses: { '200': {...} }`.
3. Re-run the docs step (`autoApiDocs()` or `generateApiDocs()`).

### Review before distribution

1. Check `warnings`, emitted operations, authentication declarations and each output requested. Inspect documentation and schema examples for unintended disclosure.
2. Run `checkOpenApi(currentSpec, { baseline: approvedSpec, failOnWarnings: true })` on parsed OpenAPI objects, not the internal model. The deterministic offline subset is not a complete standards or compatibility test.
3. Use `buildReviewBundle(headDoc, baseDoc)` for local review. Require a completed comparison, inspect the findings and keep the approved baseline separate.
4. Use `generateVersionedDocs(sources, { tryIt: false })` and `generateTypeScriptSdk(apiDoc)` for optional in-memory deliverables. These do not publish, generate a PR or replace a baseline.
5. In a built repository checkout run `node example/mature-workflow/verify.mjs` for fixture verification. See [EXAMPLES.md](EXAMPLES.md) for the contract-check script and package usage.

### Customizing zod conversion

Bundler-constrained? Pass your own converter:

```typescript
import { z } from 'zod' // Zod 3
import { zodToJsonSchema } from 'zod-to-json-schema'
app.extend(autoApiDocs({ zodToJsonSchema: s => zodToJsonSchema(s as z.ZodTypeAny) }))
```

### Outputting only some formats / custom paths

```typescript
app.extend(autoApiDocs({
  outputs: { html: 'api.html', postman: false },
  formats: { openapi: true, html: true, markdown: true },   // explicit allowlist
}))
```

## Guardrails

- ❌ Do NOT import `zod` in auto-api-docs source — zod is never a dependency.
- ❌ Do NOT add CDN/font links to generated HTML — it must be self-contained.
- ❌ Do NOT put schema declarations in route *handler* code — use `createHandler` meta.
- ❌ Do NOT use `:param` in `pathParams` keys — keys are the bare param name (`userId`, not `:userId`).
- ✅ Keep `responses` keyed by status code string (`'200'`, `'404'`, `'default'`).
- ✅ When a route has both `summary` and `description`, `summary` becomes OpenAPI `summary` and `description` stays as `description`.

See [REFERENCE.md](REFERENCE.md) for options and limits and [EXAMPLES.md](EXAMPLES.md) for scenario-driven examples.
