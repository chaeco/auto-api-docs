/**
 * `generateApiDocs` — pure in-memory documentation generator.
 * 纯内存文档生成器。
 *
 * Accepts an app-like object carrying `app.$routes.all` (as written by
 * `@chaeco/auto-router`) or a bare RouteInfo[], and returns write-ready
 * artifacts for the requested formats.
 */

import type {
  ApiDoc,
  ApiDocsSource,
  ApiRouteInfo,
  AppLike,
  GeneratedDocs,
  GenerateApiDocsOptions,
  RouteRegistryLike,
} from './types.js'
import { buildApiDoc, normalizeRoutes } from './normalize-routes.js'
import { generateOpenApi } from './openapi.js'
import { generateHtml } from './html.js'
import { generatePostman } from './postman.js'
import { generateMarkdown } from './markdown.js'

function isAppLike(input: ApiDocsSource): input is AppLike {
  return (
    input !== null &&
    typeof input === 'object' &&
    !Array.isArray(input) &&
    ('$routes' in input || !('method' in input))
  )
}

function isRegistry(routes: unknown): routes is RouteRegistryLike {
  return (
    routes !== null &&
    typeof routes === 'object' &&
    Array.isArray((routes as RouteRegistryLike).all)
  )
}

/** Extract the RouteInfo[] from an app-like object or bare array. */
function extractRoutes(input: ApiDocsSource): ApiRouteInfo[] | undefined {
  // Bare array is always a route list — never treat it as an app-like object,
  // regardless of its element shapes.
  if (Array.isArray(input)) return input
  if (isAppLike(input)) {
    const $routes = (input as AppLike).$routes
    return isRegistry($routes) ? $routes.all : undefined
  }
  return input
}

/**
 * Generate API documentation artifacts.
 *
 * @param input   An app-like object with `$routes.all`, or a bare RouteInfo[].
 * @param options Shared generator options (title, version, baseUrl, filters, formats).
 */
export async function generateApiDocs(
  input: ApiDocsSource,
  options: GenerateApiDocsOptions = {},
): Promise<GeneratedDocs> {
  const routes = extractRoutes(input)
  if (!routes || routes.length === 0) {    throw new Error(
      'auto-api-docs: no routes found. Run autoRouter()/staticAutoRouter() first, ' +
        'or pass a RouteInfo[] to generateApiDocs().',
    )
  }

  const { operations, warnings } = await normalizeRoutes(routes, options)
  const apiDoc: ApiDoc = buildApiDoc(operations, options)

  const formats = options.formats
  // When `formats` is provided it acts as an allowlist — only the explicitly
  // truthy formats are generated. When omitted, all four are produced.
  const wantOpenapi = formats ? (formats.openapi ?? false) : true
  const wantHtml = formats ? (formats.html ?? false) : true
  const wantPostman = formats ? (formats.postman ?? false) : true
  const wantMarkdown = formats ? (formats.markdown ?? false) : true
  const groupBy = options.groupBy ?? 'tag'

  const result: GeneratedDocs = { warnings }

  if (wantOpenapi) {
    const openapi = generateOpenApi(apiDoc)
    result.openapi = { json: openapi.json, yaml: openapi.yaml }
    result.openapiSpec = openapi.spec
  }
  if (wantHtml) {
    result.html = generateHtml(apiDoc, groupBy)
  }
  if (wantPostman) {
    const postman = generatePostman(apiDoc, groupBy)
    result.postman = postman.json
    result.postmanCollection = postman.collection
  }
  if (wantMarkdown) {
    result.markdown = generateMarkdown(apiDoc, groupBy)
  }

  return result
}
