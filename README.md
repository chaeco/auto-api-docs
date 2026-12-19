# @chaeco/auto-api-docs

Generate OpenAPI, interactive HTML, Postman and Markdown from routes or an existing OpenAPI 3.0/3.1 document. Check changes in CI and build a typed client or versioned reference from the same contract.

[![npm version](https://badge.fury.io/js/%40chaeco%2Fauto-api-docs.svg)](https://badge.fury.io/js/%40chaeco%2Fauto-api-docs)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)

[Install](#install) · [Quick start](#quick-start) · [API](#api) · [Troubleshooting](#errors)

**[English](./README.md) · [简体中文](./README-zh.md) · [CHANGELOG](./CHANGELOG.md) · [llms.txt](./llms.txt) · [AGENTS.md](./AGENTS.md)**

## Install

<details open>
<summary>Package and requirements</summary>

```bash
npm install @chaeco/auto-api-docs
```

ESM-only package (Node >= 18), matching `@chaeco/auto-router`. Use `import`, not `require()`.

For Zod 3 schemas, install the optional converter in your application. For Zod 4, inject the native converter instead (see [Behavior](#behavior)). Plain JSON Schema needs neither package.

```bash
npm install zod@3 zod-to-json-schema
```

The package also ships agent skills for Claude Code and OpenAI Codex; [Behavior](#behavior) documents the `init-skills` subcommand that copies them, and [Docs](#docs) lists the files.

</details>

## Quick start

<details open>
<summary>Usage examples</summary>

Start with a plain route array. Save this as `docs.mjs` and run `node docs.mjs`; it needs no web framework.

```js
import { generateApiDocs } from '@chaeco/auto-api-docs'

const docs = await generateApiDocs(
  [{ method: 'GET', path: '/users/{userId}/posts/:id' }],
  { formats: { openapi: true } },
)
console.log(docs.openapi.json)
```

**Write files instead:** register routes first, then extend your app with the plugin.

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

const app = new YourFramework()

app.extend(autoRouter({ dir: './controllers', prefix: '/api' }))
app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
```

Once the plugin runs, `./docs/` contains:

```text
docs/
├── openapi.json             # OpenAPI 3.0 spec (JSON)
├── openapi.yaml             # OpenAPI 3.0 spec (YAML)
├── index.html               # Self-contained HTML doc site
├── postman-collection.json  # Postman Collection 2.1
└── api.md                   # Markdown documentation
```

Open `docs/index.html` in a browser. Search with `/`, filter by group and switch between System, Light and Dark without a server. The [public preview](./website/example.html) is read-only. For [live requests](#try-a-request), run `node example/try-it.mjs` from a built checkout. Use `htmlTryIt: false` when publishing a reference-only page.

A pure function does the same without an app instance — it returns the artifacts as in-memory strings instead of writing files:

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'

// From an app-like object, or a bare RouteInfo[]:
const docs = await generateApiDocs(app, { formats: { openapi: true } })

// docs.openapiSpec           — raw spec object, for serving in-app
// docs.openapi.json/.yaml    — serialized strings
// docs.warnings, docs.stats  — what was dropped and what was emitted
```

For a runnable demo see [`example/`](example): a mock app registering routes through auto-router, rich meta including zod schemas, and `autoApiDocs()` writing all formats to `./docs`; the walkthrough is in [`example/README.md`](example/README.md).

Already have a spec? [Import and verify it](#contract-workflow). For a complete local run, see the [catalog example](docs/mature-workflow.md). The contract checks, versioned references and generated TypeScript client require 0.1.0 or later.

</details>

<details open>
<summary><strong>Architecture</strong></summary>

The plugin reads `app.$routes.all`. `generateApiDocs` uses the same model without writing files; policy checks can inspect the original spec before normalization.

```mermaid
flowchart TD
  Registry["App route registry"] --> Generate["generateApiDocs"]
  Routes["RouteInfo array"] --> Generate
  Generate --> Normalize["buildContract: filter and normalize"]
  Normalize --> Model["ApiDoc model"]
  Source["OpenAPI 3.0 / 3.1"] --> Import["importOpenApi / importOpenApiFile"]
  Import --> Model
  Source --> Gate["Lint / diff / snapshot"]
  Model --> Publish["Versioned pages / SDK / review bundle"]
  Model --> Render["Selected renderers"]
  Render --> Spec["OpenAPI: JSON + YAML"]
  Render --> Other["HTML / Postman / Markdown"]
  Spec --> Artifacts["In-memory artifacts"]
  Other --> Artifacts
  Artifacts -->|plugin| Files["Files via writeApiDocs"]
```

</details>

## API

<details>
<summary>Options, signatures and types</summary>

Two entry points cover normal use: `autoApiDocs` (plugin, writes files) and `generateApiDocs` (pure, returns strings). Every building block they use is exported from the package root, so a custom pipeline can stop after normalization or render a single format.

### Options

Every option below is accepted by both entry points unless the table says otherwise. `autoApiDocs` takes `AutoApiDocsOptions`, which is `ApiDocsOptions` plus the plugin fields; `generateApiDocs` takes `GenerateApiDocsOptions`, which is `ApiDocsOptions` plus `formats`.

#### Generator options

| Option | Type | Default | Purpose | Affects |
| --- | --- | --- | --- | --- |
| `title` | `string` | `'API Documentation'` | Document title; blank falls back to the default. | OpenAPI `info.title`, HTML `<h1>`/`<title>`, Postman `info.name`, Markdown `# title` |
| `version` | `string` | `'1.0.0'` | Document version; blank falls back to the default. | OpenAPI `info.version`, HTML header badge, Postman `info.version` (not Markdown) |
| `description` | `string` | — (omitted) | Document description; blank is omitted. | OpenAPI `info.description`, Postman `info.description`, Markdown paragraph and HTML introduction |
| `baseUrl` | `string` | `'http://localhost:3000'` | Server address; trailing slashes stripped. | OpenAPI `servers[0].url`, Postman `{{baseUrl}}` variable and `raw` URLs, HTML introduction and request destination, Markdown `Base URL:` line |
| `openapiVersion` | `'3.0.3' \| '3.1.0'` | `'3.0.3'` | Route output dialect; imports keep the source version. | OpenAPI |
| `servers` | `ApiServer[]` | `[{ url: baseUrl }]` | Ordered environments. If also provided, `baseUrl` must match the expanded first URL. | OpenAPI, HTML, Postman, Markdown |
| `components` | `Record<string, unknown>` | — | Reusable OpenAPI objects including named `schemas`. | ApiDoc |
| `securitySchemes` | `Record<string, Schema>` | — | Scheme metadata, not secret values. Overrides component schemes of the same name. | ApiDoc |
| `security` | `ApiSecurityRequirement[]` | — | Global documentation defaults. An operation can opt out with `[]`. | ApiDoc |
| `webhooks` | `Record<string, unknown>` | — | 3.1 only. Descriptive metadata; nothing is invoked. | OpenAPI, Markdown |
| `includeTags` | `string[]` | — (all routes) | Keep only routes whose tags intersect the list; an empty array filters nothing. | All four (through the operation list) |
| `excludeTags` | `string[]` | — (none) | Drop routes whose tags intersect the list. | All four |
| `includePaths` | `string[]` | — (all routes) | Keep only routes matching at least one pattern. | All four |
| `excludePaths` | `string[]` | — (none) | Drop routes matching any pattern. | All four |
| `groupBy` | `'tag' \| 'path'` | `'tag'` | Grouping strategy. | HTML sections and navigation, Postman folders, Markdown sections (not OpenAPI) |
| `htmlTryIt` | `boolean` | `true` | Include manual requests. Set to `false` to omit the form and its transport. | HTML only; does not force HTML generation |
| `sort` | `boolean` | `true` | Deterministic ordering by path, then method rank; `false` keeps registration order. | All four |
| `zodToJsonSchema` | `(schema: unknown) => Record<string, unknown>` | — (dynamic `import('zod-to-json-schema')`) | Injection point for zod conversion; bypasses the dynamic import. | All four (through resolved schemas) |
| `formats` | `Partial<Record<'openapi' \| 'html' \| 'postman' \| 'markdown', boolean>>` | all four (`generateApiDocs`) | Allowlist: a missing key means `false`. | Which artifacts exist at all |

#### Plugin options

`AutoApiDocsOptions` adds these fields:

| Option | Type | Default | Purpose | Affects |
| --- | --- | --- | --- | --- |
| `outDir` | `string` | `'./docs'` | Output directory; blank or whitespace-only falls back to the default. | Every written file |
| `outputs` | `ApiDocsOutputOptions` | `{}` (all formats at conventional names) | Per-format file control. | Every written file |
| `formats` | `Partial<Record<'openapi' \| 'html' \| 'postman' \| 'markdown', boolean>>` | derived from `outputs` | Restricts what is generated; useful when a custom `outputs` layout hides an intent. | Every generated artifact |
| `logging` | `boolean` | `true` | Print generation logs through `console.log/warn/error`. | Console output only |
| `onLog` | `(level: 'info' \| 'warn' \| 'error', message: string) => void` | — | Custom log sink, same contract as auto-router's `onLog`. When passed, it receives every message and `logging` is ignored. | Console output only |

#### Output overrides

`ApiDocsOutputOptions` fields and the files they control:

| Option | Type | Default | Purpose | Affects |
| --- | --- | --- | --- | --- |
| `outputs.openapi` | `boolean \| { json?: string \| boolean; yaml?: string \| boolean }` | `true` | `false` skips both spec files; an object sets per-file paths. | `openapi.json`, `openapi.yaml` |
| `outputs.openapi.json` | `string \| boolean` | `'openapi.json'` | Custom path inside `outDir`, or `false` to skip the JSON file. | `openapi.json` |
| `outputs.openapi.yaml` | `string \| boolean` | `'openapi.yaml'` | Custom path inside `outDir`, or `false` to skip the YAML file. | `openapi.yaml` |
| `outputs.html` | `boolean \| string` | `'index.html'` | Custom path, `true` for the default name, `false` to skip. | HTML file |
| `outputs.postman` | `boolean \| string` | `'postman-collection.json'` | Same contract. | Postman file |
| `outputs.markdown` | `boolean \| string` | `'api.md'` | Same contract. | Markdown file |

```typescript
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoApiDocs({
  outDir: './docs',
  outputs: {
    openapi: { json: 'spec.json', yaml: false },  // custom JSON path, no YAML
    html: 'api.html',                             // custom HTML path
    postman: false,                               // no Postman collection
    // markdown omitted → api.md is written
  },
}))
```

Relative paths are resolved inside `outDir` and missing sub-directories are created. An empty or whitespace-only string falls back to the conventional filename; an absolute path is used as given and escapes `outDir`. Disabling a format stops it from being generated, but a file written by an earlier run is not deleted.

### `autoApiDocs(options) => (app) => Promise<void>`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `options` | `AutoApiDocsOptions` | No | `{}` | Plugin, output and generator options; see [Options](#options). |

**Returns** `(app: AppLike) => Promise<void>` — the extension function for `app.extend()`. It logs progress, generates the enabled formats and writes them into `outDir`.

**Throws** — `Error` `Auto API docs plugin requires an application instance` when called without an app; `Error` when `app.$routes.all` is missing or not an array; every error `generateApiDocs` and the writer can raise.

```ts
import { autoApiDocs } from '@chaeco/auto-api-docs'

// Pass the result to app.extend() in your framework's boot sequence:
const plugin = autoApiDocs({ outDir: './docs', outputs: { postman: false } })
console.log(typeof plugin) // function
```

### `generateApiDocs(input, options) => Promise<GeneratedDocs>`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `input` | `ApiDocsSource` | Yes | — | Registry app, route list, `ApiDoc` or parsed OpenAPI object. |
| `options` | `GenerateApiDocsOptions` | No | `{}` | Generator options plus the `formats` allowlist. |

**Returns** `Promise<GeneratedDocs>` — `{ openapi?: { json, yaml }, html?: string, postman?: string, markdown?: string, openapiSpec?, postmanCollection?, warnings: string[], stats }`. Keys of disabled formats are absent, not `undefined`.

**Throws** — `Error` `auto-api-docs: no routes found. …` for empty or unrecognized input; `TypeError` for a single route object; schema-conversion errors from `resolveSchema`.

```ts
import { generateApiDocs } from '@chaeco/auto-api-docs'

const docs = await generateApiDocs([{ method: 'get', path: '/health' }], { formats: { markdown: true } })
console.log(docs.stats.total) // 1
```

### `buildContract(input, options?) => Promise<ContractResult>`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `input` | `ApiDocsSource` | Yes | — | Route list, registry app, API model or parsed OpenAPI object. |
| `options` | `ApiDocsOptions` | No | `{}` | Filters and metadata. Set the dialect and components on the original document when importing. |

Returns `{ apiDoc, warnings }` without producing output files. Passing an imported document does not convert its dialect.

### `importOpenApi(input) => ContractResult`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `input` | `unknown` | Yes | — | Trusted JSON, YAML text or parsed object; no I/O. |

Normalizes 3.0.x or 3.1.x. Inspect `warnings` for unsupported fields and unresolved schema references. Invalid containers throw with the affected location.

### `importOpenApiFile(file, options?) => Promise<ContractResult>`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `file` | `string` | Yes | — | Trusted local document. |
| `options` | `OpenApiFileOptions` | No | `{}` | Explicit `allowedRoots` for relative JSON/YAML file references. |

Bundles local references into one document. At most 32 files and 16 MiB combined. Remote requests are never made.

### `lintOpenApi(input) => ContractReport`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `input` | `unknown` | Yes | — | Parsed OpenAPI document, before normalization. |

Offline structural and policy checks; not a complete OpenAPI validator.

### `diffOpenApi(previous, current) => ContractReport`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `previous` | `unknown` | Yes | — | Parsed baseline document. |
| `current` | `unknown` | Yes | — | Parsed candidate document. |

Reports selected incompatible changes. Fix structural errors first: an invalid document prevents comparison.

### `snapshotOpenApi(input) => string`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `input` | `unknown` | Yes | — | Finite acyclic JSON data. |

Sorts object keys, preserves array order and appends one LF. No file is written.

### `checkOpenApi(current, options?) => ContractReport`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `current` | `unknown` | Yes | — | Parsed candidate document. |
| `options` | `ContractCheckOptions` | No | `{}` | Optional `baseline`, canonical `snapshot` text and `failOnWarnings`. |

Combines lint, drift and change checks. Inspect `ok` and `diagnostics`; see [contract checks](docs/contract-checks.md).

### `buildVersionManifest(sources, options?) => VersionManifest`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `sources` | `readonly VersionSource[]` | Yes | — | Ordered `{ id, doc, label?, aliases? }` inputs. |
| `options` | `VersionOptions` | No | `{}` | `defaultVersion` may name a version ID or alias. |

Returns version links and a public operation search index. Supply distinct IDs, aliases and per-version operation IDs.

### `generateVersionedDocs(sources, options?) => VersionBundle`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `sources` | `readonly VersionSource[]` | Yes | — | Same sources as the version manifest. |
| `options` | `VersionOptions` | No | `{}` | Choose `defaultVersion`, `groupBy` and `tryIt`. |

Returns `manifest` and `files` (`versions.json`, canonical pages, aliases and `index.html`) without writing or deploying them.

### `generateTypeScriptSdk(doc) => string`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `doc` | `ApiDoc` | Yes | — | Normalized operations and schemas. |

Returns typed fetch client source. Unsupported features can reject generation. Check the [supported subset](docs/publishing.md) before compiling.

### `buildReviewBundle(head, base?) => ReviewBundle`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `head` | `ApiDoc` | Yes | — | Normalized candidate. |
| `base` | `ApiDoc` | No | — | Prior normalized contract for change review. |

Returns a report, snapshot and JSON/Markdown review files with SHA-256 provenance. Does not post comments, deploy or publish.

### `normalizeRoutes(routes, options) => Promise<{ operations, warnings, schemas }>`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `routes` | `ApiRouteInfo[]` | Yes | — | Raw registry entries. |
| `options` | `ApiDocsOptions` | Yes | — | Filtering, ordering, dialect, schemas and security defaults. |

**Returns** `Promise<{ operations: ApiOperation[]; warnings: string[]; schemas: Record<string, Schema> }>` — the IR plus the schemas lifted from local `$ref`s.

**Throws** on schema conversion errors or unusable metadata. Recoverable issues appear in `warnings`.

```ts
import { normalizeRoutes } from '@chaeco/auto-api-docs'

const { operations, warnings } = await normalizeRoutes([{ method: 'get', path: '/u/:id' }], {})
```

### `buildApiDoc(operations, options, schemas) => ApiDoc`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `operations` | `ApiOperation[]` | Yes | — | Normalized operations. |
| `options` | `ApiDocsOptions` | Yes | — | `title`, `version`, `description`, `baseUrl` are read. |
| `schemas` | `Record<string, Schema>` | No | — | Lifted schemas for `components.schemas`. |

**Returns** `ApiDoc` — `{ info, baseUrl, operations, schemas?, stats, servers?, security?, securitySchemes?, components?, … }`; blank `title`/`version` fall back to the defaults, `baseUrl` loses trailing slashes.

**Throws** — nothing.

```ts
import { buildApiDoc } from '@chaeco/auto-api-docs'

const apiDoc = buildApiDoc([], { title: 'Orders' })
console.log(apiDoc.stats.total) // 0
```

### `generateOpenApi(apiDoc) => { spec, json, yaml }`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | Yes | — | Normalized document. |

**Returns** `{ spec: Record<string, unknown>; json: string; yaml: string }` — the spec object plus both serializations.

**Throws** — nothing; a YAML serialization failure surfaces from `yaml.stringify`.

```ts
import { buildApiDoc, generateOpenApi } from '@chaeco/auto-api-docs'

const { json, yaml } = generateOpenApi(buildApiDoc([], {}))
```

### `buildOpenApiSpec(apiDoc) => Record<string, unknown>`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | Yes | — | Normalized document. |

**Returns** `Record<string, unknown>` — the OpenAPI 3.0 / 3.1 spec object, without serialization.

**Throws** — nothing.

```ts
import { buildApiDoc, buildOpenApiSpec } from '@chaeco/auto-api-docs'

const spec = buildOpenApiSpec(buildApiDoc([], {}))
console.log(spec.openapi) // '3.0.3'
```

### `toJson(spec) => string`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `spec` | `Record<string, unknown>` | Yes | — | Spec-like object. |

**Returns** `string` — `JSON.stringify(spec, null, 2)`, no trailing newline.

**Throws** — `TypeError` on cyclic input, as `JSON.stringify` does.

```ts
import { toJson } from '@chaeco/auto-api-docs'

console.log(toJson({ openapi: '3.0.3' })) // "{\n  \"openapi\": \"3.0.3\"\n}"
```

### `toYaml(spec) => string`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `spec` | `Record<string, unknown>` | Yes | — | Spec-like object. |

**Returns** `string` — `yaml.stringify(spec, { aliasDuplicateObjects: false })`, so repeated objects are expanded instead of aliased.

**Throws** — `Error` from `yaml` on unsupported values.

```ts
import { toYaml } from '@chaeco/auto-api-docs'

console.log(toYaml({ openapi: '3.0.3' })) // "openapi: 3.0.3\n"
```

### `generateHtml(apiDoc, groupBy, options?) => string`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | Yes | — | Normalized document. |
| `groupBy` | `'tag' \| 'path'` | Yes | — | Section grouping; no default at this level, `generateApiDocs` passes `options.groupBy ?? 'tag'`. |
| `options` | `{ tryIt?: boolean; versions?: VersionManifest; currentVersion?: string }` | No | `{}` | Set `tryIt: false` for a read-only reference. |

**Returns** `string` — a complete `<!DOCTYPE html>` document with inline CSS and JS.

**Throws** — nothing.

```ts
import { buildApiDoc, generateHtml } from '@chaeco/auto-api-docs'

const html = generateHtml(buildApiDoc([], { title: 'Orders' }), 'tag')
```

### `generatePostman(apiDoc, groupBy) => { collection, json }`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | Yes | — | Normalized document. |
| `groupBy` | `'tag' \| 'path'` | Yes | — | Folder grouping. |

**Returns** `{ collection: Record<string, unknown>; json: string }` — collection v2.1 object and its pretty JSON.

**Throws** — nothing.

```ts
import { buildApiDoc, generatePostman } from '@chaeco/auto-api-docs'

const { json } = generatePostman(buildApiDoc([], {}), 'path')
```

### `buildPostmanCollection(apiDoc, groupBy) => Record<string, unknown>`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | Yes | — | Normalized document. |
| `groupBy` | `'tag' \| 'path'` | Yes | — | Folder grouping. |

**Returns** `Record<string, unknown>` — the collection object, without serialization.

**Throws** — nothing.

```ts
import { buildApiDoc, buildPostmanCollection } from '@chaeco/auto-api-docs'

const collection = buildPostmanCollection(buildApiDoc([], {}), 'tag')
```

### `generateMarkdown(apiDoc, groupBy) => string`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | Yes | — | Normalized document. |
| `groupBy` | `'tag' \| 'path'` | Yes | — | Section grouping. |

**Returns** `string` — the Markdown document, starting with `# <title>`.

**Throws** — nothing.

```ts
import { buildApiDoc, generateMarkdown } from '@chaeco/auto-api-docs'

const markdown = generateMarkdown(buildApiDoc([], {}), 'tag')
```

### `groupOperations(operations, groupBy) => Group[]`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `operations` | `ApiOperation[]` | Yes | — | Normalized operations. |
| `groupBy` | `'tag' \| 'path'` | Yes | — | Dispatch to `groupByTag` or `groupByPath`. |

**Returns** `Array<{ name: string; operations: ApiOperation[] }>` — groups sorted by name with `Default` last.

**Throws** — nothing.

```ts
import { groupOperations } from '@chaeco/auto-api-docs'

console.log(groupOperations([], 'tag')) // []
```

### `groupByTag(operations) => Group[]`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `operations` | `ApiOperation[]` | Yes | — | Normalized operations. |

**Returns** `Array<{ name: string; operations: ApiOperation[] }>` — one group per first tag; untagged operations go to `Default`.

**Throws** — nothing.

```ts
import { groupByTag } from '@chaeco/auto-api-docs'

console.log(groupByTag([])) // []
```

### `groupByPath(operations) => Group[]`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `operations` | `ApiOperation[]` | Yes | — | Normalized operations. |

**Returns** `Array<{ name: string; operations: ApiOperation[] }>` — one group per path segment; when all operations share the first segment, grouping starts at the next one.

**Throws** — nothing.

```ts
import { groupByPath } from '@chaeco/auto-api-docs'

console.log(groupByPath([])) // []
```

### `convertPath(path) => string`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `path` | `string` | Yes | — | Framework-style path. |

**Returns** `string` — OpenAPI-style path: `:id` → `{id}`, `:id?` → `{id}`, `:id(\d+)` → `{id}`, `*` → `{wildcard}`, `{id}` untouched.

**Throws** — nothing.

```ts
import { convertPath } from '@chaeco/auto-api-docs'

console.log(convertPath('/api/users/:id/posts/*')) // /api/users/{id}/posts/{wildcard}
```

### `extractPathParams(path) => string[]`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `path` | `string` | Yes | — | Framework- or OpenAPI-style path. |

**Returns** `string[]` — parameter names in source order, deduplicated, using `wildcard` at the first `*` segment and ignoring quantifiers inside constraints.

**Throws** — nothing.

```ts
import { extractPathParams } from '@chaeco/auto-api-docs'

console.log(extractPathParams('/api/:userId/posts/{postId}')) // [ 'userId', 'postId' ]
```

### `matchesFilter(routePath, routeMethod, rawPattern) => boolean`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `routePath` | `string` | Yes | — | Route path, framework-style or braced. |
| `routeMethod` | `string` | Yes | — | Route method, any case. |
| `rawPattern` | `string` | Yes | — | `'/api/x'`, `'GET /api/x'` or `'/api/x/*'`. |

**Returns** `boolean` — whether the route matches the pattern; see [Filter matching](#filter-matching) for the semantics.

**Throws** — nothing.

```ts
import { matchesFilter } from '@chaeco/auto-api-docs'

console.log(matchesFilter('/api/users/42', 'GET', 'GET /api/users/*')) // true
```

### `resolveSchema(value, options, label) => Promise<Schema | undefined>`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `Schema \| ZodSchemaLike \| undefined` | Yes | — | Plain schema or zod schema. |
| `options` | `{ zodToJsonSchema?: (schema: unknown) => Record<string, unknown> }` | Yes | — | Converter injection point. |
| `label` | `string` | Yes | — | Location used in error messages. |

**Returns** `Promise<Schema | undefined>` — `undefined` for `undefined` input, the value itself for plain JSON Schema, a converted schema for zod.

**Throws** — `TypeError` when the injected converter returns `null`, an array or a primitive; `Error` when a zod schema has no usable converter.

```ts
import { resolveSchema } from '@chaeco/auto-api-docs'

console.log(await resolveSchema({ type: 'string' }, {}, 'demo')) // { type: 'string' }
```

### `isZodSchema(value) => boolean`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `unknown` | Yes | — | Any value. |

**Returns** `boolean` — true when the value exposes `_def` (object), `safeParse` and `parse` (functions).

**Throws** — nothing.

```ts
import { isZodSchema } from '@chaeco/auto-api-docs'

console.log(isZodSchema({ type: 'string' })) // false
```

### `liftLocalRefs(schema, registry, warnings) => Schema`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `schema` | `Schema` | Yes | — | Schema that may contain converter-local `$ref`s. |
| `registry` | `SchemaRegistry` | Yes | — | `Map<string, Schema>` receiving the referenced targets. |
| `warnings` | `string[]` | No | — | Receives one entry per unresolvable `$ref`. |

**Returns** `Schema` — a clone with `$schema` removed and `#/…` refs rewritten to `#/components/schemas/<Name>`.

**Throws** — nothing; a non-serializable schema is returned unchanged.

```ts
import { createSchemaRegistry, liftLocalRefs } from '@chaeco/auto-api-docs'

const registry = createSchemaRegistry()
const schema = liftLocalRefs({ type: 'object', properties: { a: { $ref: '#/properties/b' }, b: { type: 'string' } } }, registry)
console.log(schema.properties.a.$ref) // #/components/schemas/B
```

### `createSchemaRegistry() => SchemaRegistry`

| Param | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| — | — | — | — | Takes no arguments. |

**Returns** `SchemaRegistry` — a fresh `Map<string, Schema>`; create one per generated document.

**Throws** — nothing.

```ts
import { createSchemaRegistry } from '@chaeco/auto-api-docs'

console.log(createSchemaRegistry().size) // 0
```

### `HTTP_METHODS`

| Export | Type | Description |
| --- | --- | --- |
| `HTTP_METHODS` | `readonly ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'TRACE']` | Canonical method order: the sort key for operations and the set used to recognize `'GET /path'` filter patterns. Unknown methods rank after `TRACE`. |

**Returns** — not a function; a frozen tuple used by `normalizeRoutes` and `matchesFilter`.

**Throws** — nothing.

```ts
import { HTTP_METHODS } from '@chaeco/auto-api-docs'

console.log(HTTP_METHODS[0]) // GET
```

### Types

`ApiDocsOptions`, `GenerateApiDocsOptions`, `AutoApiDocsOptions`, `ApiDocsOutputOptions`, `GeneratedDocs`, `GeneratedArtifacts`, `ApiDocStats`, `ApiRouteMeta`, `ApiRouteInfo`, `RouteRegistryLike`, `AppLike`, `ApiDocsSource`, `Schema`, `SchemaRegistry`, `ZodSchemaLike`, `ParamSpec`, `ResponseSpec`, `RequestBodySpec`, `ApiDoc`, `ApiOperation`, `ApiParam`, `ApiResponse`, `ApiRequestBody`, `GroupBy`, `RouteMeta`.

`ApiServer`, `ApiSecurityRequirement`, `ApiExample`, `ApiExamples`, `ApiMediaType`, `MediaTypeSpec`, `ContentRequestBodySpec`, `ContractResult`, `OpenApiFileOptions`, `ContractDiagnostic`, `ContractReport`, `ContractCheckOptions`, `VersionSource`, `VersionManifest`, `VersionOptions`, `VersionBundle`, `ReviewBundle`.

The IR types (`ApiDoc`, `ApiOperation`, `ApiParam`, `ApiResponse`, `ApiRequestBody`) are the contract between normalization and the generators; they are exported so a custom renderer can consume the same shape.

</details>

## Behavior

Generate reference docs from route descriptors (`method`, `path`, optional `meta`), not from a Worker dispatch manifest: it cannot supply a trustworthy documentation contract. Choose distinct paths for generated files, including on case-insensitive filesystems. Output conflicts are rejected before writes. The offline diff warns about a changed SDK `operationId` even when the HTTP route is stable; use `failOnWarnings` to gate SDK consumers.

<details>
<summary>How it works</summary>

### Contract workflow

For a parsed input, run `checkOpenApi` on the original before adaptation. For trusted local files, use the file adapter. Inspect warnings before using output.

```ts
import { importOpenApiFile, generateApiDocs, checkOpenApi } from '@chaeco/auto-api-docs'

const { apiDoc, warnings } = await importOpenApiFile('./spec/api.yaml', {
  allowedRoots: ['./spec'],
})
if (warnings.length) console.warn(warnings)
const docs = await generateApiDocs(apiDoc, { htmlTryIt: false })
const report = checkOpenApi(docs.openapiSpec)
if (!report.ok) throw new Error(JSON.stringify(report.diagnostics))
```

Use `importOpenApi` for text or objects. File references require explicit allowed roots and stay local (JSON/YAML only, up to 32 files and 16 MiB). Container references resolve into the model; recursive schema pointers stay references. The importer is not a byte-preserving editor: it merges inherited parameters, resolves defaults and may add generated operation IDs. It does not execute callbacks or webhooks, or convert schema dialects. Check the [quality rules](docs/contract-checks.md) and [versioning, rollback and SDK limits](docs/publishing.md).

### Output formats

The default plugin writes five files in four formats. `openapi.json` and `openapi.yaml` carry the same spec object in two serializations; `index.html` is a self-contained page (no CDN, no webfonts, system/light/dark themes, search, group filters); `postman-collection.json` is a Collection 2.1 with bearer auth and folders; `api.md` is GitHub-flavored Markdown with an anchored contents list.

Ordering is deterministic (`sort: true` sorts by path, then method rank) and no run-dependent value reaches the output, so the same registry produces byte-identical files on every machine. There is no runtime dependency on `@chaeco/auto-router`: an app-like object carrying `$routes.all` and a bare `RouteInfo[]` are treated the same way (see [Input contract](#input-contract)).

### Input contract

The plugin requires `app.$routes.all`. The pure generator also accepts route arrays, `ApiDoc` and parsed OpenAPI input. Route fields:

| Field | Type | Required | Read by | Notes |
| --- | --- | --- | --- | --- |
| `method` | `string` | Yes | `normalizeRoutes` | Trimmed and upper-cased. A non-canonical method is emitted as-is with a warning. |
| `path` | `string` | Yes | `normalizeRoutes` | Trimmed; a missing leading `/` is added. Framework syntax (`:id`, `:id?`, `:id(regex)`, `*`) and `{id}` are both accepted. |
| `meta` | `object` | No | `normalizeRoutes` | Plain record; a non-object value is treated as `{}`. Fields in [Meta fields](#meta-fields). |
| `requiresAuth` | `boolean` | No | `normalizeRoutes` | Legacy route-level flag (auto-router 0.3.x). Wins over `meta.requiresAuth` when both exist. |
| `app.$routes.all` | `RouteInfo[]` | Yes (app-like input) | `generate.ts`, `auto-api-docs.ts` | Must be an array with at least one entry; `$routes` present but `all` missing or empty throws. |
| `app.$routes.publicRoutes` | `RouteInfo[]` | — | nothing | Typed on `RouteRegistryLike`, never read. auto-router 0.4 dropped route classification. |
| `app.$routes.protectedRoutes` | `RouteInfo[]` | — | nothing | Same: typed only. Use `meta.requiresAuth` instead. |

A bare array is always treated as a route list, even when its elements look like an app object.

### Meta fields

Schemas are declared where the route is defined, in the `meta` argument of `createHandler`:

```typescript
import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

const LoginSchema = z.object({
  username: z.string().min(1),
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

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `summary` | `string` | `meta.description`, then `"METHOD path"` | Short operation title. Used as the HTML row title and the Postman item name. |
| `description` | `string` | — | Longer description. Omitted from the OpenAPI operation when it equals `summary`. |
| `tags` | `string[]` | `[]` | Non-empty strings only. Drives `includeTags`/`excludeTags` and `groupBy: 'tag'`. |
| `operationId` | `string` | derived | Explicit IDs must be unique across the full source. Derived collisions get deterministic suffixes before tag/path filtering, with a warning. |
| `deprecated` | `boolean` | `false` | Adds `deprecated: true` to the operation, a badge in HTML/Markdown, `(deprecated)` in Postman. |
| `requiresAuth` | `boolean` | `false` | Documentation-only protection marker: OpenAPI `security`, Postman bearer auth, lock markers. auto-router 0.4+ does not enforce it. |
| `requestBody` | `Schema \| ZodSchemaLike \| RequestBodySpec \| ContentRequestBodySpec` | — | Request body schema or spec object. |
| `queryParams` | `Record<string, ParamSpec \| ZodSchemaLike> \| Schema \| ZodSchemaLike` | — | Query parameters as a name→spec map, or one object schema describing all of them. |
| `pathParams` | `Record<string, ParamSpec \| ZodSchemaLike>` | — | Enriches parameters derived from the path template. |
| `responses` | `Record<string, ResponseSpec>` | `{ default: { description: 'OK' } }` | Responses keyed by status code or `default`. |
| `headerParams`, `cookieParams` | `Record<string, ParamSpec>` | — | Additional parameter locations. A cookie is metadata, not an automatic browser credential. |
| `security`, `servers`, `callbacks` | `ApiSecurityRequirement[]`, `ApiServer[]`, `Record<string, unknown>` | — | Per-operation policy, environments and callback metadata. |
| `x-*` | `unknown` | — | The only other keys that reach the OpenAPI operation object (vendor extensions). |
| any other key | `unknown` | — | Dropped, and collected into one warning. |

`ParamSpec`:

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `description` | `string` | — | Copied onto the parameter object. |
| `required` | `boolean` | `false` for query, always `true` for path | Required flag. |
| `schema` | `Schema \| ZodSchemaLike` | — | Overrides the scalar fields below. |
| `type` | `'string' \| 'number' \| 'integer' \| 'boolean'` | `'string'` when nothing else is set | Scalar type. |
| `enum` | `unknown[]` | — | Copied into the schema. |
| `default` | `unknown` | — | Copied into the schema. |
| `example` | `unknown` | — | Copied into the schema. |
| `examples` | `Record<string, ApiExample>` | — | Named examples instead of `example`. |
| `style`, `explode` | `string`, `boolean` | — | OpenAPI parameter serialization metadata. |
| any other key | `unknown` | — | Merged into the parameter's schema object. |

`RequestBodySpec`:

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `schema` | `Schema \| ZodSchemaLike` | required | Body schema. A spec object is recognized by a `schema` key whose value is an object or zod schema. |
| `required` | `boolean` | `true` | `required` on the OpenAPI requestBody object. |
| `description` | `string` | — | Copied onto the requestBody object. |
| `contentType` | `string` | `'application/json'` | Media type key in `content`. |

`ResponseSpec`:

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `description` | `string` | `'OK'` | Response description. |
| `schema` | `Schema \| ZodSchemaLike` | — | Becomes `content['application/json'].schema`. |
| `content` | `Record<string, MediaTypeSpec>` | — | Media type → schema map; takes precedence over `schema`. |
| `headers`, `links` | `Record<string, unknown>` | — | Response metadata by status. |

A non-object response spec is stringified into `description`.

### Route normalization

`src/normalize-routes.ts` turns raw routes into the IR. Per route, in order:

| Step | Rule |
| --- | --- |
| Shape check | Non-object entries, non-string `method`/`path`, and empty strings are skipped with a warning. |
| Normalization | `method` trimmed and upper-cased; `path` trimmed and prefixed with `/` when missing. |
| Method check | A method outside `HTTP_METHODS` is emitted as-is with a warning. |
| De-duplication | A repeated `METHOD path` pair is skipped with `Duplicate route skipped: …`. |
| Filtering | Tag filters, then path filters; a filtered route produces no operation and no warning. |
| `summary` | `meta.summary`, then `meta.description`, then `"METHOD path"`. |
| `description` | `meta.description`, dropped when it equals `summary`. |
| `operationId` | `meta.operationId`, or derived from the path (`GET /api/users/:userId` → `getApiUsersUserId`); a repeat gets `-2`, `-3`. |
| `security` inputs | Route-level `requiresAuth`, then `meta.requiresAuth`, then `meta.security`, then global `security`. A legacy true flag means bearer; `[]` and an anonymous alternative `{}` allow public access. This does not enforce auth. |
| Path conversion | `convertPath` produces `openapiPath`; the first operation in the final order wins a collision (registration order when `sort: false`); a warning identifies both routes. |
| Parameters | Path, query, header and cookie declarations. |
| Bodies | `meta.requestBody` → `ApiRequestBody`. |
| Responses | `meta.responses` → `ApiResponse[]`, or `{ default: { description: 'OK' } }`. |
| Extensions | `x-*` keys are kept; other unconsumed keys are dropped and collected into one warning. |
| Sorting | With `sort: true`, by path (code-unit comparison) then method rank. |

### Filtering

| Option | Matching rule |
| --- | --- |
| `includeTags` | Kept when at least one route tag is in the list. Empty or missing list → no tag filter. |
| `excludeTags` | Dropped when at least one route tag is in the list. Applied after `includeTags`. |
| `includePaths` | Kept when at least one pattern matches (see [Filter matching](#filter-matching)). |
| `excludePaths` | Dropped when at least one pattern matches, even if `includePaths` matched. |

Pattern forms, identical to `@chaeco/auto-router`'s route filters:

```typescript
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoApiDocs({
  includePaths: ['/api/users', 'GET /api/auth/*'],  // path only, and method + path
  excludePaths: ['/api/admin/*'],                    // wildcard covers sub-paths
}))
```

### Filter matching

`src/matches-filter.ts`. Patterns are trimmed; a leading word that is a canonical HTTP method becomes a method constraint.

| Pattern | Matches | Does not match |
| --- | --- | --- |
| `/api/users` | `/api/users`, `/api/users/` | `/api/users/42` |
| `GET /api/users` | `GET /api/users` only | `POST /api/users` |
| `/api/admin/*` | `/api/admin/foo`, `/api/admin/foo/bar` | `/api/admin` itself |
| `GET /api/users/{id}` | `/api/users/:id` | `/api/users` |

One trailing slash is ignored on both sides, and either side may use `{param}` or `:param` with the same name. The root wildcard `/*` excludes `/`.

### Path parameters

`src/parse-path.ts` defines the syntax, `src/normalize-routes.ts` (`buildPathParameters`) builds the objects.

| Path syntax | `openapiPath` | Parameter |
| --- | --- | --- |
| `/api/users/:id` | `/api/users/{id}` | `id` |
| `/api/users/:id?` | `/api/users/{id}` | `id`, still `required: true` in OpenAPI |
| `/api/users/:id(\d+)` | `/api/users/{id}` | `id`; the constraint is not emitted |
| `/api/users/{id}` | unchanged | `id` |
| `/api/files/*` | `/api/files/{wildcard}` | `wildcard` |

Path parameters are always `required: true`. The schema is `meta.pathParams[name].schema` when given, else the scalar fields of that spec, else `{ type: 'string' }`; unrecognized spec keys merge into a clone of the schema, so the author's object is never mutated.

### Query parameters

`meta.queryParams` is read in two forms; `src/normalize-routes.ts` (`buildQueryParameters`, `looksLikeQuerySchema`) decides which one applies.

| Form | Detection | Result |
| --- | --- | --- |
| Name → spec map | Every key is an object spec or a bare zod schema | One parameter per key; `required` defaults to `false`. |
| One object schema | zod schema, or an object with a string `type`, a string `$ref`, an object `properties`, an all-string `required` array, or an `allOf`/`anyOf`/`oneOf` array | One parameter per `properties` key; `required` comes from the schema's `required` array. |

A schema without `properties` produces the warning `Query params for … look like a schema but have no "properties"; none were emitted.` A map value that is not an object is skipped with a warning. `__proto__`, `constructor` and `prototype` keys are ignored in both forms.

### Request body and responses

| Input | Behavior |
| --- | --- |
| `meta.requestBody` as `RequestBodySpec` | Recognized by a `schema` key holding an object or zod schema; `required` defaults to `true`, media type to `application/json`. |
| `meta.requestBody.content` | Media type → schema or `{ schema, example?, examples?, encoding? }`. Choose a single `example` or named `examples` (each `{ value, summary? }`). Same shape for `responses[status].content`. |
| `meta.requestBody` as a bare schema | Wrapped as `{ required: true, content: { 'application/json': { schema } } }`. |
| `meta.responses` missing | `[{ status: 'default', description: 'OK' }]`. |
| `meta.responses` with `content` | Content map wins over `schema`; each schema is resolved and lifted. |
| `meta.responses` with `schema` | `content: { 'application/json': { schema } }`. |
| `meta.responses` with a non-object value | Stringified into `description`. |
| Status codes | Trimmed; `1xx`–`5xx`, `NXX` ranges and `default` are valid, anything else is emitted as-is with a warning. Sorted numerically, `default` last. |
| Description default | `'OK'`. |

### Schema resolution

`src/resolve-schema.ts` and `src/zod-loader.ts`.

| Value | Path |
| --- | --- |
| `undefined` | Returned as `undefined`, so no body/param/response is emitted. |
| Plain JSON Schema | Passed through unchanged. |
| zod schema + `options.zodToJsonSchema` | Converter called with the schema; a non-object result throws `TypeError`. |
| zod schema without a converter | `import('zod-to-json-schema')` from the consumer's `node_modules`, using the named export or the `default` interop export. |
| zod schema, converter missing or failing | `Error` naming the location, the install command and the cause. |

Detection is duck-typed on `_def`, `safeParse` and `parse`; no zod import exists in this package.

### JSON Schema vs zod

Every place that accepts a schema accepts both, including `pathParams` and `queryParams` values:

```typescript
// Plain JSON Schema
requestBody: { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } }

// zod — converted automatically
requestBody: { schema: z.object({ name: z.string() }) }

// A bare zod schema is shorthand for `{ schema }`
pathParams: { userId: z.string().uuid() }
```

zod 3 schemas are detected by duck-typing and converted with `zod-to-json-schema` resolved from **your** `node_modules`, so it runs against your zod instance. If the converter is missing you get an error naming the fix; a bare zod schema is accepted as `{ schema }` shorthand while a non-object param spec is skipped with a warning.

### Customizing zod conversion

For bundler-constrained environments, or to use your own converter, pass it explicitly:

```typescript
// zod 3
import { zodToJsonSchema } from 'zod-to-json-schema'
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoApiDocs({ zodToJsonSchema: (schema) => zodToJsonSchema(schema) }))
```

**zod 4** is supported through the same injection point: `zod-to-json-schema` cannot read zod 4 internals (it emits an empty schema), so pass zod's native `z.toJSONSchema`:

```typescript
import { z } from 'zod'
import type { ZodType } from 'zod'
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoApiDocs({
  zodToJsonSchema: (schema) => z.toJSONSchema(schema as ZodType),
}))
```

The converter must return a plain object; returning `null`, an array or a primitive throws `TypeError` at the injection point instead of corrupting the document.

### Schema refs

`src/schema-refs.ts` (`liftLocalRefs`, `createSchemaRegistry`). `zod-to-json-schema` expresses recursion with pointers relative to the schema root (`#/properties/root`), which dangle once the schema sits under `paths/…`. The pass deep-clones the schema, deletes the `$schema` dialect marker, resolves every local `$ref`, registers the target under a PascalCase name (de-duplicated with `-2`, `-3`) and rewrites the pointer to `#/components/schemas/<Name>`. Unresolvable pointers stay unchanged with a warning. The caller's schema object is never mutated; a value that cannot be JSON-serialized is returned as-is.

### Schema warnings

Normalization problems never throw; they are collected in `GeneratedDocs.warnings` and logged as `⚠️` lines by the plugin:

| Warning (leading text) | Trigger |
| --- | --- |
| `Skipped a route entry that is not an object.` | A `null` or non-object element in the registry. |
| `Skipped a route entry without a string \`method\`/\`path\`.` | `method` or `path` is not a string. |
| `Skipped a route with an empty method or path.` | Both are strings, but one is empty after trimming. |
| `Non-standard HTTP method "<METHOD>" on <path>; it is emitted as-is but may not be valid OpenAPI.` | Method outside `HTTP_METHODS`. |
| `Duplicate route skipped: <METHOD> <path>` | The same method and path appear twice in the registry. |
| `Route "<a>" collides with "<b>" after OpenAPI path conversion (both become <key>); only the first is emitted in the OpenAPI spec.` | Two framework paths normalize to one OpenAPI path (`/u/:id` and `/u/{id}`). |
| `Response status "<code>" on <METHOD> <path> is not a valid OpenAPI status code; it was emitted as-is.` | A response key that is not `1xx`–`5xx`, `NXX` or `default`. |
| `Query params for <METHOD> <path> look like a schema but have no "properties"; none were emitted.` | A single-schema `queryParams` without `properties`. |
| `Query param "<name>" on <METHOD> <path> is not an object spec and was skipped.` | A map value that is neither an object spec nor a zod schema. |
| `Meta keys not valid on an OpenAPI operation were dropped: <keys>. Prefix them with "x-" to emit them as extensions.` | Any meta key that is not consumed and not `x-*`. |
| `Could not resolve schema $ref "<ref>"; it was left unchanged.` | A local `$ref` pointing outside the schema. |
| `All routes were filtered out (includeTags/excludeTags/includePaths/excludePaths); the generated documents are empty.` | Every operation was filtered away, so the artifacts are valid but empty. |

### Grouping

`src/group-routes.ts`.

| `groupBy` | Group name | Ordering |
| --- | --- | --- |
| `'tag'` | First tag of the operation, or `Default` when untagged | Alphabetical, `Default` last |
| `'path'` | First path segment; when every operation shares the same first segment (a router `prefix`), the next segment is used and a route with only that prefix lands in `Default` | Alphabetical, `Default` last |

Grouping affects HTML sections and navigation, Postman folders and Markdown sections. The OpenAPI spec is unaffected: it is keyed by path.

### Type augmentation

`src/route-meta-augmentation.d.ts` (copied to `dist/route-meta-augmentation.d.ts`) declares a module augmentation for `@chaeco/auto-router`:

| Augmented `RouteMeta` field | Declared type |
| --- | --- |
| `summary` | `string?` |
| `tags` | `string[]?` |
| `operationId` | `string?` |
| `deprecated` | `boolean?` |
| `requiresAuth` | `boolean?` |
| `requestBody` | `unknown` |
| `queryParams` | `unknown` |
| `pathParams` | `unknown` |
| `responses` | `unknown` |

It adds narrower properties under auto-router's existing `[key: string]: unknown` index signature, so nothing breaks; the file is inert when `@chaeco/auto-router` is not installed, and `index.ts` re-exports the base type as `RouteMeta`. The four schema fields are typed `unknown` on purpose — the runtime accepts JSON Schema, zod and spec objects, so a narrow type would reject valid input.

### OpenAPI 3.0 / 3.1

`src/openapi.ts`. One generator, two files:

| Artifact | Default file | Enabled by | Disabled by |
| --- | --- | --- | --- |
| JSON spec | `openapi.json` | `outputs.openapi: true` (default), or a string in `outputs.openapi.json` | `outputs.openapi: false`, or `outputs.openapi.json: false` |
| YAML spec | `openapi.yaml` | `outputs.openapi: true` (default), or a string in `outputs.openapi.yaml` | `outputs.openapi: false`, or `outputs.openapi.yaml: false` |

Structure of the spec object:

| Field | Content |
| --- | --- |
| `openapi` | `'3.0.3'` by default, `'3.1.0'` by request; imported 3.0.x and 3.1.x preserve their version. |
| `info` | `title`, `version`, plus `description` when set |
| `servers` | `servers` when supplied, otherwise `[{ url: baseUrl }]` for routes. |
| `paths` | One key per `openapiPath`; methods lower-cased inside the path item; on a normalized-path collision the first operation wins |
| `paths.*.security` | Effective requirements, preserving explicit public overrides and alternatives. |
| `paths.*.responses` | From `meta.responses`, or `{ default: { description: 'OK' } }` |
| `paths.*.<method>.x-*` | Vendor extensions from meta, but only when the key does not collide with a generated field |
| `components` | Provided components plus lifted schemas. Legacy `requiresAuth: true` implies a bearer scheme. |

#### JSON artifact

`JSON.stringify(spec, null, 2)`, UTF-8, no trailing newline, keys in insertion order: `openapi`, `info`, `servers`, `paths`, `components`. Use `toJson(buildOpenApiSpec(apiDoc))` to reproduce it outside the plugin.

Customization points: every option in [Generator options](#generator-options) that reaches `info` or `servers`, `meta.requiresAuth` for the security scheme, `x-*` meta keys for anything else. There is no post-generation hook — take `docs.openapiSpec`, change it, and serialize with `toJson` / `toYaml` yourself.

#### YAML artifact

`yaml.stringify(spec, { aliasDuplicateObjects: false })`: the same object graph as the JSON file, in the same key order, with repeated objects expanded instead of aliased to `*id001`. Use `toYaml(buildOpenApiSpec(apiDoc))` to reproduce it outside the plugin.

Customization points are identical to the JSON artifact; the only difference is serialization. Tabs and indentation settings are not exposed — run `yaml.stringify` on `docs.openapiSpec` with your own options if you need them.

### Static HTML

`src/html.ts` (`generateHtml`).

- Default file `index.html`; `outputs.html` takes a custom path, `false` skips it.
- The introduction shows the base URL, description and total, public and protected endpoint counts. Collapse the sidebar or individual groups. Select an endpoint link to jump to its documentation. On small screens the navigation opens as a drawer; press `Esc` to close it.
- Press `/` to focus search. Match a method, route or OpenAPI path, summary, description, tag or operation ID. Results reflect both the active group and your search. `Esc` clears the query; **Reset filters** clears both filters when no results match.
- Expand or collapse all visible endpoints, or open a single endpoint for its description, parameters, request body and responses. Tables scroll independently and are keyboard accessible.
- Choose **System**, **Light** or **Dark**. A small inline script applies the saved choice (`api-docs-theme`) before first paint. System follows OS changes live; the controls still work if storage is blocked. Motion respects the reduced-motion preference. Print styles hide controls.
- The page needs no server, CDN, external script, image or font. To refresh the repository preview after a renderer change, run `npm run build`, `node scripts/build-demo.mjs`, then `node scripts/build-demo.mjs --check`.

Customization points: `title`, `version`, `description`, `baseUrl`, `groupBy`, `htmlTryIt`. The colour tokens are CSS custom properties in the generated `<style>` (`--accent`, `--bg`, `--line`, and the `[data-theme="dark"]` overrides), so a post-processed page can be re-themed without editing this package; there is no template or CSS-override option.

#### Try a request

**Public preview or API console?** To distribute a read-only file, use `htmlTryIt: false` with `generateApiDocs` or `autoApiDocs`. This omits both the form and its sending code, not the HTML file. The low-level equivalent is `generateHtml(apiDoc, 'tag', { tryIt: false })`. Other formats are unchanged. The repository's [Library API preview](./website/example.html) is read-only.

1. For a working local API, clone the repository, run `npm ci` and `npm run build`, then `node example/try-it.mjs`. Open the printed loopback URL. The page and handlers share an origin. No account is needed.
2. Open `GET /books/:id`, choose **Try it**, enter `b-42` for `id`, check the destination, then select **Send GET**. Expect a real HTTP 200. For `POST /loans`, use `{"bookId":"b-42"}` for 201 or another ID for 409. The local demo never saves a loan. Stop it with Ctrl+C.
3. On your own API, verify the HTTP(S) address (`baseUrl`, default `http://localhost:3000`), fill in path and query parameters, then add any required headers and a JSON or text body where supported. Opening an endpoint or preparing a request does not send it. The response shows status, elapsed time, browser-visible headers and body. Cancelling stops the browser waiting; it cannot undo changes the server already made.

**Request limits.** Choose an HTTP(S) environment without URL credentials, query or fragment. Enter one header per line. Browser-managed headers (`Cookie`, `Host`) are unavailable. Choose a declared example or edit JSON, text, URL-encoded or multipart forms. Multipart uses selected files only; raw binary upload is not supported. GET/HEAD omit bodies. CONNECT, TRACE and TRACK have no Try it action.

Bearer tokens and header API keys are optional, memory-only and scoped to the open dialog. Use HTTPS or a loopback fixture. Cookie, query key and OAuth flows remain descriptive. The cURL/fetch preview redacts values; inspect it before sharing. Client validation covers common schema shapes, not every JSON Schema keyword.

The page omits automatic credentials, clears request fields when closed, and limits response previews to 512 KiB. Requests time out after 30 seconds. The browser calls your server directly. There is no proxy, redirect following or automatic sign-in. Your API must allow the page's origin, method and headers under CORS. For local checks prefer the same-origin demo over opening a file directly. HTTPS pages can also encounter mixed-content restrictions. Never embed secrets in a URL, schema or example. Request data is not saved in browser storage by this page; a request still reaches the destination you choose.

### Postman Collection 2.1

`src/postman.ts` (`generatePostman`).

- Default file `postman-collection.json`; `outputs.postman` takes a custom path, `false` skips it.
- `info.schema` is `https://schema.getpostman.com/json/collection/v2.1.0/collection.json`; `info.name` is the title, `info.version` the version, `info.description` the description when set.
- Collection variables: `baseUrl`, empty `token`, per-operation environment overrides and empty `apiKey_*` placeholders for header schemes.
- One folder per group; folder items are named after the operation summary, with the description (and `(deprecated)`) as item description.
- Paths use normalized `:name` variables. Parameter examples prefill path and query values; optional queries start disabled. Operation overrides use the same server variable in `url.raw` and `url.host`.
- One bearer or header API key scheme can become a request auth template. Multiple alternatives, cookie and other flows are documented for manual configuration.
- Each request media type and inline named example has a separate item. JSON and text use `raw`; `urlencoded` and `formdata` retain form fields. Multipart file fields start empty. Saved examples use numeric response codes; ranges and `default` stay in the description.
- Explicit values win over schema-derived samples. A generated placeholder is not a guarantee of schema validity.

Customization points: `title`, `version`, `description`, `baseUrl`, `groupBy`. No request scripts, tests or pre-request hooks are generated; post-process `docs.postmanCollection` to add them.

### Markdown

`src/markdown.ts` (`generateMarkdown`).

- Default file `api.md`; `outputs.markdown` takes a custom path, `false` skips it.
- Structure: `# <title>`, the description paragraph, `*Total N · Public N · Protected N*`, ``Base URL: `…` ``, `## Contents` linking to every group, then one `## <group>` per group.
- Per operation: ``#### `METHOD /path` `` plus ` 🔒` when protected and ` ~~(deprecated)~~` when deprecated; a `> summary` quote when the summary is not the derived `"METHOD path"`; the description; `**Parameters:**` with a Name/In/Required/Description/Schema table; the request body as a fenced block with its media type in the lead-in line; `**Responses:**` with a Status/Description/Schema table.
- Includes named examples, per-media schema and response metadata. Schemas and declared webhooks appear after the operation groups.
- Anchors are GitHub-style and Unicode-aware, so CJK group names link correctly; repeated group names get `-1`, `-2`; the `Contents` heading is reserved so a tag named `Contents` links to its own section.
- Table cells escape `|` as `\|` and newlines as `<br>`; link labels escape brackets.

Customization points: `groupBy`. The request-body fence is always `json`, even for `application/x-www-form-urlencoded` or `multipart/form-data` bodies — treat that as a known limitation and post-process the string when a different language tag matters.

### Writing files

`src/write-files.ts` (`writeApiDocs`).

| Aspect | Behavior |
| --- | --- |
| Timing | Files are written when the plugin function runs, after `generateApiDocs` resolved, so a generator error leaves the previous files untouched. |
| Directory creation | `outDir` and every custom file's parent directory are created with `mkdir -p` semantics. |
| Write order | `openapi.json`, `openapi.yaml`, then the HTML, Postman and Markdown files. |
| Overwrite policy | Each file is truncated and replaced with `writeFileSync`; no backup, no merge, no diff. |
| Stale files | A disabled format is not written, and a file from an earlier run is left on disk. |
| Path resolution | String paths resolve against `outDir`; an absolute path is used as given. |
| Return value | `{ files: string[] }` with absolute paths, each also logged. |

### AI tool skills

The package ships agent skills for Claude Code and OpenAI Codex. Run this once after installing:

```bash
npx @chaeco/auto-api-docs init-skills            # copy into the current project
npx @chaeco/auto-api-docs init-skills ./my-app   # or a specific directory
npx @chaeco/auto-api-docs init-skills --force    # refresh an existing copy
```

| Argument | Type | Default | Description |
| --- | --- | --- | --- |
| positional directory | `string` | `process.cwd()` | Target project root; the subcommand word itself is ignored. |
| `--dir <path>` | `string` | `process.cwd()` | Same target, explicit form. |
| `--force` / `-f` / `--update` | `boolean` | `false` | Replace an existing `.claude/skills/auto-api-docs` or `.codex/skills/auto-api-docs` copy. |

The command copies `SKILL.md`, `REFERENCE.md` and `EXAMPLES.md` into `<target>/.claude/skills/auto-api-docs/` and `<target>/.codex/skills/auto-api-docs/`. Existing copies are left untouched unless `--force` is passed, so upgrades never overwrite local edits.

</details>

## Errors

<details>
<summary>Causes and remedies</summary>

Everything below is thrown; the table names the error type, the leading text of the message and the fix. Problems found while reading routes are not errors: they are collected in `GeneratedDocs.warnings` and listed in [Schema warnings](#schema-warnings).

| Code / message | When it is raised | How to handle |
| --- | --- | --- |
| `Error`: `auto-api-docs: no routes found. Run autoRouter()/staticAutoRouter() first, or pass a RouteInfo[] to generateApiDocs().` | Input is not an array and has no `$routes`; `$routes.all` is missing, not an array or empty; the array itself is empty. | Register routes first, or pass the array directly. |
| `TypeError`: `auto-api-docs: expected a RouteInfo[] (or an app with $routes.all) but got a single route object. Wrap it in an array: generateApiDocs([route]).` | One `{ method, path }` object passed instead of an array. | Wrap it: `generateApiDocs([route])`. |
| `Error`: `Auto API docs plugin requires an application instance` | The plugin function was called without an app. | Call it as `autoApiDocs(options)(app)`. |
| `Error`: `auto-api-docs: app.$routes.all is missing. Run autoRouter()/staticAutoRouter() before autoApiDocs(), or pass routes directly to generateApiDocs().` | `app.$routes` is absent or `all` is not an array. | Run the router before the docs plugin. |
| `Error`: `auto-api-docs: failed to create output directory <absolute path>: <cause>` | `mkdirSync` failed (permissions, a file in the way). | Fix `outDir`, which is always reported as an absolute path. |
| `Error`: `auto-api-docs: failed to write <path>: <cause>` | `writeFileSync` failed (permissions, read-only mount, directory in the way). | Fix the target path; the failing file is named. |
| `TypeError`: `auto-api-docs: options.zodToJsonSchema returned <null/type> for <label>; it must return a JSON Schema object.` | An injected converter returned `null`, an array or a primitive. | Return a plain schema object; `<label>` names the route and field. |
| `Error`: `auto-api-docs: <label> is a zod schema, but zod-to-json-schema is not installed or could not convert it. … Reason: <cause>` | A zod schema reached `resolveSchema` with no converter and no usable dynamic import. | `npm install zod@3 zod-to-json-schema`, or pass `zodToJsonSchema`. |
| `Error`: `zod-to-json-schema did not expose a zodToJsonSchema() function` | The dynamic import resolved to a module without a callable export (wrapped by the error above). | Install a version that exports `zodToJsonSchema` (or `default`). |

</details>

## Compatibility

<details>
<summary>Supported environments</summary>

| Item | Value | Notes |
| --- | --- | --- |
| Node.js | `>= 18.0.0` | `engines` field; `.nvmrc` is 24. The test runner needs Node >= 20. |
| Module system | ESM only | `"type": "module"`, `exports` maps `"."` (types/import/default) and `"./package.json"`. No CJS entry. |
| Runtime dependencies | `yaml` ^2.9.1 | Marked external in the Rollup build and resolved from the consumer's `node_modules`. |
| `@chaeco/auto-router` | devDependency `^0.4.1`, not a runtime dependency | No import at runtime; the package is structurally compatible with `RouteInfo`. The `RouteMeta` augmentation needs it installed for types and is inert otherwise. |
| auto-router 0.3.x | Supported | Route-level `requiresAuth` is still read, and wins over `meta.requiresAuth`. |
| auto-router 0.4+ | Supported | The router only registers routes and no longer classifies or enforces auth; `meta.requiresAuth` is documentation-only and triggers a one-line upstream warning. |
| zod | Optional, zod 3 or 4 | zod 3 through `zod-to-json-schema` (^3.25.2) or an injected converter; zod 4 only through the injected converter. |
| Output standards | OpenAPI 3.0.3 / 3.1.0, Postman Collection 2.1, HTML, Markdown | Swagger 2.0 and automatic dialect conversion are not supported. |
| Browsers | Any current browser | The HTML page ships inline CSS/JS only; no polyfills. |
| Build toolchain | Rollup 4 (ESM bundle + bundled `.d.ts`), TypeScript 5.9, Jest 30, `ts-jest` | `npm run typecheck`, `npm run build` and `npm run test:coverage` run in CI on Node 20/22/24. |

</details>

## Docs

<details>
<summary>Related files</summary>

| File | Contents |
| --- | --- |
| [`README.md`](README.md) | This file: install, quick start, per-export API reference, options, behavior, errors and compatibility. |
| [`README-zh.md`](README-zh.md) | 简体中文版本，章节与英文版一一对应。 |
| [`CHANGELOG.md`](CHANGELOG.md) | Release notes: every behavior change per version. |
| [`AGENTS.md`](AGENTS.md) | Editing, compatibility and verification rules for coding agents. |
| [`llms.txt`](llms.txt) | Machine-readable index: quick facts, minimal example, one line per runtime export, constraints. |
| [`llms-full.txt`](llms-full.txt) | Every documentation file concatenated in a fixed order; generated by `npm run docs:llms`. |
| [`example/README.md`](example/README.md) | Generate files with mock routes and Zod schemas, or run the standalone loopback API for live HTTP tests. |
| [`docs/contract-checks.md`](docs/contract-checks.md) | Offline policy, comparison and snapshot checks. |
| [`docs/publishing.md`](docs/publishing.md) | Static versions, rollback, TypeScript client and review artifacts. |
| [`docs/mature-workflow.md`](docs/mature-workflow.md) | Run the complete loopback example. |
| `.claude/skills/auto-api-docs/`, `.codex/skills/auto-api-docs/` | Agent skills (`SKILL.md`, `REFERENCE.md`, `EXAMPLES.md`) scaffolded by `npx @chaeco/auto-api-docs init-skills`; see [AI tool skills](#ai-tool-skills). |

</details>

## License

<details>
<summary>License terms</summary>

[MIT](LICENSE)

</details>
