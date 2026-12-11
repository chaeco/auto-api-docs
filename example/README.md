# Auto API Docs Example

这是一个展示如何使用 `@chaeco/auto-api-docs` 插件生成 API 文档的示例项目。

## 项目结构

```text
example/
├── app.ts                    # 应用入口：注册路由 + 生成文档
├── controllers/              # 控制器目录（由 auto-router 扫描）
│   ├── post-login.ts              # POST /api/login （zod 请求/响应 schema）
│   ├── get-users.ts               # GET /api/users （queryParams + responses）
│   ├── get-users-[userId]-posts.ts # GET /api/users/:userId/posts （pathParams）
│   ├── post-users-[userId]-avatar.ts # POST /api/users/:userId/avatar （multipart + zod 参数简写）
│   ├── delete-[id].ts             # DELETE /api/:id （deprecated + requiresAuth）
│   └── get-settings.ts            # GET /api/settings （未打标签）
├── docs/                     # 生成的文档输出目录
│   ├── openapi.json          # OpenAPI 3.0 (JSON)
│   ├── openapi.yaml          # OpenAPI 3.0 (YAML)
│   ├── index.html            # 自包含 HTML 文档站
│   ├── postman-collection.json  # Postman Collection 2.1
│   └── api.md                # Markdown 文档
├── package.json
├── tsconfig.json
└── README.md
```

## 安装依赖

```bash
cd example
npm install
```

注意：`@chaeco/auto-router` 从 npm 安装（`^0.4.1`）；`@chaeco/auto-api-docs` 使用本地包（`file:..`），因此需要先构建主包：

```bash
cd .. && npm install && npm run build
cd example && npm install
```

## 运行示例

```bash
# 开发模式（生成文档到 ./docs）
npm run dev

# 或构建后运行
npm run build
npm start
```

运行后，`./docs/` 下会生成四种格式的 API 文档。用浏览器打开 `docs/index.html` 查看带搜索、主题切换的文档站。

## 关键用法

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

// 1. 先用 auto-router 注册路由
const router = autoRouter({ dir: './controllers', prefix: '/api' })
await router(app)

// 2. 再用 autoApiDocs 生成文档
await autoApiDocs({
  outDir: './docs',
  title: 'Auto API Docs Example',
  baseUrl: 'http://localhost:3000',
})(app)
```

### 声明路由 Schema

在 `createHandler(handler, meta)` 的 `meta` 中声明 `requestBody`、`queryParams`、`pathParams`、`responses` 等字段，即可生成精确的 API 文档。既支持原生 JSON Schema，也支持 zod schema（自动转换为 JSON Schema）。

```typescript
import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

export default createHandler(
  async (ctx) => { /* ... */ },
  {
    summary: 'User login',
    tags: ['Auth'],
    requestBody: {
      schema: z.object({ username: z.string(), password: z.string() }),
    },
    responses: {
      '200': { description: 'OK', schema: z.object({ token: z.string() }) },
      '401': { description: 'Invalid credentials' },
    },
  },
)
```

表单类请求体按声明的 content type 生成 Postman body（`multipart/form-data` 会得到 `formdata` 文件字段）；`pathParams` / `queryParams` 的值也可以直接写 zod schema。

`delete-[id].ts` 的 `requiresAuth: true` 只用于文档中的锁标记：auto-router 0.4 起不再处理鉴权，运行时会打印一条提示，属预期行为。真实项目请自行挂鉴权中间件。

详细 API 参考见主包的 [README](../README.md)。
