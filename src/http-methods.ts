/**
 * HTTP method helpers shared by normalization and filtering.
 * 归一化与过滤共用的 HTTP 方法工具。
 *
 * A single source of truth: the method order used for deterministic sorting and
 * the set used to recognise `'GET /api/users'` filter patterns.
 */

/** Canonical HTTP method ordering used for deterministic output. */
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'TRACE'] as const

export type HttpMethod = (typeof HTTP_METHODS)[number]

const METHOD_SET = new Set<string>(HTTP_METHODS)

/** True when `value` (any case) is one of the canonical HTTP methods. */
export function isHttpMethod(value: string): boolean {
  return METHOD_SET.has(value.toUpperCase())
}

/**
 * Sort rank for a method. Unknown/extension methods (TRACE, PROPFIND, …) rank
 * after the canonical ones so they never jump ahead of GET due to `-1`.
 */
export function methodRank(method: string): number {
  const index = HTTP_METHODS.indexOf(method.toUpperCase() as HttpMethod)
  return index === -1 ? HTTP_METHODS.length : index
}

/**
 * Locale-independent string comparison.
 *
 * `String.prototype.localeCompare` depends on the runtime's default locale, so
 * it can order `'Z' < 'a'` on one machine and `'a' < 'Z'` on another. Output is
 * documented as deterministic, so compare by code unit instead.
 */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
