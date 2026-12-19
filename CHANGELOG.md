# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-19

### Added

- A shared contract builder for registry apps, route arrays, ApiDoc and OpenAPI 3.0/3.1. Import trusted text or local files with explicit roots, keep recursive schemas and describe multiple environments, authorization alternatives, named examples, callbacks and webhooks. No remote reference fetching.
- Read-only or interactive HTML with schema fields, manual file selection, header credentials scoped to one dialog and redacted request snippets. Postman now includes request variants and saved numeric responses. Markdown records media, examples and reusable models.
- Offline contract checks, snapshots and change reports. Generate static version bundles with aliases, a typed fetch client for the supported subset, or review artifacts with snapshot digests. No publishing or remote writes.
- A reproducible local workflow covering all formats, real loopback HTTP, version navigation and SDK behavior.
- Collapsible navigation, endpoint links and manual HTTP requests in standalone HTML. Use `htmlTryIt: false` for a reference without request controls or transport. The public Pages preview uses this mode; `node example/try-it.mjs` serves a working loopback demo.
- Redesigned the standalone HTML reference with System/Light/Dark, keyboard search, group counts, and controls to expand only visible endpoints. The page still works offline.
- Added a runnable Pages preview generated from a small library catalog.

### Fixed

- Preserve SDK operation names across filters and input reordering, reject duplicate explicit IDs, and flag public SDK name changes separately from HTTP breakage.
- Reject Worker dispatch manifests as documentation input; supply method/path/metadata instead. Check output aliases before writing any files, and reject multi-media parameter content consistently during lint and import.
- Verify demo freshness and release tag, archive identity and notes before publishing. Install that exact tarball in an independent project and exercise its typed SDK, runtime API, docs and bundled skills.

- Preserve mixed parameter order without treating regex quantifiers as path parameters. Match named parameters symmetrically and exclude the root path from its own wildcard.
- Report the actual winner of an OpenAPI path collision after sorting. Emit matching Postman URL variables and select form body modes independently of charset or boundary parameters.

## [0.0.4] - 2026-12-11

A correctness and packaging release: the 0.0.3 test/CI setup was broken, several documented behaviors did not match the code, and the generated artifacts had real-world defects (invalid OpenAPI, broken Markdown tables, dead HTML payload). Everything below is covered by tests and verified with `@apidevtools/swagger-parser` and a jsdom interaction suite.

### Fixed

- **Test suite** — the jest `moduleNameMapper` regex lost its escapes, so it stripped `.js`/`.cjs` from *every* relative specifier (including `node_modules/zod`); 9 of 10 suites could not run. Escaped the pattern and made the ESM invocation cross-platform.
- **CI** — `npm ci` failed on a clean checkout because `@chaeco/auto-router` was a `file:../auto-router` devDependency; it now resolves the published `^0.3.0`. Added a `typecheck` step.
- **`queryParams` as a single JSON Schema** was misread as a `name → ParamSpec` map, emitting parameters named `type`/`properties`/`required` with garbage schemas. Classification is now structural.
- **Meta leakage** — `meta.requiresAuth` and other non-OpenAPI keys were copied into the operation object. Only `x-*` extensions pass through now; everything else is dropped with a warning.
- **Shared schema mutation** — merging `pathParams` extras mutated the author's schema objects, leaking keys into other routes using the same schema.
- **Silent OpenAPI path collisions** — `/u/:id` and `/u/{id}` overwrote each other; the normalizer now warns and the first operation wins.
- **Path syntax** — `:id?`, `:id(\d+)` and `*` produced invalid OpenAPI paths and lost parameters.
- **Input validation** — a single route object threw `routes is not iterable`, a string generated an empty document. Both now fail with actionable errors, and a fully-filtered document warns.
- **Static HTML** — ~35% of the file was a JSON copy of the document that no script read (removed); the theme was never restored from `localStorage`/`prefers-color-scheme` (now restored before first paint); tag chips included secondary tags with no section (dead filters); added mobile and print styles.
- **Markdown** — `|` and newlines broke tables; CJK headings produced `](#)` anchors; documented-but-missing `### path` level removed in favour of the flat structure now documented.
- **Postman** — request bodies were the JSON *Schema* itself; they are now a minimal example payload. Items carry their description.
- **Writes** — custom output paths inside a missing sub-directory crashed; directories are created now.
- **`init-skills`** — `npx … init-skills` treated its own subcommand as the target folder (creating `./init-skills/`); added `--force` to refresh existing copies.
- **Determinism** — sorting used `localeCompare` (locale-dependent) despite the deterministic-output promise; now code-unit comparison, with unknown HTTP methods last.
- **Build** — npm scripts used POSIX `rm`/`cp`, breaking `npm run build` on Windows; removed the misleading sourcemap warning.
- **Recursive zod schemas** — `zod-to-json-schema` expresses recursion with *converter-local* pointers (`#/properties/root`), which are dangling once embedded in a document. They are now lifted into `components.schemas` and rewritten; `$schema` is stripped. Verified with `@apidevtools/swagger-parser`.
- **zod loader** — a CJS-interop module that only exposes `default` (or nothing) now fails with a clear message instead of calling a non-function; conversion failures are reported with their cause.
- **Metadata normalization** — a trailing slash on `baseUrl` produced `https://api.test//api/…` in Postman; blank `title`/`version` emitted an invalid OpenAPI `info`; blank `outDir`/output paths resolved to the project root or a directory. All are normalized now.
- **Response status codes** — keys are trimmed and codes OpenAPI does not allow (`ok`, `success`) are reported instead of silently producing an invalid document.
- **Postman body modes** — form content types now produce `urlencoded`/`formdata` bodies (and multipart gets no manual `Content-Type`, which breaks boundaries); other media types use raw text instead of pretending to be JSON.
- **Prototype-safe copying** — `__proto__`/`constructor`/`prototype` keys from JSON metadata or param specs are ignored when merging.
- **Error context** — write failures now name the path that failed, and an injected `zodToJsonSchema` that returns a non-object fails at the injection point instead of corrupting the document.
- **HTML** — `apply()` runs once on load so a browser-restored search value never leaves a stale empty state.
- **Route hygiene** — method/path whitespace is trimmed and non-standard HTTP methods are reported; `TRACE` is part of the canonical method order.
- **Filters** — patterns accept the OpenAPI `{param}` spelling as well as `:param`, so docs and router config can use either.
- **Postman unions** — `oneOf`/`anyOf` request schemas produce a first-branch example instead of `null`.

### Changed

- **`autoApiDocs` builds only what it writes** — formats disabled through `outputs` are no longer generated and thrown away, saving YAML/HTML serialization on every startup. `formats` is now a documented option on the plugin too.

### Added

- `stats` in `generateApiDocs()` results, surfaced in plugin logs together with normalization warnings.
- Exported building blocks (`normalizeRoutes`, `buildApiDoc`, `generateOpenApi`, `generateHtml`, `generatePostman`, `generateMarkdown`, `groupOperations`, `convertPath`, `extractPathParams`, `matchesFilter`) plus `liftLocalRefs`/`createSchemaRegistry`.
- `npm run typecheck`.
- A second `bin` (`auto-api-docs`) so the documented `npx @chaeco/auto-api-docs init-skills` resolves to the skill installer.
- Functional jsdom test for the generated page (search, chip filtering, theme persistence) alongside the existing markup assertions.
- Bare zod schemas accepted as `pathParams` / `queryParams` values (shorthand for `{ schema }`) instead of silently degrading to `string`.

### Toolchain

- **Updated** — Jest 29 → 30 (with `jest-environment-jsdom` 30 and `@types/jest` 30), `@chaeco/auto-router` 0.4.1, Rollup 4.70 with the latest plugins, `ts-jest` 29.4.15, `tslib` 2.9.1, `yaml` 2.9.1, `zod-to-json-schema` 3.25.2, TypeScript 5.9.3. `tsconfig` targets ES2022; `.nvmrc` is Node 24.
- **CI** — matrix covers Node 20/22/24 (Jest 30's dependency tree requires 20+; the package itself keeps `engines: >=18` because its runtime only needs `yaml`); coverage uploads once instead of once per matrix job; Pages workflow actions updated (checkout 7, upload-pages-artifact 5, deploy-pages 5).
- **Intentionally held** — TypeScript 7 (ts-jest requires `>=4.3 <7`, so the test suite cannot run on it yet) and `@types/node` 26 (types stay aligned with the `>=18` runtime floor).
- **zod 4** — `zod-to-json-schema` cannot read zod 4 internals (it emits an empty schema). zod 4 works through the documented injection point with zod's native `z.toJSONSchema`; the README now says so explicitly, and this is the reason the devDependency stays on zod 3.
- **auto-router 0.4** — the router now only registers routes and no longer classifies them (or enforces auth); `requiresAuth` in meta is documentation-only and triggers an upstream warning. The example drops the removed `defaultRequiresAuth` option, depends on the published `^0.4.1`, and its `tsconfig` no longer pulls the package source into a NodeNext build (which failed with extensionless imports).

## [0.0.3] - 2026-08-19

### Changed

- **Build system → Rollup** — replaced the `tsc` emit pipeline with a unified `rollup` bundle (single ESM `dist/index.js` + bundled `dist/index.d.ts` via `rollup-plugin-dts`). Relative source imports no longer need a `.js` extension; `moduleResolution` is now `bundler`.

## [0.0.2] - 2026-08-14

### Fixed

- **`extractRoutes` input disambiguation** — a bare `RouteInfo[]` is now always treated as a route list (checked with `Array.isArray` before app-like duck-typing), so arrays are never mistaken for an app-like object regardless of element shape.

### Added

- **Project website** — `website/` landing page (unified Chaeco dark-terminal style) with live terminal demo, feature cards, schema tabs, and install CTA.
- **GitHub Pages workflow** — `.github/workflows/pages.yml` deploys `website/` to GitHub Pages on `main` pushes.

## [0.0.1] - 2026-07-31

### Added

- `autoApiDocs()` plugin factory — mirroring auto-router's `app.extend()` pattern, reads `app.$routes.all` and writes generated docs to disk.
- `generateApiDocs()` — pure in-memory generator accepting an app-like object or a bare `RouteInfo[]`.
- **OpenAPI 3.0** output — JSON and YAML; `components.securitySchemes.bearerAuth` added automatically when any route requires auth; per-operation security; `operationId` derivation with de-duplication.
- **Self-contained static HTML** doc site — single file, zero external resources (no CDN/webfonts), dark/light theme, search, tag filtering, tabular-nums stats.
- **Postman Collection 2.1** — `{{baseUrl}}`/`{{token}}` variables, per-tag (or per-path) folders, bearer auth, raw JSON request bodies.
- **Markdown** — tag → path → method grouping, parameter/query tables, request-body JSON blocks, responses tables.
- **Schema metadata** — `summary`, `requestBody`, `queryParams`, `pathParams`, `responses`, `operationId`, `deprecated` on route meta, accepting both JSON Schema and zod (converted via the consumer's `zod-to-json-schema`, never a hard dependency).
- Route filtering via `includeTags`/`excludeTags`/`includePaths`/`excludePaths` (auto-router filter-pattern semantics).
- Optional `RouteMeta` type augmentation for `@chaeco/auto-router`.
- Example project, AI-agent skills (Claude Code + Codex), bilingual README.

### Tested

- 10 test suites, 87 tests: path parsing, schema resolution, route normalization, and all four format generators plus end-to-end integration.

### License

- MIT
