import { stringify } from 'yaml';
import { mkdirSync, writeFileSync } from 'fs';
import { resolve, join } from 'path';

/**
 * Express-style path helpers: `:param` → `{param}` conversion and
 * path-parameter name extraction.
 */
/** Convert an Express-style path to OpenAPI-style, e.g. '/api/users/:id' → '/api/users/{id}'. */
function convertPath(path) {
    return path.replace(/:(\w+)/g, '{$1}');
}
/** Extract path parameter names in order, e.g. '/api/:userId/posts/:postId' → ['userId', 'postId']. */
function extractPathParams(path) {
    const params = [];
    const re = /:(\w+)/g;
    let match;
    while ((match = re.exec(path)) !== null) {
        params.push(match[1]);
    }
    return params;
}

/**
 * Internal dynamic loader for `zod-to-json-schema`.
 *
 * Kept in its own module so tests can mock the dynamic import deterministically,
 * and so bundler-constrained consumers can substitute their own loader via
 * `options.zodToJsonSchema` without this module ever being evaluated.
 */
/**
 * Dynamically import `zod-to-json-schema` from the consumer's node_modules
 * and convert a zod schema to a JSON Schema. Never imports zod itself.
 */
async function loadZodToJsonSchema(value) {
    const mod = await import('zod-to-json-schema');
    const convert = (mod.zodToJsonSchema ?? mod.default);
    return convert(value);
}

/**
 * Schema resolution: detect zod schemas by duck-typing and convert them to
 * JSON Schema without ever depending on zod or zod-to-json-schema at runtime.
 */
/**
 * Duck-typed zod detection. Requires all of `_def`, `safeParse`, and `parse`
 * to be present, which plain JSON Schema objects and param maps never satisfy.
 * Covers z.object, primitives, arrays, enums, and effects (`.refine()`/`.transform()`).
 */
function isZodSchema(value) {
    if (value === null || typeof value !== 'object')
        return false;
    const obj = value;
    return (typeof obj._def === 'object' &&
        typeof obj.safeParse === 'function' &&
        typeof obj.parse === 'function');
}
/**
 * Resolve a schema value to a plain JSON Schema.
 *
 * - Plain JSON Schema → returned as-is.
 * - zod schema → converted via `options.zodToJsonSchema` if provided, otherwise a
 *   dynamic `import('zod-to-json-schema')` resolved from the consumer's node_modules
 *   (so the user's own zod instance is used). Throws a descriptive error if the
 *   converter is neither injected nor installed.
 */
async function resolveSchema(value, options, label) {
    if (value === undefined)
        return undefined;
    if (isZodSchema(value)) {
        if (options.zodToJsonSchema) {
            return options.zodToJsonSchema(value);
        }
        try {
            return await loadZodToJsonSchema(value);
        }
        catch {
            throw new Error(`auto-api-docs: ${label} is a zod schema, but zod-to-json-schema is not installed. ` +
                `Install it in your project (npm install zod zod-to-json-schema), or pass ` +
                `options.zodToJsonSchema to autoApiDocs() / generateApiDocs().`);
        }
    }
    return value;
}

/**
 * Match a route against a filter pattern — same semantics as @chaeco/auto-router.
 * 匹配路由和过滤规则，语义与 @chaeco/auto-router 一致。
 *
 * Pattern formats / 规则格式：
 * - Path only (matches all methods): '/api/users', '/api/admin/*'
 * - Method + path (matches specific method): 'GET /api/users', 'POST /api/auth/login'
 *
 * Path matching / 路径匹配：
 * - Exact match: '/users' matches '/api/users'
 * - Wildcard suffix: '/api/admin/*' matches '/api/admin/foo' and '/api/admin/foo/bar',
 *   but NOT '/api/admin' itself.
 */
const HTTP_METHODS_UPPER = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'];
function matchesFilter(routePath, routeMethod, pattern) {
    let patternMethod;
    let pathPattern = pattern;
    const spaceIndex = pattern.indexOf(' ');
    if (spaceIndex !== -1) {
        const maybeMethod = pattern.slice(0, spaceIndex).toUpperCase();
        if (HTTP_METHODS_UPPER.includes(maybeMethod)) {
            patternMethod = maybeMethod;
            pathPattern = pattern.slice(spaceIndex + 1);
        }
    }
    if (patternMethod && patternMethod !== routeMethod.toUpperCase()) {
        return false;
    }
    const isWildcard = pathPattern.endsWith('/*');
    const basePattern = isWildcard ? pathPattern.slice(0, -2) : pathPattern;
    if (isWildcard) {
        return routePath.startsWith(basePattern + '/');
    }
    return routePath === basePattern;
}

/**
 * Normalize raw routes into the shared IR consumed by every format generator.
 * 将原始路由归一化为各格式生成器共用的中间表示（IR）。
 */
/** Canonical HTTP method ordering used for deterministic output. */
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'];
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
]);
/** Keys of ParamSpec consumed when building a parameter from a spec object. */
const CONSUMED_PARAM_KEYS = new Set(['description', 'required']);
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function asMeta(meta) {
    return meta && isPlainObject(meta) ? meta : {};
}
function readString(meta, key) {
    const v = meta[key];
    return typeof v === 'string' && v !== '' ? v : undefined;
}
function readTags(meta) {
    const v = meta.tags;
    if (Array.isArray(v)) {
        return v.filter((t) => typeof t === 'string');
    }
    return [];
}
function toBoolean(v) {
    return typeof v === 'boolean' ? v : undefined;
}
/**
 * Derive an operationId: explicit meta value, else `get` + path segments
 * sanitized to PascalCase (`/api/users/:userId/posts` → `getApiUsersUserIdPosts`).
 */
function deriveOperationId(method, path, explicit) {
    if (explicit && explicit !== '')
        return explicit;
    const segments = path
        .split('/')
        .filter(Boolean)
        .map(seg => {
        const cleaned = seg.replace(/^:/, '');
        return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    });
    const name = segments.join('');
    return method.toLowerCase() + (name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Root');
}
/** Build a JSON Schema for a scalar param from a ParamSpec (no schema field). */
function schemaFromParamSpec(spec) {
    const schema = {};
    if (spec.type)
        schema.type = spec.type;
    if (spec.enum)
        schema.enum = spec.enum;
    if (spec.default !== undefined)
        schema.default = spec.default;
    if (spec.example !== undefined)
        schema.example = spec.example;
    if (Object.keys(schema).length === 0)
        schema.type = 'string';
    return schema;
}
/** Keep unrecognized keys of a spec object for OpenAPI passthrough. */
function paramExtra(spec) {
    const extra = {};
    for (const [key, value] of Object.entries(spec)) {
        if (!CONSUMED_PARAM_KEYS.has(key) && !['schema', 'type', 'enum', 'default', 'example'].includes(key)) {
            extra[key] = value;
        }
    }
    return Object.keys(extra).length > 0 ? extra : undefined;
}
function defaultResponse() {
    return [{ status: 'default', description: 'OK' }];
}
/**
 * Normalize a route into an ApiOperation, resolving schemas and deriving
 * parameters. Returns undefined when the route is filtered out.
 */
async function normalizeRoute(route, options, context, usedOperationIds) {
    const method = route.method.toUpperCase();
    const path = route.path.startsWith('/') ? route.path : `/${route.path}`;
    const meta = asMeta(route.meta);
    // --- filtering ---------------------------------------------------------
    const includeTags = options.includeTags;
    const excludeTags = options.excludeTags;
    const includePaths = options.includePaths;
    const excludePaths = options.excludePaths;
    const tags = readTags(meta);
    if (includeTags && includeTags.length > 0 && !tags.some(t => includeTags.includes(t))) {
        return undefined;
    }
    if (excludeTags && excludeTags.length > 0 && tags.some(t => excludeTags.includes(t))) {
        return undefined;
    }
    if (includePaths && includePaths.length > 0 && !includePaths.some(p => matchesFilter(path, method, p))) {
        return undefined;
    }
    if (excludePaths && excludePaths.length > 0 && excludePaths.some(p => matchesFilter(path, method, p))) {
        return undefined;
    }
    // --- operation basics ----------------------------------------------------
    const summary = readString(meta, 'summary') ?? readString(meta, 'description') ?? `${method} ${path}`;
    const description = readString(meta, 'description');
    const deprecated = toBoolean(meta.deprecated) ?? false;
    const requiresAuth = toBoolean(route.requiresAuth) ?? false;
    const openapiPath = convertPath(path);
    let operationId = deriveOperationId(method, path, readString(meta, 'operationId'));
    if (usedOperationIds.has(operationId)) {
        let suffix = 2;
        while (usedOperationIds.has(`${operationId}-${suffix}`))
            suffix++;
        operationId = `${operationId}-${suffix}`;
    }
    usedOperationIds.add(operationId);
    // --- path parameters -----------------------------------------------------
    const pathParams = new Map();
    if (isPlainObject(meta.pathParams)) {
        for (const [name, spec] of Object.entries(meta.pathParams)) {
            if (isPlainObject(spec))
                pathParams.set(name, spec);
        }
    }
    const parameters = [];
    for (const name of extractPathParams(path)) {
        const spec = pathParams.get(name);
        const resolved = spec?.schema
            ? await resolveSchema(spec.schema, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} path param "${name}"`)
            : undefined;
        const paramSchema = resolved ?? (spec ? schemaFromParamSpec(spec) : { type: 'string' });
        const param = {
            name,
            in: 'path',
            required: true,
            schema: paramSchema,
        };
        if (spec?.description)
            param.description = spec.description;
        const extra = spec ? paramExtra(spec) : undefined;
        if (extra)
            Object.assign(paramSchema, extra);
        parameters.push(param);
    }
    // --- query parameters ------------------------------------------------------
    const query = meta.queryParams;
    if (isPlainObject(query)) {
        const isSchemaMap = Object.values(query).every(v => isPlainObject(v) && isPlainObject(v.schema));
        const isMap = !isSchemaMap && Object.values(query).some(v => isPlainObject(v));
        if (isMap) {
            for (const [name, rawSpec] of Object.entries(query)) {
                const spec = rawSpec;
                const resolved = spec.schema
                    ? await resolveSchema(spec.schema, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} query param "${name}"`)
                    : undefined;
                const schema = resolved ?? schemaFromParamSpec(spec);
                const param = {
                    name,
                    in: 'query',
                    required: spec.required ?? false,
                    schema,
                };
                if (spec.description)
                    param.description = spec.description;
                const extra = paramExtra(spec);
                if (extra)
                    Object.assign(schema, extra);
                parameters.push(param);
            }
        }
        else {
            // queryParams is a single JSON Schema or zod object schema describing all query params
            const schema = await resolveSchema(query, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} queryParams`);
            const props = schema?.properties;
            if (props && isPlainObject(props)) {
                const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
                for (const [name, prop] of Object.entries(props)) {
                    parameters.push({
                        name,
                        in: 'query',
                        required: required.has(name),
                        schema: isPlainObject(prop) ? prop : { type: 'string' },
                    });
                }
            }
        }
    }
    // --- request body ----------------------------------------------------------
    let requestBody;
    const rb = meta.requestBody;
    if (rb !== undefined) {
        // RequestBodySpec form: { schema, required?, description?, contentType? } —
        // recognized by the presence of a `schema` key that is itself a plain object.
        const isSpec = isPlainObject(rb) &&
            'schema' in rb &&
            isPlainObject(rb.schema);
        if (isSpec) {
            const spec = rb;
            const schema = await resolveSchema(spec.schema, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} requestBody`);
            if (schema) {
                requestBody = {
                    required: spec.required ?? true,
                    content: { [spec.contentType ?? 'application/json']: { schema } },
                };
                if (spec.description)
                    requestBody.description = spec.description;
            }
        }
        else {
            // Bare JSON Schema or zod schema form.
            const schema = await resolveSchema(rb, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} requestBody`);
            if (schema) {
                requestBody = {
                    required: true,
                    content: { 'application/json': { schema } },
                };
            }
        }
    }
    // --- responses ---------------------------------------------------------------
    let responses = defaultResponse();
    const rawResponses = meta.responses;
    if (rawResponses && isPlainObject(rawResponses)) {
        responses = [];
        for (const [status, rawSpec] of Object.entries(rawResponses)) {
            const spec = (isPlainObject(rawSpec) ? rawSpec : { description: String(rawSpec) });
            const response = {
                status,
                description: spec.description ?? 'OK',
            };
            if (spec.content && isPlainObject(spec.content)) {
                const content = {};
                for (const [media, schemaValue] of Object.entries(spec.content)) {
                    const schema = await resolveSchema(schemaValue, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} response ${status}`);
                    if (schema)
                        content[media] = { schema };
                }
                if (Object.keys(content).length > 0)
                    response.content = content;
            }
            else if (spec.schema !== undefined) {
                const schema = await resolveSchema(spec.schema, { zodToJsonSchema: context.options.zodToJsonSchema }, `${method} ${path} response ${status}`);
                if (schema)
                    response.content = { 'application/json': { schema } };
            }
            responses.push(response);
        }
        if (responses.length === 0)
            responses = defaultResponse();
    }
    // --- extra passthrough ---------------------------------------------------------
    let extra;
    for (const [key, value] of Object.entries(meta)) {
        if (!CONSUMED_META_KEYS.has(key)) {
            (extra ?? (extra = {}))[key] = value;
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
    };
}
/** True when the object looks like a zod schema (has _def / safeParse / parse). */
/**
 * Normalize raw routes into the shared IR: filter, dedupe, resolve schemas,
 * derive params, and sort deterministically.
 */
async function normalizeRoutes(routes, options) {
    const warnings = [];
    const context = {
        options: {
            sort: options.sort ?? true,
            zodToJsonSchema: options.zodToJsonSchema,
        }};
    const usedOperationIds = new Set();
    const seen = new Set();
    const operations = [];
    for (const route of routes) {
        if (route === null || typeof route !== 'object')
            continue;
        const method = String(route.method ?? '').toUpperCase();
        const path = String(route.path ?? '');
        if (!method || !path)
            continue;
        const key = `${method} ${path}`;
        if (seen.has(key)) {
            warnings.push(`Duplicate route skipped: ${key}`);
            continue;
        }
        seen.add(key);
        const operation = await normalizeRoute(route, options, context, usedOperationIds);
        if (operation)
            operations.push(operation);
    }
    if (context.options.sort) {
        operations.sort((a, b) => {
            const pathCmp = a.path.localeCompare(b.path);
            if (pathCmp !== 0)
                return pathCmp;
            return HTTP_METHODS.indexOf(a.method) -
                HTTP_METHODS.indexOf(b.method);
        });
    }
    return { operations, warnings };
}
/** Build the full ApiDoc from operations + options. */
function buildApiDoc(operations, options) {
    const protectedCount = operations.filter(o => o.requiresAuth).length;
    const tags = [...new Set(operations.flatMap(o => o.tags))].sort((a, b) => a.localeCompare(b));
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
    };
}

/**
 * OpenAPI 3.0 spec generator — produces the spec object plus JSON and YAML strings.
 * OpenAPI 3.0 规范生成器 — 输出规范对象以及 JSON/YAML 字符串。
 */
function buildParameter(param) {
    const p = {
        name: param.name,
        in: param.in,
        required: param.required,
        schema: param.schema,
    };
    if (param.description)
        p.description = param.description;
    return p;
}
/** Build the operation object for a single normalized operation. */
function buildOperation(op) {
    const operation = {
        summary: op.summary,
    };
    if (op.operationId)
        operation.operationId = op.operationId;
    if (op.description)
        operation.description = op.description;
    if (op.tags.length > 0)
        operation.tags = op.tags;
    if (op.deprecated)
        operation.deprecated = true;
    // Security: explicit per-operation override. When protected, reference the
    // bearer scheme; otherwise an empty array overrides any global security.
    operation.security = op.requiresAuth ? [{ bearerAuth: [] }] : [];
    if (op.parameters.length > 0) {
        operation.parameters = op.parameters.map(buildParameter);
    }
    if (op.requestBody) {
        const body = {
            required: op.requestBody.required,
            content: op.requestBody.content,
        };
        if (op.requestBody.description)
            body.description = op.requestBody.description;
        operation.requestBody = body;
    }
    const responses = {};
    for (const response of op.responses) {
        const r = { description: response.description };
        if (response.content)
            r.content = response.content;
        responses[response.status] = r;
    }
    operation.responses = responses;
    if (op.extra) {
        for (const [key, value] of Object.entries(op.extra)) {
            if (!(key in operation))
                operation[key] = value;
        }
    }
    return operation;
}
/** Build the full OpenAPI spec object from the normalized document. */
function buildOpenApiSpec(apiDoc) {
    var _a;
    const paths = {};
    const hasAuth = apiDoc.operations.some(op => op.requiresAuth);
    for (const op of apiDoc.operations) {
        const pathItem = (paths[_a = op.openapiPath] ?? (paths[_a] = {}));
        pathItem[op.method.toLowerCase()] = buildOperation(op);
    }
    const spec = {
        openapi: '3.0.3',
        info: {
            title: apiDoc.info.title,
            version: apiDoc.info.version,
        },
        servers: [{ url: apiDoc.baseUrl }],
        paths,
        components: {},
    };
    if (apiDoc.info.description) {
        const info = spec.info;
        info.description = apiDoc.info.description;
    }
    if (hasAuth) {
        spec.components.securitySchemes = {
            bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        };
    }
    return spec;
}
/** Serialize the spec to pretty JSON. */
function toJson(spec) {
    return JSON.stringify(spec, null, 2);
}
/** Serialize the spec to YAML (insertion-order preserving, no aliases). */
function toYaml(spec) {
    return stringify(spec, { aliasDuplicateObjects: false });
}
/** Generate the full OpenAPI artifact set for the given document. */
function generateOpenApi(apiDoc) {
    const spec = buildOpenApiSpec(apiDoc);
    return { spec, json: toJson(spec), yaml: toYaml(spec) };
}

/**
 * Group operations for HTML, Postman, and Markdown output.
 * 为 HTML、Postman、Markdown 输出提供分组逻辑。
 */
/** Deterministic ordering for groups: sort by name, 'Default' last. */
function sortGroups(groups) {
    return [...groups].sort((a, b) => {
        if (a.name === 'Default')
            return 1;
        if (b.name === 'Default')
            return -1;
        return a.name.localeCompare(b.name);
    });
}
/** Group operations by their first tag (untagged → 'Default'). */
function groupByTag(operations) {
    const groups = new Map();
    for (const op of operations) {
        const name = op.tags.length > 0 ? op.tags[0] : 'Default';
        const list = groups.get(name);
        if (list)
            list.push(op);
        else
            groups.set(name, [op]);
    }
    return sortGroups([...groups.entries()].map(([name, ops]) => ({ name, operations: ops })));
}
/** Group operations by their first path segment (root → 'Default'). */
function groupByPath(operations) {
    const groups = new Map();
    for (const op of operations) {
        const segments = op.path.split('/').filter(Boolean);
        const name = segments.length > 0 ? segments[0] : 'Default';
        const list = groups.get(name);
        if (list)
            list.push(op);
        else
            groups.set(name, [op]);
    }
    return sortGroups([...groups.entries()].map(([name, ops]) => ({ name, operations: ops })));
}
/** Group by the configured strategy. */
function groupOperations(operations, groupBy) {
    return groupBy === 'path' ? groupByPath(operations) : groupByTag(operations);
}

/**
 * Self-contained static HTML documentation generator.
 * 自包含的静态 HTML 文档生成器。
 *
 * The output is a single file with zero external resources: inline `<style>`
 * and `<script>`, system font stack, dark/light theme, search, and tag filters.
 */
/** Method badge colors (PATCH purple, HEAD/OPTIONS slate, etc.). */
const METHOD_COLORS = {
    GET: '#10b981',
    POST: '#3b82f6',
    PUT: '#f59e0b',
    DELETE: '#ef4444',
    PATCH: '#8b5cf6',
    HEAD: '#64748b',
    OPTIONS: '#64748b',
};
function esc(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
function schemaJson(schema) {
    try {
        return JSON.stringify(schema, null, 2);
    }
    catch {
        return String(schema);
    }
}
function paramTable$1(parameters) {
    if (parameters.length === 0)
        return '';
    const rows = parameters
        .map(p => `<tr><td><code>${esc(p.name)}</code></td><td>${p.in}</td><td>${p.required ? 'Yes' : 'No'}</td>` +
        `<td>${p.description ? esc(p.description) : ''}</td><td><code>${esc(JSON.stringify(p.schema))}</code></td></tr>`)
        .join('');
    return `<h4>Parameters</h4><table><thead><tr><th>Name</th><th>In</th><th>Required</th><th>Description</th><th>Schema</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function requestBodyBlock$1(op) {
    if (!op.requestBody)
        return '';
    const mediaType = Object.keys(op.requestBody.content)[0] ?? 'application/json';
    const schema = op.requestBody.content[mediaType]?.schema;
    const body = schema ? schemaJson(schema) : '{}';
    const description = op.requestBody.description
        ? `<p class="muted">${esc(op.requestBody.description)}</p>`
        : '';
    const required = op.requestBody.required ? '' : ' <span class="muted">(optional)</span>';
    return `${description}<h4>Request body${required} · <code>${esc(mediaType)}</code></h4><pre>${esc(body)}</pre>`;
}
function responsesTable$1(op) {
    const rows = op.responses
        .map(r => {
        const mediaType = r.content ? Object.keys(r.content)[0] : undefined;
        const schema = mediaType ? r.content[mediaType].schema : undefined;
        const schemaCell = schema ? `<code>${esc(JSON.stringify(schema))}</code>` : '';
        return `<tr><td>${esc(r.status)}</td><td>${esc(r.description)}</td><td>${schemaCell}</td></tr>`;
    })
        .join('');
    return `<h4>Responses</h4><table><thead><tr><th>Status</th><th>Description</th><th>Schema</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function renderOperation$1(op, group) {
    const auth = op.requiresAuth ? ' 🔒' : '';
    const deprecated = op.deprecated ? ' <span class="deprecated">deprecated</span>' : '';
    const description = op.description ? `<p class="op-desc">${esc(op.description)}</p>` : '';
    return `<details class="op" data-group="${esc(group)}" data-search="${esc(`${op.method} ${op.path} ${op.summary} ${op.description ?? ''} ${op.tags.join(' ')}`.toLowerCase())}">
  <summary><span class="row"><span class="badge" style="background:${METHOD_COLORS[op.method] ?? '#64748b'}">${op.method}</span><code class="path">${esc(op.path)}</code><span class="op-summary">${esc(op.summary)}</span>${auth}${deprecated}</span></summary>
  <div class="op-body">${description}${paramTable$1(op.parameters)}${requestBodyBlock$1(op)}${responsesTable$1(op)}</div>
</details>`;
}
const CSS = `:root{
  --bg:#ffffff;--bg-soft:#f8fafc;--bg-code:#f1f5f9;--text:#0f172a;--text-2:#475569;
  --text-3:#64748b;--border:#e2e8f0;--accent:#10b981;--accent-2:#059669;--danger:#b91c1c;
}
[data-theme="dark"]{
  --bg:#020617;--bg-soft:#0f172a;--bg-code:#0f172a;--text:#f1f5f9;--text-2:#cbd5e1;
  --text-3:#94a3b8;--border:#334155;--accent:#10b981;--accent-2:#34d399;--danger:#ef4444;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.6 system-ui,-apple-system,'Segoe UI',sans-serif}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
pre{background:var(--bg-code);border:1px solid var(--border);border-radius:6px;padding:12px;overflow-x:auto;font-size:13px;color:var(--text-2)}
a{color:var(--accent-2);text-decoration:none}
header{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--border);padding:16px 24px;display:flex;align-items:center;gap:16px;z-index:10}
header h1{font-size:18px;font-weight:600;margin:0;flex:1}
header .version{color:var(--text-3);font-size:13px}
#search{width:260px;padding:7px 12px;border:1px solid var(--border);border-radius:6px;background:var(--bg-soft);color:var(--text);font-size:14px}
#search:focus{outline:none;border-color:var(--accent)}
#theme{background:var(--bg-soft);border:1px solid var(--border);border-radius:6px;color:var(--text-2);padding:6px 10px;cursor:pointer;font-size:13px}
main{max-width:980px;margin:0 auto;padding:24px}
.stats{display:flex;gap:32px;padding:12px 0;border-bottom:1px solid var(--border);font-variant-numeric:tabular-nums}
.stats .num{font-weight:600;font-size:16px}
.stats .label{color:var(--text-3);font-size:13px}
.chips{display:flex;flex-wrap:wrap;gap:8px;padding:12px 0}
.chip{background:var(--bg-soft);border:1px solid var(--border);border-radius:999px;padding:4px 12px;font-size:13px;color:var(--text-2);cursor:pointer}
.chip.active{background:var(--accent);border-color:var(--accent);color:#fff}
section.tag{margin-top:24px;padding-top:16px;border-top:1px solid var(--border)}
section.tag h2{font-size:16px;font-weight:600;margin:0 0 4px}
section.tag .count{color:var(--text-3);font-size:13px}
.path-group{margin-top:12px}
.path-group h3{font-size:14px;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--text-2);margin:12px 0 4px}
details.op{border:1px solid var(--border);border-radius:6px;margin:6px 0;background:var(--bg-soft)}
details.op summary{cursor:pointer;padding:8px 12px;list-style:none}
details.op summary::-webkit-details-marker{display:none}
details.op[open]{background:var(--bg)}
.row{display:flex;align-items:center;gap:10px}
.badge{color:#fff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;padding:2px 8px;border-radius:6px;font-weight:600}
code.path{font-weight:600;font-size:13px}
.op-summary{color:var(--text-2);font-size:14px}
.deprecated{color:var(--danger);font-size:12px}
.op-body{padding:4px 12px 12px}
.op-body h4{margin:12px 0 6px;font-size:13px;font-weight:600;color:var(--text-2)}
.muted{color:var(--text-3);font-size:13px}
table{width:100%;border-collapse:collapse;font-size:13px;margin:4px 0 8px}
th,td{text-align:left;padding:6px 10px;border:1px solid var(--border)}
th{background:var(--bg-code);font-weight:600;color:var(--text-2)}
.empty{color:var(--text-3);padding:16px;text-align:center}
footer{padding:24px;color:var(--text-3);font-size:12px;text-align:center;border-top:1px solid var(--border);margin-top:40px}`;
const SCRIPT = `(function(){
  var api = typeof API !== 'undefined' ? API : {groups:[]};
  var activeTag = null, query = '';
  var ops = Array.prototype.slice.call(document.querySelectorAll('details.op'));
  function apply(){
    var q = query.toLowerCase();
    ops.forEach(function(op){
      var group = op.getAttribute('data-group');
      var text = op.getAttribute('data-search');
      var matchesTag = !activeTag || group === activeTag;
      var matchesQuery = !q || text.indexOf(q) !== -1;
      op.style.display = (matchesTag && matchesQuery) ? '' : 'none';
    });
    document.querySelectorAll('section.tag').forEach(function(sec){
      var group = sec.getAttribute('data-group');
      var visible = ops.some(function(op){
        return op.getAttribute('data-group') === group && op.style.display !== 'none';
      });
      sec.style.display = visible ? '' : 'none';
    });
  }
  var search = document.getElementById('search');
  if (search) search.addEventListener('input', function(){ query = search.value; apply(); });
  var chips = document.querySelectorAll('.chip');
  chips.forEach(function(chip){
    chip.addEventListener('click', function(){
      chips.forEach(function(c){ c.classList.remove('active'); });
      chip.classList.add('active');
      activeTag = chip.getAttribute('data-tag') === '__all__' ? null : chip.getAttribute('data-tag');
      apply();
    });
  });
  document.getElementById('theme').addEventListener('click', function(){
    var root = document.documentElement;
    var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('api-docs-theme', next); } catch(e){}
  });
})();`;
/** Generate the self-contained HTML document for the given ApiDoc. */
function generateHtml(apiDoc, groupBy) {
    const groups = groupOperations(apiDoc.operations, groupBy);
    const stats = apiDoc.stats;
    const data = {
        info: apiDoc.info,
        baseUrl: apiDoc.baseUrl,
        stats,
        groups,
    };
    const chips = ['<span class="chip active" data-tag="__all__">All</span>'];
    for (const tag of stats.tags) {
        chips.push(`<span class="chip" data-tag="${esc(tag)}">${esc(tag)}</span>`);
    }
    const sections = groups
        .map(group => {
        const body = group.operations
            .map(op => renderOperation$1(op, group.name))
            .join('');
        return `<section class="tag" data-group="${esc(group.name)}"><h2>${esc(group.name)}</h2>` +
            `<div class="count">${group.operations.length} endpoint${group.operations.length === 1 ? '' : 's'}</div>` +
            `<div class="path-group">${body}</div></section>`;
    })
        .join('');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(apiDoc.info.title)} — API Documentation</title>
<meta name="description" content="API documentation for ${esc(apiDoc.info.title)}">
<style>${CSS}</style>
</head>
<body data-theme="light">
<header>
  <h1>${esc(apiDoc.info.title)} <span class="version">v${esc(apiDoc.info.version)}</span></h1>
  <input id="search" type="search" placeholder="Search endpoints…" aria-label="Search endpoints">
  <button id="theme" type="button">Toggle theme</button>
</header>
<main>
  <div class="stats">
    <div><div class="num">${stats.total}</div><div class="label">Endpoints</div></div>
    <div><div class="num">${stats.public}</div><div class="label">Public</div></div>
    <div><div class="num">${stats.protected}</div><div class="label">Protected</div></div>
  </div>
  <div class="chips">${chips.join('')}</div>
  ${sections}
</main>
<footer>Base URL: <code>${esc(apiDoc.baseUrl)}</code> · Generated with @chaeco/auto-api-docs</footer>
<script>const API = ${JSON.stringify(data).replace(/</g, '\\u003c')};</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

/**
 * Postman Collection v2.1 generator.
 * Postman Collection v2.1 生成器。
 */
const POSTMAN_SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
function buildUrl(op) {
    const segments = op.path.split('/').filter(Boolean);
    const pathParams = op.parameters.filter(p => p.in === 'path');
    const queryParams = op.parameters.filter(p => p.in === 'query');
    const url = {
        raw: `{{baseUrl}}${op.path}`,
        host: ['{{baseUrl}}'],
        path: segments,
    };
    if (pathParams.length > 0) {
        url.variable = pathParams.map(p => ({
            key: p.name,
            value: '',
            description: p.description,
        }));
    }
    if (queryParams.length > 0) {
        url.query = queryParams.map(p => ({
            key: p.name,
            value: '',
            description: p.description,
            disabled: !p.required,
        }));
    }
    return url;
}
/** Best-effort example payload: prefer the schema's example/default, else the schema itself. */
function examplePayload(schema) {
    if (schema.example !== undefined)
        return schema.example;
    if (schema.default !== undefined)
        return schema.default;
    return schema;
}
function buildRequest(op) {
    const request = {
        method: op.method,
        header: [],
        url: buildUrl(op),
    };
    if (op.requiresAuth) {
        request.auth = {
            type: 'bearer',
            bearer: [{ key: 'token', value: '{{token}}', type: 'string' }],
        };
    }
    if (op.requestBody) {
        const mediaType = Object.keys(op.requestBody.content)[0] ?? 'application/json';
        const schema = op.requestBody.content[mediaType]?.schema;
        request.header.push({ key: 'Content-Type', value: mediaType });
        request.body = {
            mode: 'raw',
            raw: schema ? JSON.stringify(examplePayload(schema), null, 2) : '{}',
            options: { raw: { language: 'json' } },
        };
    }
    return request;
}
function buildItem(op) {
    return {
        name: op.summary !== `${op.method} ${op.path}` ? op.summary : `${op.method} ${op.path}`,
        request: buildRequest(op),
    };
}
/** Build the full Postman collection v2.1 object. */
function buildPostmanCollection(apiDoc, groupBy) {
    const groups = groupOperations(apiDoc.operations, groupBy);
    const collection = {
        info: {
            name: apiDoc.info.title,
            schema: POSTMAN_SCHEMA,
            version: apiDoc.info.version,
        },
        variable: [
            { key: 'baseUrl', value: apiDoc.baseUrl, type: 'string' },
            { key: 'token', value: '', type: 'string' },
        ],
        item: groups.map(group => ({
            name: group.name,
            item: group.operations.map(buildItem),
        })),
    };
    if (apiDoc.info.description) {
        collection.info.description = apiDoc.info.description;
    }
    return collection;
}
/** Generate the Postman collection JSON string for the given document. */
function generatePostman(apiDoc, groupBy) {
    const collection = buildPostmanCollection(apiDoc, groupBy);
    return { collection, json: JSON.stringify(collection, null, 2) };
}

/**
 * Markdown documentation generator.
 * Markdown 文档生成器。
 */
function schemaText(schema) {
    try {
        return JSON.stringify(schema);
    }
    catch {
        return String(schema);
    }
}
function paramTable(parameters) {
    if (parameters.length === 0)
        return '';
    const rows = parameters
        .map(p => `| ${p.name} | ${p.in} | ${p.required ? 'Yes' : 'No'} | ${p.description ?? ''} | \`${schemaText(p.schema)}\` |`)
        .join('\n');
    return `\n| Name | In | Required | Description | Schema |\n| --- | --- | --- | --- | --- |\n${rows}\n`;
}
function requestBodyBlock(op) {
    if (!op.requestBody)
        return '';
    const mediaType = Object.keys(op.requestBody.content)[0] ?? 'application/json';
    const schema = op.requestBody.content[mediaType]?.schema;
    const body = schema ? JSON.stringify(schema, null, 2) : '{}';
    const description = op.requestBody.description ? `\n*${op.requestBody.description}*\n` : '';
    const required = op.requestBody.required ? '' : ' *(optional)*';
    return `${description}\n**Request body**${required} (\`${mediaType}\`):\n\n\`\`\`json\n${body}\n\`\`\`\n`;
}
function responsesTable(op) {
    const rows = op.responses
        .map(r => {
        const content = r.content;
        const mediaType = content ? Object.keys(content)[0] : undefined;
        const schema = mediaType ? content[mediaType].schema : undefined;
        const schemaCell = schema ? `\`${schemaText(schema)}\`` : '';
        return `| ${r.status} | ${r.description} | ${schemaCell} |`;
    })
        .join('\n');
    return `\n| Status | Description | Schema |\n| --- | --- | --- |\n${rows}\n`;
}
function methodHeading(op) {
    const deprecated = op.deprecated ? ' ~~(deprecated)~~' : '';
    const auth = op.requiresAuth ? ' 🔒' : '';
    return `#### \`${op.method} ${op.path}\`${deprecated}${auth}\n`;
}
function renderOperation(op) {
    const parts = [methodHeading(op)];
    if (op.summary !== `${op.method} ${op.path}`)
        parts.push(`> ${op.summary}\n`);
    if (op.description)
        parts.push(`${op.description}\n`);
    const params = paramTable(op.parameters);
    if (params)
        parts.push(`**Parameters:**${params}\n`);
    const body = requestBodyBlock(op);
    if (body)
        parts.push(body);
    parts.push(`**Responses:**${responsesTable(op)}\n`);
    return parts.join('\n');
}
function slugify(text) {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
/** Generate the Markdown document for the given ApiDoc. */
function generateMarkdown(apiDoc, groupBy) {
    const groups = groupOperations(apiDoc.operations, groupBy);
    const lines = [];
    lines.push(`# ${apiDoc.info.title}`);
    lines.push('');
    if (apiDoc.info.description) {
        lines.push(apiDoc.info.description);
        lines.push('');
    }
    lines.push(`*Total ${apiDoc.stats.total} · Public ${apiDoc.stats.public} · Protected ${apiDoc.stats.protected}*`);
    lines.push('');
    lines.push(`Base URL: \`${apiDoc.baseUrl}\``);
    lines.push('');
    // Table of contents
    lines.push('## Contents');
    lines.push('');
    for (const group of groups) {
        lines.push(`- [${group.name}](#${slugify(group.name)})`);
    }
    lines.push('');
    for (const group of groups) {
        lines.push(`## ${group.name}`);
        lines.push('');
        for (const op of group.operations) {
            lines.push(renderOperation(op));
        }
    }
    return lines.join('\n');
}

/**
 * `generateApiDocs` — pure in-memory documentation generator.
 * 纯内存文档生成器。
 *
 * Accepts an app-like object carrying `app.$routes.all` (as written by
 * `@chaeco/auto-router`) or a bare RouteInfo[], and returns write-ready
 * artifacts for the requested formats.
 */
function isAppLike(input) {
    return (input !== null &&
        typeof input === 'object' &&
        !Array.isArray(input) &&
        ('$routes' in input || !('method' in input)));
}
function isRegistry(routes) {
    return (routes !== null &&
        typeof routes === 'object' &&
        Array.isArray(routes.all));
}
/** Extract the RouteInfo[] from an app-like object or bare array. */
function extractRoutes(input) {
    // Bare array is always a route list — never treat it as an app-like object,
    // regardless of its element shapes.
    if (Array.isArray(input))
        return input;
    if (isAppLike(input)) {
        const $routes = input.$routes;
        return isRegistry($routes) ? $routes.all : undefined;
    }
    return input;
}
/**
 * Generate API documentation artifacts.
 *
 * @param input   An app-like object with `$routes.all`, or a bare RouteInfo[].
 * @param options Shared generator options (title, version, baseUrl, filters, formats).
 */
async function generateApiDocs(input, options = {}) {
    const routes = extractRoutes(input);
    if (!routes || routes.length === 0) {
        throw new Error('auto-api-docs: no routes found. Run autoRouter()/staticAutoRouter() first, ' +
            'or pass a RouteInfo[] to generateApiDocs().');
    }
    const { operations, warnings } = await normalizeRoutes(routes, options);
    const apiDoc = buildApiDoc(operations, options);
    const formats = options.formats;
    // When `formats` is provided it acts as an allowlist — only the explicitly
    // truthy formats are generated. When omitted, all four are produced.
    const wantOpenapi = formats ? (formats.openapi ?? false) : true;
    const wantHtml = formats ? (formats.html ?? false) : true;
    const wantPostman = formats ? (formats.postman ?? false) : true;
    const wantMarkdown = formats ? (formats.markdown ?? false) : true;
    const groupBy = options.groupBy ?? 'tag';
    const result = { warnings };
    if (wantOpenapi) {
        const openapi = generateOpenApi(apiDoc);
        result.openapi = { json: openapi.json, yaml: openapi.yaml };
        result.openapiSpec = openapi.spec;
    }
    if (wantHtml) {
        result.html = generateHtml(apiDoc, groupBy);
    }
    if (wantPostman) {
        const postman = generatePostman(apiDoc, groupBy);
        result.postman = postman.json;
        result.postmanCollection = postman.collection;
    }
    if (wantMarkdown) {
        result.markdown = generateMarkdown(apiDoc, groupBy);
    }
    return result;
}

/**
 * Write generated artifacts to disk.
 * 将生成的产物写入磁盘。
 */
/**
 * Write the requested outputs into `outDir`. Mirrors auto-router's plugin
 * conventions: a format is enabled by default at its conventional filename;
 * `outputs` can disable it (`false`) or point it at a custom path.
 */
function writeApiDocs(docs, outputs, outDir, log) {
    const absoluteOut = resolve(outDir);
    mkdirSync(absoluteOut, { recursive: true });
    const written = [];
    const write = (path, content) => {
        writeFileSync(path, content, 'utf-8');
        written.push(path);
        log('info', `   📄 ${path}`);
    };
    // --- OpenAPI (json + yaml) -------------------------------------------------
    const openapi = outputs.openapi;
    if (openapi !== false && docs.openapi) {
        const jsonContent = docs.openapi.json;
        const yamlContent = docs.openapi.yaml;
        // Resolve per-file path: explicit string path, false → skip, default → convention.
        const resolveOpenapiFile = (key, defaultValue, content) => {
            const sub = openapi && typeof openapi === 'object' ? openapi[key] : undefined;
            if (sub === false)
                return;
            const path = typeof sub === 'string' ? resolve(absoluteOut, sub) : join(absoluteOut, defaultValue);
            write(path, content);
        };
        resolveOpenapiFile('json', 'openapi.json', jsonContent);
        resolveOpenapiFile('yaml', 'openapi.yaml', yamlContent);
    }
    // --- html / postman / markdown (single file each) -----------------------------
    const singles = [
        { key: 'html', defaultName: 'index.html' },
        { key: 'postman', defaultName: 'postman-collection.json' },
        { key: 'markdown', defaultName: 'api.md' },
    ];
    for (const { key, defaultName } of singles) {
        const value = outputs[key];
        if (value === false)
            continue;
        const content = docs[key];
        if (content === undefined)
            continue;
        const path = typeof value === 'string' ? resolve(absoluteOut, value) : join(absoluteOut, defaultName);
        write(path, content);
    }
    return { files: written };
}

/**
 * Logger — same contract as @chaeco/auto-router's internal logger.
 * 日志工具，契约与 @chaeco/auto-router 内部一致。
 */
function createLogger(onLog, logging) {
    return (level, message) => {
        if (onLog) {
            onLog(level, message);
            return;
        }
        if (!logging)
            return;
        if (level === 'info')
            console.log(message);
        else if (level === 'warn')
            console.warn(message);
        else
            console.error(message);
    };
}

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
function autoApiDocs(options = {}) {
    const outDir = options.outDir ?? './docs';
    const outputs = options.outputs ?? {};
    const logging = options.logging ?? true;
    const log = createLogger(options.onLog, logging);
    return async function (app) {
        if (!app) {
            throw new Error('Auto API docs plugin requires an application instance');
        }
        const $routes = app.$routes;
        if (!$routes || !Array.isArray($routes.all)) {
            throw new Error('auto-api-docs: app.$routes.all is missing. Run autoRouter()/staticAutoRouter() ' +
                'before autoApiDocs(), or pass routes directly to generateApiDocs().');
        }
        log('info', `🔄 Generating API documentation from ${$routes.all.length} routes…`);
        const docs = await generateApiDocs(app, options);
        const result = writeApiDocs(docs, outputs, outDir, log);
        const written = result.files;
        const formats = [
            docs.openapi && 'openapi',
            docs.html && 'html',
            docs.postman && 'postman',
            docs.markdown && 'markdown',
        ].filter((f) => Boolean(f));
        const tags = [...new Set($routes.all.flatMap(r => {
                const t = r.meta?.tags;
                return Array.isArray(t) ? t.filter((x) => typeof x === 'string') : [];
            }))];
        log('info', `📋 API documentation generated:`);
        log('info', `   Total: ${$routes.all.length} endpoints`);
        log('info', `   Formats: ${formats.join(', ')}`);
        if (tags.length > 0)
            log('info', `   Tags: ${tags.join(', ')}`);
        log('info', `   Output: ${outDir} (${written.length} file${written.length === 1 ? '' : 's'})`);
    };
}

export { autoApiDocs, generateApiDocs };
//# sourceMappingURL=index.js.map
