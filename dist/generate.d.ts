/**
 * `generateApiDocs` — pure in-memory documentation generator.
 * 纯内存文档生成器。
 *
 * Accepts an app-like object carrying `app.$routes.all` (as written by
 * `@chaeco/auto-router`) or a bare RouteInfo[], and returns write-ready
 * artifacts for the requested formats.
 */
import type { ApiDocsSource, GeneratedDocs, GenerateApiDocsOptions } from './types.js';
/**
 * Generate API documentation artifacts.
 *
 * @param input   An app-like object with `$routes.all`, or a bare RouteInfo[].
 * @param options Shared generator options (title, version, baseUrl, filters, formats).
 */
export declare function generateApiDocs(input: ApiDocsSource, options?: GenerateApiDocsOptions): Promise<GeneratedDocs>;
//# sourceMappingURL=generate.d.ts.map