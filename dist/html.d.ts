/**
 * Self-contained static HTML documentation generator.
 * 自包含的静态 HTML 文档生成器。
 *
 * The output is a single file with zero external resources: inline `<style>`
 * and `<script>`, system font stack, dark/light theme, search, and tag filters.
 */
import type { ApiDoc } from './types.js';
/** Generate the self-contained HTML document for the given ApiDoc. */
export declare function generateHtml(apiDoc: ApiDoc, groupBy: 'tag' | 'path'): string;
//# sourceMappingURL=html.d.ts.map