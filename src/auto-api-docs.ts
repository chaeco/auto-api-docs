/**
 * `autoApiDocs` — plugin factory mirroring auto-router's `app.extend()` pattern.
 * 插件工厂，与 auto-router 的 `app.extend()` 模式一致。
 *
 * Reads `app.$routes.all`, generates all requested formats, and writes them
 * into the output directory. Used as an application extension:
 *
 *   app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
 */

import type { ApiDocsOutputOptions, AppLike, AutoApiDocsOptions } from './types'
import { generateApiDocs } from './generate'
import { writeApiDocs } from './write-files'
import { createLogger } from './log'

/** True when `outputs.openapi` asks for neither JSON nor YAML. */
function isOpenapiFullyDisabled(openapi: ApiDocsOutputOptions['openapi']): boolean {
  return typeof openapi === 'object' && openapi !== null && openapi.json === false && openapi.yaml === false
}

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
 *   - htmlTryIt: Include manual request controls in HTML (default: true) / 在 HTML 中提供手动发送接口请求的控件（默认：true）
 *   - sort: Deterministic ordering (default: true) / 确定性排序（默认：true）
 *   - logging: Whether to print generation logs (default: true) / 是否输出日志（默认：true）
 *   - onLog: Custom log sink / 自定义日志输出回调
 *   - zodToJsonSchema: Injection point for zod→JSON Schema conversion / zod 转 JSON Schema 注入点
 *
 * Usage / 使用方式:
 *   app.extend(autoApiDocs())                                    // all formats → ./docs
 *   app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
 *   app.extend(autoApiDocs({ outputs: { html: './docs/api.html' } }))
 */
export function autoApiDocs(options: AutoApiDocsOptions = {}): (app: AppLike) => Promise<void> {
  // `outDir: ''` would resolve to the project root and scatter five files there.
  const outDir = options.outDir?.trim() ? options.outDir.trim() : './docs'
  const outputs = options.outputs ?? {}
  const logging = options.logging ?? true
  const log = createLogger(options.onLog, logging)

  // Only generate what will actually be written. Generating four formats and
  // throwing three away wastes YAML/HTML serialization on every startup.
  const formats = options.formats ?? {
    openapi: outputs.openapi !== false && !isOpenapiFullyDisabled(outputs.openapi),
    html: outputs.html !== false,
    postman: outputs.postman !== false,
    markdown: outputs.markdown !== false,
  }

  return async function (app: AppLike) {
    if (!app) {
      throw new Error('Auto API docs plugin requires an application instance')
    }

    const $routes = app.$routes
    if (!$routes || !Array.isArray($routes.all)) {
      throw new Error(
        'auto-api-docs: app.$routes.all is missing. Run autoRouter()/staticAutoRouter() ' +
          'before autoApiDocs(), or pass routes directly to generateApiDocs().',
      )
    }

    log('info', `🔄 Generating API documentation from ${$routes.all.length} routes…`)

    const docs = await generateApiDocs(app, { ...options, formats })

    for (const warning of docs.warnings) {
      log('warn', `   ⚠️  ${warning}`)
    }

    const result = writeApiDocs(docs, outputs, outDir, log)
    const written = result.files

    const builtFormats = [
      docs.openapi && 'openapi',
      docs.html && 'html',
      docs.postman && 'postman',
      docs.markdown && 'markdown',
    ].filter((f): f is string => Boolean(f))

    const { stats } = docs

    log('info', `📋 API documentation generated:`)
    log('info', `   Total: ${stats.total} endpoints (${stats.public} public, ${stats.protected} protected)`)
    log('info', `   Formats: ${builtFormats.join(', ')}`)
    if (stats.tags.length > 0) log('info', `   Tags: ${stats.tags.join(', ')}`)
    log('info', `   Output: ${outDir} (${written.length} file${written.length === 1 ? '' : 's'})`)
    if (written.length === 0) {
      log('warn', '   ⚠️  No files were written — every format is disabled in `outputs`.')
    }
  }
}
