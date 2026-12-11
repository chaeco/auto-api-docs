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
} from './types'
import { buildApiDoc, normalizeRoutes } from './normalize-routes'
import { generateOpenApi } from './openapi'
import { generateHtml } from './html'
import { generatePostman } from './postman'
import { generateMarkdown } from './markdown'

const NO_ROUTES_MESSAGE =
  'auto-api-docs: no routes found. Run autoRouter()/staticAutoRouter() first, ' +
  'or pass a RouteInfo[] to generateApiDocs().'

function isRegistry(routes: unknown): routes is RouteRegistryLike {
  return (
    routes !== null &&
    typeof routes === 'object' &&
    Array.isArray((routes as RouteRegistryLike).all)
  )
}

/**
 * Extract the RouteInfo[] from an app-like object or bare array.
 * Throws the same user-facing error for every unusable input instead of
 * letting a non-iterable value reach the normalizer.
 */
function extractRoutes(input: ApiDocsSource): ApiRouteInfo[] {
  // Bare array is always a route list — never treat it as an app-like object,
  // regardless of its element shapes.
  if (Array.isArray(input)) return input
  if (input !== null && typeof input === 'object') {
    if ('$routes' in input) {
      const $routes = (input as AppLike).$routes
      if (isRegistry($routes) && $routes.all.length > 0) return $routes.all
      throw new Error(NO_ROUTES_MESSAGE)
    }
    // A single route object passed by mistake is the most common shape here.
    if ('method' in input || 'path' in input) {
      throw new TypeError(
        'auto-api-docs: expected a RouteInfo[] (or an app with $routes.all) but got a single route object. ' +
          'Wrap it in an array: generateApiDocs([route]).',
      )
    }
  }
  throw new Error(NO_ROUTES_MESSAGE)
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
  if (routes.length === 0) throw new Error(NO_ROUTES_MESSAGE)

  const { operations, warnings, schemas } = await normalizeRoutes(routes, options)
  if (operations.length === 0) {
    warnings.push(
      'All routes were filtered out (includeTags/excludeTags/includePaths/excludePaths); ' +
        'the generated documents are empty.',
    )
  }

  const apiDoc: ApiDoc = buildApiDoc(operations, options, schemas)

  const formats = options.formats
  // When `formats` is provided it acts as an allowlist — only the explicitly
  // truthy formats are generated. When omitted, all four are produced.
  const wantOpenapi = formats ? (formats.openapi ?? false) : true
  const wantHtml = formats ? (formats.html ?? false) : true
  const wantPostman = formats ? (formats.postman ?? false) : true
  const wantMarkdown = formats ? (formats.markdown ?? false) : true
  const groupBy = options.groupBy ?? 'tag'

  const result: GeneratedDocs = { warnings, stats: apiDoc.stats }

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
