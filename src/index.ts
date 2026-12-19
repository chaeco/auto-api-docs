// Main exports
// 主要导出
export { generateApiDocs, buildContract } from './generate'
export { importOpenApi } from './import-openapi'
export { importOpenApiFile } from './import-openapi-file'
export { autoApiDocs } from './auto-api-docs'

// Pure building blocks, for consumers that need only one format or a custom
// pipeline (e.g. serve the spec from a route, render Markdown in a CLI).
export { normalizeRoutes, buildApiDoc } from './normalize-routes'
export { generateOpenApi, buildOpenApiSpec, toJson, toYaml } from './openapi'
export { generateHtml } from './html'
export { generatePostman, buildPostmanCollection } from './postman'
export { generateMarkdown } from './markdown'
export { groupOperations, groupByTag, groupByPath } from './group-routes'
export { convertPath, extractPathParams } from './parse-path'
export { matchesFilter } from './matches-filter'
export { resolveSchema, isZodSchema } from './resolve-schema'
export { liftLocalRefs, createSchemaRegistry } from './schema-refs'
export type { SchemaRegistry } from './schema-refs'
export { HTTP_METHODS } from './http-methods'

// Load the optional RouteMeta augmentation so it is active whenever the
// package types are loaded.
// 加载可选的 RouteMeta 类型增强，使类型加载即生效。
export type { RouteMeta } from './route-meta-augmentation'
export type {
  ApiServer,
  ApiSecurityRequirement,
  ApiExample,
  ApiExamples,
  ApiMediaType,
  MediaTypeSpec,
  ContentRequestBodySpec,
  ContractResult,
  OpenApiFileOptions,
  // options
  ApiDocsOptions,
  GenerateApiDocsOptions,
  AutoApiDocsOptions,
  ApiDocsOutputOptions,
  // output
  GeneratedDocs,
  GeneratedArtifacts,
  // route / schema authoring
  ApiRouteMeta,
  ApiRouteInfo,
  RouteRegistryLike,
  AppLike,
  ApiDocsSource,
  Schema,
  ZodSchemaLike,
  ParamSpec,
  ResponseSpec,
  RequestBodySpec,
  // IR (exposed for advanced consumers)
  ApiDoc,
  ApiDocStats,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiRequestBody,
  // filtering
  GroupBy,
} from './types'

export { lintOpenApi, diffOpenApi, snapshotOpenApi, checkOpenApi } from './quality'
export type { ContractDiagnostic, ContractReport, ContractCheckOptions } from './quality'
export { buildVersionManifest, generateVersionedDocs } from './versions'
export type { VersionSource, VersionManifest, VersionOptions, VersionBundle } from './versions'
export { generateTypeScriptSdk } from './sdk'
export { buildReviewBundle } from './review'
export type { ReviewBundle } from './review'
