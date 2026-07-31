/**
 * `autoApiDocs` — plugin factory mirroring auto-router's `app.extend()` pattern.
 * 插件工厂，与 auto-router 的 `app.extend()` 模式一致。
 *
 * Reads `app.$routes.all`, generates all requested formats, and writes them
 * into the output directory. Used as an application extension:
 *
 *   app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
 */
import { generateApiDocs } from './generate.js';
import { writeApiDocs } from './write-files.js';
import { createLogger } from './log.js';
/**
 * Auto API docs plugin — factory function.
 * 自动 API 文档插件 — 工厂函数。
 *
 * Options description / 选项说明：
 *   - outDir: Output directory (default: './docs') / 输出目录（默认：'./docs'）
 *   - outputs: Per-format file overrides (default: all four) / 各格式输出文件覆盖（默认：全部四种）
 *   - title/version/description: Document metadata / 文档元数据
 *   - baseUrl: Base URL for servers/Postman variable (default: 'http://localhost:3000')
 *     baseUrl: 服务地址（OpenAPI servers / Postman {{baseUrl}}，默认：'http://localhost:3000'）
 *   - includeTags/excludeTags/includePaths/excludePaths: Route filtering / 路由过滤
 *   - groupBy: 'tag' | 'path' grouping for HTML/Postman/Markdown (default: 'tag')
 *     groupBy: HTML/Postman/Markdown 分组方式（默认：'tag'）
 *   - sort: Deterministic ordering (default: true) / 确定性排序（默认：true）
 *   - logging: Whether to print generation logs (default: true) / 是否输出日志（默认：true）
 *   - onLog: Custom log sink / 自定义日志输出回调
 *   - zodToJsonSchema: Injection point for zod→JSON Schema conversion / zod 转 JSON Schema 注入点
 *
 * Usage / 使用方式:
 *   app.extend(autoApiDocs())                                    // all formats → ./docs
 *   app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
 *   app.extend(autoApiDocs({ formats... outputs: { html: './docs/api.html' } }))
 */
export function autoApiDocs(options = {}) {
    const outDir = options.outDir ?? './docs';
    const outputs = options.outputs ?? {};
    const logging = options.logging ?? true;
    const log = createLogger(options.onLog, logging);
    return async function (app) {
        if (!app) {
            throw new Error('Auto API docs plugin requires an application instance');
        }
        const $routes = app.$routes;
        if (!$routes || !Array.isArray($routes.all)) {
            throw new Error('auto-api-docs: app.$routes.all is missing. Run autoRouter()/staticAutoRouter() ' +
                'before autoApiDocs(), or pass routes directly to generateApiDocs().');
        }
        log('info', `🔄 Generating API documentation from ${$routes.all.length} routes…`);
        const docs = await generateApiDocs(app, options);
        const result = writeApiDocs(docs, outputs, outDir, log);
        const written = result.files;
        const formats = [
            docs.openapi && 'openapi',
            docs.html && 'html',
            docs.postman && 'postman',
            docs.markdown && 'markdown',
        ].filter((f) => Boolean(f));
        const tags = [...new Set($routes.all.flatMap(r => {
                const t = r.meta?.tags;
                return Array.isArray(t) ? t.filter((x) => typeof x === 'string') : [];
            }))];
        log('info', `📋 API documentation generated:`);
        log('info', `   Total: ${$routes.all.length} endpoints`);
        log('info', `   Formats: ${formats.join(', ')}`);
        if (tags.length > 0)
            log('info', `   Tags: ${tags.join(', ')}`);
        log('info', `   Output: ${outDir} (${written.length} file${written.length === 1 ? '' : 's'})`);
    };
}
//# sourceMappingURL=auto-api-docs.js.map