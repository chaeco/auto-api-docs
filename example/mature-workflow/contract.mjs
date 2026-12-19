/** One authored contract. The service and assertions share only the sample data. */
export const book = { id: 'b-42', title: 'Atlas', revision: 1 }
export const credits = { author: 'A. Finch', editor: 'T. Reed' }
export const edit = { title: 'Revised atlas', revision: 1 }
export const updated = { ...book, title: edit.title, revision: 2 }

const bookSchema = {
  type: 'object',
  required: ['id', 'title', 'revision'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    revision: { type: 'integer', minimum: 1 },
    author: { type: 'string' },
    editor: { $ref: '#/properties/author' },
  },
}

function response(description, schema, example) {
  return { description, schema: { ...schema, example }, example }
}

function problem(error) {
  return response(error, {
    type: 'object',
    required: ['error'],
    properties: { error: { type: 'string' } },
  }, { error })
}

const protectedResponses = {
  401: problem('Use the synthetic bearer value'),
  404: problem('Book not found'),
}
const pathParams = { id: { type: 'string', example: book.id, description: 'Catalog ID' } }

export const routes = [
  {
    method: 'GET', path: '/health', requiresAuth: false,
    meta: {
      tags: ['Service'], operationId: 'health', summary: 'Check the public endpoint',
      responses: {
        200: response('Ready', {
          type: 'object', required: ['ready'], properties: { ready: { type: 'boolean' } },
        }, { ready: true }),
        400: problem('Public request must omit authorization'),
      },
    },
  },
  {
    method: 'GET', path: '/books/:id', requiresAuth: true,
    meta: {
      tags: ['Catalog'], operationId: 'getBook', summary: 'Read the current revision',
      pathParams,
      queryParams: {
        includeCredits: {
          type: 'string', enum: ['false', 'true'], default: 'false', example: 'true',
          description: 'Include author and editor',
        },
      },
      responses: {
        200: response('Current revision with credits', bookSchema, { ...book, ...credits }),
        400: problem('Expected true or false'),
        ...protectedResponses,
      },
    },
  },
  {
    method: 'PATCH', path: '/books/:id', requiresAuth: true,
    meta: {
      tags: ['Catalog'], operationId: 'renameBook', summary: 'Rename a book once per revision',
      pathParams,
      requestBody: {
        required: true,
        schema: {
          type: 'object', required: ['title', 'revision'], additionalProperties: false,
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 80, example: edit.title },
            revision: { type: 'integer', minimum: 1, example: edit.revision },
          },
          example: edit,
        },
        example: edit,
      },
      responses: {
        200: response('Next revision', bookSchema, updated),
        400: problem('Expected a title and positive revision'),
        ...protectedResponses,
        409: problem('Reload the current revision'),
        413: problem('Body exceeds 4096 bytes'),
        415: problem('Expected application/json'),
      },
    },
  },
]

export function options(baseUrl) {
  return {
    title: 'Local catalog', version: '1.0.0', baseUrl,
    description: 'Fixture only. Both environments share one in-memory book. Use synthetic data only.',
    servers: [
      { url: baseUrl, description: 'Local' },
      { url: baseUrl + '/preview', description: 'Preview alias' },
    ],
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
  }
}
