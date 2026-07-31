# @chaeco/auto-api-docs

[![npm version](https://badge.fury.io/js/%40chaeco%2Fauto-api-docs.svg)](https://badge.fury.io/js/%40chaeco%2Fauto-api-docs)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)

面向 Node.js 框架的自动 API 文档生成器。读取 `@chaeco/auto-router` 的路由注册表，基于你已有的路由元数据，自动生成 **OpenAPI 3.0（JSON/YAML）**、**自包含静态 HTML** 文档站、**Postman Collection 2.1** 和 **Markdown** 四种文档格式。

## 特性

- 🚀 零配置 — 传入 app，一键生成四种格式的文档
- 📄 OpenAPI 3.0（JSON + YAML）— 可直接导入 Swagger UI、Stoplight 或任意代码生成工具
- 🌐 自包含 HTML 文档站 — 单文件、无 CDN、支持深色/浅色主题与搜索
- 📮 Postman Collection 2.1 — 开箱即用，内置 `{{baseUrl}}` / `{{token}}` 变量
- 📝 Markdown — 按标签分组，便于版本管理与 diff 审查
- 🧬 丰富的 Schema 元数据 — 通过 `createHandler` meta 声明 `requestBody`、`queryParams`、`pathParams`、`responses`
- ✅ zod 支持 — 用 zod 声明 schema，自动转换为 JSON Schema
- 🔒 感知鉴权 — 根据 `requiresAuth` 自动生成 `bearerAuth` 安全方案
- 🧩 结构化解耦 — 对 `@chaeco/auto-router` 无运行时依赖

---

## 安装

```bash
npm install @chaeco/auto-api-docs
```

如果路由 meta 中使用 zod schema，还需安装转换器（本包绝不 import zod）：

```bash
npm install zod zod-to-json-schema
```

### AI 工具技能

本包内置 Claude Code 与 OpenAI Codex 的 AI 技能。安装后执行一次：

```bash
npx @chaeco/auto-api-docs init-skills
```

技能文件会复制到项目的 `.claude/skills/auto-api-docs/` 和 `.codex/skills/auto-api-docs/`。AI 工具在编写路由时会遵循 schema 声明规范与最佳实践。

---

## 目录

- [快速开始](#快速开始)
- [声明路由 Schema](#声明路由-schema)
  - [Meta 字段](#meta-字段)
  - [JSON Schema 还是 zod](#json-schema-还是-zod)
- [输出格式](#输出格式)
  - [OpenAPI 3.0](#openapi-30)
  - [静态 HTML](#静态-html)
  - [Postman Collection 2.1](#postman-collection-21)
  - [Markdown](#markdown)
- [配置](#配置)
  - [插件选项](#插件选项)
  - [输出覆盖](#输出覆盖)
  - [过滤](#过滤)
  - [自定义 zod 转换](#自定义-zod-转换)
- [与 auto-router 集成](#与-auto-router-集成)
- [API 参考](#api-参考)
  - [autoApiDocs(options)](#autoapidocsoptions)
  - [generateApiDocs(input, options)](#generateapidocsinput-options)
  - [导出的类型](#导出的类型)
- [示例项目](#示例项目)
- [License](#license)

---

## 快速开始

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

const app = new YourFramework()

app.extend(autoRouter({ dir: './controllers', prefix: '/api' }))
app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
```

之后 `./docs/` 目录下会生成：

```
docs/
├── openapi.json             # OpenAPI 3.0 规范（JSON）
├── openapi.yaml             # OpenAPI 3.0 规范（YAML）
├── index.html               # 自包含 HTML 文档站
├── postman-collection.json  # Postman Collection 2.1
└── api.md                   # Markdown 文档
```

用浏览器打开 `docs/index.html` —— 无需任何服务端，即可体验搜索、标签过滤与深色/浅色主题切换。

### 纯函数（无需 app）

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'

// 传入 app 对象或裸 RouteInfo[]：
const docs = await generateApiDocs(app, { formats: { openapi: true } })
// docs.openapiSpec — 原始规范对象，可用于应用内提供
// docs.openapi.json / docs.openapi.yaml — 序列化字符串
```

---

## 声明路由 Schema

Schema 在定义路由处声明 —— 即 `@chaeco/auto-router` 的 `createHandler` 的 `meta` 参数：

```typescript
import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

const LoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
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

### Meta 字段

| 字段 | 类型 | 说明 |
|------|------|------|
| `summary` | `string` | 简短操作标题（缺省回退到 `description`，再回退到 `"METHOD path"`） |
| `description` | `string` | 更长的操作描述 |
| `tags` | `string[]` | 文档分组的逻辑标签（`Auth`、`Users`、`Posts` …） |
| `operationId` | `string` | 显式 OpenAPI operationId |
| `deprecated` | `boolean` | 标记该操作为弃用 |
| `requestBody` | `Schema \| zod \| RequestBodySpec` | 请求体 schema |
| `queryParams` | `Record<string, ParamSpec> \| Schema \| zod` | 查询参数 |
| `pathParams` | `Record<string, ParamSpec>` | 路径参数元数据 |
| `responses` | `Record<string, ResponseSpec>` | 以状态码为键的响应 schema（`'200'`、`'404'`、`'default'`） |

`ParamSpec`：`{ description?, required?, type?, enum?, default?, example?, schema? }`，其中 `type` 支持 `'string' | 'number' | 'integer' | 'boolean'`。

`RequestBodySpec`：`{ schema, required?, description?, contentType? }`。

`ResponseSpec`：`{ description?, schema?, content? }`，`content` 为媒体类型 → schema 映射。

### JSON Schema 还是 zod

任意接受 schema 的地方两者均可：

```typescript
// 原生 JSON Schema
requestBody: { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } }

// zod — 自动转换
requestBody: { schema: z.object({ name: z.string() }) }
```

zod schema 通过鸭子类型识别，并使用**你的** `node_modules` 中的 `zod-to-json-schema` 转换（因此针对你的 zod 实例运行，本包绝不 import zod）。若转换器缺失会给出明确的错误提示，也可自行注入（见 [自定义 zod 转换](#自定义-zod-转换)）。

> **类型增强：** 引入 `@chaeco/auto-api-docs` 会对 `@chaeco/auto-router` 的 `RouteMeta` 做类型增强，使上述字段在编写 `createHandler(fn, meta)` 时获得类型提示。

---

## 输出格式

### OpenAPI 3.0

- `openapi: '3.0.3'`，`servers[0].url` 取自 `baseUrl`。
- 同一路径下的多个方法归组为一个 path item。
- 仅当存在 `requiresAuth` 的路由时才生成 `components.securitySchemes.bearerAuth`；受保护操作带 `security: [{ bearerAuth: [] }]`，公开操作为 `security: []`。
- `operationId` 自动推导（`GET /api/users/:userId` → `getApiUsersUserId`）或取 meta 值，并自动去重。
- 路径参数（`:param` → `{param}`）恒为必填，默认 `{ type: 'string' }`，可由 `pathParams` 增强。
- `requestBody`、`responses`、`tags`、`deprecated` 取自 meta；未识别的 meta 键原样透传到操作对象。

### 静态 HTML

- **单文件自包含** — 内联 CSS/JS、系统字体栈、无 CDN、无 webfont、无任何外部请求。
- 深色/浅色主题切换（持久化），默认跟随 `prefers-color-scheme`。
- 搜索按方法/路径/summary/描述/标签过滤；标签 chip 按分组过滤。
- 端点为可展开行：参数表、请求体 JSON、响应表。
- 方法彩色徽标、`tabular-nums` 统计数字、标签分组间用分隔线。

### Postman Collection 2.1

- 变量：`{{baseUrl}}`（取自 `baseUrl`）与 `{{token}}`。
- 默认按标签分组（或按首个路径段，`groupBy: 'path'`）；未打标签的路由归入 `Default` 文件夹。
- 受保护请求带 bearer 鉴权（`{{token}}`）；路径参数转为 URL 变量；可选查询参数默认禁用。
- 有 `requestBody` 的请求会附带由 schema 推导出的 raw JSON 请求体。

### Markdown

- `# title`、描述、统计、Base URL、目录。
- `## tag` → `### path` → `#### \`METHOD /path\``；参数/查询表格、请求体 JSON 代码块、响应表格。
- 未打标签的路由 → `## Default`。

---

## 配置

### 插件选项

```typescript
app.extend(autoApiDocs({
  outDir: './docs',                     // 输出目录
  title: 'My API',                      // 文档标题
  version: '1.0.0',                     // 文档版本
  description: 'My public API',         // 文档描述
  baseUrl: 'https://api.example.com',   // OpenAPI servers + Postman {{baseUrl}}
  includeTags: ['Auth', 'Users'],       // 仅保留这些标签
  excludeTags: ['Internal'],            // 丢弃这些标签
  includePaths: ['/api/users', 'GET /api/auth/*'],
  excludePaths: ['/api/admin/*'],
  groupBy: 'tag',                       // 'tag' | 'path'
  logging: true,
  onLog: (level, msg) => myLogger[level](msg),
}))
```

### 输出覆盖

```typescript
app.extend(autoApiDocs({
  outDir: './docs',
  outputs: {
    openapi: { json: 'spec.json', yaml: false },  // 自定义路径，跳过 YAML
    html: 'api.html',                              // 自定义 HTML 路径
    postman: false,                                // 跳过 Postman
    // markdown 省略 → 写入默认 api.md
  },
}))
```

### 过滤

- `includeTags` / `excludeTags` — 按标签交集保留/丢弃路由。
- `includePaths` / `excludePaths` — 与 auto-router 的 `forcePublic`/`forceProtected` 相同的规则语义：
  - 仅路径（匹配所有方法）：`'/api/users'`、`'/api/admin/*'`
  - 方法 + 路径：`'GET /api/users'`
  - 通配符 `/*` 匹配子路径，不含其本身

### 自定义 zod 转换

面向受打包器约束的环境或 zod-4 用户，可传入自定义转换器：

```typescript
import { zodToJsonSchema } from 'zod-to-json-schema'

app.extend(autoApiDocs({
  zodToJsonSchema: (schema) => zodToJsonSchema(schema),
}))
```

---

## 与 auto-router 集成

`autoApiDocs` 读取 `app.$routes.all` —— 即 `autoRouter()` / `staticAutoRouter()` 填充的同一注册表。输入类型与 auto-router 的 `RouteInfo` **结构兼容**，无需强制转换或胶水代码。对 `@chaeco/auto-router` 无**运行时依赖**；若你未使用 auto-router，可将自己的 `RouteInfo[]` 传给 `generateApiDocs()`。

---

## API 参考

### autoApiDocs(options)

返回供 `app.extend()` 使用的插件 `(app) => Promise<void>`。读取 `app.$routes.all`，生成全部四种格式并写入 `outDir`。若 `app.$routes.all` 缺失则抛错（请先运行 `autoRouter()`）。

### generateApiDocs(input, options)

纯生成器。`input` 为 app 对象 `{ $routes: { all: [...] } }` 或裸 `RouteInfo[]`。`options.formats` 为白名单（`{ openapi: true }` 仅生成 OpenAPI）。为空时抛出 `auto-api-docs: no routes found`。返回 `{ openapi?, html?, postman?, markdown?, openapiSpec?, postmanCollection?, warnings }`。

### 导出的类型

`ApiDocsOptions`、`GenerateApiDocsOptions`、`AutoApiDocsOptions`、`ApiDocsOutputOptions`、`GeneratedDocs`、`GeneratedArtifacts`、`ApiRouteMeta`、`ApiRouteInfo`、`RouteRegistryLike`、`AppLike`、`ApiDocsSource`、`Schema`、`ZodSchemaLike`、`ParamSpec`、`ResponseSpec`、`RequestBodySpec`、`ApiDoc`、`ApiOperation`、`ApiParam`、`ApiResponse`、`ApiRequestBody`、`GroupBy`、`RouteMeta`。

---

## 示例项目

见 [`example/`](./example)：一个可直接运行的演示 —— mock app 通过 auto-router 注册路由，meta 中包含 zod schema，并由 `autoApiDocs()` 将全部四种格式写入 `./docs`。

---

## License

[MIT](LICENSE)
