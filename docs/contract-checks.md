# OpenAPI contract checks

Use the generated **OpenAPI document**, not the internal `ApiDoc`, as the review boundary. Check the file a consumer will actually receive. All built-in checks are local, deterministic and opt-in: they do not load other files from the spec, resolve URLs or call a service.

## Author a baseline

The contract checks were introduced in 0.1.0. In this checkout install the locked dependencies and run `npm run build` first. The repository helper imports the built ESM entry. For a published library consumer use the pure functions below instead of assuming scripts are installed.

1. Generate a current OpenAPI 3.0.x or 3.1.x JSON/YAML file with test data, not real credentials.
2. Run the check and create a **candidate** snapshot at a separate path. Do not redirect onto an existing approved snapshot: the shell truncates files before the check runs.
3. Review and commit an approved LF-terminated snapshot alongside the contract. Keep the previously released spec separate from this candidate.

```sh
node scripts/check-contract.mjs current.yaml
node scripts/check-contract.mjs current.yaml --print-snapshot > candidate.snapshot.json
node scripts/check-contract.mjs current.yaml --baseline released.json --snapshot approved.snapshot.json --json
```

The semantic comparison and snapshot serve different purposes. For example, adding a new optional operation need not break existing clients, but it **does** require an updated snapshot. The snapshot orders object keys deterministically, preserves array order and includes documentation and examples. It is a review artifact, not a redaction or signing format.

## Library and CI

```js
import { readFileSync } from 'node:fs'
import { checkOpenApi } from '@chaeco/auto-api-docs'

const read = path => readFileSync(path, 'utf8')
const report = checkOpenApi(JSON.parse(read('current.json')), {
  baseline: JSON.parse(read('released.json')),
  snapshot: read('approved.snapshot.json'),
  failOnWarnings: true,
})
console.log(JSON.stringify(report))
if (!report.ok) process.exitCode = 1
```

- `lintOpenApi(document)` checks one parsed object. `diffOpenApi(previous, current)` checks both, then compares consumer compatibility. Invalid inputs suppress the semantic diff; a stale snapshot alone does not.
- `snapshotOpenApi(document)` returns stable, indented JSON plus a final newline. Supply finite, acyclic JSON data; the direct serializer throws on unsupported input.
- `checkOpenApi(current, options?)` combines these checks. A report has `ok`, `coverage: "offline-subset"`, `errors`, `warnings` and sorted `diagnostics`. Each diagnostic has `severity`, `code`, `pointer` (JSON Pointer, empty for root), and `message`. `baseline.*` points into the old document; `breaking.*` may name a removed location. Warnings keep their severity even when `failOnWarnings` makes the check fail.
- The CLI returns **0** for success, **1** for failed checks (including `--fail-on-warnings`), and **2** for invalid arguments, file or parse errors. `--json` writes only the machine result to stdout. `--print-snapshot` writes the candidate to stdout only on success; don't combine it with `--json` or `--snapshot`.

For CI, generate the spec from the proposed revision, read the last released contract from a trusted base revision and compare the current output against the **proposed** checked-in snapshot. Example step, after building the checkout and preparing both inputs:

```yaml
- name: Check generated API and compare to the released contract
  run: |
    node scripts/check-contract.mjs current.yaml --baseline released.json --snapshot approved.snapshot.json --fail-on-warnings --json > contract-report.json
```

Do not regenerate the approved snapshot in the gate. Separately diff generated HTML, Postman and Markdown against checked-in artifacts when those formats are versioned. A contract snapshot cannot tell whether another renderer is stale.

## Scope and escalation

| Area | Built-in coverage | Use a full checker for |
| --- | --- | --- |
| OpenAPI | Root info/version, path placeholders and parameters, operation IDs, response status/description, declared security names, local JSON Pointer targets | Full dialect validation, URI scopes, anchors, external references, protocol-specific restrictions |
| Examples | Inline and named samples; common scalar types, enum/const, bounds, required fields, nested objects and arrays | Patterns, formats, conditionals, composition, discriminator, read/write direction, complete JSON Schema semantics |
| Breaking changes | Removed paths/operations, parameter and body requirements, removed response statuses/media, common type/enum/field changes, stricter security alternatives | Full schema equivalence, grouped/default response substitution, callbacks, transitive authorization or behavioral guarantees |

This is a conservative subset, not proof of compatibility. A review warning signals a constraint outside a complete local decision. Absence of warnings is **not** proof all constraints were evaluated. Bundle multi-file documents first; non-pointer references and external examples are not fetched.

For release gates use separately pinned, locally installed [Redocly CLI](https://redocly.com/docs/cli/commands/lint) and [oasdiff](https://www.oasdiff.com/docs/getting-started) on trusted, self-contained specs. These are independent optional CI steps, not package dependencies; configure them according to your own network and repository policies.

```sh
redocly lint current.yaml
oasdiff breaking released.json current.yaml --format json
```

Keep the diagnostics and diff in your existing PR system. Review removals, restrictive changes and warnings before accepting a new baseline. Default checks never publish a report or post a comment.
