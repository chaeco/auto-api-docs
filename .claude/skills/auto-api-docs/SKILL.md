---
name: auto-api-docs
description: Generate API documentation — OpenAPI 3.0 (JSON/YAML), self-contained static HTML, Postman Collection 2.1, and Markdown — for Node.js apps using @chaeco/auto-router. Use when adding route schema metadata (requestBody/queryParams/responses), running autoApiDocs(), or regenerating docs.
---

# Auto API Docs

Automatic API documentation from `@chaeco/auto-router`'s route registry (`app.$routes.all`). Four formats, one call.

## Quick start

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoRouter({ dir: './controllers', prefix: '/api' }))
app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
// → docs/openapi.json, docs/openapi.yaml, docs/index.html,
//   docs/postman-collection.json, docs/api.md
```

Pure form (no app):

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'
const docs = await generateApiDocs(app, { formats: { openapi: true } })
```

## Core rules

### Route schema meta (via auto-router `createHandler`)

| Field | Shape | Purpose |
|-------|-------|---------|
| `summary` | string | Short operation title (falls back to `description`, then `"METHOD path"`) |
| `description` | string | Longer description |
| `tags` | string[] | Logical grouping (Auth, Users, …) |
| `requestBody` | JSON Schema / zod / `{ schema, required?, description?, contentType? }` | Request body |
| `queryParams` | `{ name: ParamSpec }` map or object schema | Query parameters |
| `pathParams` | `{ name: ParamSpec }` map | Path parameter metadata |
| `responses` | `{ '200': { description, schema }, … }` | Response schemas |
| `operationId` | string | Explicit OpenAPI operationId |
| `deprecated` | boolean | Marks the operation deprecated |

A `ParamSpec` is `{ description?, required?, type?, enum?, default?, example?, schema? }`.

zod schemas are accepted anywhere a JSON Schema is: `requestBody: z.object({...})`. They are duck-typed (`_def` + `safeParse` + `parse`) and converted with the consumer's `zod-to-json-schema`. **Never import zod in this package's source.**

### Output formats

| Format | Default file | Notes |
|--------|-------------|-------|
| OpenAPI | `openapi.json` + `openapi.yaml` | 3.0.3; `components.securitySchemes.bearerAuth` added when any route `requiresAuth` |
| HTML | `index.html` | Single self-contained file, no CDN/external deps, dark/light theme, search |
| Postman | `postman-collection.json` | Collection 2.1; `{{baseUrl}}` + `{{token}}` variables; folder per tag |
| Markdown | `api.md` | Tag → path → method grouping |

### Filtering

`includeTags` / `excludeTags` filter by tag intersection; `includePaths` / `excludePaths` use auto-router filter patterns (`'/api/users'`, `'GET /api/users'`, `'/api/admin/*'`).

## Workflows

### Adding request/response schemas to a route

1. Edit `controllers/post-login.ts`, wrap with `createHandler(handler, meta)`.
2. Add `requestBody: { schema: z.object({...}) }` and `responses: { '200': {...} }`.
3. Re-run the docs step (`autoApiDocs()` or `generateApiDocs()`).

### Customizing zod conversion

Bundler-constrained? Pass your own converter:

```typescript
import { zodToJsonSchema } from 'zod-to-json-schema'
app.extend(autoApiDocs({ zodToJsonSchema: (s) => zodToJsonSchema(s) }))
```

### Outputting only some formats / custom paths

```typescript
app.extend(autoApiDocs({
  outputs: { html: 'docs/api.html', postman: false },
  formats: { openapi: true, markdown: true },   // generateApiDocs only
}))
```

## Guardrails

- ❌ Do NOT import `zod` in auto-api-docs source — zod is never a dependency.
- ❌ Do NOT add CDN/font links to generated HTML — it must be self-contained.
- ❌ Do NOT put schema declarations in route *handler* code — use `createHandler` meta.
- ❌ Do NOT use `:param` in `pathParams` keys — keys are the bare param name (`userId`, not `:userId`).
- ✅ Keep `responses` keyed by status code string (`'200'`, `'404'`, `'default'`).
- ✅ When a route has both `summary` and `description`, `summary` becomes OpenAPI `summary` and `description` stays as `description`.

See [REFERENCE.md](REFERENCE.md) for the full option reference and [EXAMPLES.md](EXAMPLES.md) for scenario-driven examples.
