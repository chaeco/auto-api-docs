# Auto API Docs — Reference

## Installation

```bash
npm install @chaeco/auto-api-docs
# zod schema meta 可选：
npm install zod zod-to-json-schema
```

唯一运行时依赖是 `yaml`（OpenAPI YAML 序列化）。`zod` 与 `zod-to-json-schema` 不是依赖；后者通过动态 `import()` 从使用方 `node_modules` 解析。使用 zod 4 时请通过 `zodToJsonSchema` 注入 zod 原生转换器（`z.toJSONSchema`），`zod-to-json-schema` 不支持 zod 4。

## API

### `autoApiDocs(options?) → (app) => Promise<void>`

插件工厂，与 auto-router 的 `app.extend()` 模式一致。读取 `app.$routes.all`，生成并写入文件。

| Option | Default | Description |
|--------|---------|-------------|
| `outDir` | `'./docs'` | Output directory |
| `outputs.openapi` | `true` | `true` → `openapi.json` + `openapi.yaml`; `false` → skip; `{ json?: string\|boolean, yaml?: string\|boolean }` → custom paths |
| `outputs.html` | `true` | `true` → `index.html`; string → custom path; `false` → skip |
| `outputs.postman` | `true` | `true` → `postman-collection.json`; string → custom; `false` → skip |
| `outputs.markdown` | `true` | `true` → `api.md`; string → custom; `false` → skip |
| `formats` | follows `outputs` | Advanced allowlist; disabled formats are not built at all |
| `title` | `'API Documentation'` | Document title |
| `version` | `'1.0.0'` | Document version |
| `description` | — | Document description |
| `baseUrl` | `'http://localhost:3000'` | OpenAPI `servers[0].url` + Postman `{{baseUrl}}` |
| `includeTags` | — | Keep routes whose tags intersect |
| `excludeTags` | — | Drop routes whose tags intersect |
| `includePaths` | — | auto-router filter patterns (`'/api/users'`, `'GET /api/users'`, `'/api/admin/*'`) |
| `excludePaths` | — | Same pattern semantics |
| `groupBy` | `'tag'` | `'tag'` \| `'path'` — HTML/Postman/Markdown grouping |
| `sort` | `true` | Deterministic ordering |
| `zodToJsonSchema` | — | Injection point for zod→JSON Schema conversion (zod 4: pass `z.toJSONSchema`) |
| `logging` | `true` | Print generation logs |
| `onLog` | — | Custom log sink `(level, message) => void` |

### `generateApiDocs(input, options?) → Promise<GeneratedDocs>`

Pure in-memory generator. `input` is an app-like `{ $routes: { all: [...] } }` or a bare `RouteInfo[]`. Throws when no routes are found.

Additional option: `formats?: Partial<Record<'openapi'|'html'|'postman'|'markdown', boolean>>` — allowlist of formats (default: all four).

Returns:

```ts
interface GeneratedDocs {
  openapi?: { json: string; yaml: string }
  html?: string
  postman?: string
  markdown?: string
  openapiSpec?: Record<string, unknown>      // raw spec for programmatic use
  postmanCollection?: Record<string, unknown>
  warnings: string[]                         // duplicate-route notices, etc.
}
```

## Route meta schema fields

```ts
interface ParamSpec {
  description?: string
  required?: boolean        // query only; path params are always required
  type?: 'string' | 'number' | 'integer' | 'boolean'
  enum?: unknown[]
  default?: unknown
  example?: unknown
  schema?: Record<string, unknown> | ZodSchemaLike   // full JSON Schema / zod override
}

interface RequestBodySpec {
  schema: Record<string, unknown> | ZodSchemaLike
  required?: boolean          // default true
  description?: string
  contentType?: string        // default 'application/json'
}

interface ResponseSpec {
  description?: string
  schema?: Record<string, unknown> | ZodSchemaLike
  content?: Record<string, Record<string, unknown> | ZodSchemaLike>  // media type → schema
}
```

## Normalization rules

- Filter by tags (any-intersect) then path patterns; dedupe by `METHOD path` (keep first, warn).
- Sort: path by code unit (locale-independent, deterministic), then method in `GET, POST, PUT, DELETE, PATCH, HEAD, OPTIONS, TRACE` order (unknown methods last).
- `operationId`: `meta.operationId` or derived (`GET /api/users/:userId` → `getApiUsersUserId`), de-duplicated with `-2`, `-3`.
- Path params are always `required: true`; default schema `{ type: 'string' }`; `pathParams` enriches them (a bare zod schema is shorthand for `{ schema }`; shared schema objects are never mutated).
- Query params default to `required: false`; `queryParams` can also be a single JSON Schema / zod object schema whose `properties` become query params; map values may be a bare zod schema too.
- Responses default to `{ default: { description: 'OK' } }`.
- Path conversion: `:param`, `:param?`, `:param(regex)` and `*` → `{param}`; `{param}` passes through. Paths that collide after conversion produce a warning.

## Format details

### OpenAPI 3.0.3

- `components.securitySchemes.bearerAuth` added **only** when ≥1 route `requiresAuth`.
- Per-operation `security: [{ bearerAuth: [] }]` when protected, `security: []` otherwise.
- `summary = meta.summary ?? meta.description ?? "METHOD path"`; `description` emitted only when `summary` also present.
- Meta keys that are not OpenAPI operation fields are dropped with a warning; `x-*` keys pass through as vendor extensions (`meta.extra`).

### HTML

- Zero external resources: inline `<style>` + `<script>`, system font stack, no CDN.
- Dark/light theme via `data-theme`, persisted to `localStorage`, default `prefers-color-scheme`.
- Search filters by method/path/summary/description/tags/operationId; chips are generated from the rendered groups only.
- No duplicated JSON payload of the document — the markup itself is the single source of truth.
- `font-variant-numeric: tabular-nums` on the stats row.
- Method badges: GET `#10b981`, POST `#3b82f6`, PUT `#f59e0b`, DELETE `#ef4444`, PATCH `#8b5cf6`, HEAD/OPTIONS `#64748b`.
- Dividers (`border-top`) between tag sections; no nested cards.

### Postman Collection 2.1

- `variable`: `{{baseUrl}}` (from `baseUrl`) + `{{token}}`.
- Folder per tag (`groupBy: 'tag'`, default) or per path segment (`groupBy: 'path'`); a leading segment shared by every route is skipped; untagged → `Default` (last).
- Protected requests get bearer auth `{{token}}`.
- Path params become URL `variable` entries; optional query params are `disabled: true`.
- Bodies follow the media type: JSON → raw JSON example, urlencoded/multipart → form fields, other → raw text.

### Markdown

- `# title`, description, stats line, base URL, table of contents.
- `## tag` → `#### \`METHOD /path\``; parameters/query tables; request-body JSON block; responses table. Table cells and anchors are escaped for GitHub.
- Untagged → `## Default` (last).

## Filter patterns

- Path only matches all methods: `'/api/users'`, `'/api/admin/*'`.
- Method + path: `'GET /api/users'`.
- Wildcard `/*` matches sub-paths, not the base itself.

## Type augmentation

Importing `@chaeco/auto-api-docs` augments `@chaeco/auto-router`'s `RouteMeta` with `summary`, `tags`, `operationId`, `deprecated`, `requestBody`, `queryParams`, `pathParams`, `responses` — so `createHandler(fn, meta)` accepts them as typed properties. Inert when auto-router is not installed.

## Exported types

`ApiDocsOptions`, `GenerateApiDocsOptions`, `AutoApiDocsOptions`, `ApiDocsOutputOptions`, `GeneratedDocs`, `GeneratedArtifacts`, `ApiRouteMeta`, `ApiRouteInfo`, `RouteRegistryLike`, `AppLike`, `ApiDocsSource`, `Schema`, `ZodSchemaLike`, `ParamSpec`, `ResponseSpec`, `RequestBodySpec`, `ApiDoc`, `ApiOperation`, `ApiParam`, `ApiResponse`, `ApiRequestBody`, `GroupBy`, `RouteMeta`.
