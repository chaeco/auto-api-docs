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

function unique(names: string[]): string[] {
  return [...new Set(names)]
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
  const params: string[] = []
  for (const match of path.matchAll(PARAM_RE)) params.push(match[1])
  for (const match of path.matchAll(BRACE_PARAM_RE)) params.push(match[1])
  if (/\*/.test(path)) params.push('wildcard')
  return unique(params)
}
