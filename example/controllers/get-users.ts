import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

/**
 * GET /api/users — list users with optional query filters.
 * 获取用户列表，支持可选查询参数。
 */

export default createHandler(
  async (ctx: any) => {
    ctx.res.body = {
      users: [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ],
    }
  },
  {
    summary: 'List users',
    description: 'Returns a paginated list of users.',
    tags: ['Users'],
    queryParams: {
      page: { type: 'integer', description: 'Page number', required: false, default: 1 },
      limit: { type: 'integer', description: 'Page size', required: false, default: 20 },
      search: { type: 'string', description: 'Keyword filter', required: false },
    },
    responses: {
      '200': {
        description: 'A page of users',
        schema: z.object({
          users: z.array(z.object({ id: z.number().int(), name: z.string() })),
        }),
      },
    },
  },
)
