# Auto API Docs — Reference

## Installation

Use @chaeco/auto-api-docs 0.1.0 or later for contract checks, static references and generated TypeScript clients.

```bash
npm install @chaeco/auto-api-docs
# 可选：Zod 3 的元数据转换器
npm install zod@3 zod-to-json-schema
```

唯一运行时依赖是 `yaml`（OpenAPI JSON/YAML 导入和 YAML 输出）。`zod` 与 `zod-to-json-schema` 不是依赖；后者通过动态 `import()` 从使用方 `node_modules` 解析。使用 zod 4 时请通过 `zodToJsonSchema` 注入 zod 原生转换器（`z.toJSONSchema`），`zod-to-json-schema` 不支持 zod 4。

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
| `openapiVersion` | `'3.0.3'` | Route generation: choose `'3.1.0'` explicitly for 3.1. Imported documents keep their dialect. |
| `servers` | — | Route generation: OpenAPI server declarations, including variables. Do not combine with a nonempty `baseUrl`. |
| `components`, `securitySchemes` | — | Reusable components and named security declarations for routes |
| `security` | — | Global requirements; each array entry is an alternative (OR), schemes in one entry are required together (AND). |
| `webhooks` | — | Route generation: document-level webhooks require 3.1.0. |
| `includeTags` | — | Keep routes whose tags intersect |
| `excludeTags` | — | Drop routes whose tags intersect |
| `includePaths` | — | auto-router filter patterns (`'/api/users'`, `'GET /api/users'`, `'/api/admin/*'`) |
| `excludePaths` | — | Same pattern semantics |
| `groupBy` | `'tag'` | `'tag'` \| `'path'` — HTML/Postman/Markdown grouping |
| `htmlTryIt` | `true` | Manual HTTP requests in generated HTML. Set false for a read-only page, without disabling HTML. |
| `sort` | `true` | Deterministic ordering |
| `zodToJsonSchema` | — | Injection point for zod→JSON Schema conversion (zod 4: pass `z.toJSONSchema`) |
| `logging` | `true` | Print generation logs |
| `onLog` | — | Custom log sink `(level, message) => void` |

### `generateApiDocs(input, options?) → Promise<GeneratedDocs>`

Pure in-memory generator. Pass an app with `$routes.all`, a bare `ApiRouteInfo[]`, a parsed OpenAPI object or an `ApiDoc`. Empty route sources throw; if filters remove every route, inspect the returned warnings. The plugin above still requires the app registry.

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
  warnings: string[]
  stats: ApiDocStats                         // total, public, protected, tags
}
```

### Contract input

- `await buildContract(input, options?)` normalizes any generator input without rendering. Returns `ContractResult`: `{ apiDoc, warnings }`. Renderers consume that model; quality checks consume OpenAPI objects.
- `importOpenApi(input)` returns a synchronous `ContractResult` from parsed OpenAPI 3.0.x / 3.1.x or JSON/YAML text. It does not read paths or URLs. Use local pointers in a bundled spec.
- `await importOpenApiFile(file, { allowedRoots: ['./contracts'] })` loads the selected entry file. Relative JSON/YAML references require explicit trusted roots. No HTTP fetches. The local bundle is limited to 32 files and 16 MiB total.
- Do not use `openapiVersion` to convert imported dialects. When rendering imported or normalized documents, set components, security declarations, servers and webhooks **on the document**, not as generator overrides. A `baseUrl` override replaces top-level servers. Review import warnings as well as rendering warnings.

## Route meta schema fields

```ts
interface ParamSpec {
  description?: string
  required?: boolean        // path params are always required
  type?: 'string' | 'number' | 'integer' | 'boolean'
  enum?: unknown[]
  default?: unknown
  example?: unknown
  examples?: Record<string, ApiExample>
  style?: string
  explode?: boolean
  schema?: Record<string, unknown> | ZodSchemaLike   // full JSON Schema / zod override
}

interface RequestBodySpec extends ApiExamples {
  schema: Record<string, unknown> | ZodSchemaLike
  required?: boolean          // default true
  description?: string
  contentType?: string        // default 'application/json'
}

interface ContentRequestBodySpec {
  required?: boolean
  description?: string
  content: Record<string, MediaTypeSpec>
}

interface ResponseSpec extends ApiExamples {
  description?: string
  schema?: Record<string, unknown> | ZodSchemaLike
  content?: Record<string, MediaTypeSpec>  // overrides schema
  headers?: Record<string, unknown>
  links?: Record<string, unknown>
}
```

Use a bare schema, `RequestBodySpec` or `ContentRequestBodySpec` for `requestBody`. A `MediaTypeSpec` may be a bare schema or `{ schema, example?, examples?, encoding? }`. Supply **either** one `example` or named `examples` such as `{ short: { value: 'Atlas' } }`. External example URLs are not fetched.

## Normalization rules

- Deduplicate identical `METHOD path` entries (keep first, warn), then filter by tag intersection and path. Either side can spell a parameter `:name` or `{name}`; a suffix wildcard excludes its base.
- Sort: path by code unit (locale-independent, deterministic), then method in `GET, POST, PUT, DELETE, PATCH, HEAD, OPTIONS, TRACE` order (unknown methods last).
- `operationId`: `meta.operationId` or derived (`GET /api/users/:userId` → `getApiUsersUserId`), de-duplicated with `-2`, `-3`.
- Path params are always `required: true`; default schema `{ type: 'string' }`; `pathParams` enriches them (a bare zod schema is shorthand for `{ schema }`; shared schema objects are never mutated).
- Query params default to `required: false`; `queryParams` can also be a single JSON Schema / zod object schema whose `properties` become query params; map values may be a bare zod schema too.
- Responses default to `{ default: { description: 'OK' } }`.
- Path conversion: `:param`, `:param?` and `:param(regex)` normalize to `{param}`; `*` becomes `{wildcard}`. A collision warning identifies the winner in the final order.

## Format details

### OpenAPI 3.0 / 3.1

- For routes, precedence is `route.requiresAuth` → `meta.requiresAuth` → `meta.security` → global `security`. The legacy flags map to bearer or public. Omit both flags when declaring a custom scheme. `security: []` is explicitly public. These fields describe requirements, not enforcement.
- Declare named schemes under `securitySchemes` or `components.securitySchemes`. A missing `bearerAuth` definition is synthesized when used by route operations. Set `meta.servers` and `meta.callbacks` per operation.
- Route summaries fall back to description, then method and path. Unknown metadata is dropped with a warning; `x-*` keys are vendor extensions. Imported fields can be preserved without every renderer understanding them.

### HTML

- Offline reading: inline CSS and JavaScript, collapsible navigation, a mobile drawer, System/Light/Dark themes and reduced-motion support. Use `/` for search. Inspect reusable schemas, examples, responses and optional callbacks or webhooks. External samples remain inert.
- Try it targets a selected HTTP(S) environment directly, subject to browser CORS. Submit only to authorized services. It supports manual bearer and header API keys; cookie, query API key and OAuth flows are documentation only. Credentials entered through the authentication controls require HTTPS or loopback. Switching environments clears authentication and custom headers. No implicit cookies or redirects. Masked cURL and fetch previews describe the shape, not replayable credentials.
- For read-only distribution use `htmlTryIt: false`, or `generateHtml(apiDoc, groupBy, { tryIt: false })`. This removes the interactive request code, not sensitive material from the contract. Filtering operations alone does not redact components.

### Postman Collection 2.1

- `variable`: `{{baseUrl}}` (from `baseUrl`) + `{{token}}`.
- Folder per tag (`groupBy: 'tag'`, default) or per path segment (`groupBy: 'path'`); a leading segment shared by every route is skipped; untagged → `Default` (last).
- Single bearer or header API key requirements use `{{token}}` or `{{apiKey_<scheme>}}`. Configure compound auth and cookies manually. Operation servers can add `{{server_1}}` and similar variables.
- Postman substitutes `:name` for each path parameter, including `:wildcard`, with matching URL `variable` entries; optional query params are `disabled: true`.
- Bodies follow the media type without charset or boundary parameters: JSON → raw JSON example, urlencoded/multipart → form fields, other → raw text.

### Markdown

- `# title`, description, stats line, base URL, table of contents.
- `## tag` → `#### \`METHOD /path\``; parameters/query tables; request-body JSON block; responses table. Table cells and anchors are escaped for GitHub.
- Untagged → `## Default` (last).

## Filter patterns

- Path only matches all methods: `'/api/users'`, `'/api/admin/*'`.
- Method + path: `'GET /api/users'`.
- Wildcard `/*` matches sub-paths, not the base itself.

## Offline checks and CI

Pass parsed OpenAPI objects, not YAML strings or `ApiDoc`. `buildOpenApiSpec(apiDoc)` returns the object.

| Call | What to inspect |
|---|---|
| `lintOpenApi(spec)` | Basic structure, local references, parameter and response declarations and common example constraints |
| `diffOpenApi(previous, current)` | Checks both inputs before detecting common consumer breaks. Invalid inputs suppress comparison. |
| `snapshotOpenApi(spec)` | Stable JSON with final LF; preserves array order. Includes examples and descriptions. |
| `checkOpenApi(current, { baseline, snapshot, failOnWarnings })` | Optional parsed baseline, exact approved snapshot **text** and optional warning gate |

A `ContractReport` has `ok`, `errors`, `warnings`, sorted `diagnostics` (severity, code, JSON pointer, message) and `coverage: 'offline-subset'`. No remote resolution or complete JSON Schema, OpenAPI or behavioral compatibility guarantee. Complex composition, callbacks and behavior require separate review. From a built repository checkout run `node scripts/check-contract.mjs` or `npm run check:contract --` followed by the same arguments. It is **not** a subcommand of the skill installer.

## Versioning, generated clients and review

- `buildVersionManifest(sources, options?)` produces version and search metadata. `generateVersionedDocs(sources, options?)` returns `{ manifest, files }` with sibling HTML pages, aliases, `index.html` and `versions.json`. Use `{ id, doc, label?, aliases? }` for each source. IDs and aliases must be unique ignoring case. `defaultVersion` is an ID or alias and defaults to the first source. Use `tryIt: false` for read-only pages.
- `generateTypeScriptSdk(apiDoc)` returns standalone TypeScript. The generated `createClient(baseUrl, fetchImpl?)` needs an explicit trusted HTTP(S) URL; `request(operationId, options?)` returns a native Response. Check HTTP status and validate returned data. The SDK is not a runtime validator. Filter unsupported operations such as multipart, cookie parameters, nested query objects and TRACE before generation.
- `buildReviewBundle(headDoc, baseDoc?)` returns `{ report, files }` with `openapi.json`, `review.json` and `review.md`. Require `report.ok` **and** `comparison === 'compared'` in the parsed review metadata. Missing or invalid baselines do not prove compatibility. Digests identify snapshot bytes; they are not signatures.
- These APIs return data in memory. They do not deploy, post comments, approve reviews or overwrite baselines.

## Type augmentation

Importing the package augments auto-router's `RouteMeta` with operation metadata including `headerParams`, `cookieParams`, `security`, `servers`, `callbacks` and `responses`. Use the package's exported types for current option and result definitions; the snippets above show field shapes, not standalone declarations. See [EXAMPLES.md](EXAMPLES.md) for copyable workflows.
