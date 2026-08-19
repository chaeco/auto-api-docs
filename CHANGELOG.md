# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
