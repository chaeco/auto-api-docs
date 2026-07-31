import { z } from 'zod'
import { generateApiDocs } from '../generate.js'
import { zodRoutes } from './fixtures.js'

describe('zod integration (end-to-end)', () => {
  it('converts zod requestBody and responses to JSON Schema in the OpenAPI spec', async () => {
    const docs = await generateApiDocs(zodRoutes, { formats: { openapi: true } })
    const spec = docs.openapiSpec!
    const signup = (spec.paths['/api/signup'] as Record<string, unknown>).post as Record<string, unknown>

    const bodySchema = (signup.requestBody as Record<string, unknown>).content as Record<
      string,
      { schema: Record<string, unknown> }
    >
    expect(bodySchema['application/json'].schema).toMatchObject({
      type: 'object',
      properties: {
        email: { type: 'string' },
        password: { type: 'string' },
        age: { type: 'integer' },
      },
    })
    expect(bodySchema['application/json'].schema.required).toEqual(['email', 'password'])

    const responses = signup.responses as Record<string, { content?: Record<string, { schema: Record<string, unknown> }> }>
    expect(responses['201'].content['application/json'].schema.properties.id.format).toBe('uuid')
  })

  it('converts zod schemas in markdown too', async () => {
    const docs = await generateApiDocs(zodRoutes, { formats: { markdown: true } })
    expect(docs.markdown).toContain('"type": "object"')
  })
})
