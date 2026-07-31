/**
 * OpenAPI 3.0 spec generator — produces the spec object plus JSON and YAML strings.
 * OpenAPI 3.0 规范生成器 — 输出规范对象以及 JSON/YAML 字符串。
 */
import type { ApiDoc } from './types.js';
/** Build the full OpenAPI spec object from the normalized document. */
export declare function buildOpenApiSpec(apiDoc: ApiDoc): Record<string, unknown>;
/** Serialize the spec to pretty JSON. */
export declare function toJson(spec: Record<string, unknown>): string;
/** Serialize the spec to YAML (insertion-order preserving, no aliases). */
export declare function toYaml(spec: Record<string, unknown>): string;
export interface OpenApiResult {
    spec: Record<string, unknown>;
    json: string;
    yaml: string;
}
/** Generate the full OpenAPI artifact set for the given document. */
export declare function generateOpenApi(apiDoc: ApiDoc): OpenApiResult;
//# sourceMappingURL=openapi.d.ts.map