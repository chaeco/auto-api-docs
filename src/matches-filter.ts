/**
 * Match a route against a filter pattern — same semantics as @chaeco/auto-router.
 * 匹配路由和过滤规则，语义与 @chaeco/auto-router 一致。
 *
 * Pattern formats / 规则格式：
 * - Path only (matches all methods): '/api/users', '/api/admin/*'
 * - Method + path (matches specific method): 'GET /api/users', 'POST /api/auth/login'
 *
 * Path matching / 路径匹配：
 * - Exact match: '/api/users' matches only '/api/users' (a trailing slash is ignored)
 * - Wildcard suffix: '/api/admin/*' matches '/api/admin/foo' and '/api/admin/foo/bar',
 *   but NOT '/api/admin' itself.
 */

import { isHttpMethod } from './http-methods'
import { toColonPath } from './parse-path'

/** Ignore one trailing slash so '/api/users' and '/api/users/' are equivalent. */
function trimTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
}

export function matchesFilter(routePath: string, routeMethod: string, rawPattern: string): boolean {
  // Patterns often come from config/env; tolerate surrounding whitespace.
  const pattern = rawPattern.trim()
  let patternMethod: string | undefined
  let pathPattern = pattern

  const spaceIndex = pattern.indexOf(' ')
  if (spaceIndex !== -1) {
    const maybeMethod = pattern.slice(0, spaceIndex)
    if (isHttpMethod(maybeMethod)) {
      patternMethod = maybeMethod.toUpperCase()
      pathPattern = pattern.slice(spaceIndex + 1).trim()
    }
  }

  if (patternMethod && patternMethod !== routeMethod.toUpperCase()) {
    return false
  }

  // A bare route array can use OpenAPI braces on either side of the match.
  // Do not turn the filter's trailing wildcard into a named path parameter.
  const normalizedPath = trimTrailingSlash(toColonPath(routePath))
  const normalizedPattern = trimTrailingSlash(toColonPath(pathPattern))
  const isWildcard = normalizedPattern.endsWith('/*')
  const basePattern = isWildcard ? normalizedPattern.slice(0, -2) : normalizedPattern

  if (isWildcard) {
    return normalizedPath.length > basePattern.length + 1 && normalizedPath.startsWith(basePattern + '/')
  }
  return normalizedPath === basePattern
}
