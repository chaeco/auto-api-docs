/**
 * OpenAPI 3.0 / 3.1 spec generator — produces the spec object plus JSON and YAML strings.
 * OpenAPI 3.0 / 3.1 规范生成器 — 输出规范对象以及 JSON/YAML 字符串。
 */

import { stringify } from 'yaml'
import type { ApiDoc, ApiOperation, ApiParam } from './types'
import { examplesAt } from './contract-values'
import { compareStrings } from './http-methods'

function buildParameter(param: ApiParam): Record<string, unknown> {
  const p: Record<string, unknown> = {
    name: param.name,
    in: param.in,
    required: param.required,
    ...param.extra,
    ...(!param.extra?.content && { schema: param.schema }),
    ...(param.style !== undefined && { style: param.style }),
    ...(param.explode !== undefined && { explode: param.explode }),
    ...examplesAt(param, param.name),
  }
  if (param.description) p.description = param.description
  return p
}

/** Build the operation object for a single normalized operation. */
function buildOperation(op: ApiOperation): Record<string, unknown> {
  const operation: Record<string, unknown> = {
    summary: op.summary,
  }
  if (op.operationId) operation.operationId = op.operationId
  if (op.description) operation.description = op.description
  if (op.tags.length > 0) operation.tags = op.tags
  if (op.deprecated) operation.deprecated = true

  // An explicit [] makes the operation public even with global security.
  operation.security = op.security ?? (op.requiresAuth ? [{ bearerAuth: [] }] : [])
  if (op.servers) operation.servers = op.servers
  if (op.callbacks) operation.callbacks = op.callbacks

  if (op.parameters.length > 0) {
    operation.parameters = op.parameters.map(buildParameter)
  }

  if (op.requestBody) {
    const body: Record<string, unknown> = {
      ...op.requestBody.extra,
      required: op.requestBody.required,
      content: op.requestBody.content,
    }
    if (op.requestBody.description) body.description = op.requestBody.description
    operation.requestBody = body
  }

  const responses: Record<string, unknown> = { ...op.responseExtensions }
  for (const response of op.responses) {
    const r: Record<string, unknown> = { description: response.description }
    Object.assign(r, response.extra)
    if (response.content) r.content = response.content
    if (response.headers) r.headers = response.headers
    if (response.links) r.links = response.links
    responses[response.status] = r
  }
  operation.responses = responses

  if (op.extra) {
    for (const [key, value] of Object.entries(op.extra)) {
      if (!(key in operation)) operation[key] = value
    }
  }

  return operation
}

/**
 * Build the full OpenAPI spec object from the normalized document.
 *
 * Paths that normalize to the same `openapiPath` are reported by the
 * normalizer; here the first operation wins so output stays deterministic.
 */
export function buildOpenApiSpec(apiDoc: ApiDoc): Record<string, unknown> {
  const paths: Record<string, unknown> = structuredClone(apiDoc.pathMetadata ?? {})
  const schemes = { ...apiDoc.securitySchemes }
  const hasBearer = apiDoc.operations.some(op => op.security
    ? op.security.some(requirement => Object.hasOwn(requirement, 'bearerAuth'))
    : op.requiresAuth)
  if (hasBearer && !schemes.bearerAuth) {
    schemes.bearerAuth = { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }
  }

  for (const op of apiDoc.operations) {
    const pathItem = (paths[op.openapiPath] ??= {}) as Record<string, unknown>
    const method = op.method.toLowerCase()
    if (method in pathItem) continue
    pathItem[method] = buildOperation(op)
  }

  const spec: Record<string, unknown> = {
    ...apiDoc.extra,
    openapi: apiDoc.openapiVersion ?? '3.0.3',
    info: { ...apiDoc.info },
    servers: apiDoc.servers ?? [{ url: apiDoc.baseUrl }],
    paths,
    components: {
      ...apiDoc.components,
      ...(Object.keys(schemes).length && { securitySchemes: schemes }),
    },
  }
  if (apiDoc.security) spec.security = apiDoc.security
  if (apiDoc.webhooks) spec.webhooks = apiDoc.webhooks

  if (apiDoc.schemas) {
    // Sort by name so JSON/YAML output does not depend on route registration
    // order once operations themselves are sorted.
    const names = Object.keys(apiDoc.schemas).sort(compareStrings)
    if (names.length > 0) {
      const schemas: Record<string, unknown> = {}
      for (const name of names) schemas[name] = apiDoc.schemas[name]
      ;(spec.components as Record<string, unknown>).schemas = schemas
    }
  }

  return spec
}

/** Serialize the spec to pretty JSON. */
export function toJson(spec: Record<string, unknown>): string {
  return JSON.stringify(spec, null, 2)
}

/** Serialize the spec to YAML (insertion-order preserving, no aliases). */
export function toYaml(spec: Record<string, unknown>): string {
  return stringify(spec, { aliasDuplicateObjects: false })
}

export interface OpenApiResult {
  spec: Record<string, unknown>
  json: string
  yaml: string
}

/** Generate the full OpenAPI artifact set for the given document. */
export function generateOpenApi(apiDoc: ApiDoc): OpenApiResult {
  const spec = buildOpenApiSpec(apiDoc)
  return { spec, json: toJson(spec), yaml: toYaml(spec) }
}
