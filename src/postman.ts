/**
 * Postman Collection v2.1 generator.
 * Postman Collection v2.1 生成器。
 */

import type { ApiDoc, ApiOperation } from './types'
import { groupOperations } from './group-routes'

const POSTMAN_SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function buildUrl(op: ApiOperation): Record<string, unknown> {
  const segments = op.path.split('/').filter(Boolean)
  const pathParams = op.parameters.filter(p => p.in === 'path')
  const queryParams = op.parameters.filter(p => p.in === 'query')

  const url: Record<string, unknown> = {
    raw: `{{baseUrl}}${op.path}`,
    host: ['{{baseUrl}}'],
    path: segments,
  }

  if (pathParams.length > 0) {
    url.variable = pathParams.map(p => ({
      key: p.name,
      value: '',
      description: p.description,
    }))
  }

  if (queryParams.length > 0) {
    url.query = queryParams.map(p => ({
      key: p.name,
      value: '',
      description: p.description,
      disabled: !p.required,
    }))
  }

  return url
}

/**
 * Build a minimal example payload from a JSON Schema.
 *
 * Dumping the schema itself into the request body (the previous behaviour)
 * produced an invalid request that teaches users nothing; a schema-shaped
 * example with placeholder scalars imports cleanly and can be edited by hand.
 */
function exampleFromSchema(schema: unknown, depth = 0): unknown {
  if (!isPlainObject(schema) || depth > 8) return null
  if (schema.example !== undefined) return schema.example
  if (schema.default !== undefined) return schema.default
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0]
  // A union has no `type`; use the first branch so the body is not just `null`.
  const branch = Array.isArray(schema.oneOf)
    ? schema.oneOf[0]
    : Array.isArray(schema.anyOf)
      ? schema.anyOf[0]
      : undefined
  if (isPlainObject(branch)) return exampleFromSchema(branch, depth + 1)

  const type = schema.type ?? (isPlainObject(schema.properties) ? 'object' : undefined)
  if (type === 'object') {
    const example: Record<string, unknown> = {}
    const props = isPlainObject(schema.properties) ? schema.properties : {}
    for (const [name, prop] of Object.entries(props)) {
      example[name] = exampleFromSchema(prop, depth + 1)
    }
    return example
  }
  if (type === 'array') {
    return isPlainObject(schema.items) ? [exampleFromSchema(schema.items, depth + 1)] : []
  }
  if (type === 'integer' || type === 'number') return 0
  if (type === 'boolean') return false
  if (type === 'string') return ''
  return null
}

/** Flatten an object schema's properties into Postman form fields. */
function formFields(schema: unknown, allowFiles: boolean): Array<Record<string, unknown>> {
  if (!isPlainObject(schema)) return []
  const props = isPlainObject(schema.properties) ? schema.properties : {}
  const fields: Array<Record<string, unknown>> = []
  for (const [key, prop] of Object.entries(props)) {
    // `format: binary` in multipart means a file picker, not a text input.
    if (allowFiles && isPlainObject(prop) && prop.format === 'binary') {
      fields.push({ key, type: 'file', src: [] })
      continue
    }
    const value = exampleFromSchema(prop)
    // Form values are strings; nested objects/arrays stay JSON-encoded instead
    // of degrading to "[object Object]".
    const text =
      value === null || value === undefined
        ? ''
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value)
    fields.push({ key, value: text, type: 'text' })
  }
  return fields
}

/**
 * Build a Postman body for the declared media type. Form content types get
 * real form fields; JSON gets a JSON example; anything else is raw text.
 */
function buildBody(mediaType: string, schema: unknown): Record<string, unknown> {
  const type = mediaType.toLowerCase()
  if (type.includes('json')) {
    return {
      mode: 'raw',
      raw: JSON.stringify(schema ? exampleFromSchema(schema) : {}, null, 2),
      options: { raw: { language: 'json' } },
    }
  }
  if (type === 'application/x-www-form-urlencoded') {
    return { mode: 'urlencoded', urlencoded: formFields(schema, false) }
  }
  if (type.startsWith('multipart/form-data')) {
    return { mode: 'formdata', formdata: formFields(schema, true) }
  }
  const example = exampleFromSchema(schema)
  return {
    mode: 'raw',
    raw: typeof example === 'string' ? example : '',
    options: { raw: { language: 'text' } },
  }
}

function buildRequest(op: ApiOperation): Record<string, unknown> {
  const request: Record<string, unknown> = {
    method: op.method,
    header: [],
    url: buildUrl(op),
  }

  if (op.requiresAuth) {
    request.auth = {
      type: 'bearer',
      bearer: [{ key: 'token', value: '{{token}}', type: 'string' }],
    }
  }

  if (op.requestBody) {
    const mediaType = Object.keys(op.requestBody.content)[0] ?? 'application/json'
    const schema = op.requestBody.content[mediaType]?.schema
    const body = buildBody(mediaType, schema)
    // Multipart boundaries are generated by Postman; a manual header breaks them.
    if (body.mode === 'raw') {
      ;(request.header as unknown[]).push({ key: 'Content-Type', value: mediaType })
    }
    request.body = body
  }

  return request
}

function buildItem(op: ApiOperation): Record<string, unknown> {
  const item: Record<string, unknown> = {
    name: op.summary,
    request: buildRequest(op),
  }
  const description = [op.description, op.deprecated ? '(deprecated)' : undefined]
    .filter(Boolean)
    .join('\n\n')
  if (description) item.description = description
  return item
}

/** Build the full Postman collection v2.1 object. */
export function buildPostmanCollection(
  apiDoc: ApiDoc,
  groupBy: 'tag' | 'path',
): Record<string, unknown> {
  const groups = groupOperations(apiDoc.operations, groupBy)

  const collection: Record<string, unknown> = {
    info: {
      name: apiDoc.info.title,
      schema: POSTMAN_SCHEMA,
      version: apiDoc.info.version,
    },
    variable: [
      { key: 'baseUrl', value: apiDoc.baseUrl, type: 'string' },
      { key: 'token', value: '', type: 'string' },
    ],
    item: groups.map(group => ({
      name: group.name,
      item: group.operations.map(buildItem),
    })),
  }

  if (apiDoc.info.description) {
    ;(collection.info as Record<string, unknown>).description = apiDoc.info.description
  }

  return collection
}

/** Generate the Postman collection JSON string for the given document. */
export function generatePostman(
  apiDoc: ApiDoc,
  groupBy: 'tag' | 'path',
): { collection: Record<string, unknown>; json: string } {
  const collection = buildPostmanCollection(apiDoc, groupBy)
  return { collection, json: JSON.stringify(collection, null, 2) }
}
