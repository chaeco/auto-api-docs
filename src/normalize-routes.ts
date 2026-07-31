/**
 * Normalize raw routes into the shared IR consumed by every format generator.
 * 将原始路由归一化为各格式生成器共用的中间表示（IR）。
 */

import type {
  ApiDoc,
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
} from './types.js'
import { convertPath, extractPathParams } from './parse-path.js'
import { resolveSchema } from './resolve-schema.js'
import { matchesFilter } from './matches-filter.js'

/** Canonical HTTP method ordering used for deterministic output. */
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'] as const

/** Keys of ApiRouteMeta consumed by normalization — excluded from `extra` passthrough. */
const CONSUMED_META_KEYS = new Set([
  'summary',
  'description',
  'tags',
  'operationId',
  'deprecated',
  'requestBody',
  'queryParams',
  'pathParams',
  'responses',
])

/** Keys of ParamSpec consumed when building a parameter from a spec object. */
const CONSUMED_PARAM_KEYS = new Set(['description', 'required'])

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
  if (Array.isArray(v)) {
    return v.filter((t): t is string => typeof t === 'string')
  }
  return []
}

function toBoolean(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined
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
      const cleaned = seg.replace(/^:/, '')
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    })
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

/** Keep unrecognized keys of a spec object for OpenAPI passthrough. */
function paramExtra(spec: ParamSpec): Record<string, unknown> | undefined {
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(spec)) {
    if (!CONSUMED_PARAM_KEYS.has(key) && !['schema', 'type', 'enum', 'default', 'example'].includes(key)) {
      extra[key] = value
    }
  }
  return Object.keys(extra).length > 0 ? extra : undefined
}

export interface NormalizeContext {
  options: Required<Pick<ApiDocsOptions, 'sort'>> & Pick<ApiDocsOptions, 'zodToJsonSchema'>
  warnings: string[]
}

function defaultResponse(): ApiResponse[] {
  return [{ status: 'default', description: 'OK' }]
}

/** Sort status codes numerically ascending with 'default' last. */
function compareStatus(a: string, b: string): number {
  const aNum = /^\d+$/.test(a) ? Number(a) : Number.MAX_SAFE_INTEGER
  const bNum = /^\d+$/.test(b) ? Number(b) : Number.MAX_SAFE_INTEGER
  if (aNum !== bNum) return aNum - bNum
  return a.localeCompare(b)
}

/**
 * Normalize a route into an ApiOperation, resolving schemas and deriving
 * parameters. Returns undefined when the route is filtered out.
 */
async function normalizeRoute(
  route: ApiRouteInfo,
  options: ApiDocsOptions,
  context: NormalizeContext,
  usedOperationIds: Set<string>,
): Promise<ApiOperation | undefined> {
  const method = route.method.toUpperCase()
  const path = route.path.startsWith('/') ? route.path : `/${route.path}`
  const meta = asMeta(route.meta)

  // --- filtering ---------------------------------------------------------
  const includeTags = options.includeTags
  const excludeTags = options.excludeTags
  const includePaths = options.includePaths
  const excludePaths = options.excludePaths

  const tags = readTags(meta)
  if (includeTags && includeTags.length > 0 && !tags.some(t => includeTags.includes(t))) {
    return undefined
  }
  if (excludeTags && excludeTags.length > 0 && tags.some(t => excludeTags.includes(t))) {
    return undefined
  }
  if (includePaths && includePaths.length > 0 && !includePaths.some(p => matchesFilter(path, method, p))) {
    return undefined
  }
  if (excludePaths && excludePaths.length > 0 && excludePaths.some(p => matchesFilter(path, method, p))) {
    return undefined
  }

  // --- operation basics ----------------------------------------------------
  const summary = readString(meta, 'summary') ?? readString(meta, 'description') ?? `${method} ${path}`
  const description = readString(meta, 'description')
  const deprecated = toBoolean(meta.deprecated) ?? false
  const requiresAuth = toBoolean(route.requiresAuth) ?? false
  const openapiPath = convertPath(path)

  let operationId = deriveOperationId(method, path, readString(meta, 'operationId'))
  if (usedOperationIds.has(operationId)) {
    let suffix = 2
    while (usedOperationIds.has(`${operationId}-${suffix}`)) suffix++
    operationId = `${operationId}-${suffix}`
  }
  usedOperationIds.add(operationId)

  // --- path parameters -----------------------------------------------------
  const pathParams = new Map<string, ParamSpec>()
  if (isPlainObject(meta.pathParams)) {
    for (const [name, spec] of Object.entries(meta.pathParams)) {
      if (isPlainObject(spec)) pathParams.set(name, spec as unknown as ParamSpec)
    }
  }

  const parameters: ApiParam[] = []
  for (const name of extractPathParams(path)) {
    const spec = pathParams.get(name)
    const resolved = spec?.schema
      ? await resolveSchema(spec.schema, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} path param "${name}"`)
      : undefined
    const paramSchema: Record<string, unknown> =
      resolved ?? (spec ? schemaFromParamSpec(spec) : { type: 'string' })
    const param: ApiParam = {
      name,
      in: 'path',
      required: true,
      schema: paramSchema,
    }
    if (spec?.description) param.description = spec.description
    const extra = spec ? paramExtra(spec) : undefined
    if (extra) Object.assign(paramSchema, extra)
    parameters.push(param)
  }

  // --- query parameters ------------------------------------------------------
  const query = meta.queryParams
  if (isPlainObject(query)) {
    const isSchemaMap = Object.values(query).every(v => isPlainObject(v) && isPlainObject((v as Record<string, unknown>).schema))
    const isMap = !isSchemaMap && Object.values(query).some(v => isPlainObject(v))
    if (isMap) {
      for (const [name, rawSpec] of Object.entries(query)) {
        const spec = rawSpec as unknown as ParamSpec
        const resolved = spec.schema
          ? await resolveSchema(spec.schema, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} query param "${name}"`)
          : undefined
        const schema = resolved ?? schemaFromParamSpec(spec)
        const param: ApiParam = {
          name,
          in: 'query',
          required: spec.required ?? false,
          schema,
        }
        if (spec.description) param.description = spec.description
        const extra = paramExtra(spec)
        if (extra) Object.assign(schema, extra)
        parameters.push(param)
      }
    } else {
      // queryParams is a single JSON Schema or zod object schema describing all query params
      const schema = await resolveSchema(query, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} queryParams`)
      const props = schema?.properties
      if (props && isPlainObject(props)) {
        const required = new Set(Array.isArray(schema?.required) ? (schema.required as string[]) : [])
        for (const [name, prop] of Object.entries(props)) {
          parameters.push({
            name,
            in: 'query',
            required: required.has(name),
            schema: isPlainObject(prop) ? prop : { type: 'string' },
          })
        }
      }
    }
  }

  // --- request body ----------------------------------------------------------
  let requestBody: ApiRequestBody | undefined
  const rb = meta.requestBody
  if (rb !== undefined) {
    // RequestBodySpec form: { schema, required?, description?, contentType? } —
    // recognized by the presence of a `schema` key that is itself a plain object.
    const isSpec =
      isPlainObject(rb) &&
      'schema' in rb &&
      isPlainObject((rb as Record<string, unknown>).schema)

    if (isSpec) {
      const spec = rb as unknown as RequestBodySpec
      const schema = await resolveSchema(
        spec.schema,
        { zodToJsonSchema: context.options.zodToJsonSchema },
        `${method} ${path} requestBody`,
      )
      if (schema) {
        requestBody = {
          required: spec.required ?? true,
          content: { [spec.contentType ?? 'application/json']: { schema } },
        }
        if (spec.description) requestBody.description = spec.description
      }
    } else {
      // Bare JSON Schema or zod schema form.
      const schema = await resolveSchema(
        rb as Schema | ZodSchemaLike,
        { zodToJsonSchema: context.options.zodToJsonSchema },
        `${method} ${path} requestBody`,
      )
      if (schema) {
        requestBody = {
          required: true,
          content: { 'application/json': { schema } },
        }
      }
    }
  }

  // --- responses ---------------------------------------------------------------
  let responses: ApiResponse[] = defaultResponse()
  const rawResponses = meta.responses
  if (rawResponses && isPlainObject(rawResponses)) {
    responses = []
    for (const [status, rawSpec] of Object.entries(rawResponses)) {
      const spec = (isPlainObject(rawSpec) ? rawSpec : { description: String(rawSpec) }) as unknown as ResponseSpec
      const response: ApiResponse = {
        status,
        description: spec.description ?? 'OK',
      }
      if (spec.content && isPlainObject(spec.content)) {
        const content: Record<string, { schema: Record<string, unknown> }> = {}
        for (const [media, schemaValue] of Object.entries(spec.content)) {
          const schema = await resolveSchema(schemaValue, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} response ${status}`)
          if (schema) content[media] = { schema }
        }
        if (Object.keys(content).length > 0) response.content = content
      } else if (spec.schema !== undefined) {
        const schema = await resolveSchema(spec.schema, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} response ${status}`)
        if (schema) response.content = { 'application/json': { schema } }
      }
      responses.push(response)
    }
    if (responses.length === 0) responses = defaultResponse()
  }

  // --- extra passthrough ---------------------------------------------------------
  let extra: Record<string, unknown> | undefined
  for (const [key, value] of Object.entries(meta)) {
    if (!CONSUMED_META_KEYS.has(key)) {
      ;(extra ??= {})[key] = value
    }
  }

  return {
    method,
    path,
    openapiPath,
    summary,
    description: description && description !== summary ? description : undefined,
    tags,
    operationId,
    deprecated,
    requiresAuth,
    parameters,
    requestBody,
    responses,
    extra,
  }
}

/** True when the object looks like a zod schema (has _def / safeParse / parse). */
/**
 * Normalize raw routes into the shared IR: filter, dedupe, resolve schemas,
 * derive params, and sort deterministically.
 */
export async function normalizeRoutes(
  routes: ApiRouteInfo[],
  options: ApiDocsOptions,
): Promise<{ operations: ApiOperation[]; warnings: string[] }> {
  const warnings: string[] = []
  const context: NormalizeContext = {
    options: {
      sort: options.sort ?? true,
      zodToJsonSchema: options.zodToJsonSchema,
    },
    warnings,
  }

  const usedOperationIds = new Set<string>()
  const seen = new Set<string>()
  const operations: ApiOperation[] = []

  for (const route of routes) {
    if (route === null || typeof route !== 'object') continue
    const method = String(route.method ?? '').toUpperCase()
    const path = String(route.path ?? '')
    if (!method || !path) continue

    const key = `${method} ${path}`
    if (seen.has(key)) {
      warnings.push(`Duplicate route skipped: ${key}`)
      continue
    }
    seen.add(key)

    const operation = await normalizeRoute(route, options, context, usedOperationIds)
    if (operation) operations.push(operation)
  }

  if (context.options.sort) {
    operations.sort((a, b) => {
      const pathCmp = a.path.localeCompare(b.path)
      if (pathCmp !== 0) return pathCmp
      return HTTP_METHODS.indexOf(a.method as (typeof HTTP_METHODS)[number]) -
        HTTP_METHODS.indexOf(b.method as (typeof HTTP_METHODS)[number])
    })
  }

  return { operations, warnings }
}

/** Build the full ApiDoc from operations + options. */
export function buildApiDoc(
  operations: ApiOperation[],
  options: ApiDocsOptions,
): ApiDoc {
  const protectedCount = operations.filter(o => o.requiresAuth).length
  const tags = [...new Set(operations.flatMap(o => o.tags))].sort((a, b) => a.localeCompare(b))
  return {
    info: {
      title: options.title ?? 'API Documentation',
      version: options.version ?? '1.0.0',
      description: options.description,
    },
    baseUrl: options.baseUrl ?? 'http://localhost:3000',
    operations,
    stats: {
      total: operations.length,
      public: operations.length - protectedCount,
      protected: protectedCount,
      tags,
    },
  }
}
