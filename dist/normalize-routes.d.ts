/**
 * Normalize raw routes into the shared IR consumed by every format generator.
 * 将原始路由归一化为各格式生成器共用的中间表示（IR）。
 */
import type { ApiDoc, ApiOperation, ApiRouteInfo, ApiDocsOptions } from './types.js';
/** Canonical HTTP method ordering used for deterministic output. */
export declare const HTTP_METHODS: readonly ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"];
export interface NormalizeContext {
    options: Required<Pick<ApiDocsOptions, 'sort'>> & Pick<ApiDocsOptions, 'zodToJsonSchema'>;
    warnings: string[];
}
/** True when the object looks like a zod schema (has _def / safeParse / parse). */
/**
 * Normalize raw routes into the shared IR: filter, dedupe, resolve schemas,
 * derive params, and sort deterministically.
 */
export declare function normalizeRoutes(routes: ApiRouteInfo[], options: ApiDocsOptions): Promise<{
    operations: ApiOperation[];
    warnings: string[];
}>;
/** Build the full ApiDoc from operations + options. */
export declare function buildApiDoc(operations: ApiOperation[], options: ApiDocsOptions): ApiDoc;
//# sourceMappingURL=normalize-routes.d.ts.map