/**
 * Public types + shared intermediate representation (IR).
 * 公共类型 + 共享中间表示（IR）。
 */
/** JSON Schema object (draft-07 subset). */
type Schema = Record<string, unknown>;
/** OpenAPI alternatives (OR); each requirement object lists schemes required together (AND). */
type ApiSecurityRequirement = Record<string, string[]>;
interface ApiServer {
    url: string;
    description?: string;
    variables?: Record<string, {
        default: string;
        enum?: string[];
        description?: string;
    }>;
}
interface ApiExample {
    summary?: string;
    description?: string;
    value?: unknown;
    externalValue?: string;
    $ref?: string;
}
interface ApiExamples {
    example?: unknown;
    examples?: Record<string, ApiExample>;
}
interface ApiMediaType extends ApiExamples {
    schema: Schema;
    encoding?: Record<string, unknown>;
}
/** A route may supply a bare schema or a media object with named examples. */
type MediaTypeSpec = Schema | ZodSchemaLike | (ApiExamples & {
    schema: Schema | ZodSchemaLike;
    encoding?: Record<string, unknown>;
});
interface ContentRequestBodySpec {
    required?: boolean;
    description?: string;
    content: Record<string, MediaTypeSpec>;
}
interface ContractResult {
    apiDoc: ApiDoc;
    warnings: string[];
}
/** File references are disabled unless local directories are explicitly allowed. */
interface OpenApiFileOptions {
    allowedRoots?: string[];
}
/** Loose structural shape of a zod schema, for duck-typing detection. */
interface ZodSchemaLike {
    _def: unknown;
    safeParse: unknown;
    parse: unknown;
}
/** Request body declaration in route meta. */
interface RequestBodySpec extends ApiExamples {
    /** JSON Schema or zod schema describing the body. */
    schema: Schema | ZodSchemaLike;
    /** Whether the body is required (default: true). */
    required?: boolean;
    description?: string;
    /** Media type (default: 'application/json'). */
    contentType?: string;
}
/** Single parameter declaration in route meta. */
interface ParamSpec {
    description?: string;
    required?: boolean;
    schema?: Schema | ZodSchemaLike;
    type?: 'string' | 'number' | 'integer' | 'boolean';
    enum?: unknown[];
    default?: unknown;
    example?: unknown;
    examples?: Record<string, ApiExample>;
    style?: string;
    explode?: boolean;
}
/** Single response declaration in route meta. */
interface ResponseSpec extends ApiExamples {
    description?: string;
    schema?: Schema | ZodSchemaLike;
    /** Media type → schema (overrides `schema`). */
    content?: Record<string, MediaTypeSpec>;
    headers?: Record<string, unknown>;
    links?: Record<string, unknown>;
}
/**
 * Route metadata extensions consumed by the documentation generator.
 * This is the authoring type — the input side uses a loose `Record<string, unknown>`
 * so `@chaeco/auto-router`'s `RouteMeta` is assignable without a cast.
 */
interface ApiRouteMeta {
    /** Short operation summary (falls back to description, then "METHOD path"). */
    summary?: string;
    /** Longer operation description. */
    description?: string;
    /** Logical grouping tags, e.g. ['Users', 'CRUD']. */
    tags?: string[];
    /** Explicit OpenAPI operationId. */
    operationId?: string;
    deprecated?: boolean;
    /** Request body: JSON Schema, zod schema, or a spec object. */
    requestBody?: Schema | ZodSchemaLike | RequestBodySpec | ContentRequestBodySpec;
    /** Query parameters: name→spec map, or a JSON Schema / zod object schema. */
    queryParams?: Record<string, ParamSpec> | Schema | ZodSchemaLike;
    /** Path parameters: name→spec map (enriches params derived from the path). */
    pathParams?: Record<string, ParamSpec>;
    headerParams?: Record<string, ParamSpec>;
    cookieParams?: Record<string, ParamSpec>;
    security?: ApiSecurityRequirement[];
    servers?: ApiServer[];
    callbacks?: Record<string, unknown>;
    /** Responses keyed by status code or 'default'. */
    responses?: Record<string, ResponseSpec>;
    [key: string]: unknown;
}
/**
 * Loose input route shape. `meta` is a plain record so that
 * `RouteInfo` from `@chaeco/auto-router` (whose `RouteMeta` types custom
 * fields as `unknown`) is assignable without casts.
 */
interface ApiRouteInfo {
    method: string;
    path: string;
    requiresAuth?: boolean;
    meta?: Record<string, unknown>;
}
/** Shape of `app.$routes` produced by auto-router. */
interface RouteRegistryLike {
    publicRoutes?: Array<{
        method: string;
        path: string;
    }>;
    protectedRoutes?: Array<{
        method: string;
        path: string;
    }>;
    all: ApiRouteInfo[];
}
/** An app-like object carrying a route registry. */
interface AppLike {
    $routes?: RouteRegistryLike;
}
/** Accepted input: an app-like object or a bare RouteInfo[]. */
type ApiDocsSource = AppLike | ApiRouteInfo[] | ApiDoc | {
    openapi: string;
    [key: string]: unknown;
};
/** How to group routes in HTML, Postman, and Markdown output. */
type GroupBy = 'tag' | 'path';
/** Shared options for all generators. */
interface ApiDocsOptions {
    /** Document title (default: 'API Documentation'). */
    title?: string;
    /** Document version (default: '1.0.0'). */
    version?: string;
    description?: string;
    /**
     * Base URL — OpenAPI `servers[0].url` and Postman `{{baseUrl}}` variable
     * (default: 'http://localhost:3000').
     */
    baseUrl?: string;
    /** Route generation defaults to 3.0.3. Imported documents retain their dialect. */
    openapiVersion?: '3.0.3' | '3.1.0';
    servers?: ApiServer[];
    components?: Record<string, unknown>;
    securitySchemes?: Record<string, Schema>;
    security?: ApiSecurityRequirement[];
    webhooks?: Record<string, unknown>;
    /** Keep only routes whose tags intersect this list (default: all). */
    includeTags?: string[];
    excludeTags?: string[];
    /** auto-router filter patterns: '/api/users', 'GET /api/users', '/api/admin/*'. */
    includePaths?: string[];
    excludePaths?: string[];
    /** Grouping strategy (default: 'tag'). */
    groupBy?: GroupBy;
    /**
     * Include the browser's manual request controls in HTML (default: true).
     * Set false for a read-only page without the request form or sending code.
     * Does not enable the HTML format or affect the other artifacts.
     */
    htmlTryIt?: boolean;
    /** Deterministic ordering (default: true). */
    sort?: boolean;
    /**
     * Injection point for zod→JSON Schema conversion, e.g. `(s) => zodToJsonSchema(s)`.
     * Bypasses the dynamic `import('zod-to-json-schema')` for bundler-constrained
     * environments or zod-4 users.
     */
    zodToJsonSchema?: (schema: unknown) => Record<string, unknown>;
}
/** Options for the pure `generateApiDocs` function. */
interface GenerateApiDocsOptions extends ApiDocsOptions {
    /** Which formats to produce (default: all four). */
    formats?: Partial<Record<'openapi' | 'html' | 'postman' | 'markdown', boolean>>;
}
/** Per-format file output options for the `autoApiDocs` plugin. */
interface ApiDocsOutputOptions {
    /**
     * true → writes openapi.json + openapi.yaml; false → skip both;
     * object → per-file custom paths, where a sub-field of `false` skips that file.
     */
    openapi?: boolean | {
        json?: string | boolean;
        yaml?: string | boolean;
    };
    /** true → writes index.html; string → custom path; false → skip. */
    html?: boolean | string;
    /** true → writes postman-collection.json; string → custom path; false → skip. */
    postman?: boolean | string;
    /** true → writes api.md; string → custom path; false → skip. */
    markdown?: boolean | string;
}
/** Options for the `autoApiDocs` plugin factory. */
interface AutoApiDocsOptions extends ApiDocsOptions {
    /** Output directory (default: './docs'). */
    outDir?: string;
    outputs?: ApiDocsOutputOptions;
    /**
     * Advanced: restrict which formats are built. Defaults to the formats that
     * `outputs` will actually write, so disabled formats cost nothing.
     */
    formats?: GenerateApiDocsOptions['formats'];
    /** Whether to print generation logs (default: true). */
    logging?: boolean;
    /** Custom log sink, same contract as auto-router's `onLog`. */
    onLog?: (level: 'info' | 'warn' | 'error', message: string) => void;
}
/** Generated in-memory artifacts (write-ready strings + raw structures). */
interface GeneratedArtifacts {
    openapi?: {
        json: string;
        yaml: string;
    };
    html?: string;
    postman?: string;
    markdown?: string;
    /** Raw OpenAPI spec object for programmatic use. */
    openapiSpec?: Record<string, unknown>;
    /** Raw Postman collection object for programmatic use. */
    postmanCollection?: Record<string, unknown>;
}
/** Counts describing the generated document (after filtering/sorting). */
interface ApiDocStats {
    total: number;
    public: number;
    protected: number;
    /** All tags declared by the emitted operations, sorted. */
    tags: string[];
}
/** Result of `generateApiDocs`. */
type GeneratedDocs = GeneratedArtifacts & {
    warnings: string[];
    /** Counts of the operations that actually made it into the document. */
    stats: ApiDocStats;
};
/** A resolved operation parameter. */
interface ApiParam extends ApiExamples {
    style?: string;
    explode?: boolean;
    extra?: Record<string, unknown>;
    name: string;
    in: 'path' | 'query' | 'header' | 'cookie';
    required: boolean;
    description?: string;
    schema: Schema;
}
/** A resolved response. */
interface ApiResponse {
    /** '200' | '404' | 'default' | ... */
    status: string;
    description: string;
    content?: Record<string, ApiMediaType>;
    headers?: Record<string, unknown>;
    links?: Record<string, unknown>;
    extra?: Record<string, unknown>;
}
/** A resolved request body. */
interface ApiRequestBody {
    description?: string;
    required: boolean;
    /** Media type → schema, e.g. { 'application/json': { schema } }. */
    content: Record<string, ApiMediaType>;
    extra?: Record<string, unknown>;
}
/** A normalized operation — the contract every generator consumes. */
interface ApiOperation {
    /** 'GET' | 'POST' | ... */
    method: string;
    /** Original Express-style path, e.g. '/api/users/:userId'. */
    path: string;
    /** OpenAPI-style path, e.g. '/api/users/{userId}'. */
    openapiPath: string;
    summary: string;
    description?: string;
    tags: string[];
    operationId: string;
    deprecated: boolean;
    requiresAuth: boolean;
    /** Effective security, including inherited global declarations. [] is explicitly public. */
    security?: ApiSecurityRequirement[];
    servers?: ApiServer[];
    callbacks?: Record<string, unknown>;
    parameters: ApiParam[];
    requestBody?: ApiRequestBody;
    responses: ApiResponse[];
    responseExtensions?: Record<string, unknown>;
    /** Unconsumed meta keys passed through to the OpenAPI operation object. */
    extra?: Record<string, unknown>;
}
/** The full normalized document model. */
interface ApiDoc {
    openapiVersion?: string;
    servers?: ApiServer[];
    components?: Record<string, unknown>;
    securitySchemes?: Record<string, Schema>;
    security?: ApiSecurityRequirement[];
    webhooks?: Record<string, unknown>;
    /** Preserved OpenAPI document fields outside the common rendering model. */
    extra?: Record<string, unknown>;
    pathMetadata?: Record<string, Record<string, unknown>>;
    info: {
        title: string;
        version: string;
        description?: string;
    };
    baseUrl: string;
    operations: ApiOperation[];
    /** Reusable schemas lifted from local `$ref`s → OpenAPI `components.schemas`. */
    schemas?: Record<string, Schema>;
    stats: ApiDocStats;
}

/**
 * `generateApiDocs` — pure in-memory documentation generator.
 * 纯内存文档生成器。
 *
 * Accepts an app-like object carrying `app.$routes.all` (as written by
 * `@chaeco/auto-router`) or a bare RouteInfo[], and returns write-ready
 * artifacts for the requested formats.
 */

/** Route adapters and OpenAPI import both terminate at one IR, before rendering. */
declare function buildContract(input: ApiDocsSource, options?: ApiDocsOptions): Promise<ContractResult>;
/**
 * Generate API documentation artifacts.
 *
 * @param input   A route registry app, bare route list, parsed OpenAPI object or ApiDoc.
 * @param options Shared generator options (title, version, baseUrl, filters, formats).
 */
declare function generateApiDocs(input: ApiDocsSource, options?: GenerateApiDocsOptions): Promise<GeneratedDocs>;

/** Import a parsed object, raw YAML or JSON. This function never reads files or contacts servers. */
declare function importOpenApi(input: unknown): ContractResult;

/** Import a trusted local spec. Only supplied allowedRoots enable sibling references. */
declare function importOpenApiFile(file: string, options?: OpenApiFileOptions): Promise<ContractResult>;

/**
 * `autoApiDocs` — plugin factory mirroring auto-router's `app.extend()` pattern.
 * 插件工厂，与 auto-router 的 `app.extend()` 模式一致。
 *
 * Reads `app.$routes.all`, generates all requested formats, and writes them
 * into the output directory. Used as an application extension:
 *
 *   app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
 */

/**
 * Auto API docs plugin — factory function.
 * 自动 API 文档插件 — 工厂函数。
 *
 * Options description / 选项说明：
 *   - outDir: Output directory (default: './docs') / 输出目录（默认：'./docs'）
 *   - outputs: Per-format file overrides (default: all four) / 各格式输出文件覆盖（默认：全部四种）
 *   - title/version/description: Document metadata / 文档元数据
 *   - baseUrl: Base URL for servers/Postman variable (default: 'http://localhost:3000')
 *     baseUrl: 服务地址（OpenAPI servers / Postman {{baseUrl}}，默认：'http://localhost:3000'）
 *   - includeTags/excludeTags/includePaths/excludePaths: Route filtering / 路由过滤
 *   - groupBy: 'tag' | 'path' grouping for HTML/Postman/Markdown (default: 'tag')
 *     groupBy: HTML/Postman/Markdown 分组方式（默认：'tag'）
 *   - htmlTryIt: Include manual request controls in HTML (default: true) / 在 HTML 中提供手动发送接口请求的控件（默认：true）
 *   - sort: Deterministic ordering (default: true) / 确定性排序（默认：true）
 *   - logging: Whether to print generation logs (default: true) / 是否输出日志（默认：true）
 *   - onLog: Custom log sink / 自定义日志输出回调
 *   - zodToJsonSchema: Injection point for zod→JSON Schema conversion / zod 转 JSON Schema 注入点
 *
 * Usage / 使用方式:
 *   app.extend(autoApiDocs())                                    // all formats → ./docs
 *   app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
 *   app.extend(autoApiDocs({ outputs: { html: './docs/api.html' } }))
 */
declare function autoApiDocs(options?: AutoApiDocsOptions): (app: AppLike) => Promise<void>;

/**
 * Normalize raw routes into the shared IR consumed by every format generator.
 * 将原始路由归一化为各格式生成器共用的中间表示（IR）。
 *
 * The module is split into one builder per concern (path params, query params,
 * request body, responses, extensions) so each rule is testable in isolation
 * and `normalizeRoute` stays a readable orchestration step.
 */

/**
 * Normalize raw routes into the shared IR: filter, dedupe, resolve schemas,
 * derive params, and sort deterministically.
 */
declare function normalizeRoutes(routes: ApiRouteInfo[], options: ApiDocsOptions): Promise<{
    operations: ApiOperation[];
    warnings: string[];
    schemas: Record<string, Schema>;
}>;
/** Build the full ApiDoc from operations + options (+ lifted schemas). */
declare function buildApiDoc(operations: ApiOperation[], options: ApiDocsOptions, schemas?: Record<string, Schema>): ApiDoc;

/**
 * OpenAPI 3.0 / 3.1 spec generator — produces the spec object plus JSON and YAML strings.
 * OpenAPI 3.0 / 3.1 规范生成器 — 输出规范对象以及 JSON/YAML 字符串。
 */

/**
 * Build the full OpenAPI spec object from the normalized document.
 *
 * Paths that normalize to the same `openapiPath` are reported by the
 * normalizer; here the first operation wins so output stays deterministic.
 */
declare function buildOpenApiSpec(apiDoc: ApiDoc): Record<string, unknown>;
/** Serialize the spec to pretty JSON. */
declare function toJson(spec: Record<string, unknown>): string;
/** Serialize the spec to YAML (insertion-order preserving, no aliases). */
declare function toYaml(spec: Record<string, unknown>): string;
interface OpenApiResult {
    spec: Record<string, unknown>;
    json: string;
    yaml: string;
}
/** Generate the full OpenAPI artifact set for the given document. */
declare function generateOpenApi(apiDoc: ApiDoc): OpenApiResult;

interface VersionSource {
    /** Portable route stem, not a path. Example: v1.2. */
    id: string;
    doc: ApiDoc;
    label?: string;
    aliases?: readonly string[];
}
interface VersionOptions {
    /** ID or alias; the first supplied source is the default when omitted. */
    defaultVersion?: string;
    groupBy?: GroupBy;
    tryIt?: boolean;
}
interface VersionManifest {
    defaultVersion: string;
    versions: Array<{
        id: string;
        label: string;
        href: string;
        aliases: string[];
    }>;
    search: Array<{
        version: string;
        method: string;
        path: string;
        operationId: string;
        summary: string;
        tags: string[];
        href: string;
    }>;
}
interface VersionBundle {
    manifest: VersionManifest;
    /** Flat relative filenames, ready for the caller to write or serve. */
    files: Record<string, string>;
}
/**
 * Index every canonical document exactly once, retaining caller-defined order.
 * Aliases resolve to canonical routes rather than producing duplicate hits.
 */
declare function buildVersionManifest(sources: readonly VersionSource[], options?: VersionOptions): VersionManifest;
/**
 * Render sibling HTML files. Aliases and the default index share canonical page
 * bytes so deep links work offline, without server redirects or startup fetches.
 */
declare function generateVersionedDocs(sources: readonly VersionSource[], options?: VersionOptions): VersionBundle;

/**
 * Self-contained static HTML documentation generator.
 * 自包含的静态 HTML 文档生成器。
 *
 * The output is a single file with zero external resources: inline `<style>`
 * and `<script>`, system font stack, system/light/dark themes, endpoint navigation and an optional request console.
 */

/** Generate self-contained HTML. Set `tryIt: false` for a read-only reference. */
declare function generateHtml(apiDoc: ApiDoc, groupBy: 'tag' | 'path', options?: {
    tryIt?: boolean;
    versions?: VersionManifest;
    currentVersion?: string;
}): string;

/**
 * Postman Collection v2.1 generator.
 * Postman Collection v2.1 生成器。
 */

/** Build the full Postman collection v2.1 object. */
declare function buildPostmanCollection(apiDoc: ApiDoc, groupBy: 'tag' | 'path'): Record<string, unknown>;
/** Generate the Postman collection JSON string for the given document. */
declare function generatePostman(apiDoc: ApiDoc, groupBy: 'tag' | 'path'): {
    collection: Record<string, unknown>;
    json: string;
};

/**
 * Markdown documentation generator.
 * Markdown 文档生成器。
 */

/** Generate the Markdown document for the given ApiDoc. */
declare function generateMarkdown(apiDoc: ApiDoc, groupBy: 'tag' | 'path'): string;

/**
 * Group operations for HTML, Postman, and Markdown output.
 * 为 HTML、Postman、Markdown 输出提供分组逻辑。
 */

type Group = {
    name: string;
    operations: ApiOperation[];
};
/** Group operations by their first tag (untagged → 'Default'). */
declare function groupByTag(operations: ApiOperation[]): Group[];
/**
 * Group operations by path segment (root → 'Default').
 *
 * A global router prefix (`prefix: '/api'`) would otherwise collapse every
 * endpoint into a single `api` folder, which makes the option useless. So when
 * *all* operations share the same first segment, grouping starts at the next
 * segment; a route with only the shared prefix lands in 'Default'.
 */
declare function groupByPath(operations: ApiOperation[]): Group[];
/** Group by the configured strategy. */
declare function groupOperations(operations: ApiOperation[], groupBy: 'tag' | 'path'): Group[];

/**
 * Convert a framework-style path to OpenAPI style, e.g.
 * `/api/users/:id` → `/api/users/{id}`, `/api/u/:id?` → `/api/u/{id}`,
 * `/api/u/:id(\d+)` → `/api/u/{id}`. Already-braced paths pass through.
 */
declare function convertPath(path: string): string;
/**
 * Extract parameter names in order, e.g.
 * `/api/:userId/posts/:postId` → `['userId', 'postId']`.
 * Accepts both `:param` and `{param}` spellings; duplicates are collapsed.
 */
declare function extractPathParams(path: string): string[];

/**
 * Match a route against a filter pattern — same semantics as @chaeco/auto-router.
 * 匹配路由和过滤规则，语义与 @chaeco/auto-router 一致。
 *
 * Pattern formats / 规则格式：
 * - Path only (matches all methods): '/api/users', '/api/admin/*'
 * - Method + path (matches specific method): 'GET /api/users', 'POST /api/auth/login'
 *
 * Path matching / 路径匹配：
 * - Exact match: '/api/users' matches only '/api/users' (a trailing slash is ignored)
 * - Wildcard suffix: '/api/admin/*' matches '/api/admin/foo' and '/api/admin/foo/bar',
 *   but NOT '/api/admin' itself.
 */
declare function matchesFilter(routePath: string, routeMethod: string, rawPattern: string): boolean;

/**
 * Schema resolution: detect zod schemas by duck-typing and convert them to
 * JSON Schema without ever depending on zod or zod-to-json-schema at runtime.
 */

/**
 * Duck-typed zod detection. Requires all of `_def`, `safeParse`, and `parse`
 * to be present, which plain JSON Schema objects and param maps never satisfy.
 * Covers z.object, primitives, arrays, enums, and effects (`.refine()`/`.transform()`).
 */
declare function isZodSchema(value: unknown): value is ZodSchemaLike;
/**
 * Resolve a schema value to a plain JSON Schema.
 *
 * - Plain JSON Schema → returned as-is.
 * - zod schema → converted via `options.zodToJsonSchema` if provided, otherwise a
 *   dynamic `import('zod-to-json-schema')` resolved from the consumer's node_modules
 *   (so the user's own zod instance is used). Throws a descriptive error if the
 *   converter is neither injected nor installed.
 */
declare function resolveSchema(value: Schema | ZodSchemaLike | undefined, options: {
    zodToJsonSchema?: (schema: unknown) => Record<string, unknown>;
}, label: string): Promise<Schema | undefined>;

/**
 * Normalize JSON Schema `$ref`s so the emitted OpenAPI 3.0 document is
 * self-contained and valid.
 * 将 JSON Schema 的 `$ref` 归一化，保证产出的 OpenAPI 3.0 文档自包含且合法。
 *
 * Converters such as `zod-to-json-schema` express recursion with *local*
 * pointers (`$ref: '#/properties/root'`). A `$ref` is resolved against the
 * OpenAPI **document** root, not the schema it lives in, so such a pointer is
 * dangling once the schema is embedded under `paths/...`. We lift the target
 * into `components.schemas` and rewrite the pointer to `#/components/schemas/X`.
 */

type SchemaRegistry = Map<string, Schema>;
/**
 * Rewrite local `$ref`s inside `schema` into `#/components/schemas/...`
 * references, registering the targets in `registry`.
 *
 * `schema` is cloned; the caller's object is never mutated.
 */
declare function liftLocalRefs(schema: Schema, registry: SchemaRegistry, warnings?: string[]): Schema;
/** Create a fresh registry for one generated document. */
declare function createSchemaRegistry(): SchemaRegistry;

/**
 * HTTP method helpers shared by normalization and filtering.
 * 归一化与过滤共用的 HTTP 方法工具。
 *
 * A single source of truth: the method order used for deterministic sorting and
 * the set used to recognise `'GET /api/users'` filter patterns.
 */
/** Canonical HTTP method ordering used for deterministic output. */
declare const HTTP_METHODS: readonly ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS", "TRACE"];

/**
 * Route metadata interface
 * Free-form metadata attached to a route via createHandler and carried through
 * to the routes registry. The router never interprets it — authentication and
 * authorization are the application's own middleware concern.
 */
interface RouteMeta$1 {
    /** Route description */
    description?: string;
    /** Other custom metadata */
    [key: string]: unknown;
}

/**
 * Optional type augmentation for @chaeco/auto-router's RouteMeta.
 *
 * This lets routes written with auto-router's `createHandler(handler, meta)` see
 * the schema-declaration fields below as typed properties. Adding narrower props
 * under RouteMeta's `[key: string]: unknown` index signature is valid TypeScript,
 * and the augmentation is inert when auto-router is not installed.
 */



declare module '@chaeco/auto-router' {
  interface RouteMeta {
    summary?: string
    tags?: string[]
    operationId?: string
    deprecated?: boolean
    /** Documented protection state. auto-router 0.4+ no longer classifies routes, so declare it here for lock markers. */
    requiresAuth?: boolean
    requestBody?: unknown
    queryParams?: unknown
    pathParams?: unknown
    headerParams?: unknown
    cookieParams?: unknown
    security?: unknown
    servers?: unknown
    callbacks?: unknown
    responses?: unknown
  }
}

type RouteMeta = RouteMeta$1

interface ContractDiagnostic {
    severity: 'error' | 'warning';
    code: string;
    /** RFC 6901 pointer; the empty string means the document root. */
    pointer: string;
    message: string;
}
interface ContractReport {
    ok: boolean;
    /** This built-in review is not a complete OpenAPI or JSON Schema validator. */
    coverage: 'offline-subset';
    errors: number;
    warnings: number;
    diagnostics: ContractDiagnostic[];
}
/** Stable textual snapshots, not cryptographic canonicalization. Avoid reordering arrays. */
declare function snapshotOpenApi(input: unknown): string;

interface ContractCheckOptions {
    baseline?: unknown;
    /** Exact canonical text produced by snapshotOpenApi, including its final newline. */
    snapshot?: string;
    failOnWarnings?: boolean;
}
/** Check the current document; any supplied baseline is checked before compatibility comparison. */
declare function checkOpenApi(current: unknown, options?: ContractCheckOptions): ContractReport;
/** Check a parsed 3.0 or 3.1 document using the documented offline subset. */
declare function lintOpenApi(input: unknown): ContractReport;
/** Compare the consumer-facing contract of two parsed OpenAPI documents. */
declare function diffOpenApi(previous: unknown, current: unknown): ContractReport;

/**
 * Deterministic, zero-runtime-dependency TypeScript Fetch client generator.
 * It consumes normalized operations, not handwritten source strings or URLs.
 */

/**
 * Derive request types and status-specific response body types in memory.
 * Reject ambiguous or unsupported shapes instead of silently losing parameters.
 */
declare function generateTypeScriptSdk(doc: ApiDoc): string;

interface ReviewBundle {
    report: ReturnType<typeof checkOpenApi>;
    files: {
        'openapi.json': string;
        'review.json': string;
        'review.md': string;
    };
}
/**
 * Run the same offline subset as CI and render its result, without presenting
 * a missing baseline as compatibility approval. The caller controls publication.
 */
declare function buildReviewBundle(head: ApiDoc, base?: ApiDoc): ReviewBundle;

export { HTTP_METHODS, autoApiDocs, buildApiDoc, buildContract, buildOpenApiSpec, buildPostmanCollection, buildReviewBundle, buildVersionManifest, checkOpenApi, convertPath, createSchemaRegistry, diffOpenApi, extractPathParams, generateApiDocs, generateHtml, generateMarkdown, generateOpenApi, generatePostman, generateTypeScriptSdk, generateVersionedDocs, groupByPath, groupByTag, groupOperations, importOpenApi, importOpenApiFile, isZodSchema, liftLocalRefs, lintOpenApi, matchesFilter, normalizeRoutes, resolveSchema, snapshotOpenApi, toJson, toYaml };
export type { ApiDoc, ApiDocStats, ApiDocsOptions, ApiDocsOutputOptions, ApiDocsSource, ApiExample, ApiExamples, ApiMediaType, ApiOperation, ApiParam, ApiRequestBody, ApiResponse, ApiRouteInfo, ApiRouteMeta, ApiSecurityRequirement, ApiServer, AppLike, AutoApiDocsOptions, ContentRequestBodySpec, ContractCheckOptions, ContractDiagnostic, ContractReport, ContractResult, GenerateApiDocsOptions, GeneratedArtifacts, GeneratedDocs, GroupBy, MediaTypeSpec, OpenApiFileOptions, ParamSpec, RequestBodySpec, ResponseSpec, ReviewBundle, RouteMeta, RouteRegistryLike, Schema, SchemaRegistry, VersionBundle, VersionManifest, VersionOptions, VersionSource, ZodSchemaLike };
