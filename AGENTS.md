# AGENTS.md

`@chaeco/auto-api-docs` turns the route registry that `@chaeco/auto-router` fills at startup into OpenAPI 3.0, a self-contained HTML page, a Postman Collection and Markdown. This file is the working map for coding agents: where each behaviour lives, how to run it, and what breaks if you are careless.

## Repository map

| Path | Responsibility |
| --- | --- |
| `src/index.ts` | Barrel: the 23 runtime exports, the type exports, and the `RouteMeta` augmentation import that makes the augmentation active as soon as the package types load. |
| `src/auto-api-docs.ts` | `autoApiDocs()` plugin factory. Normalizes `outDir`, derives the `formats` allowlist from `outputs` (so disabled formats are never built), creates the logger, validates `app.$routes.all`, calls the generator, then `writeApiDocs`. |
| `src/generate.ts` | `generateApiDocs()`. Extracts `RouteInfo[]` from an app-like object or a bare array (three distinct errors for three distinct input mistakes), runs `normalizeRoutes`, dispatches per format, returns artifacts + `openapiSpec` / `postmanCollection` + `warnings` + `stats`. |
| `src/normalize-routes.ts` | Largest module (594 lines): tag/path filtering, duplicate + whitespace + non-standard-method handling, `operationId` derivation and de-duplication, path/query parameters, request body, responses, `x-*` passthrough and dropped-key warnings, sorting, plus `buildApiDoc`, `normalizeBaseUrl`, `normalizeInfo`. |
| `src/openapi.ts` | Spec assembly only: `openapi: '3.0.3'`, `servers[0].url`, `security` per operation, `components.securitySchemes.bearerAuth` when any operation is protected, sorted `components.schemas`, then `toJson` / `toYaml`. |
| `src/html.ts` | Self-contained page. All CSS and JS are string constants in this file; the search haystack, tag chips, `details` rows, theme persistence and print styles live here. No external requests. |
| `src/postman.ts` | Collection v2.1 object: `{{baseUrl}}` / `{{token}}` variables, folder per group, path vars, disabled optional query params, bearer auth, and a body whose mode follows the declared media type (raw JSON example, `urlencoded`, `formdata`, raw text). |
| `src/markdown.ts` | Markdown document: `# title`, stats, base URL, `## Contents` with a Unicode-aware slugger, one `## group` per group, `#### \`METHOD /path\`` per operation, parameter/response tables, request-body JSON fence. Table-cell escaping lives here. |
| `src/group-routes.ts` | `groupByTag` (first tag, untagged → `Default`), `groupByPath` (first path segment, shared leading segment skipped, `Default` last), `groupOperations` dispatch, and the `Default`-last group ordering. |
| `src/normalize-routes.ts` → `buildPathParameters` | Path params always `required: true`, `{ type: 'string' }` fallback, `meta.pathParams` enrichment merged into a cloned schema. |
| `src/parse-path.ts` | `convertPath` (`:id`, `:id?`, `:id(regex)`, `*` → `{id}` / `{wildcard}`) and `extractPathParams` (order-preserving, deduplicated, `{param}` accepted). |
| `src/resolve-schema.ts` | `isZodSchema` duck-typing (`_def` + `safeParse` + `parse`) and `resolveSchema`: plain JSON Schema passes through, zod goes through the injected converter or a dynamic `import('zod-to-json-schema')`, with the failure modes named in the error. |
| `src/zod-loader.ts` | The only place that dynamically imports `zod-to-json-schema`, kept separate so tests can stub it and so bundler-constrained consumers can bypass it entirely. |
| `src/schema-refs.ts` | `liftLocalRefs`: deep-clones a schema, drops `$schema`, rewrites converter-local `$ref` pointers to `#/components/schemas/...` and registers the targets; `createSchemaRegistry`. |
| `src/write-files.ts` | `writeApiDocs`: recursive `mkdir` for `outDir` and for custom sub-paths, `outputs` resolution (string path / `false` / default name), write-error reporting with the failing path, returns the written file list. |
| `src/matches-filter.ts` | `matchesFilter` — auto-router filter semantics for `includePaths` / `excludePaths`: path-only, `METHOD /path`, trailing-slash tolerance, `{param}` ↔ `:param` equivalence, `/*` matching sub-paths but not the base. |
| `src/http-methods.ts` | `HTTP_METHODS`, `isHttpMethod`, `methodRank`, `compareStrings` (code-unit, locale-independent — the deterministic-output guarantee depends on it). |
| `src/log.ts` | `createLogger`: `onLog` wins over `logging`, otherwise `console.log/warn/error`. |
| `src/types.ts` | Public types plus the shared IR (`ApiDoc`, `ApiOperation`, `ApiParam`, `ApiResponse`, `ApiRequestBody`) that every generator consumes. |
| `src/route-meta-augmentation.d.ts` | `declare module '@chaeco/auto-router'` adding `summary`, `tags`, `operationId`, `deprecated`, `requiresAuth`, `requestBody`, `queryParams`, `pathParams`, `responses` to `RouteMeta`. Copied verbatim into `dist/` by the build. |
| `src/__tests__/` | 13 Jest suites, 135 tests: `generate`, `auto-api-docs`, `normalize-routes`, `openapi`, `html`, `html-interaction` (jsdom), `postman`, `markdown`, `parse-path`, `resolve-schema`, `zod`, `regressions`, `log`. |
| `scripts/init-skills.js` | `bin` for `npx @chaeco/auto-api-docs init-skills`: copies `.claude/skills/auto-api-docs` and `.codex/skills/auto-api-docs` into a project, `--force` to refresh. |
| `scripts/build-llms.mjs` | Zero-dependency, deterministic concatenation of the doc files into `llms-full.txt`; `--check` fails when the output is stale. |
| `dist/` | Rollup output (`index.js`, `index.js.map`, `index.d.ts`) plus the copied augmentation file. Generated — never edited. |
| `example/` | Runnable demo: mock framework, `controllers/`, `autoRouter()` + `autoApiDocs()` writing five files into `docs/`. |
| `website/` | Static GitHub Pages site (`index.html`, `app.js`, `style.css`), deployed by `.github/workflows/pages.yml`. |

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dev + runtime dependencies. |
| `npm run build` | `clean` → Rollup ESM bundle + bundled `.d.ts` → copy `src/route-meta-augmentation.d.ts` into `dist/`. |
| `npm run dev` | Rollup in watch mode. |
| `npm run clean` | Remove `dist/` and `dist-types/`. |
| `npm run typecheck` | `tsc --noEmit -p tsconfig.json` (excludes `src/__tests__`). |
| `npm test` | Jest over `src/**/*.test.ts` with `--experimental-vm-modules`. |
| `npm run test:coverage` | Same, with coverage into `coverage/`. |
| `npm run docs:llms` | Regenerate `llms-full.txt` from the fixed file list. |
| `npm run docs:llms:check` | Exit 1 when `llms-full.txt` does not match the current docs. |
| `npm run docs:readme` | Validate `README.md` and the Chinese edition against the shared five-package README template: section order, fixed table headers, API heading shape, EN/ZH parity. |
| `npm run prepack` | Runs `build` before packing/publishing. |
| `cd example && npm install && npm run dev` | Run the demo app; it writes `example/docs/` via `file:..`, so build the package first. |

## Conventions

- TypeScript strict, `target: ES2022`, `module: ESNext`, `moduleResolution: bundler`. Source imports are extensionless; tests import `../x.js`.
- No semicolons, single quotes, 2-space indentation, one export per concern, a module-level doc comment naming the module's job.
- The IR in `src/types.ts` is the only contract between normalization and the four generators. Add a field to the IR before any generator needs it; generators never touch raw route meta.
- User-facing failures throw `Error` / `TypeError` with an `auto-api-docs:` prefix and a next action. Recoverable problems are pushed to `context.warnings` as strings and surface through `GeneratedDocs.warnings` and the plugin log.
- Never mutate caller-owned values: parameters spread before merging, `liftLocalRefs` deep-clones, `$schema` is deleted from the clone.
- Output must stay deterministic: no dates, no absolute paths, no random values, no `localeCompare` — compare with `compareStrings` and order methods with `methodRank`.
- New public API needs four edits: `src/index.ts` export, `README.md` + `README-zh.md` contract block, `llms.txt` API line, and a rebuild so `dist/index.d.ts` picks it up.

## Gotchas

- **`dist/` is generated.** Hand edits disappear on the next `npm run build` (and `prepack` builds before every publish). Change `src/`, rebuild, commit the artifact only if the repo's release flow requires it.
- **`package.json` `files` ships agent-facing docs.** The list contains `dist`, `.claude/skills/auto-api-docs`, `.codex/skills/auto-api-docs`, `scripts/init-skills.js`, `CHANGELOG.md`, `README.md`, `README-zh.md`, `llms.txt`, `llms-full.txt`, `AGENTS.md`. The two skill trees are near-duplicates (`SKILL.md`, `REFERENCE.md`, `EXAMPLES.md`): edit both, and rerun `npm run docs:llms` so the published `llms-full.txt` matches the READMEs.
- **The generator depends on the router's route object shape.** It reads exactly `app.$routes.all[].method`, `.path`, `.meta` (plus the legacy route-level `.requiresAuth`). `RouteRegistryLike.publicRoutes` / `.protectedRoutes` are typed but never read — auto-router 0.4 dropped route classification. A non-array `all` throws, a missing `method`/`path` or a non-object `meta` is skipped or treated as `{}` with a warning, so a shape change upstream silently empties the docs.
- **`meta.requiresAuth` is documentation-only.** auto-router 0.4.1 prints a warning when it sees that key and does not enforce auth; the example relies on this. Do not "fix" the warning here.
- **Only `x-*` meta keys reach the OpenAPI operation.** Adding a new consumed key means adding it to `CONSUMED_META_KEYS` in `src/normalize-routes.ts`, otherwise it leaks into the operation object (or into the dropped-keys warning).
- **`outputs` and `formats` interact.** `autoApiDocs` derives `formats` from `outputs`; an explicit `formats` is an allowlist where a missing key means `false`, so `formats: { html: false }` builds nothing. `generateOpenApi` always serializes both JSON and YAML, so `outputs.openapi.json` alone still pays for YAML serialization.
- **Filter values are normalized, not trusted.** Blank `title`/`version`/`outDir` fall back to defaults, `baseUrl` loses trailing slashes, and an empty `includeTags: []` means "no filter". These normalizations live in `normalize-routes.ts` / `auto-api-docs.ts`, not in the generators.
- **zod is not a dependency.** Conversion runs in the consumer's runtime through `zod-loader.ts`; the devDependency is zod 3 because `zod-to-json-schema` cannot read zod 4 internals (zod 4 only works through an injected converter). Tests must not import the package's own zod into source paths.
- **Jest needs Node >= 20** (`--experimental-vm-modules`), even though the published package supports Node >= 18. Tests live in `src/__tests__` (see `jest.config.mjs` `testMatch`), not in a root `__tests__` folder.
- **OpenAPI path collisions are reported, not merged.** `/users/:id` and `/users/{id}` both normalize to `/users/{id}`; the first operation wins and a warning names both routes. Do not "helpfully" merge them.

## Verification checklist

- [ ] `npm run typecheck` passes.
- [ ] `npm test` passes (13 suites, `src/__tests__`).
- [ ] `npm run build` regenerates `dist/index.js`, `dist/index.d.ts` and copies `dist/route-meta-augmentation.d.ts`.
- [ ] `npm run docs:llms` produces a file, and running it twice leaves `llms-full.txt` byte-identical (`npm run docs:llms:check`).
- [ ] `node scripts/build-llms.mjs --check` passes after any doc edit.
- [ ] A route array with a zod body, a path param, an `x-` extension and a `requiresAuth` flag produces all five artifacts, and `docs/openapi.json` still parses as OpenAPI 3.0.3.
- [ ] Every option touched in the change appears in the README options table, the `llms.txt` API/Quick facts section, and the layout/behaviour claims in `AGENTS.md`.
