# @chaeco/auto-api-docs

[![npm version](https://badge.fury.io/js/%40chaeco%2Fauto-api-docs.svg)](https://badge.fury.io/js/%40chaeco%2Fauto-api-docs)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)

Automatic API documentation generator for Node.js frameworks. Reads `@chaeco/auto-router`'s route registry and produces **OpenAPI 3.0 (JSON/YAML)**, a **self-contained static HTML** doc site, a **Postman Collection 2.1**, and **Markdown** — from the same route metadata you already write.

## Features

- 🚀 Zero-config — point it at your app, get four documentation formats
- 📄 OpenAPI 3.0 (JSON + YAML) — drop into Swagger UI, Stoplight, or any codegen tool
- 🌐 Self-contained HTML doc site — single file, no CDN, dark/light theme, search
- 📮 Postman Collection 2.1 — ready to import, with `{{baseUrl}}` / `{{token}}` variables
- 📝 Markdown — tag-grouped, version-control friendly
- 🧬 Rich schema metadata — `requestBody`, `queryParams`, `pathParams`, `responses` via `createHandler` meta
- ✅ zod support — declare schemas with zod, converted to JSON Schema automatically
- 🔒 Auth-aware — `bearerAuth` security scheme generated from `requiresAuth`
- 🧩 Structural decoupling — no runtime dependency on `@chaeco/auto-router`

---

## Installation

```bash
npm install @chaeco/auto-api-docs
```

ESM-only package (Node 18+), matching `@chaeco/auto-router`. Use `import`, not `require()`.

Using zod schemas in route meta? Install the converter (this package never imports zod):

```bash
npm install zod zod-to-json-schema
```

### AI Tool Skills

This package includes AI agent skills for Claude Code and OpenAI Codex. After installation, run this once:

```bash
npx @chaeco/auto-api-docs init-skills            # copy into the current project
npx @chaeco/auto-api-docs init-skills ./my-app   # …or a specific directory
npx @chaeco/auto-api-docs init-skills --force    # refresh an existing copy
```

This copies skill files into your project's `.claude/skills/auto-api-docs/` and `.codex/skills/auto-api-docs/`. AI tools will then enforce schema-declaration conventions and best practices when writing routes. Existing copies are left untouched unless `--force` is passed, so upgrades never silently overwrite local edits.

---

## Table of Contents

- [Quick Start](#quick-start)
- [Declaring Route Schemas](#declaring-route-schemas)
  - [Meta fields](#meta-fields)
  - [JSON Schema vs zod](#json-schema-vs-zod)
- [Output Formats](#output-formats)
  - [OpenAPI 3.0](#openapi-30)
  - [Static HTML](#static-html)
  - [Postman Collection 2.1](#postman-collection-21)
  - [Markdown](#markdown)
- [Configuration](#configuration)
  - [Plugin options](#plugin-options)
  - [Output overrides](#output-overrides)
  - [Filtering](#filtering)
  - [Customizing zod conversion](#customizing-zod-conversion)
- [Integration with auto-router](#integration-with-auto-router)
- [API Reference](#api-reference)
  - [autoApiDocs(options)](#autoapidocsoptions)
  - [generateApiDocs(input, options)](#generateapidocsinput-options)
  - [Exported types](#exported-types)
- [Example Project](#example-project)
- [License](#license)

---

## Quick Start

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

const app = new YourFramework()

app.extend(autoRouter({ dir: './controllers', prefix: '/api' }))
app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
```

After `app.listen()` (or immediately if your framework resolves plugins synchronously), `./docs/` contains:

```
docs/
├── openapi.json             # OpenAPI 3.0 spec (JSON)
├── openapi.yaml             # OpenAPI 3.0 spec (YAML)
├── index.html               # Self-contained HTML doc site
├── postman-collection.json  # Postman Collection 2.1
└── api.md                   # Markdown documentation
```

Open `docs/index.html` in a browser — it has search, tag filters, and a dark/light theme toggle with no server needed.

### Pure function (no app)

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'

// From an app-like object, or a bare RouteInfo[]:
const docs = await generateApiDocs(app, { formats: { openapi: true } })
// docs.openapiSpec — raw spec for serving in-app
// docs.openapi.json / docs.openapi.yaml — serialized strings
```

---

## Declaring Route Schemas

Schemas are declared where your routes are defined — in the `meta` argument of `createHandler` from `@chaeco/auto-router`:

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
    description: 'Authenticates a user and returns a JWT token.',
    tags: ['Auth'],
    requestBody: { schema: LoginSchema, description: 'Credentials' },
    responses: {
      '200': { description: 'Login succeeded', schema: z.object({ token: z.string() }) },
      '400': { description: 'Validation failed' },
      '401': { description: 'Invalid credentials' },
    },
  },
)
```

### Meta fields

| Field | Type | Description |
|-------|------|-------------|
| `summary` | `string` | Short operation title (falls back to `description`, then `"METHOD path"`) |
| `description` | `string` | Longer operation description |
| `tags` | `string[]` | Logical grouping for docs (`Auth`, `Users`, `Posts`, …) |
| `operationId` | `string` | Explicit OpenAPI operationId |
| `deprecated` | `boolean` | Marks the operation deprecated |
| `requiresAuth` | `boolean` | Docs-only protection marker (auto-router 0.4+ no longer resolves auth) |
| `requestBody` | `Schema \| zod \| RequestBodySpec` | Request body schema |
| `queryParams` | `Record<string, ParamSpec \| zod> \| Schema \| zod` | Query parameters |
| `pathParams` | `Record<string, ParamSpec \| zod>` | Path parameter metadata |
| `responses` | `Record<string, ResponseSpec>` | Response schemas keyed by status (`'200'`, `'404'`, `'default'`) |

`ParamSpec`: `{ description?, required?, type?, enum?, default?, example?, schema? }` — `type` accepts `'string' | 'number' | 'integer' | 'boolean'`.

`RequestBodySpec`: `{ schema, required?, description?, contentType? }`.

`ResponseSpec`: `{ description?, schema?, content? }` — `content` is a media-type → schema map.

### JSON Schema vs zod

Both work anywhere a schema is accepted:

```typescript
// Plain JSON Schema
requestBody: { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } }

// zod — converted automatically
requestBody: { schema: z.object({ name: z.string() }) }
```

zod 3 schemas are detected by duck-typing and converted with `zod-to-json-schema` resolved from **your** `node_modules` (so it runs against your zod instance). No zod import in this package. If the converter is missing you get a descriptive error, or you can inject your own (see [Customizing zod conversion](#customizing-zod-conversion)). **zod 4** is supported through the same injection point: `zod-to-json-schema` cannot read zod 4 internals, so pass zod's native `z.toJSONSchema`.

> **Type augmentation:** importing `@chaeco/auto-api-docs` augments `@chaeco/auto-router`'s `RouteMeta` so the fields above are typed when you write `createHandler(fn, meta)`.

---

## Output Formats

### OpenAPI 3.0

- `openapi: '3.0.3'`, `servers[0].url` from `baseUrl`.
- Multiple methods grouped under one path item.
- `components.securitySchemes.bearerAuth` added **only** when at least one operation is protected; protected operations get `security: [{ bearerAuth: [] }]`, public ones `security: []`. Protection comes from `requiresAuth` in route meta (or on the route object, for older auto-router versions / hand-built `RouteInfo[]`). auto-router 0.4+ no longer classifies routes itself, so declare `requiresAuth` in meta if you want the lock markers.
- `operationId` derived (`GET /api/users/:userId` → `getApiUsersUserId`) or taken from meta, de-duplicated.
- Path params are always `required` with a `{ type: 'string' }` fallback; `:param`, `:param?`, `:param(regex)`, `{param}` and `*` are all understood, and `pathParams` can enrich them.
- `requestBody`, `responses`, `tags`, `deprecated` mapped from meta. Meta keys that are not valid OpenAPI operation fields are dropped with a warning; prefix custom keys with `x-` (e.g. `x-scopes`) to emit them as vendor extensions.
- Converter-local `$ref`s (how `zod-to-json-schema` expresses recursion) are lifted into `components.schemas` and rewritten to document-relative pointers, so recursive schemas produce a document that real validators accept.

### Static HTML

- **Single self-contained file** — inline CSS/JS, system font stack, no CDN, no webfonts, no external requests.
- Dark/light theme toggle (persisted), default follows `prefers-color-scheme`.
- Search filters by method/path/summary/description/tags; tag chips filter sections.
- Endpoints as expandable rows: parameters table, request-body JSON, responses table.
- Method-colored badges, `tabular-nums` stats, dividers between tag sections.

### Postman Collection 2.1

- Variables: `{{baseUrl}}` (from `baseUrl`) and `{{token}}`.
- Folder per tag (default) or per path segment (`groupBy: 'path'`); untagged routes go to a `Default` folder. When every route shares a leading segment (`/api`), grouping starts at the next one so the folders stay useful.
- Protected requests get bearer auth (`{{token}}`); path params become URL variables; optional query params are disabled.
- `requestBody` becomes a body that matches the declared content type: JSON → a raw JSON example, `application/x-www-form-urlencoded` / `multipart/form-data` → real form fields, anything else → raw text.

### Markdown

- `# title`, description, stats, base URL, table of contents.
- `## tag` → `#### \`METHOD /path\``; parameter/query tables, request-body JSON block, responses table.
- Untagged routes → `## Default`.

---

## Configuration

### Plugin options

```typescript
app.extend(autoApiDocs({
  outDir: './docs',                     // output directory
  title: 'My API',                      // document title
  version: '1.0.0',                     // document version
  description: 'My public API',         // document description
  baseUrl: 'https://api.example.com',   // OpenAPI servers + Postman {{baseUrl}}
  includeTags: ['Auth', 'Users'],       // only these tags
  excludeTags: ['Internal'],            // drop these tags
  includePaths: ['/api/users', 'GET /api/auth/*'],
  excludePaths: ['/api/admin/*'],
  groupBy: 'tag',                       // 'tag' | 'path'
  logging: true,
  onLog: (level, msg) => myLogger[level](msg),
  // formats: { openapi: true },         // advanced; defaults follow `outputs`
}))
```

### Output overrides

```typescript
app.extend(autoApiDocs({
  outDir: './docs',
  outputs: {
    openapi: { json: 'spec.json', yaml: false },  // custom path, skip YAML
    html: 'api.html',                              // custom HTML path
    postman: false,                                // skip Postman
    // markdown omitted → writes api.md
  },
}))
```

Relative paths are resolved inside `outDir` and any missing sub-directory is created. Disabled formats are not generated at all, so a docs build that only needs `openapi.json` does not pay for YAML/HTML/Markdown serialization.

### Filtering

- `includeTags` / `excludeTags` — keep/drop routes whose tags intersect the list.
- `includePaths` / `excludePaths` — same pattern semantics as auto-router's `forcePublic`/`forceProtected`:
  - Path only (all methods): `'/api/users'`, `'/api/admin/*'`
  - Method + path: `'GET /api/users'`
  - Wildcard `/*` matches sub-paths, not the base itself

### Customizing zod conversion

For bundler-constrained environments, or to use your own converter, pass it explicitly:

```typescript
// zod 3
import { zodToJsonSchema } from 'zod-to-json-schema'
app.extend(autoApiDocs({ zodToJsonSchema: (schema) => zodToJsonSchema(schema) }))

// zod 4 — zod-to-json-schema does not understand zod 4 internals,
// so use zod's built-in converter instead.
import { z.toJSONSchema } from 'zod'
import type { ZodType } from 'zod'
app.extend(autoApiDocs({
  zodToJsonSchema: (schema) => z.toJSONSchema(schema as ZodType),
}))
```

---

## Integration with auto-router

`autoApiDocs` reads `app.$routes.all` — the same registry `autoRouter()` / `staticAutoRouter()` populate. The input type is **structurally compatible** with auto-router's `RouteInfo`, so no casts or glue code are needed. There is **no runtime dependency** on `@chaeco/auto-router`; if you don't use auto-router, pass your own `RouteInfo[]` to `generateApiDocs()`.

auto-router **0.4+** only registers routes and no longer classifies them as public/protected (nor does it enforce auth). This package keeps working: put `requiresAuth: true` in route meta to document a lock, and enforce it with your own middleware in the app. auto-router prints a one-line warning when it sees that meta key — it is expected and harmless.

Older auto-router versions (0.3.x) also expose the resolved flag on `RouteInfo.requiresAuth`; both sources are accepted, route-level first.

---

## API Reference

### autoApiDocs(options)

Returns a plugin `(app) => Promise<void>` for `app.extend()`. Reads `app.$routes.all`, generates all four formats, writes them to `outDir`. Throws if `app.$routes.all` is missing (run `autoRouter()` first).

### generateApiDocs(input, options)

Pure generator. `input` is an app-like `{ $routes: { all: [...] } }` or a bare `RouteInfo[]`. `options.formats` is an allowlist (`{ openapi: true }` → only OpenAPI). Throws `auto-api-docs: no routes found` when the input is empty or not route-shaped. Returns `{ openapi?, html?, postman?, markdown?, openapiSpec?, postmanCollection?, warnings, stats }`; `stats` reflects the operations that survived filtering.

Every building block used by `generateApiDocs` is exported too (`normalizeRoutes`, `buildApiDoc`, `generateOpenApi`, `generateHtml`, `generatePostman`, `generateMarkdown`, `groupOperations`, …) for custom pipelines and single-format generation.

### Exported types

`ApiDocsOptions`, `GenerateApiDocsOptions`, `AutoApiDocsOptions`, `ApiDocsOutputOptions`, `GeneratedDocs`, `GeneratedArtifacts`, `ApiRouteMeta`, `ApiRouteInfo`, `RouteRegistryLike`, `AppLike`, `ApiDocsSource`, `Schema`, `ZodSchemaLike`, `ParamSpec`, `ResponseSpec`, `RequestBodySpec`, `ApiDoc`, `ApiDocStats`, `ApiOperation`, `ApiParam`, `ApiResponse`, `ApiRequestBody`, `GroupBy`, `RouteMeta`.

---

## Example Project

See [`example/`](./example) for a runnable demo: a mock app registering routes with auto-router, rich meta including zod schemas, and `autoApiDocs()` writing all four formats to `./docs`.

---

## License

[MIT](LICENSE)
