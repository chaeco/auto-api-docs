/**
 * Normalize raw routes into the shared IR consumed by every format generator.
 * 将原始路由归一化为各格式生成器共用的中间表示（IR）。
 *
 * The module is split into one builder per concern (path params, query params,
 * request body, responses, extensions) so each rule is testable in isolation
 * and `normalizeRoute` stays a readable orchestration step.
 */

import type {
  ApiDoc,
  ApiMediaType,
  ApiSecurityRequirement,
  ApiOperation,
  ApiParam,
  ApiRequestBody,
  ApiResponse,
  ApiRouteInfo,
  ApiDocsOptions,
  ParamSpec,
  RequestBodySpec,
  ResponseSpec,
  Schema,
  ZodSchemaLike,
} from './types'
import { examplesAt, needsAuth, objectAt, securityAt, serversAt, serverUrl } from './contract-values'
import { convertPath, extractPathParams } from './parse-path'
import { isZodSchema, resolveSchema } from './resolve-schema'
import { matchesFilter } from './matches-filter'
import { compareStrings, isHttpMethod, methodRank } from './http-methods'
import { createSchemaRegistry, liftLocalRefs } from './schema-refs'

/**
 * Keys of ApiRouteMeta consumed by normalization — excluded from `extra`
 * passthrough. `requiresAuth` may live on the route object (auto-router <0.4)
 * or in meta (0.4+ removed route classification), so it must never leak into
 * the OpenAPI operation object.
 */
const CONSUMED_META_KEYS = new Set([
  'summary',
  'description',
  'tags',
  'operationId',
  'deprecated',
  'requiresAuth',
  'requestBody',
  'queryParams',
  'pathParams',
  'responses',
  'headerParams',
  'cookieParams',
  'security',
  'servers',
  'callbacks',
])

/** Keys of ParamSpec consumed when building a parameter from a spec object. */
const CONSUMED_PARAM_KEYS = new Set([
  'description',
  'required',
  'schema',
  'type',
  'enum',
  'default',
  'example',
  'examples',
  'style',
  'explode',
])

/**
 * Keys that must never be copied from author metadata / param specs.
 * A JSON-parsed `{"__proto__": …}` is an own enumerable property, so plain
 * assignment would rewrite the target's prototype.
 */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function asMeta(meta: ApiRouteInfo['meta']): Record<string, unknown> {
  return meta && isPlainObject(meta) ? meta : {}
}

function readString(meta: Record<string, unknown>, key: string): string | undefined {
  const v = meta[key]
  return typeof v === 'string' && v !== '' ? v : undefined
}

function readTags(meta: Record<string, unknown>): string[] {
  const v = meta.tags
  if (!Array.isArray(v)) return []
  return v.filter((t): t is string => typeof t === 'string' && t !== '')
}

function toBoolean(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined
}

/**
 * Extension keys (`x-…`) are the only meta keys passed through to the OpenAPI
 * operation object. Arbitrary keys would emit a document that strict validators
 * reject, and names such as `parameters`/`security` conflict with derived
 * fields, so anything else is dropped with a warning.
 */
function isExtensionKey(key: string): boolean {
  return key.startsWith('x-') && !UNSAFE_KEYS.has(key)
}

/**
 * Derive an operationId: explicit meta value, else `get` + path segments
 * sanitized to PascalCase (`/api/users/:userId/posts` → `getApiUsersUserIdPosts`).
 */
function deriveOperationId(method: string, path: string, explicit?: string): string {
  if (explicit && explicit !== '') return explicit
  const segments = path
    .split('/')
    .filter(Boolean)
    .map(seg => {
      const cleaned = seg.replace(/^[:\s]+/, '').replace(/[^\w-]/g, '')
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    })
    .filter(Boolean)
  const name = segments.join('')
  return method.toLowerCase() + (name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Root')
}

/** Build a JSON Schema for a scalar param from a ParamSpec (no schema field). */
function schemaFromParamSpec(spec: ParamSpec): Record<string, unknown> {
  const schema: Record<string, unknown> = {}
  if (spec.type) schema.type = spec.type
  if (spec.enum) schema.enum = spec.enum
  if (spec.default !== undefined) schema.default = spec.default
  if (spec.example !== undefined) schema.example = spec.example
  if (Object.keys(schema).length === 0) schema.type = 'string'
  return schema
}

/** Keep unrecognized keys of a spec object for parameter passthrough. */
function paramExtra(spec: ParamSpec): Record<string, unknown> | undefined {
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(spec)) {
    if (!CONSUMED_PARAM_KEYS.has(key) && !UNSAFE_KEYS.has(key)) {
      extra[key] = value
    }
  }
  return Object.keys(extra).length > 0 ? extra : undefined
}

/**
 * True when a `queryParams` value is a single schema describing all query
 * parameters rather than a `name → ParamSpec` map.
 *
 * The discriminator must be structural: a param map is object-valued at every
 * key, while a JSON Schema has scalar markers (`type`, `$ref`) or schema
 * container markers (`properties`, `required`, `allOf`, …). A query parameter
 * literally named `type` is a real-world case, so `type` only counts as a
 * schema marker when its value is a string.
 */
function looksLikeQuerySchema(value: unknown): boolean {
  if (isZodSchema(value)) return true
  if (!isPlainObject(value)) return false
  if (typeof value.type === 'string') return true
  if (typeof value.$ref === 'string') return true
  if (isPlainObject(value.properties)) return true
  if (Array.isArray(value.required) && value.required.every(v => typeof v === 'string')) return true
  if (Array.isArray(value.allOf) || Array.isArray(value.anyOf) || Array.isArray(value.oneOf)) return true
  return false
}

export interface NormalizeContext {
  options: Required<Pick<ApiDocsOptions, 'sort'>> & Pick<ApiDocsOptions, 'zodToJsonSchema'>
  warnings: string[]
  /** Meta keys dropped because they are not valid OpenAPI operation fields. */
  unknownMetaKeys: Set<string>
  /** `components.schemas` collected from local `$ref`s while resolving. */
  schemas: Map<string, Schema>
}

type ResolveSchema = (value: Schema | ZodSchemaLike, label: string) => Promise<Schema | undefined>

function defaultResponse(): ApiResponse[] {
  return [{ status: 'default', description: 'OK' }]
}

/**
 * OpenAPI 3.0 response keys: a 3-digit status, a range wildcard (`2XX`), or
 * `default`. Anything else would fail validation, so it is reported.
 */
function isValidResponseStatus(status: string): boolean {
  return /^default$/i.test(status) || /^[1-5](\d{2}|XX)$/i.test(status)
}

/** Sort status codes numerically ascending with 'default' last. */
function compareStatus(a: string, b: string): number {
  const aNum = /^\d+$/.test(a) ? Number(a) : Number.MAX_SAFE_INTEGER
  const bNum = /^\d+$/.test(b) ? Number(b) : Number.MAX_SAFE_INTEGER
  if (aNum !== bNum) return aNum - bNum
  return compareStrings(a, b)
}

function applyParamSpec(param: ApiParam, spec?: ParamSpec): void {
  if (!spec) return
  if (spec.description) param.description = spec.description
  if (spec.style !== undefined) param.style = spec.style
  if (spec.explode !== undefined) param.explode = spec.explode
  if (spec.examples || spec.schema) Object.assign(param, examplesAt(spec, param.name))
}

async function resolveContent(
  source: Record<string, unknown>, label: string, resolve: ResolveSchema,
): Promise<Record<string, ApiMediaType>> {
  const entries: [string, ApiMediaType][] = []
  for (const [media, raw] of Object.entries(source)) {
    const item = objectAt(raw, label + ' ' + media)
    const wrapped = !isZodSchema(item) && isPlainObject(item.schema)
    const schema = await resolve((wrapped ? item.schema : item) as Schema, label + ' ' + media)
    if (schema) {
      const result: ApiMediaType = { schema }
      if (wrapped) {
        Object.assign(result, examplesAt(item, label))
        if (isPlainObject(item.encoding)) result.encoding = item.encoding
      }
      entries.push([media, result])
    }
  }
  return Object.fromEntries(entries)
}

/** Build path parameters from the path template, enriched by `meta.pathParams`. */
async function buildPathParameters(
  method: string,
  path: string,
  meta: Record<string, unknown>,
  resolve: ResolveSchema,
): Promise<ApiParam[]> {
  const specs = new Map<string, ParamSpec>()
  if (isPlainObject(meta.pathParams)) {
    for (const [name, rawSpec] of Object.entries(meta.pathParams)) {
      if (UNSAFE_KEYS.has(name)) continue
      // A bare zod schema is accepted as shorthand for `{ schema }`.
      if (isZodSchema(rawSpec)) specs.set(name, { schema: rawSpec } as ParamSpec)
      else if (isPlainObject(rawSpec)) specs.set(name, rawSpec as unknown as ParamSpec)
    }
  }

  const parameters: ApiParam[] = []
  for (const name of extractPathParams(path)) {
    const spec = specs.get(name)
    const resolved = spec?.schema
      ? await resolve(spec.schema, `${method} ${path} path param "${name}"`)
      : undefined
    const fallback: Schema = resolved ?? (spec ? schemaFromParamSpec(spec) : { type: 'string' })
    // Clone: the author's JSON Schema objects may be shared between routes, and
    // `extra` is merged in below. Never mutate caller-owned objects.
    const schema: Schema = { ...fallback }
    const extra = spec ? paramExtra(spec) : undefined
    if (extra) Object.assign(schema, extra)

    const param: ApiParam = { name, in: 'path', required: true, schema }
    applyParamSpec(param, spec)
    parameters.push(param)
  }
  return parameters
}

/** Build query parameters from either a param map or a single object schema. */
async function buildQueryParameters(
  method: string,
  path: string,
  meta: Record<string, unknown>,
  resolve: ResolveSchema,
  context: NormalizeContext,
): Promise<ApiParam[]> {
  const query = meta.queryParams
  if (!isPlainObject(query) && !isZodSchema(query)) return []

  const parameters: ApiParam[] = []

  if (looksLikeQuerySchema(query)) {
    const schema = await resolve(query as Schema | ZodSchemaLike, `${method} ${path} queryParams`)
    const props = schema?.properties
    if (!props || !isPlainObject(props)) {
      context.warnings.push(
        `Query params for ${method} ${path} look like a schema but have no "properties"; none were emitted.`,
      )
      return parameters
    }
    const required = new Set(Array.isArray(schema?.required) ? (schema!.required as string[]) : [])
    for (const [name, prop] of Object.entries(props)) {
      if (UNSAFE_KEYS.has(name)) continue
      parameters.push({
        name,
        in: 'query',
        required: required.has(name),
        schema: isPlainObject(prop) ? prop : { type: 'string' },
      })
    }
    return parameters
  }

  for (const [name, rawSpec] of Object.entries(query as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(name)) continue
    let spec: ParamSpec
    if (isZodSchema(rawSpec)) {
      // A bare zod schema is accepted as shorthand for `{ schema }`.
      spec = { schema: rawSpec } as ParamSpec
    } else if (isPlainObject(rawSpec)) {
      spec = rawSpec as unknown as ParamSpec
    } else {
      context.warnings.push(`Query param "${name}" on ${method} ${path} is not an object spec and was skipped.`)
      continue
    }
    const resolved = spec.schema
      ? await resolve(spec.schema, `${method} ${path} query param "${name}"`)
      : undefined
    const schema: Schema = { ...(resolved ?? schemaFromParamSpec(spec)) }
    const param: ApiParam = {
      name,
      in: 'query',
      required: spec.required ?? false,
      schema,
    }
    applyParamSpec(param, spec)
    const extra = paramExtra(spec)
    if (extra) Object.assign(schema, extra)
    parameters.push(param)
  }
  return parameters
}

/** Build the request body from either a `RequestBodySpec` or a bare schema. */
async function buildRequestBody(
  method: string,
  path: string,
  meta: Record<string, unknown>,
  resolve: ResolveSchema,
): Promise<ApiRequestBody | undefined> {
  const rb = meta.requestBody
  if (isPlainObject(rb) && isPlainObject(rb.content) && !isZodSchema(rb)) {
    const content = await resolveContent(rb.content, method + ' ' + path + ' requestBody', resolve)
    if (!Object.keys(content).length) throw new TypeError('auto-api-docs: empty request content on ' + path)
    return { required: rb.required !== false, description: readString(rb, 'description'), content }
  }
  if (rb === undefined) return undefined

  // RequestBodySpec form: { schema, required?, description?, contentType? } —
  // recognized by a `schema` key that is itself an object/zod schema.
  const isSpec =
    isPlainObject(rb) &&
    'schema' in rb &&
    (isPlainObject((rb as Record<string, unknown>).schema) ||
      isZodSchema((rb as Record<string, unknown>).schema))

  if (isSpec) {
    const spec = rb as unknown as RequestBodySpec
    const schema = await resolve(spec.schema, `${method} ${path} requestBody`)
    if (!schema) return undefined
    const body: ApiRequestBody = {
      required: spec.required ?? true,
      content: { [spec.contentType ?? 'application/json']: { schema, ...examplesAt(spec, path) } },
    }
    if (spec.description) body.description = spec.description
    return body
  }

  // Bare JSON Schema or zod schema form.
  const schema = await resolve(rb as Schema | ZodSchemaLike, `${method} ${path} requestBody`)
  if (!schema) return undefined
  return { required: true, content: { 'application/json': { schema } } }
}

/** Build responses from `meta.responses`, falling back to a generic `default`. */
async function buildResponses(
  method: string,
  path: string,
  meta: Record<string, unknown>,
  resolve: ResolveSchema,
  context: NormalizeContext,
): Promise<ApiResponse[]> {
  const rawResponses = meta.responses
  if (!rawResponses || !isPlainObject(rawResponses)) return defaultResponse()

  const responses: ApiResponse[] = []
  for (const [rawStatus, rawSpec] of Object.entries(rawResponses)) {
    const status = rawStatus.trim()
    if (!isValidResponseStatus(status)) {
      context.warnings.push(
        `Response status "${rawStatus}" on ${method} ${path} is not a valid OpenAPI status code; it was emitted as-is.`,
      )
    }
    const spec = (isPlainObject(rawSpec) ? rawSpec : { description: String(rawSpec) }) as unknown as ResponseSpec
    const response: ApiResponse = { status, description: spec.description ?? 'OK' }

    if (spec.content && isPlainObject(spec.content)) {
      const content = await resolveContent(spec.content, method + ' ' + path + ' response ' + status, resolve)
      if (Object.keys(content).length > 0) response.content = content
    } else if (spec.schema !== undefined) {
      const schema = await resolve(spec.schema, `${method} ${path} response ${status}`)
      if (schema) response.content = { 'application/json': { schema, ...examplesAt(spec, path) } }
    }
    if (spec.headers) response.headers = objectAt(spec.headers, path + '/headers')
    if (spec.links) response.links = objectAt(spec.links, path + '/links')
    responses.push(response)
  }

  return responses.length > 0 ? responses.sort((a, b) => compareStatus(a.status, b.status)) : defaultResponse()
}

/** Collect `x-…` extension keys; remember everything else for one warning. */
function collectExtra(
  meta: Record<string, unknown>,
  context: NormalizeContext,
): Record<string, unknown> | undefined {
  let extra: Record<string, unknown> | undefined
  for (const [key, value] of Object.entries(meta)) {
    if (CONSUMED_META_KEYS.has(key)) continue
    if (isExtensionKey(key)) {
      ;(extra ??= {})[key] = value
    } else {
      context.unknownMetaKeys.add(key)
    }
  }
  return extra
}

/**
 * Normalize a route into an ApiOperation, resolving schemas and deriving
 * parameters. Returns undefined when the route is filtered out.
 */
async function normalizeRoute(
  route: ApiRouteInfo,
  options: ApiDocsOptions,
  context: NormalizeContext,
  operationId: string,
): Promise<ApiOperation | undefined> {
  const method = route.method.trim().toUpperCase()
  const rawPath = route.path.trim()
  const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
  const meta = asMeta(route.meta)

  if (!matchesTagFilters(meta, options)) return undefined
  if (!matchesPathFilters(path, method, options)) return undefined

  const summary = readString(meta, 'summary') ?? readString(meta, 'description') ?? `${method} ${path}`
  const description = readString(meta, 'description')
  const deprecated = toBoolean(meta.deprecated) ?? false
  // Older registries set a route-level flag. It takes precedence over the
  // documentation-only metadata used with current routers.
  const flag = toBoolean(route.requiresAuth) ?? toBoolean(meta.requiresAuth)
  let security: ApiSecurityRequirement[] | undefined
  if (flag !== undefined) {
    security = flag ? [{ bearerAuth: [] }] : []
  } else if (meta.security !== undefined || options.security !== undefined) {
    security = securityAt(meta.security ?? options.security, method + ' ' + path + '/security')
  }
  const requiresAuth = security ? needsAuth(security) : false
  const openapiPath = convertPath(path)

  const schemaOptions = { zodToJsonSchema: context.options.zodToJsonSchema }
  const resolve: ResolveSchema = async (value, label) => {
    const resolved = await resolveSchema(value, schemaOptions, label)
    if (!resolved) return undefined
    const modern = options.openapiVersion === '3.1.0'
    if (modern && resolved.$id) return structuredClone(resolved)
    const schema = liftLocalRefs(resolved, context.schemas, context.warnings)
    if (modern && resolved.$schema !== undefined) schema.$schema = resolved.$schema
    return schema
  }

  const parameters = [
    ...(await buildPathParameters(method, path, meta, resolve)),
    ...(await buildQueryParameters(method, path, meta, resolve, context)),
  ]

  for (const location of ['header', 'cookie'] as const) {
    const map = meta[location + 'Params']
    if (!map) continue
    for (const [name, raw] of Object.entries(objectAt(map, path + '/' + location))) {
      const spec: ParamSpec = isZodSchema(raw) ? { schema: raw } : objectAt(raw, name)
      const schema = spec.schema ? await resolve(spec.schema, path + ' ' + name) : schemaFromParamSpec(spec)
      const param: ApiParam = { name, in: location, required: spec.required ?? false, schema: schema ?? {} }
      applyParamSpec(param, spec)
      parameters.push(param)
    }
  }

  return {
    ...(security && { security }),
    ...(meta.callbacks !== undefined && { callbacks: objectAt(meta.callbacks, path + '/callbacks') }),
    ...(meta.servers !== undefined && { servers: serversAt(meta.servers, path + '/servers') }),
    method,
    path,
    openapiPath,
    summary,
    description: description && description !== summary ? description : undefined,
    tags: readTags(meta),
    operationId,
    deprecated,
    requiresAuth,
    parameters,
    requestBody: await buildRequestBody(method, path, meta, resolve),
    responses: await buildResponses(method, path, meta, resolve, context),
    extra: collectExtra(meta, context),
  }
}

function matchesTagFilters(meta: Record<string, unknown>, options: ApiDocsOptions): boolean {
  const tags = readTags(meta)
  const include = options.includeTags
  const exclude = options.excludeTags
  if (include && include.length > 0 && !tags.some(t => include.includes(t))) return false
  if (exclude && exclude.length > 0 && tags.some(t => exclude.includes(t))) return false
  return true
}

function matchesPathFilters(path: string, method: string, options: ApiDocsOptions): boolean {
  const include = options.includePaths
  const exclude = options.excludePaths
  if (include && include.length > 0 && !include.some(p => matchesFilter(path, method, p))) return false
  if (exclude && exclude.length > 0 && exclude.some(p => matchesFilter(path, method, p))) return false
  return true
}

/**
 * Normalize raw routes into the shared IR: filter, dedupe, resolve schemas,
 * derive params, and sort deterministically.
 */
export async function normalizeRoutes(
  routes: ApiRouteInfo[],
  options: ApiDocsOptions,
): Promise<{ operations: ApiOperation[]; warnings: string[]; schemas: Record<string, Schema> }> {
  const warnings: string[] = []
  const context: NormalizeContext = {
    options: {
      sort: options.sort ?? true,
      zodToJsonSchema: options.zodToJsonSchema,
    },
    warnings,
    unknownMetaKeys: new Set<string>(),
    schemas: createSchemaRegistry(),
  }

  const declared = options.components?.schemas
  if (declared !== undefined) {
    for (const [name, schema] of Object.entries(objectAt(declared, 'components/schemas'))) {
      context.schemas.set(name, objectAt(schema, 'components/schemas/' + name))
    }
  }
  const candidates: Array<{ route: ApiRouteInfo; method: string; path: string; explicit?: string; id: string }> = []
  const seen = new Set<string>()
  const operations: ApiOperation[] = []

  for (const route of routes) {
    if (route === null || typeof route !== 'object') {
      warnings.push('Skipped a route entry that is not an object.')
      continue
    }
    if (!('path' in route) && 'pattern' in route && 'handler' in route) {
      throw new TypeError('auto-api-docs: a Worker dispatch manifest is not a documentation source. Pass { method, path, meta } descriptors or import an OpenAPI contract instead.')
    }
    if (typeof route.method !== 'string' || typeof route.path !== 'string') {
      warnings.push('Skipped a route entry without a string `method`/`path`.')
      continue
    }
    const method = route.method.trim().toUpperCase()
    const path = route.path.trim()
    if (!method || !path) {
      warnings.push('Skipped a route with an empty method or path.')
      continue
    }
    if (!isHttpMethod(method)) {
      warnings.push(
        `Non-standard HTTP method "${method}" on ${path}; it is emitted as-is but may not be valid OpenAPI.`
      )
    }

    const key = `${method} ${path}`
    if (seen.has(key)) {
      warnings.push(`Duplicate route skipped: ${key}`)
      continue
    }
    seen.add(key)

    candidates.push({ route, method, id: '', path: path.startsWith('/') ? path : '/' + path, explicit: readString(asMeta(route.meta), 'operationId') })
  }

  // SDK member names belong to the whole source, not a filtered view or the input iteration order.
  const namingOrder = [...candidates].sort((a, b) =>
    Number(Boolean(b.explicit)) - Number(Boolean(a.explicit)) ||
    compareStrings(a.path, b.path) || compareStrings(a.method, b.method))
  const owners = new Map<string, string>()
  for (const candidate of namingOrder) {
    const { method, path, explicit } = candidate
    const base = deriveOperationId(method, path, explicit)
    const label = method + ' ' + path
    if (explicit && owners.has(base)) {
      throw new TypeError('auto-api-docs: duplicate explicit operationId "' + base + '" on ' + owners.get(base) + ' and ' + label + '. Use unique names before generating the SDK.')
    }
    let id = base
    let suffix = 2
    while (owners.has(id)) id = base + '-' + suffix++
    if (id !== base) warnings.push('Derived operationId collision for ' + label + ': using "' + id + '". Set explicit names for a stable SDK.')
    owners.set(id, label)
    candidate.id = id
  }
  for (const { route, id } of candidates) {
    const operation = await normalizeRoute(route, options, context, id)
    if (!operation) continue

    operations.push(operation)
  }

  if (context.unknownMetaKeys.size > 0) {
    warnings.push(
      `Meta keys not valid on an OpenAPI operation were dropped: ${[...context.unknownMetaKeys]
        .sort(compareStrings)
        .join(', ')}. Prefix them with "x-" to emit them as extensions.`,
    )
  }

  if (context.options.sort) {
    operations.sort(
      (a, b) => compareStrings(a.path, b.path) || methodRank(a.method) - methodRank(b.method),
    )
  }

  // The renderer keeps the first operation in the final order. Report that
  // same winner even if sorting moved a framework path ahead of a braced one.
  const seenOpenapi = new Map<string, string>()
  for (const operation of operations) {
    const key = `${operation.method} ${operation.path}`
    const openapiKey = `${operation.method} ${operation.openapiPath}`
    const previous = seenOpenapi.get(openapiKey)
    if (previous) {
      warnings.push(
        `Route "${key}" collides with "${previous}" after OpenAPI path conversion ` +
          `(both become ${openapiKey}); only the first is emitted in the OpenAPI spec.`,
      )
    } else {
      seenOpenapi.set(openapiKey, key)
    }
  }

  const schemas = Object.fromEntries(context.schemas)

  return { operations, warnings, schemas }
}

/** `'https://api.test/'` → `'https://api.test'`; empty → the localhost default. */
function normalizeBaseUrl(value?: string): string {
  const trimmed = value?.trim()
  if (!trimmed) return 'http://localhost:3000'
  const stripped = trimmed.replace(/\/+$/, '')
  return stripped === '' ? 'http://localhost:3000' : stripped
}

/** Empty/whitespace title and version would emit an invalid OpenAPI `info`. */
function normalizeInfo(options: ApiDocsOptions): ApiDoc['info'] {
  return {
    title: options.title?.trim() || 'API Documentation',
    version: options.version?.trim() || '1.0.0',
    ...(options.description?.trim() && { description: options.description.trim() }),
  }
}

/** Build the full ApiDoc from operations + options (+ lifted schemas). */
export function buildApiDoc(
  operations: ApiOperation[],
  options: ApiDocsOptions,
  schemas?: Record<string, Schema>,
): ApiDoc {
  const protectedCount = operations.filter(o => o.requiresAuth).length
  const tags = [...new Set(operations.flatMap(o => o.tags))].sort(compareStrings)
  const servers = options.servers && serversAt(options.servers, 'servers')
  // A legacy baseUrl may mirror the default environment but must not
  // silently point Postman and the HTML workbench at different hosts.
  const primary = servers?.length ? serverUrl(servers[0]).replace(/\/+$/, '') || '/' : '/'
  if (options.baseUrl?.trim() && servers && (options.baseUrl.trim().replace(/\/+$/, '') || '/') !== primary) {
    throw new TypeError('auto-api-docs: either omit baseUrl or match the first server URL')
  }
  const schemes: Record<string, Schema> = {
    ...objectAt(options.components?.securitySchemes ?? {}, 'components/securitySchemes') as Record<string, Schema>,
    ...options.securitySchemes,
  }
  const bearer = operations.some(op => op.security
    ? op.security.some(entry => Object.hasOwn(entry, 'bearerAuth'))
    : op.requiresAuth)
  if (bearer && !schemes.bearerAuth) schemes.bearerAuth = { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }
  if (options.openapiVersion !== undefined && !['3.0.3', '3.1.0'].includes(options.openapiVersion)) {
    throw new TypeError('auto-api-docs: use openapiVersion 3.0.3 or 3.1.0')
  }
  if (options.webhooks && options.openapiVersion !== '3.1.0') {
    throw new TypeError('auto-api-docs: webhooks require openapiVersion 3.1.0')
  }
  return {
    ...(options.openapiVersion && { openapiVersion: options.openapiVersion }),
    ...(servers && { servers }),
    ...(options.security && { security: securityAt(options.security, 'security') }),
    ...(options.components && { components: options.components }),
    ...(Object.keys(schemes).length > 0 && { securitySchemes: schemes }),
    ...(options.webhooks && { webhooks: options.webhooks }),
    info: normalizeInfo(options),
    baseUrl: servers ? primary : normalizeBaseUrl(options.baseUrl),
    operations,
    schemas: schemas && Object.keys(schemas).length > 0 ? schemas : undefined,
    stats: {
      total: operations.length,
      public: operations.length - protectedCount,
      protected: protectedCount,
      tags,
    },
  }
}
