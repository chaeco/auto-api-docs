/**
 * Postman Collection v2.1 generator.
 * Postman Collection v2.1 生成器。
 */
import type { ApiDoc } from './types.js';
/** Build the full Postman collection v2.1 object. */
export declare function buildPostmanCollection(apiDoc: ApiDoc, groupBy: 'tag' | 'path'): Record<string, unknown>;
/** Generate the Postman collection JSON string for the given document. */
export declare function generatePostman(apiDoc: ApiDoc, groupBy: 'tag' | 'path'): {
    collection: Record<string, unknown>;
    json: string;
};
//# sourceMappingURL=postman.d.ts.map