/** Shared, synthetic route metadata for the public preview and loopback demo. */
const book = {
  type: 'object',
  required: ['id', 'title'],
  properties: {
    id: { type: 'string', example: 'b-42' },
    title: { type: 'string', example: 'The Secret Garden' },
  },
}

export const libraryRoutes = [
  {
    method: 'GET',
    path: '/books',
    meta: {
      tags: ['Catalog'],
      summary: 'Browse books',
      queryParams: {
        q: { type: 'string', description: 'Search by title' },
        limit: { type: 'integer', default: 20, description: 'Books per page' },
      },
      responses: { 200: { description: 'Matching books', schema: { type: 'array', items: book } } },
    },
  },
  {
    method: 'GET',
    path: '/books/:id',
    meta: {
      tags: ['Catalog'],
      summary: 'Get a book',
      pathParams: { id: { description: 'Catalog identifier', example: 'b-42' } },
      responses: {
        200: { description: 'Book details', schema: book },
        404: { description: 'No book found for this identifier' },
      },
    },
  },
  {
    method: 'POST',
    path: '/loans',
    requiresAuth: true,
    meta: {
      tags: ['Loans'],
      summary: 'Borrow a book',
      description: 'Use the sample book ID b-42.',
      requestBody: {
        schema: {
          type: 'object',
          required: ['bookId'],
          properties: { bookId: { type: 'string', example: 'b-42' } },
        },
      },
      responses: {
        201: { description: 'Loan created' },
        409: { description: 'Book unavailable' },
      },
    },
  },
  {
    method: 'DELETE',
    path: '/loans/{id}',
    requiresAuth: true,
    meta: {
      tags: ['Loans'],
      summary: 'Return a book',
      responses: { 204: { description: 'Book returned' } },
    },
  },
]
