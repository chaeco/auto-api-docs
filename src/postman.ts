/**
 * Postman Collection v2.1 generator.
 * Postman Collection v2.1 生成器。
 */

import type { ApiDoc, ApiExamples, ApiOperation, Schema } from './types'
import { pointer, serverUrl } from './contract-values'
import { groupOperations } from './group-routes'
import { toColonPath } from './parse-path'

const POSTMAN_SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function explicit(item: ApiExamples & { schema: Schema }): unknown {
  if (item.example !== undefined) return item.example
  const named = Object.values(item.examples ?? {}).find(example => example.value !== undefined)
  return named ? named.value : item.schema.example
}

function sampleText(value: unknown): string {
  if (value === undefined) return ''
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function buildUrl(op: ApiOperation, base: string): Record<string, unknown> {
  // Framework modifiers are not part of a Postman variable's name. Use the
  // normalized template for both URL representations, including wildcards.
  const path = toColonPath(op.openapiPath)
  const segments = path.split('/').filter(Boolean)
  const pathParams = op.parameters.filter(p => p.in === 'path')
  const queryParams = op.parameters.filter(p => p.in === 'query')

  const url: Record<string, unknown> = {
    raw: base + path,
    host: [base],
    path: segments,
  }

  if (pathParams.length > 0) {
    url.variable = pathParams.map(p => ({
      key: p.name,
      value: sampleText(explicit(p)),
      description: p.description,
    }))
  }

  if (queryParams.length > 0) {
    url.query = queryParams.map(p => ({
      key: p.name,
      value: sampleText(explicit(p)),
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
function exampleFromSchema(schema: unknown, depth = 0, doc?: ApiDoc): unknown {
  if (!isPlainObject(schema) || depth > 8) return null
  if (schema.example !== undefined) return schema.example
  if (typeof schema.$ref === 'string' && doc) {
    const target = pointer({ components: { schemas: doc.schemas } }, schema.$ref)
    if (target) return exampleFromSchema(target, depth + 1, doc)
  }
  if (Array.isArray(schema.examples) && schema.examples.length) return schema.examples[0]
  if (schema.const !== undefined) return schema.const
  if (schema.default !== undefined) return schema.default
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0]
  // A union has no `type`; use the first branch so the body is not just `null`.
  const branch = Array.isArray(schema.oneOf)
    ? schema.oneOf[0]
    : Array.isArray(schema.anyOf)
      ? schema.anyOf[0]
      : undefined
  if (isPlainObject(branch)) return exampleFromSchema(branch, depth + 1, doc)

  const type = schema.type ?? (isPlainObject(schema.properties) ? 'object' : undefined)
  if (type === 'object') {
    const example: Record<string, unknown> = {}
    const props = isPlainObject(schema.properties) ? schema.properties : {}
    for (const [name, prop] of Object.entries(props)) {
      example[name] = exampleFromSchema(prop, depth + 1, doc)
    }
    return example
  }
  if (type === 'array') {
    return isPlainObject(schema.items) ? [exampleFromSchema(schema.items, depth + 1, doc)] : []
  }
  if (type === 'integer' || type === 'number') return 0
  if (type === 'boolean') return false
  if (type === 'string') return ''
  return null
}

/** Flatten an object schema's properties into Postman form fields. */
function formFields(schema: unknown, allowFiles: boolean, sample?: unknown): Array<Record<string, unknown>> {
  if (!isPlainObject(schema)) return []
  const props = isPlainObject(schema.properties) ? schema.properties : {}
  const fields: Array<Record<string, unknown>> = []
  for (const [key, prop] of Object.entries(props)) {
    // `format: binary` in multipart means a file picker, not a text input.
    if (allowFiles && isPlainObject(prop) && prop.format === 'binary') {
      fields.push({ key, type: 'file', src: [] })
      continue
    }
    const value = isPlainObject(sample) && Object.hasOwn(sample, key) ? sample[key] : exampleFromSchema(prop)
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
function buildBody(mediaType: string, schema: unknown, doc: ApiDoc, sample?: unknown): Record<string, unknown> {
  // Parameters describe the encoding or boundary, not the body mode.
  const type = mediaType.split(';', 1)[0].trim().toLowerCase()
  if (type.includes('json')) {
    return {
      mode: 'raw',
      raw: JSON.stringify(sample !== undefined ? sample : exampleFromSchema(schema, 0, doc), null, 2),
      options: { raw: { language: 'json' } },
    }
  }
  if (type === 'application/x-www-form-urlencoded') {
    return { mode: 'urlencoded', urlencoded: formFields(schema, false, sample) }
  }
  if (type === 'multipart/form-data') {
    return { mode: 'formdata', formdata: formFields(schema, true, sample) }
  }
  const example = sample !== undefined ? sample : exampleFromSchema(schema, 0, doc)
  return {
    mode: 'raw',
    raw: typeof example === 'string' ? example : '',
    options: { raw: { language: 'text' } },
  }
}

function buildRequest(op: ApiOperation, doc: ApiDoc, base: string, mediaType?: string, sample?: unknown): Record<string, unknown> {
  const request: Record<string, unknown> = {
    method: op.method,
    header: op.parameters.filter(p => p.in === 'header').map(p => ({
      key: p.name,
      value: /^(authorization|cookie)$/i.test(p.name) ? '' : sampleText(explicit(p)),
      disabled: !p.required,
    })),
    url: buildUrl(op, base),
  }

  const names = op.security?.length === 1 ? Object.keys(op.security[0]) : []
  const scheme = names.length === 1 ? doc.securitySchemes?.[names[0]] : undefined
  if (op.requiresAuth && ((!op.security || (names.length === 1 && names[0] === 'bearerAuth' && !scheme)) ||
      (scheme?.type === 'http' && scheme.scheme === 'bearer'))) {
    request.auth = {
      type: 'bearer',
      bearer: [{ key: 'token', value: '{{token}}', type: 'string' }],
    }
  }

  if (op.requiresAuth && scheme?.type === 'apiKey' && scheme.in === 'header') {
    request.auth = { type: 'apikey', apikey: [
      { key: 'key', value: scheme.name, type: 'string' },
      { key: 'value', value: '{{apiKey_' + names[0] + '}}', type: 'string' },
      { key: 'in', value: 'header', type: 'string' },
    ] }
  }
  if (op.requestBody && mediaType) {
    const schema = op.requestBody.content[mediaType]?.schema
    const resolved = typeof schema?.$ref === 'string'
      ? pointer({ components: { schemas: doc.schemas } }, schema.$ref) ?? schema : schema
    const body = buildBody(mediaType, resolved, doc, sample)
    // Multipart boundaries are generated by Postman; a manual header breaks them.
    if (body.mode === 'raw') {
      ;(request.header as unknown[]).push({ key: 'Content-Type', value: mediaType })
    }
    request.body = body
  }

  return request
}

function savedResponses(op: ApiOperation, doc: ApiDoc): Record<string, unknown>[] {
  const saved: Record<string, unknown>[] = []
  for (const response of op.responses) {
    // Postman response codes are integers. Keep ranges and default in the
    // item description instead of inventing a concrete status.
    if (!/^[1-5]\d\d$/.test(response.status)) continue
    const media = Object.entries(response.content ?? {})
    const base = { status: response.description, code: Number(response.status) }
    const name = response.status + ' ' + response.description
    if (!media.length) saved.push({ ...base, name, body: '' })
    for (const [type, entry] of media) {
      const named = Object.entries(entry.examples ?? {}).filter(([, item]) => item.value !== undefined)
      const cases = named.length ? named.map(([key, item]) => ({ key, value: item.value })) :
        [{ key: '', value: explicit(entry) }]
      for (const item of cases) {
        const value = item.value !== undefined ? item.value : exampleFromSchema(entry.schema, 0, doc)
        const body = /[+/]json(?:;|$)/i.test(type) ? JSON.stringify(value, null, 2) : typeof value === 'string' ? value : ''
        saved.push({ ...base, name: [name, type, item.key].filter(Boolean).join(' · '), body,
          header: [{ key: 'Content-Type', value: type }] })
      }
    }
  }
  return saved
}

function buildItems(op: ApiOperation, doc: ApiDoc, base: string): Record<string, unknown>[] {
  const media = Object.entries(op.requestBody?.content ?? {})
  const variants: Array<{ media?: string; sample?: unknown; name?: string }> = []
  for (const [type, entry] of media) {
    const named = Object.entries(entry.examples ?? {}).filter(([, item]) => item.value !== undefined)
    if (named.length) {
      for (const [name, item] of named) variants.push({ media: type, sample: item.value, name })
    } else variants.push({ media: type, sample: explicit(entry) })
  }
  if (!variants.length) variants.push({})
  const saved = savedResponses(op, doc)
  const other = op.responses.filter(r => !/^[1-5]\d\d$/.test(r.status))
  const description = [op.description, op.deprecated ? '(deprecated)' : undefined,
    ...other.map(r => r.status + ': ' + r.description),
    ...(op.parameters.filter(p => p.in === 'cookie').map(p => 'Cookie parameter: ' + p.name + ' (configure manually)')),
    ...(op.security?.length ? ['Security: ' + JSON.stringify(op.security)] : [])]
    .filter(Boolean).join('\n\n')
  return variants.map(({ media, sample, name }) => ({
    name: variants.length > 1 ? [op.summary, media, name].filter(Boolean).join(' · ') : op.summary,
    request: buildRequest(op, doc, base, media, sample),
    ...(saved.length && { response: saved }),
    ...(description && { description }),
  }))
}

/** Build the full Postman collection v2.1 object. */
export function buildPostmanCollection(
  apiDoc: ApiDoc,
  groupBy: 'tag' | 'path',
): Record<string, unknown> {
  const groups = groupOperations(apiDoc.operations, groupBy)

  const endpoints = new Map<ApiOperation, string>()
  const variables: Array<{ key: string; value: string; type: string }> = []
  for (const op of apiDoc.operations) {
    if (!op.servers?.length) continue
    const url = serverUrl(op.servers[0]).replace(/\/$/, '')
    const key = 'server_' + (variables.length + 1)
    variables.push({ key, value: url, type: 'string' })
    endpoints.set(op, '{{' + key + '}}')
  }

  const collection: Record<string, unknown> = {
    info: {
      name: apiDoc.info.title,
      schema: POSTMAN_SCHEMA,
      version: apiDoc.info.version,
    },
    variable: [
      { key: 'baseUrl', value: apiDoc.baseUrl, type: 'string' },
      { key: 'token', value: '', type: 'string' },
      ...variables,
      ...Object.entries(apiDoc.securitySchemes ?? {})
        .filter(([, scheme]) => scheme.type === 'apiKey' && scheme.in === 'header')
        .map(([key]) => ({ key: 'apiKey_' + key, value: '', type: 'string' })),
    ],
    item: groups.map(group => ({
      name: group.name,
      item: group.operations.flatMap(op => buildItems(op, apiDoc, endpoints.get(op) ?? '{{baseUrl}}')),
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
