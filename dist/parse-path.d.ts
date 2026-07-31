/**
 * Express-style path helpers: `:param` → `{param}` conversion and
 * path-parameter name extraction.
 */
/** Convert an Express-style path to OpenAPI-style, e.g. '/api/users/:id' → '/api/users/{id}'. */
export declare function convertPath(path: string): string;
/** Extract path parameter names in order, e.g. '/api/:userId/posts/:postId' → ['userId', 'postId']. */
export declare function extractPathParams(path: string): string[];
//# sourceMappingURL=parse-path.d.ts.map