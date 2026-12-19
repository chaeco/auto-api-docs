# Contract to client: the local catalog

[中文速查](#中文速查) · [Run the check](#run-the-check) · [Follow one edit](#follow-one-edit) · [Versioned docs and SDK](./publishing.md)

This 0.1.0 example takes one [route array](../example/mature-workflow/contract.mjs) through documentation, browser requests, a generated client and a compatibility review. It uses a single synthetic book. No API account, external service, database, proxy, CORS exception or Postman installation is needed.

## Run the check

From the repository root, use the Node version in `.nvmrc` and the locked development dependencies:

```sh
npm ci
npm run build
node example/mature-workflow/verify.mjs
```

The [check](../example/mature-workflow/verify.mjs) uses the built ESM entry, not the npm registry version. It exits nonzero if an integrated feature is missing. `--basic` runs only the route, artifact and HTTP checks. Do not use that flag to qualify a release.

For the separate browser check on a machine with Ego Lite 2.3.1 and `ego-browser` already on PATH:

```sh
node example/mature-workflow/verify-ego.mjs
```

It starts its own loopback fixture, compares every rendered status example with OpenAPI, and uses the visible workbench to check environment changes, public and bearer requests, masked cURL fields, a repeated update and the read-only page. It does not execute the snippet, install a browser or sign in. A missing CLI is a failed browser check, not a pass.

To explore the actual HTML yourself, start a fresh process:

```sh
node example/mature-workflow/serve.mjs
```

Open the printed **127.0.0.1** URL, including its port. The port is assigned by the OS. The server holds changes in memory; Ctrl+C discards the book. Only enter the literal example marker `fixture-only`, never a real token. The fixture compares the entire header to `Bearer fixture-only`. It does not implement user accounts, token issuance or a production access policy. Route metadata describes access; the [server](../example/mature-workflow/fixture.mjs) checks it separately.

## Follow one edit

1. **Public read.** Select `GET /health` → **Try it** → **Send GET**. Expect `200 {"ready":true}`. No Authorization header should be present. This fixture rejects an inherited one with 400.
2. **Protected read.** Open `GET /books/:id`. Enter `b-42`, set `includeCredits` to `true`, select **bearerAuth (Bearer)** and enter the marker. Change **Environment** to **Preview alias**: the marker should disappear. Re-enter it and send. Expect revision 1, title `Atlas`, author and editor. Both environment choices address the same in-memory book. Without the marker expect 401; a missing book gives 404.
3. **Update.** Open `PATCH /books/:id`. Use `b-42`, select bearer authentication again and load the body example. Confirm its two fields before sending:

   ```json
   { "title": "Revised atlas", "revision": 1 }
   ```

   The first request returns 200 with revision 2. Sending the same body again returns `409 {"error":"Reload the current revision"}`. Read the book again: the rejected update must not change revision 2. Restart the fixture for a clean run.
4. **Compare outputs.** In **Code**, compare the method, path and query keys, header names and media type with the operation in `/openapi.json`. The cURL and fetch previews mask entered values. They describe request shape, not commands you can replay verbatim. For `/health`, expect no authentication field or Authorization header. `/reference` is the read-only variant: no send controls or request handler.
5. **Inspect saved examples.** Open `/postman.json` or import it into an isolated local collection. Use the same loopback base URL and marker for protected operations only. Enable the optional `includeCredits` query value when comparing the 200 example with credits. `/openapi.yaml` and `/guide.md` expose the other two outputs.

## What the strict pipeline checks

| Stage | Assertion |
| --- | --- |
| Generation | Five requested artifacts are byte-identical on a repeat run with identical inputs. JSON and YAML parse to the same OpenAPI object. No generated file embeds the marker. |
| HTTP and Postman | A Postman JSON request body is sent to the fixture. Each numeric response example, including error cases, is compared with its OpenAPI example. The script checks actual HTTP results, not merely a form submission. |
| Schemas and import | Schema-local references become component references. The same routes are generated separately as 3.0.3 and 3.1.0, then imported from JSON and YAML. A split schema is bundled from an explicitly allowed temporary folder. This is not automatic conversion between dialects. |
| Versions and review | A candidate removes PATCH. The compatibility check must fail; a passing example run means the removal was detected. The stable alias and index still resolve to v1. v2 has no rename operation. |
| Client | The generated TypeScript client is transpiled and makes real GET, PATCH and stale PATCH requests against a new local fixture. Its transport rejects non-fixture origins and redirects. Transpilation is not a substitute for type checking. |

For a real change, keep the **reviewed prior contract** separate from the candidate. Use a fixed server URL for review builds; the interactive server's ephemeral port will vary. See [offline contract checks](./contract-checks.md) for snapshot and baseline commands. The [pipeline](../example/mature-workflow/pipeline.mjs) builds review files in memory. It does not publish them, replace a baseline or approve changes. This exercise covers a JSON endpoint and the documented offline checks, not a full standards conformance suite or a live Postman execution.

## 中文速查

在仓库根目录安装锁定依赖并完成构建后，运行 `node example/mature-workflow/verify.mjs`。它会比对生成物和实际响应，确认重复写入返回 409，并验证新版删除 PATCH 时兼容性检查会阻止通过。只有 `--basic` 成功不能证明整条流程通过。已安装 Ego Lite 的机器可另跑 `node example/mature-workflow/verify-ego.mjs` 校验浏览器交互，普通 CI 无需安装浏览器。

手动体验时，运行 `node example/mature-workflow/serve.mjs`，通过终端打印的回环地址打开工作台。公开操作 `/health` 不带身份；读写图书 `b-42` 时只填合成标记 `fixture-only`，不要输入真实凭据。切换环境会清空身份，但两个入口共享同一本内存图书。选 PATCH 的请求示例发送一次，版本应从 1 变为 2；重复发送应返回 409。按 Ctrl+C 即丢弃数据。只读页面为 `/reference`，cURL 预览会遮盖值，不是可以原样重放的命令。
