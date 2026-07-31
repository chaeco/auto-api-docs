// Main exports
// 主要导出
export { generateApiDocs } from './generate.js'
export { autoApiDocs } from './auto-api-docs.js'

// Load the optional RouteMeta augmentation so it is active whenever the
// package types are loaded.
// 加载可选的 RouteMeta 类型增强，使类型加载即生效。
export type { RouteMeta } from './route-meta-augmentation.js'
export type {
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
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiRequestBody,
  // filtering
  GroupBy,
} from './types.js'
