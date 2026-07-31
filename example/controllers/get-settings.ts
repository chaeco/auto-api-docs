/**
 * GET /api/settings — untagged route.
 * 未打标签的路由，文档中归入 Default 分组。
 */

export default async (ctx: any) => {
  ctx.res.body = { theme: 'system', notifications: true }
}
