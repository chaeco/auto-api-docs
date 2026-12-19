# Auto API Docs Example

用模拟应用注册路由，调用工作区内的 `@chaeco/auto-api-docs` 0.1.0，生成可离线查看的 API 文档。

[安装依赖](#安装依赖) · [运行示例](#运行示例) · [本机联调](#本机联调) · [关键用法](#关键用法) · [主包中文文档](../README-zh.md)

<details open>
<summary><strong>架构图</strong></summary>

文件生成示例使用模拟应用注册路由，无需 HTTP 服务；另有独立的本地联调示例。默认配置会将四种文档格式写成五个文件。

```mermaid
flowchart TD
  Controllers["controllers 中的处理器与元数据"] --> Router["autoRouter 注册 /api 路由"]
  Router --> Registry["模拟应用的 app.$routes.all"]
  Registry --> Plugin["autoApiDocs"]
  Plugin --> Spec["OpenAPI: JSON + YAML"]
  Plugin --> Html["index.html"]
  Plugin --> Collection["postman-collection.json"]
  Plugin --> Markdown["api.md"]
```

</details>

## 项目结构

<details>
<summary>目录与文件职责</summary>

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
├── library-routes.mjs        # 官网预览和本机联调共用的合成路由
├── try-it.mjs                # 临时启动本地接口及同源文档
└── README.md
```

</details>

## 安装依赖

<details open>
<summary>主包与示例的构建依赖</summary>

从仓库根目录开始。先构建主包，再到示例安装依赖：`@chaeco/auto-api-docs` 使用本地包（`file:..`），`@chaeco/auto-router` 从 npm 安装（`^0.4.1`）。

```bash
npm ci
npm run build
cd example
npm install
```

</details>

## 运行示例

<details open>
<summary>启动方式与五个输出文件</summary>

```bash
npm run dev        # 开发模式：tsx 直接运行 app.ts，文档写入 ./docs
npm run build      # 编译 TypeScript 到 dist/
npm start          # 运行编译产物 dist/app.js
```

运行后，`./docs/` 下会生成四种格式、五个文件。用浏览器打开 `docs/index.html`，按 `/` 搜索、按 `Esc` 清空关键词，按分组筛选后可展开当前可见的接口。顶部可选择跟随系统、浅色或深色，无需启动服务。

| 产物 | 默认文件 | 控制选项 |
| --- | --- | --- |
| OpenAPI 3.0（JSON） | `openapi.json` | `outputs.openapi` / `outputs.openapi.json` |
| OpenAPI 3.0（YAML） | `openapi.yaml` | `outputs.openapi` / `outputs.openapi.yaml` |
| 静态 HTML | `index.html` | `outputs.html` |
| Postman Collection 2.1 | `postman-collection.json` | `outputs.postman` |
| Markdown | `api.md` | `outputs.markdown` |

</details>

## 本机联调

<details open>
<summary>使用示例接口验证请求、错误与取消</summary>

上一节的 `app.ts` 只生成文件，不提供接口。要试发请求，请在**仓库根目录**构建主包后运行另一个示例：

```bash
node example/try-it.mjs
```

打开终端打印的 `http://127.0.0.1:随机端口/`。页面和接口同源，使用合成数据，不需要账号或密钥。展开接口，选择 **Try it**，填写参数并核对本机地址，再点对应的 **Send GET** 或 **Send POST** 等按钮。

| 接口 | 填入的内容 | 预期结果 |
| --- | --- | --- |
| `GET /books/:id` | `id` 填 `b-42` | 200，返回书名；其他 ID 返回 404 |
| `GET /books` | `q` 填 `secret` | 200，返回匹配的书目 |
| `GET /books` | `q` 填 `slow`，发送后立刻取消 | 可测试取消；不取消时约 3 秒后返回 |
| `POST /loans` | JSON 请求体 `{"bookId":"b-42"}` | 201，模拟借阅；其他 ID 返回 409 |
| `DELETE /loans/{id}` | `id` 填 `loan-1` | 204，无响应体 |

按 Ctrl+C 关闭服务。它只绑定本机，不写业务数据，也不代理外部请求。取消不会撤销目标服务已经执行的操作。自行接入真实服务时需遵守浏览器 CORS 规则；路径、参数和请求头不能携带不应发往该目标的信息。

[公开示例](../website/example.html) 使用 `htmlTryIt: false`，只有文档和可收起的导航，不包含发送表单或发送代码。

</details>

## 关键用法

<details>
<summary>路由注册与文档生成</summary>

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

<details>
<summary>请求与响应示例</summary>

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

</details>

</details>
