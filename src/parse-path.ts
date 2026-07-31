/**
 * Express-style path helpers: `:param` → `{param}` conversion and
 * path-parameter name extraction.
 */

/** Convert an Express-style path to OpenAPI-style, e.g. '/api/users/:id' → '/api/users/{id}'. */
export function convertPath(path: string): string {
  return path.replace(/:(\w+)/g, '{$1}')
}

/** Extract path parameter names in order, e.g. '/api/:userId/posts/:postId' → ['userId', 'postId']. */
export function extractPathParams(path: string): string[] {
  const params: string[] = []
  const re = /:(\w+)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(path)) !== null) {
    params.push(match[1])
  }
  return params
}
