import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

/**
 * POST /api/users/:userId/avatar — upload an avatar (multipart/form-data).
 * 上传头像：演示表单请求体、`format: binary` 文件字段与 zod 参数简写。
 */

export default createHandler(
  async (ctx: any) => {
    const { userId } = ctx.params
    ctx.res.status = 201
    ctx.res.body = { userId, url: `https://cdn.example.com/avatars/${userId}.png` }
  },
  {
    summary: 'Upload avatar',
    description: 'Uploads an avatar image for a user. Sent as multipart/form-data.',
    tags: ['Users'],
    // A bare zod schema is shorthand for `{ schema }`.
    pathParams: { userId: z.string().uuid() },
    queryParams: { overwrite: z.boolean().optional() },
    requestBody: {
      contentType: 'multipart/form-data',
      schema: {
        type: 'object',
        required: ['file'],
        properties: {
          file: { type: 'string', format: 'binary', description: 'Image file' },
          caption: { type: 'string' },
        },
      },
    },
    responses: {
      '201': {
        description: 'Avatar uploaded',
        schema: z.object({ userId: z.string(), url: z.string() }),
      },
      '413': { description: 'File too large' },
    },
  },
)
