# Auto API Docs Example

这是一个展示如何使用 `@chaeco/auto-api-docs` 插件生成 API 文档的示例项目：mock app 通过 `@chaeco/auto-router` 注册路由，再由 `autoApiDocs()` 生成四种输出格式。

## 项目结构

```text
example/
├── app.ts                    # 应用入口：注册路由 + 生成文档
├── controllers/              # 控制器目录（由 auto-router 扫描）
│   ├── post-login.ts              # POST /api/login（zod 请求/响应 schema）
│   ├── get-users.ts               # GET /api/users（queryParams + responses）
│   ├── get-users-[userId]-posts.ts # GET /api/users/:userId/posts（pathParams）
│   ├── post-users-[userId]-avatar.ts # POST /api/users/:userId/avatar（multipart + zod 参数简写）
│   ├── delete-[id].ts             # DELETE /api/:id（deprecated + requiresAuth）
│   └── get-settings.ts            # GET /api/settings（未打标签，归入 Default 分组）
├── docs/                     # 生成的文档输出目录（未纳入版本控制）
├── package.json
├── tsconfig.json
└── README.md
```

## 安装依赖

```bash
cd example
npm install
```

`@chaeco/auto-router` 从 npm 安装（`^0.4.1`）；`@chaeco/auto-api-docs` 使用本地包（`file:..`），因此需要先构建主包：

```bash
cd .. && npm install && npm run build
cd example && npm install
```

## 运行示例

```bash
npm run dev        # 开发模式：tsx 直接运行 app.ts，文档写入 ./docs
npm run build      # 编译 TypeScript 到 dist/
npm start          # 运行编译产物 dist/app.js
```

运行后，`./docs/` 下会生成五种产物。用浏览器打开 `docs/index.html` 查看带搜索、分组过滤与主题切换的文档站。

| 产物 | 默认文件 | 控制选项 |
| --- | --- | --- |
| OpenAPI 3.0（JSON） | `openapi.json` | `outputs.openapi` / `outputs.openapi.json` |
| OpenAPI 3.0（YAML） | `openapi.yaml` | `outputs.openapi` / `outputs.openapi.yaml` |
| 静态 HTML | `index.html` | `outputs.html` |
| Postman Collection 2.1 | `postman-collection.json` | `outputs.postman` |
| Markdown | `api.md` | `outputs.markdown` |

## 关键用法

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

// 1. 先用 auto-router 注册路由
const router = autoRouter({ dir: './controllers', prefix: '/api' })
await router(app)

// 2. 再用 autoApiDocs 插件生成文档
await autoApiDocs({
  outDir: './docs',
  title: 'Auto API Docs Example',
  baseUrl: 'http://localhost:3000',
})(app)
```

### 声明路由 Schema

在 `createHandler(handler, meta)` 的 `meta` 字段中声明 `requestBody`、`queryParams`、`pathParams`、`responses`，即可生成精确的 API 文档。既支持原生 JSON Schema，也支持 zod schema（自动转换为 JSON Schema）。

```typescript
import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

export default createHandler(
  async (ctx) => { /* ... */ },
  {
    summary: 'User login',
    tags: ['Auth'],
    requestBody: {
      schema: z.object({ username: z.string() }),
    },
    responses: {
      '200': { description: 'OK', schema: z.object({ token: z.string() }) },
      '401': { description: 'Invalid credentials' },
    },
  },
)
```

表单类请求体按声明的 content type 生成 Postman 请求体（`multipart/form-data` 会得到 `formdata` 文件字段）；`pathParams` / `queryParams` 的值也可以直接写 zod schema（等价于 `{ schema }`）。

`delete-[id].ts` 的 `requiresAuth: true` 只是文档标记：auto-router 0.4 起不再处理鉴权，运行时会打印一条提示，属预期行为。真实项目请自行挂鉴权中间件。

选项、输出格式与错误处理的完整说明见主包文档：[`README-zh.md`](../README-zh.md)（中文）与 [`README.md`](../README.md)（英文）。
