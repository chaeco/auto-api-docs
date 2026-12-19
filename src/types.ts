/**
 * Public types + shared intermediate representation (IR).
 * 公共类型 + 共享中间表示（IR）。
 */

/** JSON Schema object (draft-07 subset). */
export type Schema = Record<string, unknown>

/** OpenAPI alternatives (OR); each requirement object lists schemes required together (AND). */
export type ApiSecurityRequirement = Record<string, string[]>

export interface ApiServer {
  url: string
  description?: string
  variables?: Record<string, { default: string; enum?: string[]; description?: string }>
}

export interface ApiExample {
  summary?: string
  description?: string
  value?: unknown
  externalValue?: string
  $ref?: string
}

export interface ApiExamples {
  example?: unknown
  examples?: Record<string, ApiExample>
}

export interface ApiMediaType extends ApiExamples {
  schema: Schema
  encoding?: Record<string, unknown>
}

/** A route may supply a bare schema or a media object with named examples. */
export type MediaTypeSpec = Schema | ZodSchemaLike | (ApiExamples & {
  schema: Schema | ZodSchemaLike
  encoding?: Record<string, unknown>
})

export interface ContentRequestBodySpec {
  required?: boolean
  description?: string
  content: Record<string, MediaTypeSpec>
}

export interface ContractResult {
  apiDoc: ApiDoc
  warnings: string[]
}

/** File references are disabled unless local directories are explicitly allowed. */
export interface OpenApiFileOptions {
  allowedRoots?: string[]
}

/** Loose structural shape of a zod schema, for duck-typing detection. */
export interface ZodSchemaLike {
  _def: unknown
  safeParse: unknown
  parse: unknown
}

/** Request body declaration in route meta. */
export interface RequestBodySpec extends ApiExamples {
  /** JSON Schema or zod schema describing the body. */
  schema: Schema | ZodSchemaLike
  /** Whether the body is required (default: true). */
  required?: boolean
  description?: string
  /** Media type (default: 'application/json'). */
  contentType?: string
}

/** Single parameter declaration in route meta. */
export interface ParamSpec {
  description?: string
  required?: boolean
  schema?: Schema | ZodSchemaLike
  type?: 'string' | 'number' | 'integer' | 'boolean'
  enum?: unknown[]
  default?: unknown
  example?: unknown
  examples?: Record<string, ApiExample>
  style?: string
  explode?: boolean
}

/** Single response declaration in route meta. */
export interface ResponseSpec extends ApiExamples {
  description?: string
  schema?: Schema | ZodSchemaLike
  /** Media type → schema (overrides `schema`). */
  content?: Record<string, MediaTypeSpec>
  headers?: Record<string, unknown>
  links?: Record<string, unknown>
}

/**
 * Route metadata extensions consumed by the documentation generator.
 * This is the authoring type — the input side uses a loose `Record<string, unknown>`
 * so `@chaeco/auto-router`'s `RouteMeta` is assignable without a cast.
 */
export interface ApiRouteMeta {
  /** Short operation summary (falls back to description, then "METHOD path"). */
  summary?: string
  /** Longer operation description. */
  description?: string
  /** Logical grouping tags, e.g. ['Users', 'CRUD']. */
  tags?: string[]
  /** Explicit OpenAPI operationId. */
  operationId?: string
  deprecated?: boolean
  /** Request body: JSON Schema, zod schema, or a spec object. */
  requestBody?: Schema | ZodSchemaLike | RequestBodySpec | ContentRequestBodySpec
  /** Query parameters: name→spec map, or a JSON Schema / zod object schema. */
  queryParams?: Record<string, ParamSpec> | Schema | ZodSchemaLike
  /** Path parameters: name→spec map (enriches params derived from the path). */
  pathParams?: Record<string, ParamSpec>
  headerParams?: Record<string, ParamSpec>
  cookieParams?: Record<string, ParamSpec>
  security?: ApiSecurityRequirement[]
  servers?: ApiServer[]
  callbacks?: Record<string, unknown>
  /** Responses keyed by status code or 'default'. */
  responses?: Record<string, ResponseSpec>
  [key: string]: unknown
}

/**
 * Loose input route shape. `meta` is a plain record so that
 * `RouteInfo` from `@chaeco/auto-router` (whose `RouteMeta` types custom
 * fields as `unknown`) is assignable without casts.
 */
export interface ApiRouteInfo {
  method: string
  path: string
  requiresAuth?: boolean
  meta?: Record<string, unknown>
}

/** Shape of `app.$routes` produced by auto-router. */
export interface RouteRegistryLike {
  publicRoutes?: Array<{ method: string; path: string }>
  protectedRoutes?: Array<{ method: string; path: string }>
  all: ApiRouteInfo[]
}

/** An app-like object carrying a route registry. */
export interface AppLike {
  $routes?: RouteRegistryLike
}

/** Accepted input: an app-like object or a bare RouteInfo[]. */
export type ApiDocsSource = AppLike | ApiRouteInfo[] | ApiDoc | { openapi: string; [key: string]: unknown }

/** How to group routes in HTML, Postman, and Markdown output. */
export type GroupBy = 'tag' | 'path'

/** Shared options for all generators. */
export interface ApiDocsOptions {
  /** Document title (default: 'API Documentation'). */
  title?: string
  /** Document version (default: '1.0.0'). */
  version?: string
  description?: string
  /**
   * Base URL — OpenAPI `servers[0].url` and Postman `{{baseUrl}}` variable
   * (default: 'http://localhost:3000').
   */
  baseUrl?: string
  /** Route generation defaults to 3.0.3. Imported documents retain their dialect. */
  openapiVersion?: '3.0.3' | '3.1.0'
  servers?: ApiServer[]
  components?: Record<string, unknown>
  securitySchemes?: Record<string, Schema>
  security?: ApiSecurityRequirement[]
  webhooks?: Record<string, unknown>
  /** Keep only routes whose tags intersect this list (default: all). */
  includeTags?: string[]
  excludeTags?: string[]
  /** auto-router filter patterns: '/api/users', 'GET /api/users', '/api/admin/*'. */
  includePaths?: string[]
  excludePaths?: string[]
  /** Grouping strategy (default: 'tag'). */
  groupBy?: GroupBy
  /**
   * Include the browser's manual request controls in HTML (default: true).
   * Set false for a read-only page without the request form or sending code.
   * Does not enable the HTML format or affect the other artifacts.
   */
  htmlTryIt?: boolean
  /** Deterministic ordering (default: true). */
  sort?: boolean
  /**
   * Injection point for zod→JSON Schema conversion, e.g. `(s) => zodToJsonSchema(s)`.
   * Bypasses the dynamic `import('zod-to-json-schema')` for bundler-constrained
   * environments or zod-4 users.
   */
  zodToJsonSchema?: (schema: unknown) => Record<string, unknown>
}

/** Options for the pure `generateApiDocs` function. */
export interface GenerateApiDocsOptions extends ApiDocsOptions {
  /** Which formats to produce (default: all four). */
  formats?: Partial<Record<'openapi' | 'html' | 'postman' | 'markdown', boolean>>
}

/** Per-format file output options for the `autoApiDocs` plugin. */
export interface ApiDocsOutputOptions {
  /**
   * true → writes openapi.json + openapi.yaml; false → skip both;
   * object → per-file custom paths, where a sub-field of `false` skips that file.
   */
  openapi?: boolean | { json?: string | boolean; yaml?: string | boolean }
  /** true → writes index.html; string → custom path; false → skip. */
  html?: boolean | string
  /** true → writes postman-collection.json; string → custom path; false → skip. */
  postman?: boolean | string
  /** true → writes api.md; string → custom path; false → skip. */
  markdown?: boolean | string
}

/** Options for the `autoApiDocs` plugin factory. */
export interface AutoApiDocsOptions extends ApiDocsOptions {
  /** Output directory (default: './docs'). */
  outDir?: string
  outputs?: ApiDocsOutputOptions
  /**
   * Advanced: restrict which formats are built. Defaults to the formats that
   * `outputs` will actually write, so disabled formats cost nothing.
   */
  formats?: GenerateApiDocsOptions['formats']
  /** Whether to print generation logs (default: true). */
  logging?: boolean
  /** Custom log sink, same contract as auto-router's `onLog`. */
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void
}

/** Generated in-memory artifacts (write-ready strings + raw structures). */
export interface GeneratedArtifacts {
  openapi?: { json: string; yaml: string }
  html?: string
  postman?: string
  markdown?: string
  /** Raw OpenAPI spec object for programmatic use. */
  openapiSpec?: Record<string, unknown>
  /** Raw Postman collection object for programmatic use. */
  postmanCollection?: Record<string, unknown>
}

/** Counts describing the generated document (after filtering/sorting). */
export interface ApiDocStats {
  total: number
  public: number
  protected: number
  /** All tags declared by the emitted operations, sorted. */
  tags: string[]
}

/** Result of `generateApiDocs`. */
export type GeneratedDocs = GeneratedArtifacts & {
  warnings: string[]
  /** Counts of the operations that actually made it into the document. */
  stats: ApiDocStats
}

// ---------------------------------------------------------------------------
// Shared intermediate representation (IR)
// ---------------------------------------------------------------------------

/** A resolved operation parameter. */
export interface ApiParam extends ApiExamples {
  style?: string
  explode?: boolean
  extra?: Record<string, unknown>
  name: string
  in: 'path' | 'query' | 'header' | 'cookie'
  required: boolean
  description?: string
  schema: Schema
}

/** A resolved response. */
export interface ApiResponse {
  /** '200' | '404' | 'default' | ... */
  status: string
  description: string
  content?: Record<string, ApiMediaType>
  headers?: Record<string, unknown>
  links?: Record<string, unknown>
  extra?: Record<string, unknown>
}

/** A resolved request body. */
export interface ApiRequestBody {
  description?: string
  required: boolean
  /** Media type → schema, e.g. { 'application/json': { schema } }. */
  content: Record<string, ApiMediaType>
  extra?: Record<string, unknown>
}

/** A normalized operation — the contract every generator consumes. */
export interface ApiOperation {
  /** 'GET' | 'POST' | ... */
  method: string
  /** Original Express-style path, e.g. '/api/users/:userId'. */
  path: string
  /** OpenAPI-style path, e.g. '/api/users/{userId}'. */
  openapiPath: string
  summary: string
  description?: string
  tags: string[]
  operationId: string
  deprecated: boolean
  requiresAuth: boolean
  /** Effective security, including inherited global declarations. [] is explicitly public. */
  security?: ApiSecurityRequirement[]
  servers?: ApiServer[]
  callbacks?: Record<string, unknown>
  parameters: ApiParam[]
  requestBody?: ApiRequestBody
  responses: ApiResponse[]
  responseExtensions?: Record<string, unknown>
  /** Unconsumed meta keys passed through to the OpenAPI operation object. */
  extra?: Record<string, unknown>
}

/** The full normalized document model. */
export interface ApiDoc {
  openapiVersion?: string
  servers?: ApiServer[]
  components?: Record<string, unknown>
  securitySchemes?: Record<string, Schema>
  security?: ApiSecurityRequirement[]
  webhooks?: Record<string, unknown>
  /** Preserved OpenAPI document fields outside the common rendering model. */
  extra?: Record<string, unknown>
  pathMetadata?: Record<string, Record<string, unknown>>
  info: { title: string; version: string; description?: string }
  baseUrl: string
  operations: ApiOperation[]
  /** Reusable schemas lifted from local `$ref`s → OpenAPI `components.schemas`. */
  schemas?: Record<string, Schema>
  stats: ApiDocStats
}
