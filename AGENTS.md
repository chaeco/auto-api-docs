# Contribution rules

## Implementation

- Keep strict TypeScript and ESM, extensionless source imports, single quotes, no semicolons and two-space indentation. Give each module one concern and document it.
- Keep the shared intermediate representation as the only contract between normalization and rendering. Do not read raw route metadata inside a renderer.
- Accept the route registry or a route array in the generator. Keep the plugin registry-based. Preserve the legacy route-level auth flag's precedence; never use documentation metadata to enforce access.
- Keep filtering, normalization and defaults in the shared input layer. Report path collisions and keep the first operation in the final ordering. Never merge colliding operations.
- Preserve explicit format allowlists, output overrides and both OpenAPI serializations. Do not write files from the pure generator.
- Register consumed metadata keys and pass only vendor extensions through to OpenAPI. Report dropped fields and recoverable errors as warnings. Give unrecoverable failures a package-prefixed message with a next action.
- Do not mutate caller-owned schemas. Keep conversion optional and injectable; never import zod into runtime source.
- Keep generated artifacts deterministic: no timestamps, machine paths, random values or locale-sensitive ordering. Preserve method rank and code-unit sorting.

## Verification and release

- Keep tests in the source test directory. Run type checking, Jest on Node 20 or newer, and the package build. Preserve Node 18 runtime compatibility.
- Verify the five default artifacts with schema conversion, path parameters, vendor extensions and protected-route metadata. Check that the OpenAPI document parses as 3.0.3.
- Rebuild generated output rather than editing it. Regenerate and check the Pages preview after HTML renderer changes. Include the route metadata augmentation in the build and keep published documentation and skill files in the package allowlist.
- Keep public exports, declarations, option tables, both README editions and the machine-readable API index in sync. Maintain the Claude and Codex skills together.
- Validate the bilingual README contract. After documentation edits regenerate the combined document and verify that a repeat run produces identical bytes.
