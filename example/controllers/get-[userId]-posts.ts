import { createHandler } from '@chaeco/auto-router'

/**
 * GET /api/users/:userId/posts — list a user's posts.
 * 获取指定用户的帖子列表。
 */

export default createHandler(
  async (ctx: any) => {
    const { userId } = ctx.params
    ctx.res.body = { userId, posts: [] }
  },
  {
    summary: 'List a user’s posts',
    description: 'Returns all posts authored by the given user.',
    tags: ['Posts'],
    pathParams: {
      userId: { type: 'integer', description: 'ID of the user' },
    },
    responses: {
      '200': { description: 'The user’s posts', schema: { type: 'array', items: { type: 'object' } } },
      '404': { description: 'User not found' },
    },
  },
)
