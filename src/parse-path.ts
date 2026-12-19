/**
 * Path helpers: framework-style paths → OpenAPI-style paths, plus path-parameter
 * name extraction.
 * 路径工具：框架风格路径 → OpenAPI 风格路径，以及路径参数名提取。
 *
 * Supported parameter syntaxes / 支持的参数写法：
 * - Express/Koa: `:id`, optional `:id?`, constrained `:id(\d+)`
 * - OpenAPI/other frameworks: `{id}` (left untouched)
 * - Wildcards: `*` (mapped to `{wildcard}`)
 */

/** Matches `:name`, `:name?` and `:name(regex)` in one pass. */
const PARAM_RE = /:(\w+)(?:\([^)]*\))?\??/g
/** Matches already-OpenAPI-style `{name}` parameters. */
const BRACE_PARAM_RE = /\{(\w+)\}/g

/** Use Postman/framework notation without altering wildcard filter suffixes. */
export function toColonPath(path: string): string {
  return path.replace(BRACE_PARAM_RE, ':$1')
}

/**
 * Convert a framework-style path to OpenAPI style, e.g.
 * `/api/users/:id` → `/api/users/{id}`, `/api/u/:id?` → `/api/u/{id}`,
 * `/api/u/:id(\d+)` → `/api/u/{id}`. Already-braced paths pass through.
 */
export function convertPath(path: string): string {
  return path
    .replace(PARAM_RE, (_match, name: string) => `{${name}}`)
    .replace(/\*+/g, '{wildcard}')
}

/**
 * Extract parameter names in order, e.g.
 * `/api/:userId/posts/:postId` → `['userId', 'postId']`.
 * Accepts both `:param` and `{param}` spellings; duplicates are collapsed.
 */
export function extractPathParams(path: string): string[] {
  // Canonicalize first so braces and stars inside constraints cannot become
  // phantom parameters, and mixed path syntaxes retain first-appearance order.
  const names = new Set<string>()
  for (const match of convertPath(path).matchAll(BRACE_PARAM_RE)) names.add(match[1])
  return [...names]
}
