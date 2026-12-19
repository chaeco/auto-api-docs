# Versioned references, TypeScript clients and PR reviews

[中文说明](#中文说明) · [Runnable example / 可运行示例](#example) · [Client check / 客户端验证](#client-check) · [Contract checks](./contract-checks.md)

Use one normalized `ApiDoc` per release. These functions return **data in memory**.
They do not write to your repository, publish a site, manage users, open a pull request
or call the documented service. The example writes to a **new temporary directory**;
only its injected test transport runs.

## Example

Save this as `local-preview.mjs` in a project using
`@chaeco/auto-api-docs` 0.1.0 or later. In this repository, build
the package first. Run `node local-preview.mjs` on Node 20+ and open
`index.html` in the directory printed at the end. The example adds an endpoint,
checks rollback to v1 and proves that the inverse change removes an endpoint.

将以下代码存为 `local-preview.mjs`，在已安装 0.1.0 或更高版本的项目或已完成构建的本仓库中，
使用 Node 20+ 执行 `node local-preview.mjs`。打开输出目录中的 `index.html`，
搜索 `getBook` 可查找不同版本的同名接口。示例不联网、不改已有文件。

```js
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildContract, buildReviewBundle, buildVersionManifest,
  generateTypeScriptSdk, generateVersionedDocs,
} from '@chaeco/auto-api-docs'

const books = {
  method: 'GET', path: '/books/:id',
  meta: {
    operationId: 'getBook', summary: 'Read a book', tags: ['Books'],
    responses: { 200: { description: 'Book title', schema: { type: 'string' } } },
  },
}
const status = {
  method: 'GET', path: '/status',
  meta: { operationId: 'getStatus', summary: 'Check availability' },
}
const build = async (routes, version) => {
  const { apiDoc, warnings } = await buildContract(routes, { title: 'Books', version })
  assert.deepEqual(warnings, [])
  return apiDoc
}
const base = await build([books], '1.0')
const head = await build([books, status], '2.0')
const sources = [
  { id: 'v1', doc: base, aliases: ['previous'] },
  { id: 'v2', doc: head, aliases: ['stable'] },
]
const options = { defaultVersion: 'stable', tryIt: false }
const site = generateVersionedDocs(sources, options)
assert.deepEqual(site.manifest, buildVersionManifest(sources, options))
assert.equal(site.manifest.search.length, 3)
assert.equal(site.files['index.html'], site.files['v2.html'])
assert.deepEqual(site, generateVersionedDocs(sources, options))

const restored = generateVersionedDocs(sources, { ...options, defaultVersion: 'previous' })
assert.equal(restored.files['index.html'], site.files['v1.html'])
assert.equal(restored.files['v2.html'], site.files['v2.html'])

const review = buildReviewBundle(head, base)
const result = JSON.parse(review.files['review.json'])
assert.equal(result.comparison, 'compared')
assert.equal(result.snapshotSha256,
  createHash('sha256').update(review.files['openapi.json']).digest('hex'))
assert.equal(review.report.ok, true)
assert.equal(buildReviewBundle(base, head).report.ok, false)

const out = await mkdtemp(join(tmpdir(), 'books-api-'))
const files = { ...site.files, ...review.files, 'client.ts': generateTypeScriptSdk(head) }
for (const [name, contents] of Object.entries(files)) {
  await writeFile(join(out, name), contents, { encoding: 'utf8', flag: 'wx' })
}
console.log(out)
```

## Client check

Save the next snippet as `verify.ts` **next to the generated `client.ts`**.
With a local TypeScript compiler, run
`tsc --target ES2022 --lib ES2022,DOM --module commonjs --strict --skipLibCheck verify.ts`
then `node verify.js` in that temporary directory. Expect `Atlas`.
The fake Fetch implementation checks the URL and method without network access.

把下方代码保存为生成目录内的 `verify.ts`，与 `client.ts` 同级。
在该临时目录用本地 TypeScript 编译器执行上面的命令，再运行 `node verify.js`，
预期输出 `Atlas`。这里使用模拟传输，不会向示例地址发请求。

```ts
import { createClient, type ResponseBodies } from './client.js'

type BookTitle = ResponseBodies['getBook'][200]

async function verify() {
  const client = createClient('https://example.invalid/api/', async (input, init) => {
    if (String(input) !== 'https://example.invalid/api/books/a%2Fb' || init?.method !== 'GET') {
      throw new Error('Unexpected request')
    }
    return new Response(JSON.stringify('Atlas'), { status: 200 })
  })
  const response = await client.request('getBook', { path: { id: 'a/b' } })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const data: unknown = await response.json()
  if (typeof data !== 'string') throw new Error('Expected a book title')
  const title: BookTitle = data
  console.log(title)
}

verify().catch(err => { throw err })
```

## API and limits

| Function | Output | Boundary |
| --- | --- | --- |
| `buildVersionManifest(sources, options?)` | `VersionManifest`: canonical `defaultVersion`, ordered `versions`, flat `search` | Metadata only; no filesystem or HTTP lookups. |
| `generateVersionedDocs(sources, options?)` | `VersionBundle`: `{ manifest, files }` | Standalone sibling HTML files plus `versions.json`; no server redirects. |
| `generateTypeScriptSdk(doc)` | Standalone TypeScript source | A typed Fetch client, not a server stub or runtime schema validator. |
| `buildReviewBundle(head, base?)` | `ReviewBundle`: `{ report, files }` | Offline checks on normalized OpenAPI snapshots. No remote collaboration service. |

### Routes and search

- Each `VersionSource` is `{ id, doc, label?, aliases? }`. IDs and aliases use
  1–80 ASCII characters, start with a letter or digit and otherwise accept
  letters, digits, dots, underscores and dashes. Avoid trailing dots, device names
  and `index`. Collisions are rejected ignoring case. Operation IDs must be unique
  within each document. They may repeat between versions.
- `VersionOptions.defaultVersion` selects an ID or alias, not the largest semantic
  version. It defaults to the first source. `groupBy` accepts `'tag'` (default)
  or `'path'`. Set `tryIt: false` for a read-only reference. This does not redact
  the API; check all examples, URLs, extensions and descriptions before sharing.
- Keep the files together. `index.html` and aliases are copies of the canonical
  pages; moving a file alone breaks relative links. The search index contains
  version, method, path, operation ID, summary, tags and an encoded operation link.
  Every page includes links to the other versions. Many versions increase page
  size; group them by audience and retention policy. Never mix public and private
  catalogs and rely on UI filtering for access control.

### TypeScript client

- `createClient(baseUrl, fetchImpl?)` requires an explicit HTTP(S) base URL without
  credentials, query or fragment. The generator does not copy server addresses or
  credential examples into the client. Use trusted endpoints and reviewed inputs.
- `request(operationId, options?)` accepts `path`, `query`, `headers`, `body`,
  `contentType` and `signal`. The generated `Operations` determines which fields
  are required. Pass headers as strings, with declared casing for required keys.
  Credentials are omitted by default; pass authorized headers explicitly.
- Supports scalar path and header values, form-style scalar or primitive array
  queries (repeated keys or comma-separated), JSON, `+json` and text bodies.
  Pick `contentType` when multiple representations exist. Unsupported shapes
  such as multipart request bodies, cookie parameters, nested query objects or
  TRACE require filtering the operation out or using a different transport.
- Responses are native `Response` objects even on HTTP errors. Inspect status
  and media type, then validate the body. `ResponseBodies[operationId][status]`
  provides structural hints, not a guarantee. Recursive references, schema
  depth beyond 20 and unrecognized constructs widen to `unknown`; more than
  4096 expanded nodes per type raises an error. These types do not enforce
  numeric bounds, formats, regexes or exactly-one semantics.

### Review, reproducibility and rollback

1. Pin generator version, lockfile, source order and options. Retain the accepted
   contract and its release ID in version control. Generate a new directory, not
   an in-place update. Inspect import warnings before trusting any output.
2. Compare `openapi.json` to the last accepted snapshot. For example,
   `git diff --no-index -- accepted/openapi.json candidate/openapi.json` is
   read-only and returns 1 for differences. `review.json` includes diagnostics,
   coverage, SHA-256 of the exact UTF-8 snapshot (including final newline) and
   the baseline SHA-256 when present. Hashes identify bytes; they are not signatures.
3. `comparison` is `not-requested` without a baseline, `skipped` on contract
   errors, or `compared`. The first two use `breakingChanges: null`.
   Require `comparison === 'compared'` and `report.ok` for a comparison gate.
   Review the [offline coverage](./contract-checks.md) and unsupported changes manually.
   Use the reviewed `review.md` checklist in a PR; keep private artifacts private.
   Only replace the accepted baseline after human approval.
4. To revert only the landing page, rebuild with the previous ID or alias as
   `defaultVersion`. To move an alias, assign it to **one** other source, then
   rebuild. Alias search metadata may change in other pages. For a byte-for-byte
   rollback, retain and restore the whole previously approved bundle. Recheck
   its hashes and diff. Neither action rolls back the deployed API or existing clients.

## 中文说明

这四个函数以规范化的 `ApiDoc` 为输入，只返回内存数据。上面的例子先生成两版文档，
再验证切回旧版、摘要一致与删除接口的检查结果，最后写入全新的临时目录。
生成器不会自动发布、创建 PR、审批变更，也不提供团队账号服务。

### 版本导航与检索

- `buildVersionManifest` 返回默认版本、版本列表和跨版本检索索引。
  `generateVersionedDocs` 同时返回 `versions.json`、入口、各版本及别名 HTML。
  放在同一目录即可离线使用；别名是页面副本，不依赖服务端重定向。
- 每项格式为 `{ id, doc, label?, aliases? }`。ID 和别名为 1–80 个 ASCII 字符，
  以字母或数字开头，可含点、下划线和连字符；不可用尾点、设备保留名或 `index`，
  忽略大小写后不能重名。每版内部的 `operationId` 必须唯一，跨版本可重复。
- `defaultVersion` 可以是 ID 或别名，默认取第一项，不会自动挑最新版本。
  `groupBy` 默认按 `tag`，也可按 `path`。只读站点请设 `tryIt: false`。
  每页都带其他版本的接口索引；版本很多时按受众和保留周期拆分。
  只读模式不会脱敏，禁止把公开与内部接口混在一份目录后仅靠隐藏入口隔离。

### SDK 边界

- `generateTypeScriptSdk` 返回独立源码。调用 `createClient` 时显式提供可信的
  HTTP(S) 地址，不带用户名、密码、查询串和片段。需要的认证头由调用方显式传入，
  不要把真实凭据写入契约或文档示例。
- `request` 按操作 ID 推导 `path`、`query`、`headers`、`body`、
  `contentType` 和 `signal`。支持标量路径参数、字符串请求头、表单风格查询参数
  及标量数组、JSON 和文本请求体。多种请求格式需指定 `contentType`。
  对于 multipart、Cookie 参数、嵌套查询对象、TRACE 等，请先过滤对应操作或换用其他客户端。
- 返回原生 `Response`，HTTP 错误也需调用方检查状态码。响应类型只是结构提示，
  不替代运行时校验。循环引用、超过 20 层及未知结构会降级为 `unknown`；
  单个类型展开超过 4096 个节点会报错。不会校验数值范围、正则或联合分支唯一性。

### 审阅和回滚

1. 固定生成器版本、依赖锁、输入顺序和选项。保留已验收版本及对应契约，先检查导入警告。
2. 用 `git diff --no-index -- accepted/openapi.json candidate/openapi.json`
   做只读比较，有差异时退出码为 1。核对 `review.json` 的 `snapshotSha256`
   与 `baselineSha256`，按含末尾换行的 UTF-8 文件计算。摘要用于追溯，不等于签名。
3. 无基线为 `not-requested`，契约有错误而跳过比较为 `skipped`，两者的
   `breakingChanges` 都是空值，不代表零破坏。门禁应同时要求
   `comparison === 'compared'` 与 `report.ok`，再人工确认[覆盖范围](./contract-checks.md)
   之外的行为。审阅 `review.md` 后再用于 PR，通过后才替换基线。
4. 切回旧的入口只需改 `defaultVersion` 后在新目录重新生成。迁移 `stable`
   时先从原记录移除，再绑到旧版本，保证别名只属于一版。索引随别名变动；
   如需字节级回滚，使用整份已验收的归档并重新核对摘要和差异。
   这些操作不会自动上线，也不会回滚服务端或已发布的 SDK。
