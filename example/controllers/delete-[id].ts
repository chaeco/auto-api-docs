import { createHandler } from '@chaeco/auto-router'

/**
 * DELETE /api/:id — remove a resource. Deprecated.
 * 删除资源。已弃用。
 */

export default createHandler(
  async (ctx: any) => {
    const { id } = ctx.params
    ctx.res.body = { deleted: id }
  },
  {
    summary: 'Delete a resource',
    description: 'Removes the resource by id. Use POST /api/users/{id}/archive instead.',
    tags: ['Users'],
    requiresAuth: true,
    deprecated: true,
    pathParams: {
      id: { type: 'integer', description: 'Resource id' },
    },
    responses: {
      '200': { description: 'Deleted' },
      '404': { description: 'Not found' },
    },
  },
)
