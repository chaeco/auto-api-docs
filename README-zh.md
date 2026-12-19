# @chaeco/auto-api-docs

从路由或已有 OpenAPI 3.0/3.1 规范生成交互文档、OpenAPI、Postman 和 Markdown。用同一份契约检查变更、生成类型化客户端和多版本参考页。

[![npm version](https://badge.fury.io/js/%40chaeco%2Fauto-api-docs.svg)](https://badge.fury.io/js/%40chaeco%2Fauto-api-docs)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)

[安装](#安装) · [快速开始](#快速开始) · [API](#api) · [错误排查](#错误)

**[English](./README.md) · [简体中文](./README-zh.md) · [更新日志](./CHANGELOG.md) · [llms.txt](./llms.txt) · [AGENTS.md](./AGENTS.md)**

## 安装

<details open>
<summary>安装方式与环境要求</summary>

```bash
npm install @chaeco/auto-api-docs
```

仅支持 ESM（Node >= 18），与 `@chaeco/auto-router` 一致；请使用 `import`，不要用 `require()`。

使用 Zod 3 时，在你的项目里安装可选转换器。Zod 4 请改为注入原生转换器（见[行为说明](#行为)）。纯 JSON Schema 无需安装这两个包。

```bash
npm install zod@3 zod-to-json-schema
```

本包还内置 Claude Code 与 OpenAI Codex 的 agent skills；[行为](#行为) 记录了复制这些文件的 `init-skills` 子命令，[文档](#文档) 列出了相关文件。

</details>

## 快速开始

<details open>
<summary>使用示例</summary>

先用一个路由数组试跑。将以下内容保存为 `docs.mjs`，执行 `node docs.mjs`，无需启动框架。

```js
import { generateApiDocs } from '@chaeco/auto-api-docs'

const docs = await generateApiDocs(
  [{ method: 'GET', path: '/users/{userId}/posts/:id' }],
  { formats: { openapi: true } },
)
console.log(docs.openapi.json)
```

**改为写文件：** 先注册路由，再为已有应用加载文档插件。

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

const app = new YourFramework()

app.extend(autoRouter({ dir: './controllers', prefix: '/api' }))
app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
```

插件运行后，`./docs/` 内容如下：

```text
docs/
├── openapi.json             # OpenAPI 3.0 规范（JSON）
├── openapi.yaml             # OpenAPI 3.0 规范（YAML）
├── index.html               # 自包含 HTML 文档站
├── postman-collection.json  # Postman Collection 2.1
└── api.md                   # Markdown 文档
```

用浏览器直接打开 `docs/index.html`。按 `/` 搜索、按分组筛选，或切换跟随系统、浅色与深色，无需启动服务。[公开示例](./website/example.html) 只供阅读。要[试发请求](#试发请求)，请在构建过的仓库根目录运行 `node example/try-it.mjs`。发布只读页面时设 `htmlTryIt: false`。

不传 app 实例时，用纯函数完成同样的事 —— 产物以内存字符串返回，不写文件：

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'

// 传入 app 对象，或裸 RouteInfo[]：
const docs = await generateApiDocs(app, { formats: { openapi: true } })

// docs.openapiSpec           — 原始规范对象，可用于应用内提供
// docs.openapi.json/.yaml    — 序列化字符串
// docs.warnings, docs.stats  — 被丢弃的内容与已产出的内容
```

可直接运行的演示见 [`example/`](example)：mock app 通过 auto-router 注册路由，meta 中包含 zod schema，`autoApiDocs()` 将全部格式写入 `./docs`；说明见 [`example/README.md`](example/README.md)。

已有规范？可直接[导入并检查](#契约工作流)。想验证全流程，运行[本地目录示例](docs/mature-workflow.md)。契约检查、多版本文档与 TypeScript 客户端生成需要 0.1.0 或更高版本。

</details>

<details open>
<summary><strong>架构图</strong></summary>

插件读取 `app.$routes.all`；`generateApiDocs` 复用同一份模型且不写盘。可在归一化之前检查原始规范。

```mermaid
flowchart TD
  Registry["应用路由注册表"] --> Generate["generateApiDocs"]
  Routes["RouteInfo 数组"] --> Generate
  Generate --> Normalize["buildContract：过滤与归一化"]
  Normalize --> Model["ApiDoc 共享模型"]
  Source["OpenAPI 3.0 / 3.1"] --> Import["importOpenApi / importOpenApiFile"]
  Import --> Model
  Source --> Gate["规则 / 变更 / 快照检查"]
  Model --> Publish["多版本页面 / SDK / 审阅包"]
  Model --> Render["按需渲染各格式"]
  Render --> Spec["OpenAPI: JSON + YAML"]
  Render --> Other["HTML / Postman / Markdown"]
  Spec --> Artifacts["内存产物"]
  Other --> Artifacts
  Artifacts -->|插件| Files["writeApiDocs 写入文件"]
```

</details>

## API

<details>
<summary>配置、接口签名与类型</summary>

两个入口覆盖常规用法：`autoApiDocs`（插件，写文件）与 `generateApiDocs`（纯函数，返回字符串）。它们用到的每个构建块都从包根导出，因此自定义管线可以在归一化之后停止，也可以只渲染单一格式。

### 选项

下表中除注明外，两个入口都接受。`autoApiDocs` 接受 `AutoApiDocsOptions`（`ApiDocsOptions` 加插件字段）；`generateApiDocs` 接受 `GenerateApiDocsOptions`（`ApiDocsOptions` 加 `formats`）。

#### Generator options

| 选项 | 类型 | 默认值 | 作用 | 影响的输出格式 |
| --- | --- | --- | --- | --- |
| `title` | `string` | `'API Documentation'` | 文档标题；空白回退到默认值。 | OpenAPI `info.title`、HTML `<h1>`/`<title>`、Postman `info.name`、Markdown `# title` |
| `version` | `string` | `'1.0.0'` | 文档版本；空白回退到默认值。 | OpenAPI `info.version`、HTML 头部版本徽标、Postman `info.version`（不影响 Markdown） |
| `description` | `string` | —（省略） | 文档描述；空白则省略。 | OpenAPI `info.description`、Postman `info.description`、Markdown 描述段落、HTML 简介 |
| `baseUrl` | `string` | `'http://localhost:3000'` | 服务地址；去掉尾部斜杠。 | OpenAPI `servers[0].url`、Postman `{{baseUrl}}` 变量与 `raw` URL、HTML 简介与请求地址、Markdown 的 `Base URL:` 行 |
| `openapiVersion` | `'3.0.3' \| '3.1.0'` | `'3.0.3'` | 路由输出方言；导入保留源版本。 | OpenAPI |
| `servers` | `ApiServer[]` | `[{ url: baseUrl }]` | 有序环境列表。同时提供 `baseUrl` 时，必须与变量展开后的首个地址一致。 | OpenAPI, HTML, Postman, Markdown |
| `components` | `Record<string, unknown>` | — | 可复用的 OpenAPI 对象，包括命名 `schemas`。 | ApiDoc |
| `securitySchemes` | `Record<string, Schema>` | — | 只放方案定义，不放凭据。覆盖组件里同名的方案。 | ApiDoc |
| `security` | `ApiSecurityRequirement[]` | — | 全局文档默认值。操作可用 `[]` 显式公开。 | ApiDoc |
| `webhooks` | `Record<string, unknown>` | — | 仅 3.1。只记录定义，不执行。 | OpenAPI, Markdown |
| `includeTags` | `string[]` | —（全部路由） | 只保留标签与该列表有交集的路由；空数组等于不过滤。 | 四种格式（通过操作列表） |
| `excludeTags` | `string[]` | —（不排除） | 丢弃标签与该列表有交集的路由。 | 四种格式 |
| `includePaths` | `string[]` | —（全部路由） | 只保留至少匹配一条规则的路由。 | 四种格式 |
| `excludePaths` | `string[]` | —（不排除） | 丢弃匹配任意一条规则的路由。 | 四种格式 |
| `groupBy` | `'tag' \| 'path'` | `'tag'` | 分组策略。 | HTML 章节与导航、Postman 文件夹、Markdown 章节（不影响 OpenAPI） |
| `htmlTryIt` | `boolean` | `true` | 允许手动发送请求。设为 `false` 时不生成表单和发送逻辑。 | 仅影响 HTML；不会强制启用 HTML 输出 |
| `sort` | `boolean` | `true` | 按路径、再按方法顺序确定性排序；`false` 保留注册顺序。 | 四种格式 |
| `zodToJsonSchema` | `(schema: unknown) => Record<string, unknown>` | —（动态 `import('zod-to-json-schema')`） | zod 转换注入点；绕过动态 import。 | 四种格式（通过解析后的 schema） |
| `formats` | `Partial<Record<'openapi' \| 'html' \| 'postman' \| 'markdown', boolean>>` | 四种全开（`generateApiDocs`） | 白名单：缺失的键等于 `false`。 | 决定哪些产物存在 |

#### Plugin options

`AutoApiDocsOptions` 额外提供：

| 选项 | 类型 | 默认值 | 作用 | 影响的输出格式 |
| --- | --- | --- | --- | --- |
| `outDir` | `string` | `'./docs'` | 输出目录；空白或纯空格回退到默认值。 | 所有写出的文件 |
| `outputs` | `ApiDocsOutputOptions` | `{}`（全部格式、约定文件名） | 逐格式的文件控制。 | 所有写出的文件 |
| `formats` | `Partial<Record<'openapi' \| 'html' \| 'postman' \| 'markdown', boolean>>` | 由 `outputs` 推导 | 限制实际生成的内容，用于自定义 `outputs` 布局掩盖意图时。 | 所有生成的产物 |
| `logging` | `boolean` | `true` | 通过 `console.log/warn/error` 输出生成日志。 | 仅控制台输出 |
| `onLog` | `(level: 'info' \| 'warn' \| 'error', message: string) => void` | — | 自定义日志输出，契约与 auto-router 的 `onLog` 相同。传入后接收全部消息，`logging` 被忽略。 | 仅控制台输出 |

#### Output overrides

`ApiDocsOutputOptions` 各字段与其控制的文件：

| 选项 | 类型 | 默认值 | 作用 | 影响的输出格式 |
| --- | --- | --- | --- | --- |
| `outputs.openapi` | `boolean \| { json?: string \| boolean; yaml?: string \| boolean }` | `true` | `false` 跳过两个规范文件；对象形式逐文件设置路径。 | `openapi.json`、`openapi.yaml` |
| `outputs.openapi.json` | `string \| boolean` | `'openapi.json'` | `outDir` 内的自定义路径，或 `false` 跳过 JSON 文件。 | `openapi.json` |
| `outputs.openapi.yaml` | `string \| boolean` | `'openapi.yaml'` | `outDir` 内的自定义路径，或 `false` 跳过 YAML 文件。 | `openapi.yaml` |
| `outputs.html` | `boolean \| string` | `'index.html'` | 自定义路径、`true` 用默认名、`false` 跳过。 | HTML 文件 |
| `outputs.postman` | `boolean \| string` | `'postman-collection.json'` | 同上。 | Postman 文件 |
| `outputs.markdown` | `boolean \| string` | `'api.md'` | 同上。 | Markdown 文件 |

```typescript
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoApiDocs({
  outDir: './docs',
  outputs: {
    openapi: { json: 'spec.json', yaml: false },  // 自定义 JSON 路径，不生成 YAML
    html: 'api.html',                             // 自定义 HTML 路径
    postman: false,                               // 不生成 Postman
    // 省略 markdown → 仍写入 api.md
  },
}))
```

相对路径解析到 `outDir` 内，缺失的子目录会自动创建。空字符串或纯空格回退到约定文件名；绝对路径按原样使用，会脱离 `outDir`。禁用某个格式后不再生成它，但上一次运行写出的文件不会被删除。

### `autoApiDocs(options) => (app) => Promise<void>`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `options` | `AutoApiDocsOptions` | 否 | `{}` | 插件、输出与生成器选项，见 [选项](#选项)。 |

**Returns** `(app: AppLike) => Promise<void>` —— 供 `app.extend()` 使用的扩展函数：输出日志、生成已启用的格式，并写入 `outDir`。

**Throws** —— 未传 app 时抛 `Error` `Auto API docs plugin requires an application instance`；`app.$routes.all` 缺失或不是数组时抛 `Error`；以及 `generateApiDocs` 与写入器可能抛出的全部错误。

```ts
import { autoApiDocs } from '@chaeco/auto-api-docs'

// 在框架启动流程中把结果交给 app.extend()：
const plugin = autoApiDocs({ outDir: './docs', outputs: { postman: false } })
console.log(typeof plugin) // function
```

### `generateApiDocs(input, options) => Promise<GeneratedDocs>`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `input` | `ApiDocsSource` | 是 | — | 注册表应用、路由数组、`ApiDoc` 或已解析的 OpenAPI 对象。 |
| `options` | `GenerateApiDocsOptions` | 否 | `{}` | 生成器选项与 `formats` 白名单。 |

**Returns** `Promise<GeneratedDocs>` —— `{ openapi?: { json, yaml }, html?: string, postman?: string, markdown?: string, openapiSpec?, postmanCollection?, warnings: string[], stats }`。未启用的格式对应键不存在，而不是 `undefined`。

**Throws** —— 输入为空或无法识别时抛 `Error` `auto-api-docs: no routes found.`；传入单个路由对象时抛 `TypeError`；schema 转换错误来自 `resolveSchema`。

```ts
import { generateApiDocs } from '@chaeco/auto-api-docs'

const docs = await generateApiDocs([{ method: 'get', path: '/health' }], { formats: { markdown: true } })
console.log(docs.stats.total) // 1
```

### `buildContract(input, options?) => Promise<ContractResult>`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `input` | `ApiDocsSource` | 是 | — | 路由数组、注册表应用、ApiDoc 或解析后的 OpenAPI 对象。 |
| `options` | `ApiDocsOptions` | 否 | `{}` | 过滤与元数据。导入时请在原文档中指定方言和组件。 |

返回 `{ apiDoc, warnings }`，不生成文件。不会将已导入的文档转换为其他方言。

### `importOpenApi(input) => ContractResult`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `input` | `unknown` | 是 | — | 可信的 JSON、YAML 文本或解析后的对象，不读文件、不联网。 |

规范化 3.0.x 或 3.1.x。`warnings` 列出不支持的字段与未解析的 schema 引用；无法解析的结构会抛出带位置的异常。

### `importOpenApiFile(file, options?) => Promise<ContractResult>`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `file` | `string` | 是 | — | 可信的本地规范文件。 |
| `options` | `OpenApiFileOptions` | 否 | `{}` | 只有显式传入 `allowedRoots` 才允许引用根目录内的相对 JSON/YAML 文件。 |

将本地引用合入同一份契约，最多 32 个文件，累计 16 MiB。绝不发起远端请求。

### `lintOpenApi(input) => ContractReport`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `input` | `unknown` | 是 | — | 规范化之前的 OpenAPI 对象。 |

离线检查结构和策略，不是完整的 OpenAPI 验证器。

### `diffOpenApi(previous, current) => ContractReport`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `previous` | `unknown` | 是 | — | 解析后的基线。 |
| `current` | `unknown` | 是 | — | 解析后的候选契约。 |

报告已覆盖的破坏性变更。文档无效时不会比较，请先修复结构错误。

### `snapshotOpenApi(input) => string`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `input` | `unknown` | 是 | — | 有限、无环的 JSON 数据。 |

按键名排序，保留数组顺序，结尾写入一个 LF。只返回文本。

### `checkOpenApi(current, options?) => ContractReport`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `current` | `unknown` | 是 | — | 解析后的候选契约。 |
| `options` | `ContractCheckOptions` | 否 | `{}` | 可选 `baseline`、规范化的 `snapshot` 文本及 `failOnWarnings`。 |

合并规则、快照漂移和变更检查。读取 `ok`、`diagnostics`，详见[契约检查](docs/contract-checks.md)。

### `buildVersionManifest(sources, options?) => VersionManifest`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `sources` | `readonly VersionSource[]` | 是 | — | 按顺序提供 `{ id, doc, label?, aliases? }`。 |
| `options` | `VersionOptions` | 否 | `{}` | `defaultVersion` 可使用版本 ID 或别名。 |

返回版本链接及公开操作搜索索引。版本 ID、别名不可冲突，单个版本内操作 ID 应唯一。

### `generateVersionedDocs(sources, options?) => VersionBundle`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `sources` | `readonly VersionSource[]` | 是 | — | 与版本清单使用同一组源文档。 |
| `options` | `VersionOptions` | 否 | `{}` | 可选 `defaultVersion`、`groupBy` 和 `tryIt`。 |

返回 `manifest` 和 `files`，包含 `versions.json`、版本页、别名与 `index.html`。不写盘、不部署。

### `generateTypeScriptSdk(doc) => string`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `doc` | `ApiDoc` | 是 | — | 已归一化的操作和 schema。 |

返回类型化 fetch 客户端源码。不支持的特性可能令生成失败；编译前请确认[支持范围](docs/publishing.md)。

### `buildReviewBundle(head, base?) => ReviewBundle`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `head` | `ApiDoc` | 是 | — | 候选契约。 |
| `base` | `ApiDoc` | 否 | — | 用于变更审阅的旧契约。 |

返回报告、快照和包含 SHA-256 追溯信息的 JSON、Markdown 审阅文件，不发评论、不部署、不发布。

### `normalizeRoutes(routes, options) => Promise<{ operations, warnings, schemas }>`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `routes` | `ApiRouteInfo[]` | 是 | — | 原始注册表条目。 |
| `options` | `ApiDocsOptions` | 是 | — | 过滤、排序、方言、模型、安全默认值。 |

**Returns** `Promise<{ operations: ApiOperation[]; warnings: string[]; schemas: Record<string, Schema> }>` —— 中间表示，以及从本地 `$ref` 提升出的 schema。

**Throws**：schema 转换失败或结构无法解析时抛错，可恢复的问题会写入 `warnings`。

```ts
import { normalizeRoutes } from '@chaeco/auto-api-docs'

const { operations, warnings } = await normalizeRoutes([{ method: 'get', path: '/u/:id' }], {})
```

### `buildApiDoc(operations, options, schemas) => ApiDoc`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `operations` | `ApiOperation[]` | 是 | — | 归一化后的操作列表。 |
| `options` | `ApiDocsOptions` | 是 | — | 读取 `title`、`version`、`description`、`baseUrl`。 |
| `schemas` | `Record<string, Schema>` | 否 | — | 供 `components.schemas` 使用的提升 schema。 |

**Returns** `ApiDoc` —— `{ info, baseUrl, operations, schemas?, stats, servers?, security?, securitySchemes?, components?, … }`；空白 `title`/`version` 回退到默认值，`baseUrl` 去掉尾部斜杠。

**Throws** —— 不抛错。

```ts
import { buildApiDoc } from '@chaeco/auto-api-docs'

const apiDoc = buildApiDoc([], { title: 'Orders' })
console.log(apiDoc.stats.total) // 0
```

### `generateOpenApi(apiDoc) => { spec, json, yaml }`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | 是 | — | 归一化后的文档。 |

**Returns** `{ spec: Record<string, unknown>; json: string; yaml: string }` —— 规范对象加两种序列化结果。

**Throws** —— 不主动抛错；YAML 序列化失败由 `yaml.stringify` 抛出。

```ts
import { buildApiDoc, generateOpenApi } from '@chaeco/auto-api-docs'

const { json, yaml } = generateOpenApi(buildApiDoc([], {}))
```

### `buildOpenApiSpec(apiDoc) => Record<string, unknown>`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | 是 | — | 归一化后的文档。 |

**Returns** `Record<string, unknown>` —— OpenAPI 3.0 / 3.1 规范对象，不含序列化。

**Throws** —— 不抛错。

```ts
import { buildApiDoc, buildOpenApiSpec } from '@chaeco/auto-api-docs'

const spec = buildOpenApiSpec(buildApiDoc([], {}))
console.log(spec.openapi) // '3.0.3'
```

### `toJson(spec) => string`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `spec` | `Record<string, unknown>` | 是 | — | 规范类对象。 |

**Returns** `string` —— `JSON.stringify(spec, null, 2)`，结尾无换行。

**Throws** —— 循环引用时抛 `TypeError`，与 `JSON.stringify` 行为一致。

```ts
import { toJson } from '@chaeco/auto-api-docs'

console.log(toJson({ openapi: '3.0.3' })) // "{\n  \"openapi\": \"3.0.3\"\n}"
```

### `toYaml(spec) => string`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `spec` | `Record<string, unknown>` | 是 | — | 规范类对象。 |

**Returns** `string` —— `yaml.stringify(spec, { aliasDuplicateObjects: false })`，重复对象展开而不使用别名。

**Throws** —— 值不受支持时由 `yaml` 抛 `Error`。

```ts
import { toYaml } from '@chaeco/auto-api-docs'

console.log(toYaml({ openapi: '3.0.3' })) // "openapi: 3.0.3\n"
```

### `generateHtml(apiDoc, groupBy, options?) => string`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | 是 | — | 归一化后的文档。 |
| `groupBy` | `'tag' \| 'path'` | 是 | — | 分组方式；此层无默认值，`generateApiDocs` 传入 `options.groupBy ?? 'tag'`。 |
| `options` | `{ tryIt?: boolean; versions?: VersionManifest; currentVersion?: string }` | 否 | `{}` | `tryIt: false` 生成只读文档。 |

**Returns** `string` —— 含内联 CSS 与 JS 的完整 `<!DOCTYPE html>` 文档。

**Throws** —— 不抛错。

```ts
import { buildApiDoc, generateHtml } from '@chaeco/auto-api-docs'

const html = generateHtml(buildApiDoc([], { title: 'Orders' }), 'tag')
```

### `generatePostman(apiDoc, groupBy) => { collection, json }`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | 是 | — | 归一化后的文档。 |
| `groupBy` | `'tag' \| 'path'` | 是 | — | 文件夹分组方式。 |

**Returns** `{ collection: Record<string, unknown>; json: string }` —— Collection v2.1 对象与其格式化 JSON。

**Throws** —— 不抛错。

```ts
import { buildApiDoc, generatePostman } from '@chaeco/auto-api-docs'

const { json } = generatePostman(buildApiDoc([], {}), 'path')
```

### `buildPostmanCollection(apiDoc, groupBy) => Record<string, unknown>`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | 是 | — | 归一化后的文档。 |
| `groupBy` | `'tag' \| 'path'` | 是 | — | 文件夹分组方式。 |

**Returns** `Record<string, unknown>` —— collection 对象，不含序列化。

**Throws** —— 不抛错。

```ts
import { buildApiDoc, buildPostmanCollection } from '@chaeco/auto-api-docs'

const collection = buildPostmanCollection(buildApiDoc([], {}), 'tag')
```

### `generateMarkdown(apiDoc, groupBy) => string`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `apiDoc` | `ApiDoc` | 是 | — | 归一化后的文档。 |
| `groupBy` | `'tag' \| 'path'` | 是 | — | 章节分组方式。 |

**Returns** `string` —— Markdown 文档，以 `# <title>` 开头。

**Throws** —— 不抛错。

```ts
import { buildApiDoc, generateMarkdown } from '@chaeco/auto-api-docs'

const markdown = generateMarkdown(buildApiDoc([], {}), 'tag')
```

### `groupOperations(operations, groupBy) => Group[]`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `operations` | `ApiOperation[]` | 是 | — | 归一化后的操作列表。 |
| `groupBy` | `'tag' \| 'path'` | 是 | — | 分发到 `groupByTag` 或 `groupByPath`。 |

**Returns** `Array<{ name: string; operations: ApiOperation[] }>` —— 分组按名称排序，`Default` 置末。

**Throws** —— 不抛错。

```ts
import { groupOperations } from '@chaeco/auto-api-docs'

console.log(groupOperations([], 'tag')) // []
```

### `groupByTag(operations) => Group[]`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `operations` | `ApiOperation[]` | 是 | — | 归一化后的操作列表。 |

**Returns** `Array<{ name: string; operations: ApiOperation[] }>` —— 每个首个标签一组；未打标签的操作归入 `Default`。

**Throws** —— 不抛错。

```ts
import { groupByTag } from '@chaeco/auto-api-docs'

console.log(groupByTag([])) // []
```

### `groupByPath(operations) => Group[]`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `operations` | `ApiOperation[]` | 是 | — | 归一化后的操作列表。 |

**Returns** `Array<{ name: string; operations: ApiOperation[] }>` —— 每个路径段一组；当所有操作共享首个路径段时，从下一段开始分组。

**Throws** —— 不抛错。

```ts
import { groupByPath } from '@chaeco/auto-api-docs'

console.log(groupByPath([])) // []
```

### `convertPath(path) => string`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `path` | `string` | 是 | — | 框架风格路径。 |

**Returns** `string` —— OpenAPI 风格路径：`:id` → `{id}`、`:id?` → `{id}`、`:id(\d+)` → `{id}`、`*` → `{wildcard}`，`{id}` 原样保留。

**Throws** —— 不抛错。

```ts
import { convertPath } from '@chaeco/auto-api-docs'

console.log(convertPath('/api/users/:id/posts/*')) // /api/users/{id}/posts/{wildcard}
```

### `extractPathParams(path) => string[]`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `path` | `string` | 是 | — | 框架风格或 OpenAPI 风格路径。 |

**Returns** `string[]` —— 按出现顺序的参数名，已去重，`wildcard` 位于首个 `*` 段的位置；约束内的量词不计入参数。

**Throws** —— 不抛错。

```ts
import { extractPathParams } from '@chaeco/auto-api-docs'

console.log(extractPathParams('/api/:userId/posts/{postId}')) // [ 'userId', 'postId' ]
```

### `matchesFilter(routePath, routeMethod, rawPattern) => boolean`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `routePath` | `string` | 是 | — | 路由路径，框架写法或花括号写法。 |
| `routeMethod` | `string` | 是 | — | 路由方法，任意大小写。 |
| `rawPattern` | `string` | 是 | — | `'/api/x'`、`'GET /api/x'` 或 `'/api/x/*'`。 |

**Returns** `boolean` —— 路由是否匹配该规则；语义见 [Filter matching](#filter-matching)。

**Throws** —— 不抛错。

```ts
import { matchesFilter } from '@chaeco/auto-api-docs'

console.log(matchesFilter('/api/users/42', 'GET', 'GET /api/users/*')) // true
```

### `resolveSchema(value, options, label) => Promise<Schema | undefined>`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `value` | `Schema \| ZodSchemaLike \| undefined` | 是 | — | 原生 schema 或 zod schema。 |
| `options` | `{ zodToJsonSchema?: (schema: unknown) => Record<string, unknown> }` | 是 | — | 转换器注入点。 |
| `label` | `string` | 是 | — | 用于错误信息的位置描述。 |

**Returns** `Promise<Schema | undefined>` —— 输入为 `undefined` 时返回 `undefined`；原生 JSON Schema 原样返回；zod schema 返回转换结果。

**Throws** —— 注入的转换器返回 `null`、数组或原始值时抛 `TypeError`；zod schema 无可用转换器时抛 `Error`。

```ts
import { resolveSchema } from '@chaeco/auto-api-docs'

console.log(await resolveSchema({ type: 'string' }, {}, 'demo')) // { type: 'string' }
```

### `isZodSchema(value) => boolean`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `value` | `unknown` | 是 | — | 任意值。 |

**Returns** `boolean` —— 当值同时具备 `_def`（对象）、`safeParse` 与 `parse`（函数）时为真。

**Throws** —— 不抛错。

```ts
import { isZodSchema } from '@chaeco/auto-api-docs'

console.log(isZodSchema({ type: 'string' })) // false
```

### `liftLocalRefs(schema, registry, warnings) => Schema`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `schema` | `Schema` | 是 | — | 可能含转换器本地 `$ref` 的 schema。 |
| `registry` | `SchemaRegistry` | 是 | — | 接收被引用目标的 `Map<string, Schema>`。 |
| `warnings` | `string[]` | 否 | — | 每个无法解析的 `$ref` 追加一条记录。 |

**Returns** `Schema` —— 克隆体：删除 `$schema`，`#/…` 引用改写为 `#/components/schemas/<Name>`。

**Throws** —— 不抛错；无法 JSON 序列化的 schema 原样返回。

```ts
import { createSchemaRegistry, liftLocalRefs } from '@chaeco/auto-api-docs'

const registry = createSchemaRegistry()
const schema = liftLocalRefs({ type: 'object', properties: { a: { $ref: '#/properties/b' }, b: { type: 'string' } } }, registry)
console.log(schema.properties.a.$ref) // #/components/schemas/B
```

### `createSchemaRegistry() => SchemaRegistry`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| — | — | — | — | 不接受参数。 |

**Returns** `SchemaRegistry` —— 全新的 `Map<string, Schema>`；每份生成的文档各创建一个。

**Throws** —— 不抛错。

```ts
import { createSchemaRegistry } from '@chaeco/auto-api-docs'

console.log(createSchemaRegistry().size) // 0
```

### `HTTP_METHODS`

| 导出 | 类型 | 说明 |
| --- | --- | --- |
| `HTTP_METHODS` | `readonly ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'TRACE']` | 规范方法顺序：操作的排序键，也是识别 `'GET /path'` 过滤规则的方法集合。未知方法排在 `TRACE` 之后。 |

**Returns** —— 不是函数，而是被 `normalizeRoutes` 与 `matchesFilter` 使用的只读元组。

**Throws** —— 不抛错。

```ts
import { HTTP_METHODS } from '@chaeco/auto-api-docs'

console.log(HTTP_METHODS[0]) // GET
```

### 类型

`ApiDocsOptions`、`GenerateApiDocsOptions`、`AutoApiDocsOptions`、`ApiDocsOutputOptions`、`GeneratedDocs`、`GeneratedArtifacts`、`ApiDocStats`、`ApiRouteMeta`、`ApiRouteInfo`、`RouteRegistryLike`、`AppLike`、`ApiDocsSource`、`Schema`、`SchemaRegistry`、`ZodSchemaLike`、`ParamSpec`、`ResponseSpec`、`RequestBodySpec`、`ApiDoc`、`ApiOperation`、`ApiParam`、`ApiResponse`、`ApiRequestBody`、`GroupBy`、`RouteMeta`。

`ApiServer`、`ApiSecurityRequirement`、`ApiExample`、`ApiExamples`、`ApiMediaType`、`MediaTypeSpec`、`ContentRequestBodySpec`、`ContractResult`、`OpenApiFileOptions`、`ContractDiagnostic`、`ContractReport`、`ContractCheckOptions`、`VersionSource`、`VersionManifest`、`VersionOptions`、`VersionBundle`、`ReviewBundle`。

中间表示类型（`ApiDoc`、`ApiOperation`、`ApiParam`、`ApiResponse`、`ApiRequestBody`）是归一化与各生成器之间的契约；导出它们是为了让自定义渲染器消费同一形状。

</details>

## 行为

文档应来自路由描述（`method`、`path`、可选的 `meta`），不能用 Worker 的运行时分发清单代替。各格式的输出文件需使用互不冲突的路径，包括在大小写不敏感的文件系统中；冲突会在写入前报告。即使 HTTP 路径未变，离线差异报告也会提示 SDK 的 `operationId` 变更，依赖 SDK 的项目可用 `failOnWarnings` 阻断发布。

<details>
<summary>运行机制与边界</summary>

### 契约工作流

已有解析对象时，先对原文档运行 `checkOpenApi`。可信本地文件可使用文件适配器。请先检查警告再采用输出。

```ts
import { importOpenApiFile, generateApiDocs, checkOpenApi } from '@chaeco/auto-api-docs'

const { apiDoc, warnings } = await importOpenApiFile('./spec/api.yaml', {
  allowedRoots: ['./spec'],
})
if (warnings.length) console.warn(warnings)
const docs = await generateApiDocs(apiDoc, { htmlTryIt: false })
const report = checkOpenApi(docs.openapiSpec)
if (!report.ok) throw new Error(JSON.stringify(report.diagnostics))
```

`importOpenApi` 接受文本或对象。文件间引用必须显式授权目录，只支持本地 JSON/YAML，至多 32 个文件、合计 16 MiB。适配器解析容器引用，保留递归 schema 指针；合并继承参数、补齐默认值和缺省操作 ID，因此不是逐字节回写工具。不执行回调或 Webhook，不转译方言。参阅[契约规则](docs/contract-checks.md)和[版本、回滚与 SDK 限制](docs/publishing.md)。

### Output formats

插件默认输出四种格式、五个文件。`openapi.json` 与 `openapi.yaml` 是同一份规范对象的两种序列化；`index.html` 是自包含页面（无 CDN、无 webfont、跟随系统/浅色/深色主题、搜索、分组过滤）；`postman-collection.json` 是带 bearer 鉴权与文件夹的 Collection 2.1；`api.md` 是带锚点目录的 GitHub 风格 Markdown。

排序是确定的（`sort: true` 时先按路径、再按方法顺序），且输出中不含任何随运行变化的值，因此同一份注册表在任意机器上产生逐字节一致的文件。对 `@chaeco/auto-router` 无运行时依赖：携带 `$routes.all` 的 app 对象与裸 `RouteInfo[]` 等价（见 [Input contract](#input-contract)）。

### Input contract

插件要求 `app.$routes.all`。纯生成器还接受路由数组、`ApiDoc` 和已解析的 OpenAPI 对象。路由字段如下：

| 字段 | 类型 | 必填 | 读取方 | 说明 |
| --- | --- | --- | --- | --- |
| `method` | `string` | 是 | `normalizeRoutes` | 去空白并转大写。非标准方法按原样输出并给出警告。 |
| `path` | `string` | 是 | `normalizeRoutes` | 去空白；缺少前导 `/` 时补齐。框架写法（`:id`、`:id?`、`:id(regex)`、`*`）与 `{id}` 都支持。 |
| `meta` | `object` | 否 | `normalizeRoutes` | 纯对象；非对象值按 `{}` 处理。字段见 [Meta fields](#meta-fields)。 |
| `requiresAuth` | `boolean` | 否 | `normalizeRoutes` | 旧版路由级标记（auto-router 0.3.x）。与 `meta.requiresAuth` 同时存在时优先生效。 |
| `app.$routes.all` | `RouteInfo[]` | 是（app 对象输入） | `generate.ts`、`auto-api-docs.ts` | 必须是至少含一个元素的数组；`$routes` 存在但 `all` 缺失或为空会抛错。 |
| `app.$routes.publicRoutes` | `RouteInfo[]` | — | 无 | 在 `RouteRegistryLike` 上声明类型，但从不读取。auto-router 0.4 已移除路由分类。 |
| `app.$routes.protectedRoutes` | `RouteInfo[]` | — | 无 | 同上：仅有类型。请改用 `meta.requiresAuth`。 |

裸数组始终被当作路由列表处理，即使其元素看起来像 app 对象。

### Meta fields

Schema 在定义路由处声明 —— 即 `createHandler` 的 `meta` 参数：

```typescript
import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

const LoginSchema = z.object({
  username: z.string().min(1),
})

export default createHandler(
  async (ctx) => {
    const result = LoginSchema.safeParse(ctx.req?.body ?? {})
    if (!result.success) { ctx.res.status = 400; return }
    ctx.res.body = { token: 'jwt' }
  },
  {
    summary: 'User login',
    description: 'Authenticates a user and returns a JWT token.',
    tags: ['Auth'],
    requestBody: { schema: LoginSchema, description: 'Credentials' },
    responses: {
      '200': { description: 'Login succeeded', schema: z.object({ token: z.string() }) },
      '400': { description: 'Validation failed' },
      '401': { description: 'Invalid credentials' },
    },
  },
)
```

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `summary` | `string` | `meta.description`，再退到 `"METHOD path"` | 简短操作标题。HTML 行标题与 Postman item 名使用它。 |
| `description` | `string` | — | 更长的描述。与 `summary` 相同时从 OpenAPI 操作对象中省略。 |
| `tags` | `string[]` | `[]` | 仅接受非空字符串。驱动 `includeTags`/`excludeTags` 与 `groupBy: 'tag'`。 |
| `operationId` | `string` | 自动推导 | 显式 ID 在完整来源中必须唯一。推导值冲突会给出警告，后缀在标签/路径过滤前确定。 |
| `deprecated` | `boolean` | `false` | 在操作对象上加 `deprecated: true`，HTML/Markdown 加徽标，Postman 加 `(deprecated)`。 |
| `requiresAuth` | `boolean` | `false` | 仅用于文档的保护标记：OpenAPI `security`、Postman bearer 鉴权、锁标记。auto-router 0.4+ 不做鉴权。 |
| `requestBody` | `Schema \| ZodSchemaLike \| RequestBodySpec \| ContentRequestBodySpec` | — | 请求体 schema 或 spec 对象。 |
| `queryParams` | `Record<string, ParamSpec \| ZodSchemaLike> \| Schema \| ZodSchemaLike` | — | 查询参数：名字→spec 映射，或一个描述全部参数的 schema。 |
| `pathParams` | `Record<string, ParamSpec \| ZodSchemaLike>` | — | 增强从路径模板推导出的参数。 |
| `responses` | `Record<string, ResponseSpec>` | `{ default: { description: 'OK' } }` | 以状态码或 `default` 为键的响应。 |
| `headerParams`, `cookieParams` | `Record<string, ParamSpec>` | — | 额外参数位置。Cookie 为元数据，不自动收集和发送。 |
| `security`, `servers`, `callbacks` | `ApiSecurityRequirement[]`, `ApiServer[]`, `Record<string, unknown>` | — | 操作级策略、环境及回调定义。 |
| `x-*` | `unknown` | — | 唯一会进入 OpenAPI 操作对象的其它键（vendor extension）。 |
| 其它任意键 | `unknown` | — | 丢弃，并汇总为一条警告。 |

`ParamSpec`：

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `description` | `string` | — | 复制到参数对象上。 |
| `required` | `boolean` | 查询参数 `false`，路径参数恒为 `true` | 必填标记。 |
| `schema` | `Schema \| ZodSchemaLike` | — | 覆盖下面的标量字段。 |
| `type` | `'string' \| 'number' \| 'integer' \| 'boolean'` | 无其它字段时为 `'string'` | 标量类型。 |
| `enum` | `unknown[]` | — | 复制到 schema。 |
| `default` | `unknown` | — | 复制到 schema。 |
| `example` | `unknown` | — | 复制到 schema。 |
| `examples` | `Record<string, ApiExample>` | — | 命名示例，与 `example` 二选一。 |
| `style`, `explode` | `string`, `boolean` | — | OpenAPI 参数序列化定义。 |
| 其它任意键 | `unknown` | — | 合并进参数的 schema 对象。 |

`RequestBodySpec`：

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `schema` | `Schema \| ZodSchemaLike` | 必填 | 请求体 schema。spec 形式通过「`schema` 键的值是对象或 zod schema」识别。 |
| `required` | `boolean` | `true` | OpenAPI requestBody 对象上的 `required`。 |
| `description` | `string` | — | 复制到 requestBody 对象上。 |
| `contentType` | `string` | `'application/json'` | `content` 中的媒体类型键。 |

`ResponseSpec`：

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `description` | `string` | `'OK'` | 响应描述。 |
| `schema` | `Schema \| ZodSchemaLike` | — | 变成 `content['application/json'].schema`。 |
| `content` | `Record<string, MediaTypeSpec>` | — | 媒体类型 → schema 映射；优先于 `schema`。 |
| `headers`, `links` | `Record<string, unknown>` | — | 逐状态的响应头和链接定义。 |

非对象的响应 spec 会被字符串化后写入 `description`。

### Route normalization

`src/normalize-routes.ts` 将原始路由转成中间表示。逐条按下列顺序处理：

| 步骤 | 规则 |
| --- | --- |
| 形状检查 | 非对象条目、`method`/`path` 非字符串、以及去空白后为空的条目被跳过并给出警告。 |
| 归一化 | `method` 去空白并转大写；`path` 去空白，缺少前导 `/` 时补齐。 |
| 方法检查 | 不在 `HTTP_METHODS` 中的方法按原样输出并给出警告。 |
| 去重 | 重复的 `METHOD path` 被跳过，警告为 `Duplicate route skipped: <...>`。 |
| 过滤 | 先标签过滤，再路径过滤；被过滤的路由不产生操作，也不产生警告。 |
| `summary` | `meta.summary`，其次 `meta.description`，最后 `"METHOD path"`。 |
| `description` | `meta.description`，与 `summary` 相同时丢弃。 |
| `operationId` | `meta.operationId`，或由路径推导（`GET /api/users/:userId` → `getApiUsersUserId`）；重复时追加 `-2`、`-3`。 |
| `security` 输入 | 依次读取路由 `requiresAuth`、`meta.requiresAuth`、`meta.security`、全局 `security`。旧版 true 代表 bearer；`[]` 或可选的匿名分支 `{}` 代表允许匿名访问。不执行鉴权。 |
| 路径转换 | `convertPath` 生成 `openapiPath`；冲突时按最终顺序保留首条操作（`sort: false` 时按注册顺序），警告列明两条路由。 |
| 参数 | 路径、查询、请求头及 Cookie 定义。 |
| 请求体 | `meta.requestBody` → `ApiRequestBody`。 |
| 响应 | `meta.responses` → `ApiResponse[]`，否则 `{ default: { description: 'OK' } }`。 |
| 扩展 | 保留 `x-*` 键；其余未消费键丢弃并汇总为一条警告。 |
| 排序 | `sort: true` 时按路径（码元比较）、再按方法顺序排序。 |

### Filtering

| 选项 | 匹配规则 |
| --- | --- |
| `includeTags` | 路由至少有一个标签在列表中时保留。空数组或未设置表示不做标签过滤。 |
| `excludeTags` | 路由至少有一个标签在列表中时丢弃。在 `includeTags` 之后生效。 |
| `includePaths` | 至少匹配一条规则时保留（见 [Filter matching](#filter-matching)）。 |
| `excludePaths` | 匹配任意一条规则时丢弃，即使 `includePaths` 命中。 |

规则写法与 `@chaeco/auto-router` 的路由过滤一致：

```typescript
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoApiDocs({
  includePaths: ['/api/users', 'GET /api/auth/*'],  // 仅路径，以及方法 + 路径
  excludePaths: ['/api/admin/*'],                    // 通配符覆盖子路径
}))
```

### Filter matching

`src/matches-filter.ts`。规则会去空白；开头若是规范 HTTP 方法，则成为方法约束。

| 规则 | 匹配 | 不匹配 |
| --- | --- | --- |
| `/api/users` | `/api/users`、`/api/users/` | `/api/users/42` |
| `GET /api/users` | 仅 `GET /api/users` | `POST /api/users` |
| `/api/admin/*` | `/api/admin/foo`、`/api/admin/foo/bar` | `/api/admin` 本身 |
| `GET /api/users/{id}` | `/api/users/:id` | `/api/users` |

两侧各忽略一个尾部斜杠；路由与规则两侧均可使用同名的 `{param}` 或 `:param`；`/*` 不匹配根路径 `/`。

### Path parameters

`src/parse-path.ts` 定义语法，`src/normalize-routes.ts`（`buildPathParameters`）构造对象。

| 路径写法 | `openapiPath` | 参数 |
| --- | --- | --- |
| `/api/users/:id` | `/api/users/{id}` | `id` |
| `/api/users/:id?` | `/api/users/{id}` | `id`，在 OpenAPI 中仍为 `required: true` |
| `/api/users/:id(\d+)` | `/api/users/{id}` | `id`；约束不会输出 |
| `/api/users/{id}` | 原样 | `id` |
| `/api/files/*` | `/api/files/{wildcard}` | `wildcard` |

路径参数恒为 `required: true`。schema 依次取 `meta.pathParams[name].schema`、该 spec 的标量字段、`{ type: 'string' }`；未识别的 spec 键会合并进 schema 的克隆体，作者的对象不会被改写。

### Query parameters

`meta.queryParams` 有两种形态，由 `src/normalize-routes.ts`（`buildQueryParameters`、`looksLikeQuerySchema`）判定：

| 形态 | 识别方式 | 结果 |
| --- | --- | --- |
| 名字 → spec 映射 | 每个键都是对象 spec 或裸 zod schema | 每个键一个参数；`required` 默认 `false`。 |
| 单个对象 schema | zod schema；或含字符串 `type`、字符串 `$ref`、对象 `properties`、全为字符串的 `required` 数组、`allOf`/`anyOf`/`oneOf` 数组之一的对象 | 每个 `properties` 键一个参数；`required` 取自 schema 的 `required` 数组。 |

没有 `properties` 的 schema 会产生警告 `Query params for <...> look like a schema but have no "properties"; none were emitted.`。映射中非对象的值被跳过并给出警告。两种形态下都会忽略 `__proto__`、`constructor` 与 `prototype` 键。

### Request body and responses

| 输入 | 行为 |
| --- | --- |
| `meta.requestBody` 为 `RequestBodySpec` | 通过「`schema` 键的值是对象或 zod schema」识别；`required` 默认 `true`，媒体类型默认 `application/json`。 |
| `meta.requestBody.content` | 媒体类型 → schema 或 `{ schema, example?, examples?, encoding? }`。`example` 与命名 `examples`（每条 `{ value, summary? }`）二选一。`responses[status].content` 同形。 |
| `meta.requestBody` 为裸 schema | 包装为 `{ required: true, content: { 'application/json': { schema } } }`。 |
| `meta.responses` 缺失 | `[{ status: 'default', description: 'OK' }]`。 |
| `meta.responses` 含 `content` | content 映射优先于 `schema`；每个 schema 都会被解析并提升。 |
| `meta.responses` 含 `schema` | `content: { 'application/json': { schema } }`。 |
| `meta.responses` 值为非对象 | 字符串化后写入 `description`。 |
| 状态码 | 去空白；`1xx`–`5xx`、`NXX` 区间与 `default` 合法，其它值按原样输出并给出警告。按数值排序，`default` 置末。 |
| 描述默认值 | `'OK'`。 |

### Schema resolution

`src/resolve-schema.ts` 与 `src/zod-loader.ts`。

| 值 | 处理路径 |
| --- | --- |
| `undefined` | 返回 `undefined`，因此不输出请求体/参数/响应。 |
| 原生 JSON Schema | 原样传递。 |
| zod schema + `options.zodToJsonSchema` | 调用转换器；结果非对象时抛 `TypeError`。 |
| zod schema 且无转换器 | 从使用方的 `node_modules` 执行 `import('zod-to-json-schema')`，使用具名导出或 `default` 互操作导出。 |
| zod schema 且转换器缺失或失败 | 抛出指明位置、安装命令与原因的 `Error`。 |

识别基于 `_def`、`safeParse`、`parse` 的鸭子类型判断；本包内不存在 zod 的 import。

### JSON Schema vs zod

所有接受 schema 的位置都同时接受两者，包括 `pathParams` 与 `queryParams` 的值：

```typescript
// 原生 JSON Schema
requestBody: { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } }

// zod —— 自动转换
requestBody: { schema: z.object({ name: z.string() }) }

// 裸 zod schema 等价于 `{ schema }`
pathParams: { userId: z.string().uuid() }
```

zod 3 schema 通过鸭子类型识别，并使用**你的** `node_modules` 中的 `zod-to-json-schema` 转换，因此针对你自己的 zod 实例运行。转换器缺失时给出指明修复方式的错误；裸 zod schema 被当作 `{ schema }` 简写接受，而非对象的参数 spec 会被跳过并给出警告。

### Customizing zod conversion

面向受打包器约束的环境，或想使用自己的转换器，可显式传入：

```typescript
// zod 3
import { zodToJsonSchema } from 'zod-to-json-schema'
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoApiDocs({ zodToJsonSchema: (schema) => zodToJsonSchema(schema) }))
```

**zod 4** 通过同一注入点支持：`zod-to-json-schema` 读不懂 zod 4 的内部结构（会输出空 schema），请改传 zod 原生的 `z.toJSONSchema`：

```typescript
import { z } from 'zod'
import type { ZodType } from 'zod'
import { autoApiDocs } from '@chaeco/auto-api-docs'

app.extend(autoApiDocs({
  zodToJsonSchema: (schema) => z.toJSONSchema(schema as ZodType),
}))
```

转换器必须返回纯对象；返回 `null`、数组或原始值会在注入点抛 `TypeError`，不会污染整份文档。

### Schema refs

`src/schema-refs.ts`（`liftLocalRefs`、`createSchemaRegistry`）。`zod-to-json-schema` 用相对 schema 根的指针表达递归（`#/properties/root`），一旦 schema 落在 `paths/...` 之下，这些指针就会悬空。该步骤深拷贝 schema、删除 `$schema` 方言标记、解析每个本地 `$ref`、以 PascalCase 名注册目标（重复时加 `-2`、`-3`），并把指针改写为 `#/components/schemas/<Name>`。无法解析的指针保持原样并给出警告。调用方的 schema 对象不会被改写；无法 JSON 序列化的值原样返回。

### Schema warnings

归一化问题从不抛出，它们收集在 `GeneratedDocs.warnings` 中，并由插件以 `⚠️` 行打印：

| 警告（开头） | 触发条件 |
| --- | --- |
| `Skipped a route entry that is not an object.` | 注册表中出现 `null` 或非对象元素。 |
| `Skipped a route entry without a string \`method\`/\`path\`.` | `method` 或 `path` 不是字符串。 |
| `Skipped a route with an empty method or path.` | 两者都是字符串，但去空白后有一个为空。 |
| `Non-standard HTTP method "<METHOD>" on <path>; it is emitted as-is but may not be valid OpenAPI.` | 方法不在 `HTTP_METHODS` 中。 |
| `Duplicate route skipped: <METHOD> <path>` | 同一方法与路径在注册表中出现两次。 |
| `Route "<a>" collides with "<b>" after OpenAPI path conversion (both become <key>); only the first is emitted in the OpenAPI spec.` | 两个框架路径归一化成同一个 OpenAPI 路径（`/u/:id` 与 `/u/{id}`）。 |
| `Response status "<code>" on <METHOD> <path> is not a valid OpenAPI status code; it was emitted as-is.` | 响应键不是 `1xx`–`5xx`、`NXX` 或 `default`。 |
| `Query params for <METHOD> <path> look like a schema but have no "properties"; none were emitted.` | 单 schema 形态的 `queryParams` 没有 `properties`。 |
| `Query param "<name>" on <METHOD> <path> is not an object spec and was skipped.` | 映射中的值既不是对象 spec 也不是 zod schema。 |
| `Meta keys not valid on an OpenAPI operation were dropped: <键名>. Prefix them with "x-" to emit them as extensions.` | 任何未被消费且非 `x-*` 的 meta 键。 |
| `Could not resolve schema $ref "<ref>"; it was left unchanged.` | 本地 `$ref` 指向 schema 之外。 |
| `All routes were filtered out (includeTags/excludeTags/includePaths/excludePaths); the generated documents are empty.` | 所有操作都被过滤，产物合法但为空。 |

### Grouping

`src/group-routes.ts`。

| `groupBy` | 分组名 | 顺序 |
| --- | --- | --- |
| `'tag'` | 操作的第一个标签；未打标签归入 `Default` | 按名称字母序，`Default` 置末 |
| `'path'` | 第一个路径段；当所有操作共享同一首段（路由 `prefix`）时改用下一段，仅含该前缀的路由归入 `Default` | 按名称字母序，`Default` 置末 |

分组影响 HTML 章节与导航、Postman 文件夹、Markdown 章节。OpenAPI 规范不受影响：它按路径组织。

### Type augmentation

`src/route-meta-augmentation.d.ts`（构建时复制为 `dist/route-meta-augmentation.d.ts`）为 `@chaeco/auto-router` 声明了模块增强：

| 被增强的 `RouteMeta` 字段 | 声明类型 |
| --- | --- |
| `summary` | `string?` |
| `tags` | `string[]?` |
| `operationId` | `string?` |
| `deprecated` | `boolean?` |
| `requiresAuth` | `boolean?` |
| `requestBody` | `unknown` |
| `queryParams` | `unknown` |
| `pathParams` | `unknown` |
| `responses` | `unknown` |

它在 auto-router 已有的 `[key: string]: unknown` 索引签名之上声明更窄的属性，因此不会冲突；未安装 `@chaeco/auto-router` 时该文件不生效；`index.ts` 将基础类型以 `RouteMeta` 再次导出。四个 schema 字段刻意声明为 `unknown` —— 运行时接受 JSON Schema、zod 与 spec 对象，过窄的类型会拒绝合法输入。

### OpenAPI 3.0 / 3.1

`src/openapi.ts`。一个生成器，两个文件：

| 产物 | 默认文件 | 开启方式 | 关闭方式 |
| --- | --- | --- | --- |
| JSON 规范 | `openapi.json` | `outputs.openapi: true`（默认），或 `outputs.openapi.json` 传字符串 | `outputs.openapi: false`，或 `outputs.openapi.json: false` |
| YAML 规范 | `openapi.yaml` | `outputs.openapi: true`（默认），或 `outputs.openapi.yaml` 传字符串 | `outputs.openapi: false`，或 `outputs.openapi.yaml: false` |

规范对象的结构：

| 字段 | 内容 |
| --- | --- |
| `openapi` | `'3.0.3'` 为默认，可选 `'3.1.0'`；导入保留原有的 3.0.x 或 3.1.x。 |
| `info` | `title`、`version`，设置了 `description` 时一并写入 |
| `servers` | `servers` 显式传入时采用该列表，否则路由默认 `[{ url: baseUrl }]`。 |
| `paths` | 每个 `openapiPath` 一个键；path item 内的方法名小写；归一化后路径冲突时第一条操作胜出 |
| `paths.*.security` | 有效鉴权要求，保留显式公开覆盖与可选分支。 |
| `paths.*.responses` | 来自 `meta.responses`，否则 `{ default: { description: 'OK' } }` |
| `paths.*.<method>.x-*` | 来自 meta 的 vendor extension，仅在键名不与生成字段冲突时写入 |
| `components` | 已提供组件与提升后的 schema，兼容 `requiresAuth: true` 的 bearer 默认值。 |

#### JSON artifact

`JSON.stringify(spec, null, 2)`，UTF-8，结尾无换行，键顺序为插入顺序：`openapi`、`info`、`servers`、`paths`、`components`。在插件之外可用 `toJson(buildOpenApiSpec(apiDoc))` 复现。

可定制点：[Generator options](#generator-options) 中影响 `info` 与 `servers` 的每个选项、用于安全方案的 `meta.requiresAuth`、以及写入 `x-*` 的 meta 键。没有生成后钩子 —— 取 `docs.openapiSpec` 自行修改，再用 `toJson` / `toYaml` 序列化。

#### YAML artifact

`yaml.stringify(spec, { aliasDuplicateObjects: false })`：与 JSON 文件相同的对象图、相同的键顺序，重复对象展开而不使用 `*id001` 别名。在插件之外可用 `toYaml(buildOpenApiSpec(apiDoc))` 复现。

可定制点与 JSON 产物相同，差别只在序列化。缩进等序列化选项未暴露 —— 如需自定义，对 `docs.openapiSpec` 直接调用 `yaml.stringify`。

### Static HTML

`src/html.ts`（`generateHtml`）。

- 默认文件 `index.html`；`outputs.html` 可指定自定义路径，`false` 跳过。
- 简介显示基础地址、描述以及接口总数、公开与受保护接口数。侧栏和各分组可以独立收起，点击接口链接可跳转到对应说明。窄屏下导航改用抽屉，按 `Esc` 关闭。
- 按 `/` 聚焦搜索框，可匹配方法、路由路径、OpenAPI 路径、摘要、描述、标签或 operation ID。结果同时受分组和关键词限制；按 `Esc` 清空关键词，无结果时点 **Reset filters** 同时重置两者。
- 可以批量展开或收起当前可见接口，也能单独查看描述、参数、请求体与响应。表格支持独立滚动与键盘操作。
- 在 **System / Light / Dark** 中选择跟随系统、浅色或深色。内联脚本在首次绘制前应用保存的偏好（`api-docs-theme`）。跟随系统时会响应系统外观变化；禁用存储时当前页面仍可切换。动效遵循减少动态效果偏好，打印时隐藏控件。
- 自包含页面不需要服务器、CDN、外部脚本、图片或字体。渲染器修改后，依次运行 `npm run build`、`node scripts/build-demo.mjs` 和 `node scripts/build-demo.mjs --check` 刷新并验证仓库示例。

可定制点：`title`、`version`、`description`、`baseUrl`、`groupBy`、`htmlTryIt`。配色是生成 `<style>` 中的 CSS 自定义属性（`--accent`、`--bg`、`--line`，以及 `[data-theme="dark"]` 覆盖），因此后处理后的页面可在本包之外重新配色；本包不提供模板或 CSS 覆盖选项。

#### 试发请求

**对外只读还是内部联调？** 用 `generateApiDocs` 或 `autoApiDocs` 时设 `htmlTryIt: false`，仍会生成 HTML，但不包含发送表单和发送代码。底层写法为 `generateHtml(apiDoc, 'tag', { tryIt: false })`。其他格式不变。仓库中的 [Library API 演示页](./website/example.html) 使用只读模式。

1. 想体验真实 HTTP 往返，在仓库根目录执行 `npm ci`、`npm run build`，再运行 `node example/try-it.mjs`。打开终端打印的本地地址，页面和接口同源，无需登录。
2. 打开 `GET /books/:id`，点 **Try it**，在 `id` 填入 `b-42`，核对目标后点 **Send GET**，应收到 HTTP 200。再试 `POST /loans`：输入 `{"bookId":"b-42"}` 应返回 201；换一个 ID 则返回 409。本地示例不保存借阅记录，按 Ctrl+C 停止。
3. 调试自己的服务时，核对 HTTP(S) 地址（`baseUrl` 默认是 `http://localhost:3000`），填写路径与查询参数，按需添加请求头，支持时填写 JSON 或文本请求体。打开接口或填写表单都不会直接发送。响应区显示状态码、耗时、浏览器可见的响应头和响应体。取消只能让浏览器停止等待，不能撤销服务端已经执行的操作。

**输入限制。** 选择不含凭据、查询串或片段的 HTTP(S) 环境地址。请求头每行一项，不能设置 `Cookie`、`Host` 等浏览器管理字段。可选命名示例，也可填写 JSON、文本、URL 编码或 multipart 表单。只使用手动选择的文件，不支持原始二进制流上传。GET/HEAD 无请求体。CONNECT、TRACE、TRACK 不提供试发。

Bearer 和请求头 API Key 按需填写，只保存在当前弹窗的内存中；请用 HTTPS 或回环示例。Cookie、查询串密钥、OAuth 流程只作说明。cURL/fetch 预览会脱敏，分享前仍应复核。表单只校验常见 schema 结构，不覆盖所有 JSON Schema 关键字。

页面不会自动附带凭据或 Cookie；关闭请求窗口后会清空表单。响应预览最多读取 512 KiB，请求超时为 30 秒。请求由浏览器直连目标，无代理、不跟随重定向，也不会自动登录。跨域时，服务端需按 CORS 规则允许页面来源、方法和请求头。建议用同源示例代替直接打开本地文件联调；HTTPS 页面还可能受混合内容限制。不要把密钥写进地址、Schema 或示例。页面不会把请求数据写入浏览器存储，但手动发送的内容仍会到达你选择的服务器。

### Postman Collection 2.1

`src/postman.ts`（`generatePostman`）。

- 默认文件 `postman-collection.json`；`outputs.postman` 可指定自定义路径，`false` 跳过。
- `info.schema` 为 `https://schema.getpostman.com/json/collection/v2.1.0/collection.json`；`info.name` 取标题，`info.version` 取版本，设置了描述时写入 `info.description`。
- 集合变量：`baseUrl`、空 `token`、操作级环境覆盖，以及请求头方案对应的空 `apiKey_*` 占位。
- 每个分组一个文件夹；文件夹条目以操作 summary 命名，描述（以及 `(deprecated)`）作为 item 描述。
- 路径变量归一成 `:name`。路径和查询参数预填示例值，可选查询默认禁用。操作级环境覆盖在 `url.raw` 与 `url.host` 中复用同一变量。
- 单一 bearer 或请求头 API Key 方案可生成请求鉴权模板。多种候选、Cookie 或其他流程只作说明，需手动配置。
- 每种请求媒体类型与内联命名示例各自生成集合项。JSON 与文本使用 `raw`，`urlencoded`、`formdata` 保留表单字段。文件项默认留空。响应示例采用数字状态码；范围与 `default` 留在说明内。
- 显式示例优先于推导值；自动生成的占位值不保证满足全部约束。

可定制点：`title`、`version`、`description`、`baseUrl`、`groupBy`。不生成 request script、test 或 pre-request 钩子；如需追加，请后处理 `docs.postmanCollection`。

### Markdown

`src/markdown.ts`（`generateMarkdown`）。

- 默认文件 `api.md`；`outputs.markdown` 可指定自定义路径，`false` 跳过。
- 结构：`# <title>`、描述段落、`*Total N · Public N · Protected N*`、``Base URL: `...` ``、链接到每个分组的 `## Contents`，随后每个分组一个 `## <group>`。
- 每个操作：``#### `METHOD /path` ``，受保护时追加 ` 🔒`，弃用时追加 ` ~~(deprecated)~~`；summary 不等于推导出的 `"METHOD path"` 时输出 `> summary` 引用；描述；`**Parameters:**` 及 Name/In/Required/Description/Schema 表；请求体以代码块输出，媒体类型写在引导行；`**Responses:**` 及 Status/Description/Schema 表。
- 包含命名示例、各媒体类型的 schema 和响应元数据；模型与 Webhook 定义列在操作分组之后。
- 锚点为 GitHub 风格且支持 Unicode，因此中文分组名可正确链接；重复分组名追加 `-1`、`-2`；`Contents` 标题被预留，名为 `Contents` 的标签也能链接到自己的章节。
- 表格单元把 `|` 转义为 `\|`、换行转义为 `<br>`；链接标签转义方括号。

可定制点：`groupBy`。请求体代码块的语言标签恒为 `json`，即使媒体类型是 `application/x-www-form-urlencoded` 或 `multipart/form-data` —— 视为已知限制，需要别的语言标签时后处理字符串。

### Writing files

`src/write-files.ts`（`writeApiDocs`）。

| 方面 | 行为 |
| --- | --- |
| 时机 | 插件函数运行时写文件，且在 `generateApiDocs` 完成之后，因此生成阶段报错不会动到已有文件。 |
| 目录创建 | `outDir` 与每个自定义文件的父目录都以 `mkdir -p` 语义创建。 |
| 写入顺序 | `openapi.json`、`openapi.yaml`，然后是 HTML、Postman、Markdown。 |
| 覆盖策略 | 每个文件都用 `writeFileSync` 截断重写；无备份、无合并、无 diff。 |
| 陈旧文件 | 被禁用的格式不会写入，上一次运行留下的文件保留在磁盘上。 |
| 路径解析 | 字符串路径相对 `outDir` 解析；绝对路径按原样使用。 |
| 返回值 | `{ files: string[] }`，为绝对路径，每个文件同时输出一行日志。 |

### AI tool skills

本包内置 Claude Code 与 OpenAI Codex 的 AI 技能。安装后执行一次：

```bash
npx @chaeco/auto-api-docs init-skills            # 复制到当前项目
npx @chaeco/auto-api-docs init-skills ./my-app   # 或指定目录
npx @chaeco/auto-api-docs init-skills --force    # 强制刷新已有副本
```

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| 位置参数（目录） | `string` | `process.cwd()` | 目标项目根目录；子命令词本身会被忽略。 |
| `--dir <path>` | `string` | `process.cwd()` | 同一目标目录的显式写法。 |
| `--force` / `-f` / `--update` | `boolean` | `false` | 覆盖已存在的 `.claude/skills/auto-api-docs` 或 `.codex/skills/auto-api-docs`。 |

命令会把 `SKILL.md`、`REFERENCE.md`、`EXAMPLES.md` 复制到 `<target>/.claude/skills/auto-api-docs/` 与 `<target>/.codex/skills/auto-api-docs/`。已有副本默认不覆盖，升级时加 `--force` 刷新，因此升级不会悄悄冲掉本地修改。

</details>

## 错误

<details>
<summary>触发条件与处理方式</summary>

下表全部为抛出型错误，列出错误类型、消息开头与修复方式。读取路由时发现的问题不算错误：它们收集在 `GeneratedDocs.warnings` 中，见 [Schema warnings](#schema-warnings)。

| 报错 / 消息 | 触发条件 | 处理方式 |
| --- | --- | --- |
| `Error`：`auto-api-docs: no routes found. Run autoRouter()/staticAutoRouter() first, or pass a RouteInfo[] to generateApiDocs().` | 输入不是数组且没有 `$routes`；`$routes.all` 缺失、不是数组或为空；数组本身为空。 | 先注册路由，或直接传入数组。 |
| `TypeError`：`auto-api-docs: expected a RouteInfo[] (or an app with $routes.all) but got a single route object. Wrap it in an array: generateApiDocs([route]).` | 传入单个 `{ method, path }` 对象而非数组。 | 包装成数组：`generateApiDocs([route])`。 |
| `Error`：`Auto API docs plugin requires an application instance` | 调用插件函数时没有传 app。 | 以 `autoApiDocs(options)(app)` 调用。 |
| `Error`：`auto-api-docs: app.$routes.all is missing. Run autoRouter()/staticAutoRouter() before autoApiDocs(), or pass routes directly to generateApiDocs().` | `app.$routes` 缺失，或 `all` 不是数组。 | 在文档插件之前运行路由插件。 |
| `Error`：`auto-api-docs: failed to create output directory <绝对路径>: <原因>` | `mkdirSync` 失败（权限不足、同名文件挡路）。 | 修正 `outDir`；错误信息始终给出绝对路径。 |
| `Error`：`auto-api-docs: failed to write <路径>: <原因>` | `writeFileSync` 失败（权限不足、只读挂载、同名目录挡路）。 | 修正目标路径；错误信息指明失败文件。 |
| `TypeError`：`auto-api-docs: options.zodToJsonSchema returned <null/类型> for <label>; it must return a JSON Schema object.` | 注入的转换器返回 `null`、数组或原始值。 | 返回纯 schema 对象；`<label>` 指明路由与字段。 |
| `Error`：`auto-api-docs: <label> is a zod schema, but zod-to-json-schema is not installed or could not convert it. ... Reason: <原因>` | zod schema 进入 `resolveSchema` 时既无转换器，也没有可用的动态 import。 | `npm install zod@3 zod-to-json-schema`，或传入 `zodToJsonSchema`。 |
| `Error`：`zod-to-json-schema did not expose a zodToJsonSchema() function` | 动态 import 得到的模块没有可调用导出（会被上一条错误包裹）。 | 安装导出 `zodToJsonSchema`（或 `default`）的版本。 |

</details>

## 兼容性

<details>
<summary>支持的环境与版本</summary>

| 项目 | 取值 | 说明 |
| --- | --- | --- |
| Node.js | `>= 18.0.0` | `engines` 字段；`.nvmrc` 为 24。测试运行器需要 Node >= 20。 |
| 模块体系 | 仅 ESM | `"type": "module"`，`exports` 映射 `"."`（types/import/default）与 `"./package.json"`。无 CJS 入口。 |
| 运行时依赖 | `yaml` ^2.9.1 | 在 Rollup 构建中标为 external，从使用方的 `node_modules` 解析。 |
| `@chaeco/auto-router` | devDependency `^0.4.1`，非运行时依赖 | 运行时无 import；与 `RouteInfo` 结构兼容。`RouteMeta` 类型增强需要安装它才生效，未安装时无副作用。 |
| auto-router 0.3.x | 支持 | 仍读取路由级 `requiresAuth`，并优先于 `meta.requiresAuth`。 |
| auto-router 0.4+ | 支持 | 路由插件只注册路由，不再分类也不再执行鉴权；`meta.requiresAuth` 仅用于文档，并会触发上游一行警告。 |
| zod | 可选，zod 3 或 4 | zod 3 通过 `zod-to-json-schema`（^3.25.2）或注入的转换器；zod 4 仅通过注入的转换器。 |
| 输出标准 | OpenAPI 3.0.3 / 3.1.0、Postman Collection 2.1、HTML、Markdown | 不支持 Swagger 2.0 和自动方言转换。 |
| 浏览器 | 任意当前浏览器 | HTML 页面只带内联 CSS/JS，不含 polyfill。 |
| 构建工具链 | Rollup 4（ESM bundle + 打包的 `.d.ts`）、TypeScript 5.9、Jest 30、`ts-jest` | CI 在 Node 20/22/24 上运行 `npm run typecheck`、`npm run build` 与 `npm run test:coverage`。 |

</details>

## 文档

<details>
<summary>相关文件与用途</summary>

| 文件 | 内容 |
| --- | --- |
| [`README.md`](README.md) | 英文版：安装、快速开始、逐个导出的 API 参考、选项、行为、错误与兼容性。 |
| [`README-zh.md`](README-zh.md) | 本文件：中文章节与英文版一一对应。 |
| [`CHANGELOG.md`](CHANGELOG.md) | 发布记录：逐版本的行为变更。 |
| [`AGENTS.md`](AGENTS.md) | 编码代理应遵守的修改、兼容性和验证规则。 |
| [`llms.txt`](llms.txt) | 机器可读索引：速览事实、最小示例、每个运行时导出一行、约束清单。 |
| [`llms-full.txt`](llms-full.txt) | 所有文档按固定顺序拼接，由 `npm run docs:llms` 生成。 |
| [`example/README.md`](example/README.md) | 用模拟路由与 Zod 生成文档，或单独启动本地接口试发真实 HTTP 请求。 |
| [`docs/contract-checks.md`](docs/contract-checks.md) | 离线规则、变更比对、快照门禁。 |
| [`docs/publishing.md`](docs/publishing.md) | 静态版本、回滚、TypeScript 客户端及审阅产物。 |
| [`docs/mature-workflow.md`](docs/mature-workflow.md) | 完整的本地回环联调。 |
| `.claude/skills/auto-api-docs/`、`.codex/skills/auto-api-docs/` | 由 `npx @chaeco/auto-api-docs init-skills` 复制的 AI 技能（`SKILL.md`、`REFERENCE.md`、`EXAMPLES.md`），见 [AI tool skills](#ai-tool-skills)。 |

</details>

## 许可证

<details>
<summary>许可条款</summary>

[MIT](LICENSE)

</details>
