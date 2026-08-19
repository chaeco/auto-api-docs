/**
 * Public types + shared intermediate representation (IR).
 * 公共类型 + 共享中间表示（IR）。
 */
/** JSON Schema object (draft-07 subset). */
type Schema = Record<string, unknown>;
/** Loose structural shape of a zod schema, for duck-typing detection. */
interface ZodSchemaLike {
    _def: unknown;
    safeParse: unknown;
    parse: unknown;
}
/** Request body declaration in route meta. */
interface RequestBodySpec {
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
}
/** Single response declaration in route meta. */
interface ResponseSpec {
    description?: string;
    schema?: Schema | ZodSchemaLike;
    /** Media type → schema (overrides `schema`). */
    content?: Record<string, Schema | ZodSchemaLike>;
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
    requestBody?: Schema | ZodSchemaLike | RequestBodySpec;
    /** Query parameters: name→spec map, or a JSON Schema / zod object schema. */
    queryParams?: Record<string, ParamSpec> | Schema | ZodSchemaLike;
    /** Path parameters: name→spec map (enriches params derived from the path). */
    pathParams?: Record<string, ParamSpec>;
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
type ApiDocsSource = AppLike | ApiRouteInfo[];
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
    /** Keep only routes whose tags intersect this list (default: all). */
    includeTags?: string[];
    excludeTags?: string[];
    /** auto-router filter patterns: '/api/users', 'GET /api/users', '/api/admin/*'. */
    includePaths?: string[];
    excludePaths?: string[];
    /** Grouping strategy (default: 'tag'). */
    groupBy?: GroupBy;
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
/** Result of `generateApiDocs`. */
type GeneratedDocs = GeneratedArtifacts & {
    warnings: string[];
};
/** A resolved parameter (path or query). */
interface ApiParam {
    name: string;
    in: 'path' | 'query';
    required: boolean;
    description?: string;
    schema: Schema;
}
/** A resolved response. */
interface ApiResponse {
    /** '200' | '404' | 'default' | ... */
    status: string;
    description: string;
    content?: Record<string, {
        schema: Schema;
    }>;
}
/** A resolved request body. */
interface ApiRequestBody {
    description?: string;
    required: boolean;
    /** Media type → schema, e.g. { 'application/json': { schema } }. */
    content: Record<string, {
        schema: Schema;
    }>;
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
    parameters: ApiParam[];
    requestBody?: ApiRequestBody;
    responses: ApiResponse[];
    /** Unconsumed meta keys passed through to the OpenAPI operation object. */
    extra?: Record<string, unknown>;
}
/** The full normalized document model. */
interface ApiDoc {
    info: {
        title: string;
        version: string;
        description?: string;
    };
    baseUrl: string;
    operations: ApiOperation[];
    stats: {
        total: number;
        public: number;
        protected: number;
        tags: string[];
    };
}

/**
 * `generateApiDocs` — pure in-memory documentation generator.
 * 纯内存文档生成器。
 *
 * Accepts an app-like object carrying `app.$routes.all` (as written by
 * `@chaeco/auto-router`) or a bare RouteInfo[], and returns write-ready
 * artifacts for the requested formats.
 */

/**
 * Generate API documentation artifacts.
 *
 * @param input   An app-like object with `$routes.all`, or a bare RouteInfo[].
 * @param options Shared generator options (title, version, baseUrl, filters, formats).
 */
declare function generateApiDocs(input: ApiDocsSource, options?: GenerateApiDocsOptions): Promise<GeneratedDocs>;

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
 *   - sort: Deterministic ordering (default: true) / 确定性排序（默认：true）
 *   - logging: Whether to print generation logs (default: true) / 是否输出日志（默认：true）
 *   - onLog: Custom log sink / 自定义日志输出回调
 *   - zodToJsonSchema: Injection point for zod→JSON Schema conversion / zod 转 JSON Schema 注入点
 *
 * Usage / 使用方式:
 *   app.extend(autoApiDocs())                                    // all formats → ./docs
 *   app.extend(autoApiDocs({ outDir: './docs', baseUrl: 'http://localhost:3000' }))
 *   app.extend(autoApiDocs({ formats... outputs: { html: './docs/api.html' } }))
 */
declare function autoApiDocs(options?: AutoApiDocsOptions): (app: any) => Promise<void>;

/**
 * Route metadata interface
 * Used to define additional properties of routes, such as permission authentication requirements
 */
interface RouteMeta$1 {
    /**
     * Whether JWT authentication is required (default: false)
     * true: This interface requires a valid JWT token
     * false: This interface is public, no JWT authentication required
     */
    requiresAuth?: boolean;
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
    requestBody?: unknown
    queryParams?: unknown
    pathParams?: unknown
    responses?: unknown
  }
}

type RouteMeta = RouteMeta$1

export { autoApiDocs, generateApiDocs };
export type { ApiDoc, ApiDocsOptions, ApiDocsOutputOptions, ApiDocsSource, ApiOperation, ApiParam, ApiRequestBody, ApiResponse, ApiRouteInfo, ApiRouteMeta, AppLike, AutoApiDocsOptions, GenerateApiDocsOptions, GeneratedArtifacts, GeneratedDocs, GroupBy, ParamSpec, RequestBodySpec, ResponseSpec, RouteMeta, RouteRegistryLike, Schema, ZodSchemaLike };
