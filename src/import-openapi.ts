/**
 * Trusted OpenAPI 3.0/3.1 input. Import is data-only: no URLs are fetched,
 * callback paths never become executable endpoints, and examples stay data.
 */
import { parse } from 'yaml'
import { contractWarnings } from './contract-warnings'
import type {
  ApiDoc, ApiExamples, ApiMediaType, ApiOperation, ApiParam, ApiRequestBody,
  ApiResponse, ApiSecurityRequirement, ApiServer, ContractResult, Schema,
} from './types'
import { examplesAt, fieldsExcept, needsAuth, objectAt, pointer, record, securityAt, serverUrl, serversAt } from './contract-values'
import { isHttpMethod } from './http-methods'
import { buildApiDoc } from './normalize-routes'

export function parseDocument(input: unknown, at: string): Schema {
  if (typeof input !== 'string') return objectAt(structuredClone(input), at)
  try {
    return objectAt(parse(input, { maxAliasCount: 50, uniqueKeys: true }), at)
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : 'malformed input'
    throw new TypeError('auto-api-docs: invalid JSON/YAML at ' + at + ': ' + reason)
  }
}

interface Context {
  root: Schema
  warnings: string[]
  version: string
}

/** Dereference containers, but retain schema pointers so recursive types stay finite. */
function resolve(value: unknown, at: string, ctx: Context): Schema {
  let item = objectAt(value, at)
  const seen = new Set<string>()
  while (item.$ref !== undefined) {
    const ref = item.$ref
    if (typeof ref !== 'string' || !ref.startsWith('#/')) {
      throw new TypeError('auto-api-docs: expected a bundled local reference at ' + at)
    }
    if (seen.has(ref)) throw new TypeError('auto-api-docs: cyclic container reference at ' + at)
    seen.add(ref)
    const target = pointer(ctx.root, ref)
    if (!record(target)) throw new TypeError('auto-api-docs: unresolved reference ' + ref + ' at ' + at)
    const overrides = ctx.version.startsWith('3.1.') ? fieldsExcept(item, ['$ref']) : {}
    item = { ...target, ...overrides }
  }
  return item
}

function readExamples(item: Schema, at: string, ctx: Context): ApiExamples {
  const data = examplesAt(item, at)
  if (data.examples) {
    data.examples = Object.fromEntries(Object.entries(data.examples).map(([name, value]) => [
      name, resolve(value, at + '/examples/' + name, ctx),
    ]))
  }
  return data
}

function schemaAt(value: unknown, at: string, ctx: Context): Schema {
  if (typeof value === 'boolean' && ctx.version.startsWith('3.1.')) {
    return value ? {} : { not: {} }
  }
  return objectAt(value, at)
}

function contentAt(value: unknown, at: string, ctx: Context): Record<string, ApiMediaType> {
  const entries = Object.entries(objectAt(value, at))
  if (!entries.length) ctx.warnings.push(at + ': no media types declared.')
  return Object.fromEntries(entries.map(([media, raw]) => {
    const item = objectAt(raw, at + '/' + media)
    return [media, {
      ...item,
      schema: item.schema === undefined ? {} : schemaAt(item.schema, at + '/' + media + '/schema', ctx),
      ...readExamples(item, at + '/' + media, ctx),
    }]
  }))
}

function parametersAt(value: unknown, at: string, ctx: Context): ApiParam[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new TypeError('auto-api-docs: expected a parameter array at ' + at)
  const seen = new Set<string>()
  return value.map((raw, i) => {
    const path = at + '/' + i
    const item = resolve(raw, path, ctx)
    const name = item.name
    const location = item.in
    if (typeof name !== 'string' || !name || (location !== 'path' && location !== 'query' &&
      location !== 'header' && location !== 'cookie')) throw new TypeError('auto-api-docs: invalid parameter at ' + path)
    if (seen.has(location + ':' + name)) throw new TypeError('auto-api-docs: duplicate parameter at ' + path)
    seen.add(location + ':' + name)
    if (location === 'path' && item.required !== true) ctx.warnings.push(path + ': path parameters must be required.')
    if (item.content !== undefined && item.schema !== undefined) throw new TypeError('auto-api-docs: parameter has both content and schema at ' + path)
    let schema = item.schema
    if (item.content !== undefined) {
      const types = Object.values(contentAt(item.content, path + '/content', ctx))
      if (types.length !== 1) throw new TypeError('auto-api-docs: exactly one parameter content type required at ' + path)
      schema = types[0].schema
      ctx.warnings.push(path + ': parameter content retained; interactive clients use the schema, not a custom serializer.')
    }
    if (schema === undefined) throw new TypeError('auto-api-docs: missing parameter schema at ' + path)
    const extra = fieldsExcept(item, ['name','in','required','schema','style','explode','description','example','examples'])
    return {
      name, in: location, required: location === 'path' || item.required === true,
      schema: schemaAt(schema, path + '/schema', ctx),
      ...(typeof item.description === 'string' && { description: item.description }),
      ...(typeof item.style === 'string' && { style: item.style }),
      ...(typeof item.explode === 'boolean' && { explode: item.explode }),
      ...readExamples(item, path, ctx),
      ...(Object.keys(extra).length && { extra }),
    }
  })
}

function readBody(value: unknown, at: string, ctx: Context): ApiRequestBody {
  const item = resolve(value, at, ctx)
  return {
    required: item.required === true,
    ...(typeof item.description === 'string' && { description: item.description }),
    content: contentAt(item.content, at + '/content', ctx),
    extra: fieldsExcept(item, ['required', 'description', 'content']),
  }
}

function responsesAt(value: unknown, at: string, ctx: Context): ApiResponse[] {
  const entries = Object.entries(objectAt(value, at)).filter(([name]) => !name.startsWith('x-'))
  if (!entries.length) throw new TypeError('auto-api-docs: missing responses at ' + at)
  return entries.map(([status, raw]) => {
    const path = at + '/' + status
    const response = resolve(raw, path, ctx)
    if (!/^(default|[1-5](?:[0-9]{2}|XX))$/.test(status)) ctx.warnings.push(path + ': unsupported response status.')
    if (typeof response.description !== 'string') throw new TypeError('auto-api-docs: expected response description at ' + path)
    return {
      status, description: response.description,
      ...(response.content !== undefined && { content: contentAt(response.content, path + '/content', ctx) }),
      ...(response.headers !== undefined && { headers: objectAt(response.headers, path + '/headers') }),
      ...(response.links !== undefined && { links: objectAt(response.links, path + '/links') }),
      extra: fieldsExcept(response, ['description', 'content', 'headers', 'links']),
    }
  })
}

function operationsAt(
  path: string, value: unknown, ctx: Context,
  security: ApiSecurityRequirement[], pathMetadata: Record<string, Schema>,
): ApiOperation[] {
  const prefix = '#/paths/' + path.replace(/~/g, '~0').replace(/\//g, '~1')
  const pathItem = resolve(value, prefix, ctx)
  const inherited = parametersAt(pathItem.parameters, prefix + '/parameters', ctx)
  const servers = pathItem.servers !== undefined ? serversAt(pathItem.servers, prefix + '/servers') : undefined
  const ops: ApiOperation[] = []
  const other: [string, unknown][] = []
  for (const [verb, raw] of Object.entries(pathItem)) {
    if (verb === 'parameters') continue
    const at = prefix + '/' + verb
    if (!isHttpMethod(verb)) {
      if (!['description','summary','servers'].includes(verb) && !verb.startsWith('x-')) {
        ctx.warnings.push(at + ': unrecognized path field preserved but not rendered.')
      }
      other.push([verb, raw])
      continue
    }
    const item = objectAt(raw, at)
    const method = verb.toUpperCase()
    const params = new Map(inherited.map(p => [p.in + ':' + p.name, p]))
    for (const p of parametersAt(item.parameters, at + '/parameters', ctx)) params.set(p.in + ':' + p.name, p)
    const auth = item.security === undefined ? security : securityAt(item.security, at + '/security')
    const endpoints = item.servers !== undefined ? serversAt(item.servers, at + '/servers') : servers
    const id = typeof item.operationId === 'string' && item.operationId ? item.operationId :
      verb.toLowerCase() + '_' + (path.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root')
    const tags = item.tags === undefined ? [] : item.tags
    if (!Array.isArray(tags) || tags.some(tag => typeof tag !== 'string')) {
      throw new TypeError('auto-api-docs: invalid tags at ' + at)
    }
    const extra = fieldsExcept(item, ['summary','description','tags','operationId','deprecated','parameters',
      'requestBody','responses','security','servers','callbacks'])
    for (const key of Object.keys(extra)) {
      if (key !== 'externalDocs' && !key.startsWith('x-')) ctx.warnings.push(at + '/' + key + ': unknown operation field preserved.')
    }
    const extensions = Object.fromEntries(Object.entries(objectAt(item.responses, at + '/responses')).filter(([key]) => key.startsWith('x-')))
    ops.push({
      method, path, openapiPath: path, operationId: id, tags, deprecated: item.deprecated === true,
      summary: typeof item.summary === 'string' ? item.summary : method + ' ' + path,
      ...(typeof item.description === 'string' && { description: item.description }),
      parameters: [...params.values()], security: auth, requiresAuth: needsAuth(auth),
      ...(endpoints && { servers: endpoints }),
      ...(item.callbacks !== undefined && { callbacks: objectAt(item.callbacks, at + '/callbacks') }),
      ...(item.requestBody !== undefined && { requestBody: readBody(item.requestBody, at + '/requestBody', ctx) }),
      responses: responsesAt(item.responses, at + '/responses', ctx),
      ...(Object.keys(extensions).length && { responseExtensions: extensions }),
      ...(Object.keys(extra).length && { extra }),
    })
  }
  if (!ops.length && pathItem.parameters) other.push(['parameters', pathItem.parameters])
  if (other.length || !ops.length) pathMetadata[path] = Object.fromEntries(other)
  return ops
}

/** Import a parsed object, raw YAML or JSON. This function never reads files or contacts servers. */
export function importOpenApi(input: unknown): ContractResult {
  const root = parseDocument(input, 'OpenAPI document')
  const version = root.openapi
  if (typeof version !== 'string' || !/^3\.(?:0|1)\.\d+$/.test(version)) {
    throw new TypeError('auto-api-docs: expected openapi 3.0.x or 3.1.x at #/openapi')
  }
  const ctx: Context = { root, warnings: [], version }
  const info = objectAt(root.info, '#/info')
  if (typeof info.title !== 'string' || !info.title.trim() || typeof info.version !== 'string' || !info.version.trim()) {
    throw new TypeError('auto-api-docs: expected title and version strings at #/info')
  }
  if (root.webhooks !== undefined && version.startsWith('3.0.')) {
    throw new TypeError('auto-api-docs: webhooks require OpenAPI 3.1')
  }
  const components = root.components !== undefined ? objectAt(root.components, '#/components') : {}
  const schemas = Object.fromEntries(Object.entries(objectAt(components.schemas ?? {}, '#/components/schemas'))
    .map(([key, value]) => [key, schemaAt(value, '#/components/schemas/' + key, ctx)]))
  const schemes = objectAt(components.securitySchemes ?? {}, '#/components/securitySchemes')
  const securitySchemes = Object.fromEntries(Object.entries(schemes).map(([key, scheme]) =>
    [key, resolve(scheme, '#/components/securitySchemes/' + key, ctx)]))
  const security = root.security === undefined ? [] : securityAt(root.security, '#/security')
  const servers: ApiServer[] = root.servers === undefined ? [] : serversAt(root.servers, '#/servers')
  const paths = root.paths === undefined && version.startsWith('3.1.') &&
    (root.webhooks !== undefined || root.components !== undefined) ? {} : objectAt(root.paths, '#/paths')
  const operations: ApiOperation[] = []
  const pathMetadata: Record<string, Schema> = {}
  const ids = new Set<string>()
  for (const [path, value] of Object.entries(paths)) {
    if (path.startsWith('x-')) {
      pathMetadata[path] = value as Schema
      continue
    }
    if (!path.startsWith('/')) throw new TypeError('auto-api-docs: path must start with / at #/paths/' + path)
    for (const op of operationsAt(path, value, ctx, security, pathMetadata)) {
      if (ids.has(op.operationId)) ctx.warnings.push('Duplicate operationId "' + op.operationId + '" at ' + path)
      ids.add(op.operationId)
      operations.push(op)
    }
  }
  const apiDoc: ApiDoc = {
    ...buildApiDoc(operations, {}, schemas),
    info: info as ApiDoc['info'], openapiVersion: version, components, securitySchemes, pathMetadata,
    servers, baseUrl: servers.length ? serverUrl(servers[0]).replace(/\/$/, '') || '/' : '/',
    ...(root.security !== undefined && { security }),
    ...(root.webhooks !== undefined && { webhooks: objectAt(root.webhooks, '#/webhooks') }),
    extra: fieldsExcept(root, ['openapi','info','servers','components','security','paths','webhooks']),
  }
  for (const key of Object.keys(apiDoc.extra ?? {})) {
    if (!['jsonSchemaDialect', 'externalDocs', 'tags'].includes(key) && !key.startsWith('x-')) {
      ctx.warnings.push('#/' + key + ': unknown document field preserved.')
    }
  }
  contractWarnings(apiDoc, ctx.warnings)
  return { apiDoc, warnings: ctx.warnings }
}
