/**
 * Group operations for HTML, Postman, and Markdown output.
 * 为 HTML、Postman、Markdown 输出提供分组逻辑。
 */
import type { ApiOperation } from './types.js';
/** Group operations by their first tag (untagged → 'Default'). */
export declare function groupByTag(operations: ApiOperation[]): Array<{
    name: string;
    operations: ApiOperation[];
}>;
/** Group operations by their first path segment (root → 'Default'). */
export declare function groupByPath(operations: ApiOperation[]): Array<{
    name: string;
    operations: ApiOperation[];
}>;
/** Group by the configured strategy. */
export declare function groupOperations(operations: ApiOperation[], groupBy: 'tag' | 'path'): Array<{
    name: string;
    operations: ApiOperation[];
}>;
//# sourceMappingURL=group-routes.d.ts.map