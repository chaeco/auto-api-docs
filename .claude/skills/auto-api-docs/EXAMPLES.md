# Auto API Docs — Examples

## 1. Minimal setup

```typescript
import { autoRouter } from '@chaeco/auto-router'
import { autoApiDocs } from '@chaeco/auto-api-docs'

const app = new YourFramework()
app.extend(autoRouter({ dir: './controllers', prefix: '/api' }))
app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
```

Output: `docs/openapi.json`, `docs/openapi.yaml`, `docs/index.html`, `docs/postman-collection.json`, `docs/api.md`.

## 2. zod body + responses

```typescript
import { z } from 'zod'
import { createHandler } from '@chaeco/auto-router'

const LoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
})

export default createHandler(
  async (ctx) => {
    const result = LoginSchema.safeParse(ctx.req?.body ?? {})
    if (!result.success) { ctx.res.status = 400; return }
    ctx.res.body = { token: 'jwt' }
  },
  {
    summary: 'User login',
    tags: ['Auth'],
    requestBody: { schema: LoginSchema, description: 'Credentials' },
    responses: {
      '200': { description: 'OK', schema: z.object({ token: z.string() }) },
      '400': { description: 'Validation failed' },
      '401': { description: 'Invalid credentials' },
    },
  },
)
```

## 3. Path + query params

```typescript
export default createHandler(
  async (ctx) => { /* ... */ },
  {
    summary: 'List posts',
    tags: ['Posts'],
    pathParams: {
      userId: { type: 'integer', description: 'The user ID' },
    },
    queryParams: {
      limit: { type: 'integer', description: 'Page size', default: 20 },
      tag: { type: 'string', description: 'Filter by tag' },
    },
    responses: {
      '200': { description: 'Posts', schema: { type: 'array', items: { type: 'object' } } },
    },
  },
)
```

## 4. Auth triggers bearerAuth

Routes with `requiresAuth: true` (from meta or auto-router's `defaultRequiresAuth`) get:

- OpenAPI: `components.securitySchemes.bearerAuth` + per-op `security: [{ bearerAuth: [] }]`.
- Postman: per-request bearer auth using `{{token}}`.
- HTML/Markdown: 🔒 marker.

## 5. Filtering

```typescript
// Only public auth endpoints, dropping admin:
app.extend(autoApiDocs({
  includeTags: ['Auth'],
  excludePaths: ['/api/admin/*'],
}))
```

## 6. Pure function usage

```typescript
import { generateApiDocs } from '@chaeco/auto-api-docs'

const docs = await generateApiDocs(app.$routes.all, { formats: { openapi: true } })
serveSpec(docs.openapiSpec)   // programmatic access to the raw spec
```

## 7. Custom zod conversion

```typescript
import { zodToJsonSchema } from 'zod-to-json-schema'

app.extend(autoApiDocs({
  zodToJsonSchema: (schema) => zodToJsonSchema(schema),
}))
```

## 8. Custom output paths

```typescript
app.extend(autoApiDocs({
  outputs: {
    openapi: { json: 'spec.json', yaml: false },
    html: 'api.html',
  },
}))
```
