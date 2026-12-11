import { stringify } from 'yaml';
import { mkdirSync, writeFileSync } from 'fs';
import { resolve, join, dirname } from 'path';

/**
 * Path helpers: framework-style paths → OpenAPI-style paths, plus path-parameter
 * name extraction.
 * 路径工具：框架风格路径 → OpenAPI 风格路径，以及路径参数名提取。
 *
 * Supported parameter syntaxes / 支持的参数写法：
 * - Express/Koa: `:id`, optional `:id?`, constrained `:id(\d+)`
 * - OpenAPI/other frameworks: `{id}` (left untouched)
 * - Wildcards: `*` (mapped to `{wildcard}`)
 */
/** Matches `:name`, `:name?` and `:name(regex)` in one pass. */
const PARAM_RE = /:(\w+)(?:\([^)]*\))?\??/g;
/** Matches already-OpenAPI-style `{name}` parameters. */
const BRACE_PARAM_RE = /\{(\w+)\}/g;
function unique(names) {
    return [...new Set(names)];
}
/**
 * Convert a framework-style path to OpenAPI style, e.g.
 * `/api/users/:id` → `/api/users/{id}`, `/api/u/:id?` → `/api/u/{id}`,
 * `/api/u/:id(\d+)` → `/api/u/{id}`. Already-braced paths pass through.
 */
function convertPath(path) {
    return path
        .replace(PARAM_RE, (_match, name) => `{${name}}`)
        .replace(/\*+/g, '{wildcard}');
}
/**
 * Extract parameter names in order, e.g.
 * `/api/:userId/posts/:postId` → `['userId', 'postId']`.
 * Accepts both `:param` and `{param}` spellings; duplicates are collapsed.
 */
function extractPathParams(path) {
    const params = [];
    for (const match of path.matchAll(PARAM_RE))
        params.push(match[1]);
    for (const match of path.matchAll(BRACE_PARAM_RE))
        params.push(match[1]);
    if (/\*/.test(path))
        params.push('wildcard');
    return unique(params);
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
    // Named export in ESM, but CJS interop can expose the callable as `default`.
    const convert = typeof mod.zodToJsonSchema === 'function' ? mod.zodToJsonSchema : mod.default;
    if (typeof convert !== 'function') {
        throw new Error('zod-to-json-schema did not expose a zodToJsonSchema() function');
    }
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
            const converted = options.zodToJsonSchema(value);
            // A converter that returns a promise/string/null would poison the whole
            // document; fail at the injection point with the offending location.
            if (converted === null || typeof converted !== 'object' || Array.isArray(converted)) {
                throw new TypeError(`auto-api-docs: options.zodToJsonSchema returned ${converted === null ? 'null' : typeof converted} ` +
                    `for ${label}; it must return a JSON Schema object.`);
            }
            return converted;
        }
        try {
            return await loadZodToJsonSchema(value);
        }
        catch (error) {
            // The converter may be missing *or* fail (e.g. a zod major mismatch);
            // surfacing the cause turns a confusing failure into a fixable one.
            const reason = error instanceof Error && error.message ? ` Reason: ${error.message}` : '';
            throw new Error(`auto-api-docs: ${label} is a zod schema, but zod-to-json-schema is not installed ` +
                `or could not convert it. Install it in your project (npm install zod zod-to-json-schema), ` +
                `or pass options.zodToJsonSchema to autoApiDocs() / generateApiDocs().${reason}`);
        }
    }
    return value;
}

/**
 * HTTP method helpers shared by normalization and filtering.
 * 归一化与过滤共用的 HTTP 方法工具。
 *
 * A single source of truth: the method order used for deterministic sorting and
 * the set used to recognise `'GET /api/users'` filter patterns.
 */
/** Canonical HTTP method ordering used for deterministic output. */
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'TRACE'];
const METHOD_SET = new Set(HTTP_METHODS);
/** True when `value` (any case) is one of the canonical HTTP methods. */
function isHttpMethod(value) {
    return METHOD_SET.has(value.toUpperCase());
}
/**
 * Sort rank for a method. Unknown/extension methods (TRACE, PROPFIND, …) rank
 * after the canonical ones so they never jump ahead of GET due to `-1`.
 */
function methodRank(method) {
    const index = HTTP_METHODS.indexOf(method.toUpperCase());
    return index === -1 ? HTTP_METHODS.length : index;
}
/**
 * Locale-independent string comparison.
 *
 * `String.prototype.localeCompare` depends on the runtime's default locale, so
 * it can order `'Z' < 'a'` on one machine and `'a' < 'Z'` on another. Output is
 * documented as deterministic, so compare by code unit instead.
 */
function compareStrings(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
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
 * - Exact match: '/api/users' matches only '/api/users' (a trailing slash is ignored)
 * - Wildcard suffix: '/api/admin/*' matches '/api/admin/foo' and '/api/admin/foo/bar',
 *   but NOT '/api/admin' itself.
 */
/** Ignore one trailing slash so '/api/users' and '/api/users/' are equivalent. */
function trimTrailingSlash(path) {
    return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}
function matchesFilter(routePath, routeMethod, rawPattern) {
    // Patterns often come from config/env; tolerate surrounding whitespace.
    const pattern = rawPattern.trim();
    let patternMethod;
    let pathPattern = pattern;
    const spaceIndex = pattern.indexOf(' ');
    if (spaceIndex !== -1) {
        const maybeMethod = pattern.slice(0, spaceIndex);
        if (isHttpMethod(maybeMethod)) {
            patternMethod = maybeMethod.toUpperCase();
            pathPattern = pattern.slice(spaceIndex + 1).trim();
        }
    }
    if (patternMethod && patternMethod !== routeMethod.toUpperCase()) {
        return false;
    }
    // Route paths in the registry are framework-style (`:id`); accept the
    // OpenAPI-style (`{id}`) spelling in patterns too.
    const frameworkPattern = pathPattern.replace(/\{(\w+)\}/g, ':$1');
    const normalizedPath = trimTrailingSlash(routePath);
    const normalizedPattern = trimTrailingSlash(frameworkPattern);
    const isWildcard = normalizedPattern.endsWith('/*');
    const basePattern = isWildcard ? normalizedPattern.slice(0, -2) : normalizedPattern;
    if (isWildcard) {
        return normalizedPath.startsWith(basePattern + '/');
    }
    return normalizedPath === basePattern;
}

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
/** Resolve a local JSON pointer (`#/a/b`) against a schema root. */
function resolvePointer(root, ref) {
    const path = ref.slice(2);
    if (path === '')
        return root;
    let current = root;
    for (const rawToken of path.split('/')) {
        const token = rawToken.replace(/~1/g, '/').replace(/~0/g, '~');
        if (current === null || typeof current !== 'object')
            return undefined;
        current = current[token];
        if (current === undefined)
            return undefined;
    }
    return current;
}
function lastToken(ref) {
    const parts = ref.split('/');
    const raw = parts[parts.length - 1] ?? '';
    const decoded = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    const cleaned = decoded.replace(/[^\w]+/g, ' ').trim();
    const pascal = cleaned
        .split(' ')
        .filter(Boolean)
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join('');
    return pascal || 'Schema';
}
function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
}
/**
 * Rewrite local `$ref`s inside `schema` into `#/components/schemas/...`
 * references, registering the targets in `registry`.
 *
 * `schema` is cloned; the caller's object is never mutated.
 */
function liftLocalRefs(schema, registry, warnings) {
    let clone;
    try {
        clone = deepClone(schema);
    }
    catch {
        // Not JSON-serializable (e.g. a converter returned live functions) — leave as-is.
        return schema;
    }
    // `$schema` is a JSON Schema dialect marker, not part of the OpenAPI 3.0
    // Schema Object; several validators reject it.
    delete clone.$schema;
    const componentsByName = new Map(); // JSON of target -> component name
    const queue = [clone];
    const visited = new Set();
    while (queue.length > 0) {
        const node = queue.pop();
        if (node === null || typeof node !== 'object')
            continue;
        if (visited.has(node))
            continue;
        visited.add(node);
        if (Array.isArray(node)) {
            queue.push(...node);
            continue;
        }
        const record = node;
        const ref = record.$ref;
        if (typeof ref === 'string' && ref.startsWith('#/') && !ref.startsWith('#/components/')) {
            const target = resolvePointer(clone, ref);
            if (target !== undefined && target !== null && typeof target === 'object') {
                const key = safeStringify(target) ?? ref;
                let name = componentsByName.get(key);
                if (name === undefined) {
                    name = uniqueName(lastToken(ref), registry);
                    componentsByName.set(key, name);
                    registry.set(name, target);
                }
                record.$ref = `#/components/schemas/${name}`;
            }
            else {
                warnings?.push(`Could not resolve schema $ref "${ref}"; it was left unchanged.`);
            }
        }
        for (const value of Object.values(record)) {
            if (value !== null && typeof value === 'object')
                queue.push(value);
        }
    }
    return clone;
}
function safeStringify(value) {
    try {
        return JSON.stringify(value);
    }
    catch {
        return undefined;
    }
}
function uniqueName(base, registry) {
    if (!registry.has(base))
        return base;
    let suffix = 2;
    while (registry.has(`${base}-${suffix}`))
        suffix++;
    return `${base}-${suffix}`;
}
/** Create a fresh registry for one generated document. */
function createSchemaRegistry() {
    return new Map();
}

/**
 * Normalize raw routes into the shared IR consumed by every format generator.
 * 将原始路由归一化为各格式生成器共用的中间表示（IR）。
 *
 * The module is split into one builder per concern (path params, query params,
 * request body, responses, extensions) so each rule is testable in isolation
 * and `normalizeRoute` stays a readable orchestration step.
 */
/**
 * Keys of ApiRouteMeta consumed by normalization — excluded from `extra`
 * passthrough. `requiresAuth` may live on the route object (auto-router <0.4)
 * or in meta (0.4+ removed route classification), so it must never leak into
 * the OpenAPI operation object.
 */
const CONSUMED_META_KEYS = new Set([
    'summary',
    'description',
    'tags',
    'operationId',
    'deprecated',
    'requiresAuth',
    'requestBody',
    'queryParams',
    'pathParams',
    'responses',
]);
/** Keys of ParamSpec consumed when building a parameter from a spec object. */
const CONSUMED_PARAM_KEYS = new Set([
    'description',
    'required',
    'schema',
    'type',
    'enum',
    'default',
    'example',
]);
/**
 * Keys that must never be copied from author metadata / param specs.
 * A JSON-parsed `{"__proto__": …}` is an own enumerable property, so plain
 * assignment would rewrite the target's prototype.
 */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function isPlainObject$1(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function asMeta(meta) {
    return meta && isPlainObject$1(meta) ? meta : {};
}
function readString(meta, key) {
    const v = meta[key];
    return typeof v === 'string' && v !== '' ? v : undefined;
}
function readTags(meta) {
    const v = meta.tags;
    if (!Array.isArray(v))
        return [];
    return v.filter((t) => typeof t === 'string' && t !== '');
}
function toBoolean(v) {
    return typeof v === 'boolean' ? v : undefined;
}
/**
 * Extension keys (`x-…`) are the only meta keys passed through to the OpenAPI
 * operation object. Arbitrary keys would emit a document that strict validators
 * reject, and names such as `parameters`/`security` conflict with derived
 * fields, so anything else is dropped with a warning.
 */
function isExtensionKey(key) {
    return key.startsWith('x-') && !UNSAFE_KEYS.has(key);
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
        const cleaned = seg.replace(/^[:\s]+/, '').replace(/[^\w-]/g, '');
        return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    })
        .filter(Boolean);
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
/** Keep unrecognized keys of a spec object for parameter passthrough. */
function paramExtra(spec) {
    const extra = {};
    for (const [key, value] of Object.entries(spec)) {
        if (!CONSUMED_PARAM_KEYS.has(key) && !UNSAFE_KEYS.has(key)) {
            extra[key] = value;
        }
    }
    return Object.keys(extra).length > 0 ? extra : undefined;
}
/**
 * True when a `queryParams` value is a single schema describing all query
 * parameters rather than a `name → ParamSpec` map.
 *
 * The discriminator must be structural: a param map is object-valued at every
 * key, while a JSON Schema has scalar markers (`type`, `$ref`) or schema
 * container markers (`properties`, `required`, `allOf`, …). A query parameter
 * literally named `type` is a real-world case, so `type` only counts as a
 * schema marker when its value is a string.
 */
function looksLikeQuerySchema(value) {
    if (isZodSchema(value))
        return true;
    if (!isPlainObject$1(value))
        return false;
    if (typeof value.type === 'string')
        return true;
    if (typeof value.$ref === 'string')
        return true;
    if (isPlainObject$1(value.properties))
        return true;
    if (Array.isArray(value.required) && value.required.every(v => typeof v === 'string'))
        return true;
    if (Array.isArray(value.allOf) || Array.isArray(value.anyOf) || Array.isArray(value.oneOf))
        return true;
    return false;
}
function defaultResponse() {
    return [{ status: 'default', description: 'OK' }];
}
/**
 * OpenAPI 3.0 response keys: a 3-digit status, a range wildcard (`2XX`), or
 * `default`. Anything else would fail validation, so it is reported.
 */
function isValidResponseStatus(status) {
    return /^default$/i.test(status) || /^[1-5](\d{2}|XX)$/i.test(status);
}
/** Sort status codes numerically ascending with 'default' last. */
function compareStatus(a, b) {
    const aNum = /^\d+$/.test(a) ? Number(a) : Number.MAX_SAFE_INTEGER;
    const bNum = /^\d+$/.test(b) ? Number(b) : Number.MAX_SAFE_INTEGER;
    if (aNum !== bNum)
        return aNum - bNum;
    return compareStrings(a, b);
}
/** Build path parameters from the path template, enriched by `meta.pathParams`. */
async function buildPathParameters(method, path, meta, resolve) {
    const specs = new Map();
    if (isPlainObject$1(meta.pathParams)) {
        for (const [name, rawSpec] of Object.entries(meta.pathParams)) {
            if (UNSAFE_KEYS.has(name))
                continue;
            // A bare zod schema is accepted as shorthand for `{ schema }`.
            if (isZodSchema(rawSpec))
                specs.set(name, { schema: rawSpec });
            else if (isPlainObject$1(rawSpec))
                specs.set(name, rawSpec);
        }
    }
    const parameters = [];
    for (const name of extractPathParams(path)) {
        const spec = specs.get(name);
        const resolved = spec?.schema
            ? await resolve(spec.schema, `${method} ${path} path param "${name}"`)
            : undefined;
        const fallback = resolved ?? (spec ? schemaFromParamSpec(spec) : { type: 'string' });
        // Clone: the author's JSON Schema objects may be shared between routes, and
        // `extra` is merged in below. Never mutate caller-owned objects.
        const schema = { ...fallback };
        const extra = spec ? paramExtra(spec) : undefined;
        if (extra)
            Object.assign(schema, extra);
        const param = { name, in: 'path', required: true, schema };
        if (spec?.description)
            param.description = spec.description;
        parameters.push(param);
    }
    return parameters;
}
/** Build query parameters from either a param map or a single object schema. */
async function buildQueryParameters(method, path, meta, resolve, context) {
    const query = meta.queryParams;
    if (!isPlainObject$1(query) && !isZodSchema(query))
        return [];
    const parameters = [];
    if (looksLikeQuerySchema(query)) {
        const schema = await resolve(query, `${method} ${path} queryParams`);
        const props = schema?.properties;
        if (!props || !isPlainObject$1(props)) {
            context.warnings.push(`Query params for ${method} ${path} look like a schema but have no "properties"; none were emitted.`);
            return parameters;
        }
        const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
        for (const [name, prop] of Object.entries(props)) {
            if (UNSAFE_KEYS.has(name))
                continue;
            parameters.push({
                name,
                in: 'query',
                required: required.has(name),
                schema: isPlainObject$1(prop) ? prop : { type: 'string' },
            });
        }
        return parameters;
    }
    for (const [name, rawSpec] of Object.entries(query)) {
        if (UNSAFE_KEYS.has(name))
            continue;
        let spec;
        if (isZodSchema(rawSpec)) {
            // A bare zod schema is accepted as shorthand for `{ schema }`.
            spec = { schema: rawSpec };
        }
        else if (isPlainObject$1(rawSpec)) {
            spec = rawSpec;
        }
        else {
            context.warnings.push(`Query param "${name}" on ${method} ${path} is not an object spec and was skipped.`);
            continue;
        }
        const resolved = spec.schema
            ? await resolve(spec.schema, `${method} ${path} query param "${name}"`)
            : undefined;
        const schema = { ...(resolved ?? schemaFromParamSpec(spec)) };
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
    return parameters;
}
/** Build the request body from either a `RequestBodySpec` or a bare schema. */
async function buildRequestBody(method, path, meta, resolve) {
    const rb = meta.requestBody;
    if (rb === undefined)
        return undefined;
    // RequestBodySpec form: { schema, required?, description?, contentType? } —
    // recognized by a `schema` key that is itself an object/zod schema.
    const isSpec = isPlainObject$1(rb) &&
        'schema' in rb &&
        (isPlainObject$1(rb.schema) ||
            isZodSchema(rb.schema));
    if (isSpec) {
        const spec = rb;
        const schema = await resolve(spec.schema, `${method} ${path} requestBody`);
        if (!schema)
            return undefined;
        const body = {
            required: spec.required ?? true,
            content: { [spec.contentType ?? 'application/json']: { schema } },
        };
        if (spec.description)
            body.description = spec.description;
        return body;
    }
    // Bare JSON Schema or zod schema form.
    const schema = await resolve(rb, `${method} ${path} requestBody`);
    if (!schema)
        return undefined;
    return { required: true, content: { 'application/json': { schema } } };
}
/** Build responses from `meta.responses`, falling back to a generic `default`. */
async function buildResponses(method, path, meta, resolve, context) {
    const rawResponses = meta.responses;
    if (!rawResponses || !isPlainObject$1(rawResponses))
        return defaultResponse();
    const responses = [];
    for (const [rawStatus, rawSpec] of Object.entries(rawResponses)) {
        const status = rawStatus.trim();
        if (!isValidResponseStatus(status)) {
            context.warnings.push(`Response status "${rawStatus}" on ${method} ${path} is not a valid OpenAPI status code; it was emitted as-is.`);
        }
        const spec = (isPlainObject$1(rawSpec) ? rawSpec : { description: String(rawSpec) });
        const response = { status, description: spec.description ?? 'OK' };
        if (spec.content && isPlainObject$1(spec.content)) {
            const content = {};
            for (const [media, schemaValue] of Object.entries(spec.content)) {
                const schema = await resolve(schemaValue, `${method} ${path} response ${status}`);
                if (schema)
                    content[media] = { schema };
            }
            if (Object.keys(content).length > 0)
                response.content = content;
        }
        else if (spec.schema !== undefined) {
            const schema = await resolve(spec.schema, `${method} ${path} response ${status}`);
            if (schema)
                response.content = { 'application/json': { schema } };
        }
        responses.push(response);
    }
    return responses.length > 0 ? responses.sort((a, b) => compareStatus(a.status, b.status)) : defaultResponse();
}
/** Collect `x-…` extension keys; remember everything else for one warning. */
function collectExtra(meta, context) {
    let extra;
    for (const [key, value] of Object.entries(meta)) {
        if (CONSUMED_META_KEYS.has(key))
            continue;
        if (isExtensionKey(key)) {
            (extra ??= {})[key] = value;
        }
        else {
            context.unknownMetaKeys.add(key);
        }
    }
    return extra;
}
/**
 * Normalize a route into an ApiOperation, resolving schemas and deriving
 * parameters. Returns undefined when the route is filtered out.
 */
async function normalizeRoute(route, options, context, usedOperationIds) {
    const method = route.method.trim().toUpperCase();
    const rawPath = route.path.trim();
    const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const meta = asMeta(route.meta);
    if (!matchesTagFilters(meta, options))
        return undefined;
    if (!matchesPathFilters(path, method, options))
        return undefined;
    const summary = readString(meta, 'summary') ?? readString(meta, 'description') ?? `${method} ${path}`;
    const description = readString(meta, 'description');
    const deprecated = toBoolean(meta.deprecated) ?? false;
    // auto-router resolves auth onto the route; bare RouteInfo[] consumers may
    // only declare it in meta. Accept both, route-level wins.
    const requiresAuth = toBoolean(route.requiresAuth) ?? toBoolean(meta.requiresAuth) ?? false;
    const openapiPath = convertPath(path);
    let operationId = deriveOperationId(method, path, readString(meta, 'operationId'));
    if (usedOperationIds.has(operationId)) {
        let suffix = 2;
        while (usedOperationIds.has(`${operationId}-${suffix}`))
            suffix++;
        operationId = `${operationId}-${suffix}`;
    }
    usedOperationIds.add(operationId);
    const schemaOptions = { zodToJsonSchema: context.options.zodToJsonSchema };
    const resolve = async (value, label) => {
        const resolved = await resolveSchema(value, schemaOptions, label);
        return resolved ? liftLocalRefs(resolved, context.schemas, context.warnings) : undefined;
    };
    const parameters = [
        ...(await buildPathParameters(method, path, meta, resolve)),
        ...(await buildQueryParameters(method, path, meta, resolve, context)),
    ];
    return {
        method,
        path,
        openapiPath,
        summary,
        description: description && description !== summary ? description : undefined,
        tags: readTags(meta),
        operationId,
        deprecated,
        requiresAuth,
        parameters,
        requestBody: await buildRequestBody(method, path, meta, resolve),
        responses: await buildResponses(method, path, meta, resolve, context),
        extra: collectExtra(meta, context),
    };
}
function matchesTagFilters(meta, options) {
    const tags = readTags(meta);
    const include = options.includeTags;
    const exclude = options.excludeTags;
    if (include && include.length > 0 && !tags.some(t => include.includes(t)))
        return false;
    if (exclude && exclude.length > 0 && tags.some(t => exclude.includes(t)))
        return false;
    return true;
}
function matchesPathFilters(path, method, options) {
    const include = options.includePaths;
    const exclude = options.excludePaths;
    if (include && include.length > 0 && !include.some(p => matchesFilter(path, method, p)))
        return false;
    if (exclude && exclude.length > 0 && exclude.some(p => matchesFilter(path, method, p)))
        return false;
    return true;
}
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
        },
        warnings,
        unknownMetaKeys: new Set(),
        schemas: createSchemaRegistry(),
    };
    const usedOperationIds = new Set();
    const seen = new Set();
    const seenOpenapi = new Map();
    const operations = [];
    for (const route of routes) {
        if (route === null || typeof route !== 'object') {
            warnings.push('Skipped a route entry that is not an object.');
            continue;
        }
        if (typeof route.method !== 'string' || typeof route.path !== 'string') {
            warnings.push('Skipped a route entry without a string `method`/`path`.');
            continue;
        }
        const method = route.method.trim().toUpperCase();
        const path = route.path.trim();
        if (!method || !path) {
            warnings.push('Skipped a route with an empty method or path.');
            continue;
        }
        if (!isHttpMethod(method)) {
            warnings.push(`Non-standard HTTP method "${method}" on ${path}; it is emitted as-is but may not be valid OpenAPI.`);
        }
        const key = `${method} ${path}`;
        if (seen.has(key)) {
            warnings.push(`Duplicate route skipped: ${key}`);
            continue;
        }
        seen.add(key);
        const operation = await normalizeRoute(route, options, context, usedOperationIds);
        if (!operation)
            continue;
        // Two different framework paths can normalize to the same OpenAPI path
        // (`/users/:id` and `/users/{id}`). The spec can hold only one operation,
        // so surface it instead of silently dropping data later.
        const openapiKey = `${method} ${operation.openapiPath}`;
        const previous = seenOpenapi.get(openapiKey);
        if (previous) {
            warnings.push(`Route "${key}" collides with "${previous}" after OpenAPI path conversion ` +
                `(both become ${openapiKey}); only the first is emitted in the OpenAPI spec.`);
        }
        else {
            seenOpenapi.set(openapiKey, key);
        }
        operations.push(operation);
    }
    if (context.unknownMetaKeys.size > 0) {
        warnings.push(`Meta keys not valid on an OpenAPI operation were dropped: ${[...context.unknownMetaKeys]
            .sort(compareStrings)
            .join(', ')}. Prefix them with "x-" to emit them as extensions.`);
    }
    if (context.options.sort) {
        operations.sort((a, b) => compareStrings(a.path, b.path) || methodRank(a.method) - methodRank(b.method));
    }
    const schemas = {};
    for (const [name, schema] of context.schemas)
        schemas[name] = schema;
    return { operations, warnings, schemas };
}
/** `'https://api.test/'` → `'https://api.test'`; empty → the localhost default. */
function normalizeBaseUrl(value) {
    const trimmed = value?.trim();
    if (!trimmed)
        return 'http://localhost:3000';
    const stripped = trimmed.replace(/\/+$/, '');
    return stripped === '' ? 'http://localhost:3000' : stripped;
}
/** Empty/whitespace title and version would emit an invalid OpenAPI `info`. */
function normalizeInfo(options) {
    return {
        title: options.title?.trim() || 'API Documentation',
        version: options.version?.trim() || '1.0.0',
        description: options.description?.trim() || undefined,
    };
}
/** Build the full ApiDoc from operations + options (+ lifted schemas). */
function buildApiDoc(operations, options, schemas) {
    const protectedCount = operations.filter(o => o.requiresAuth).length;
    const tags = [...new Set(operations.flatMap(o => o.tags))].sort(compareStrings);
    return {
        info: normalizeInfo(options),
        baseUrl: normalizeBaseUrl(options.baseUrl),
        operations,
        schemas: schemas && Object.keys(schemas).length > 0 ? schemas : undefined,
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
/**
 * Build the full OpenAPI spec object from the normalized document.
 *
 * Paths that normalize to the same `openapiPath` are reported by the
 * normalizer; here the first operation wins so output stays deterministic.
 */
function buildOpenApiSpec(apiDoc) {
    const paths = {};
    const hasAuth = apiDoc.operations.some(op => op.requiresAuth);
    for (const op of apiDoc.operations) {
        const pathItem = (paths[op.openapiPath] ??= {});
        const method = op.method.toLowerCase();
        if (method in pathItem)
            continue;
        pathItem[method] = buildOperation(op);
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
    if (apiDoc.schemas) {
        // Sort by name so JSON/YAML output does not depend on route registration
        // order once operations themselves are sorted.
        const names = Object.keys(apiDoc.schemas).sort(compareStrings);
        if (names.length > 0) {
            const schemas = {};
            for (const name of names)
                schemas[name] = apiDoc.schemas[name];
            spec.components.schemas = schemas;
        }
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
            return b.name === 'Default' ? 0 : 1;
        if (b.name === 'Default')
            return -1;
        return compareStrings(a.name, b.name);
    });
}
function push(groupMap, name, op) {
    const list = groupMap.get(name);
    if (list)
        list.push(op);
    else
        groupMap.set(name, [op]);
}
/** Group operations by their first tag (untagged → 'Default'). */
function groupByTag(operations) {
    const groups = new Map();
    for (const op of operations) {
        push(groups, op.tags.length > 0 ? op.tags[0] : 'Default', op);
    }
    return sortGroups([...groups.entries()].map(([name, ops]) => ({ name, operations: ops })));
}
/**
 * Group operations by path segment (root → 'Default').
 *
 * A global router prefix (`prefix: '/api'`) would otherwise collapse every
 * endpoint into a single `api` folder, which makes the option useless. So when
 * *all* operations share the same first segment, grouping starts at the next
 * segment; a route with only the shared prefix lands in 'Default'.
 */
function groupByPath(operations) {
    const firstSegments = operations.map(op => op.path.split('/').filter(Boolean)[0] ?? '');
    const shared = firstSegments.length > 0 && firstSegments.every(seg => seg === firstSegments[0])
        ? firstSegments[0]
        : '';
    const offset = shared ? 1 : 0;
    const groups = new Map();
    for (const op of operations) {
        const segments = op.path.split('/').filter(Boolean);
        const name = segments.length > offset ? segments[offset] : 'Default';
        push(groups, name, op);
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
    const method = op.method.toUpperCase();
    const color = METHOD_COLORS[method] ?? '#64748b';
    const search = `${method} ${op.path} ${op.summary} ${op.description ?? ''} ${op.tags.join(' ')} ${op.operationId}`;
    return `<details class="op" data-group="${esc(group)}" data-search="${esc(search.toLowerCase())}">
  <summary><span class="row"><span class="badge" style="background:${color}">${method}</span><code class="path">${esc(op.path)}</code><span class="op-summary">${esc(op.summary)}</span>${auth}${deprecated}</span></summary>
  <div class="op-body">${description}${paramTable$1(op.parameters)}${requestBodyBlock$1(op)}${responsesTable$1(op)}</div>
</details>`;
}
const CSS = `:root{
  color-scheme:light;
  --bg:#ffffff;--bg-soft:#f8fafc;--bg-code:#f1f5f9;--text:#0f172a;--text-2:#475569;
  --text-3:#64748b;--border:#e2e8f0;--accent:#10b981;--accent-2:#059669;--danger:#b91c1c;
}
[data-theme="dark"]{
  color-scheme:dark;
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
details.op{border:1px solid var(--border);border-radius:6px;margin:6px 0;background:var(--bg-soft)}
details.op summary{cursor:pointer;padding:8px 12px;list-style:none}
details.op summary::-webkit-details-marker{display:none}
details.op[open]{background:var(--bg)}
.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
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
footer{padding:24px;color:var(--text-3);font-size:12px;text-align:center;border-top:1px solid var(--border);margin-top:40px}
@media (max-width:640px){
  header{flex-wrap:wrap}
  header h1{flex:1 0 100%}
  #search{width:100%}
  main{padding:16px}
}
@media print{
  header{position:static}
  #theme,#search,.chips{display:none}
  details.op{break-inside:avoid}
}`;
const SCRIPT = `(function(){
  var items = [];
  var sections = [];
  var activeTag = null, query = '';

  document.querySelectorAll('details.op').forEach(function(el){
    items.push({ el: el, group: el.getAttribute('data-group'), text: el.getAttribute('data-search') || '' });
  });
  document.querySelectorAll('section.tag').forEach(function(sec){
    sections.push({ el: sec, group: sec.getAttribute('data-group') });
  });

  var empty = document.getElementById('empty');

  function apply(){
    var q = query.trim().toLowerCase();
    var visibleByGroup = {};
    var visible = 0;

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var show = (!activeTag || item.group === activeTag) && (!q || item.text.indexOf(q) !== -1);
      item.el.style.display = show ? '' : 'none';
      if (show) { visible++; visibleByGroup[item.group] = true; }
    }

    for (var j = 0; j < sections.length; j++) {
      var sec = sections[j];
      sec.el.style.display = visibleByGroup[sec.group] ? '' : 'none';
    }

    if (empty) empty.hidden = visible !== 0;
  }

  var search = document.getElementById('search');
  if (search) {
    search.addEventListener('input', function(){ query = search.value; apply(); });
  }

  var chips = document.querySelectorAll('.chip');
  chips.forEach(function(chip){
    chip.addEventListener('click', function(){
      chips.forEach(function(c){ c.classList.remove('active'); });
      chip.classList.add('active');
      activeTag = chip.getAttribute('data-tag') === '__all__' ? null : chip.getAttribute('data-tag');
      apply();
    });
  });

  var themeButton = document.getElementById('theme');
  if (themeButton) {
    themeButton.addEventListener('click', function(){
      var root = document.documentElement;
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      themeButton.textContent = next === 'dark' ? 'Light theme' : 'Dark theme';
      try { localStorage.setItem('api-docs-theme', next); } catch(e){}
    });
    themeButton.textContent =
      document.documentElement.getAttribute('data-theme') === 'dark' ? 'Light theme' : 'Dark theme';
  }

  // Browsers may restore a previous search value on reload; sync once.
  apply();
})();`;
/**
 * Restore the persisted theme (or the OS preference) before first paint.
 * Kept inline and tiny so the page never flashes the wrong theme.
 */
const THEME_INIT = `try{var t=localStorage.getItem('api-docs-theme');document.documentElement.setAttribute('data-theme',t||(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'))}catch(e){}`;
/** Generate the self-contained HTML document for the given ApiDoc. */
function generateHtml(apiDoc, groupBy) {
    const groups = groupOperations(apiDoc.operations, groupBy);
    const stats = apiDoc.stats;
    // Chips must mirror the rendered sections. Using `stats.tags` here would add
    // chips for secondary tags that never own a section, so they filter to nothing.
    const chips = ['<span class="chip active" data-tag="__all__">All</span>'];
    for (const group of groups) {
        chips.push(`<span class="chip" data-tag="${esc(group.name)}">${esc(group.name)}</span>`);
    }
    const sections = groups
        .map(group => {
        const body = group.operations.map(op => renderOperation$1(op, group.name)).join('');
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
<meta name="color-scheme" content="light dark">
<title>${esc(apiDoc.info.title)} — API Documentation</title>
<meta name="description" content="API documentation for ${esc(apiDoc.info.title)}">
<script>${THEME_INIT}</script>
<style>${CSS}</style>
</head>
<body>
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
  <div id="empty" class="empty" hidden>No endpoints match your search.</div>
  ${sections}
</main>
<footer>Base URL: <code>${esc(apiDoc.baseUrl)}</code> · Generated with @chaeco/auto-api-docs</footer>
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
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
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
/**
 * Build a minimal example payload from a JSON Schema.
 *
 * Dumping the schema itself into the request body (the previous behaviour)
 * produced an invalid request that teaches users nothing; a schema-shaped
 * example with placeholder scalars imports cleanly and can be edited by hand.
 */
function exampleFromSchema(schema, depth = 0) {
    if (!isPlainObject(schema) || depth > 8)
        return null;
    if (schema.example !== undefined)
        return schema.example;
    if (schema.default !== undefined)
        return schema.default;
    if (Array.isArray(schema.enum) && schema.enum.length > 0)
        return schema.enum[0];
    // A union has no `type`; use the first branch so the body is not just `null`.
    const branch = Array.isArray(schema.oneOf)
        ? schema.oneOf[0]
        : Array.isArray(schema.anyOf)
            ? schema.anyOf[0]
            : undefined;
    if (isPlainObject(branch))
        return exampleFromSchema(branch, depth + 1);
    const type = schema.type ?? (isPlainObject(schema.properties) ? 'object' : undefined);
    if (type === 'object') {
        const example = {};
        const props = isPlainObject(schema.properties) ? schema.properties : {};
        for (const [name, prop] of Object.entries(props)) {
            example[name] = exampleFromSchema(prop, depth + 1);
        }
        return example;
    }
    if (type === 'array') {
        return isPlainObject(schema.items) ? [exampleFromSchema(schema.items, depth + 1)] : [];
    }
    if (type === 'integer' || type === 'number')
        return 0;
    if (type === 'boolean')
        return false;
    if (type === 'string')
        return '';
    return null;
}
/** Flatten an object schema's properties into Postman form fields. */
function formFields(schema, allowFiles) {
    if (!isPlainObject(schema))
        return [];
    const props = isPlainObject(schema.properties) ? schema.properties : {};
    const fields = [];
    for (const [key, prop] of Object.entries(props)) {
        // `format: binary` in multipart means a file picker, not a text input.
        if (allowFiles && isPlainObject(prop) && prop.format === 'binary') {
            fields.push({ key, type: 'file', src: [] });
            continue;
        }
        const value = exampleFromSchema(prop);
        // Form values are strings; nested objects/arrays stay JSON-encoded instead
        // of degrading to "[object Object]".
        const text = value === null || value === undefined
            ? ''
            : typeof value === 'object'
                ? JSON.stringify(value)
                : String(value);
        fields.push({ key, value: text, type: 'text' });
    }
    return fields;
}
/**
 * Build a Postman body for the declared media type. Form content types get
 * real form fields; JSON gets a JSON example; anything else is raw text.
 */
function buildBody(mediaType, schema) {
    const type = mediaType.toLowerCase();
    if (type.includes('json')) {
        return {
            mode: 'raw',
            raw: JSON.stringify(schema ? exampleFromSchema(schema) : {}, null, 2),
            options: { raw: { language: 'json' } },
        };
    }
    if (type === 'application/x-www-form-urlencoded') {
        return { mode: 'urlencoded', urlencoded: formFields(schema, false) };
    }
    if (type.startsWith('multipart/form-data')) {
        return { mode: 'formdata', formdata: formFields(schema, true) };
    }
    const example = exampleFromSchema(schema);
    return {
        mode: 'raw',
        raw: typeof example === 'string' ? example : '',
        options: { raw: { language: 'text' } },
    };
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
        const body = buildBody(mediaType, schema);
        // Multipart boundaries are generated by Postman; a manual header breaks them.
        if (body.mode === 'raw') {
            request.header.push({ key: 'Content-Type', value: mediaType });
        }
        request.body = body;
    }
    return request;
}
function buildItem(op) {
    const item = {
        name: op.summary,
        request: buildRequest(op),
    };
    const description = [op.description, op.deprecated ? '(deprecated)' : undefined]
        .filter(Boolean)
        .join('\n\n');
    if (description)
        item.description = description;
    return item;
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
/**
 * Make text safe inside a Markdown table cell: a literal `|` ends the cell and
 * a newline ends the row, so both must be encoded.
 */
function cell(text) {
    return text.replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|');
}
/** Escape square brackets so a tag name cannot break a link label. */
function linkLabel(text) {
    return text.replace(/([\[\]])/g, '\\$1');
}
/** Escape characters that would break a `code` span / heading. */
function code(text) {
    return text.replace(/`/g, '\\`');
}
function paramTable(parameters) {
    if (parameters.length === 0)
        return '';
    const rows = parameters
        .map(p => `| ${cell(p.name)} | ${p.in} | ${p.required ? 'Yes' : 'No'} | ${cell(p.description ?? '')} | \`${cell(schemaText(p.schema))}\` |`)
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
    return `${description}\n**Request body**${required} (\`${code(mediaType)}\`):\n\n\`\`\`json\n${body}\n\`\`\`\n`;
}
function responsesTable(op) {
    const rows = op.responses
        .map(r => {
        const content = r.content;
        const mediaType = content ? Object.keys(content)[0] : undefined;
        const schema = mediaType ? content[mediaType].schema : undefined;
        const schemaCell = schema ? `\`${cell(schemaText(schema))}\`` : '';
        return `| ${cell(r.status)} | ${cell(r.description)} | ${schemaCell} |`;
    })
        .join('\n');
    return `\n| Status | Description | Schema |\n| --- | --- | --- |\n${rows}\n`;
}
function renderOperation(op) {
    const parts = [];
    const deprecated = op.deprecated ? ' ~~(deprecated)~~' : '';
    const auth = op.requiresAuth ? ' 🔒' : '';
    parts.push(`#### \`${code(op.method)} ${code(op.path)}\`${deprecated}${auth}\n`);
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
/**
 * GitHub-style anchor slug with Unicode support, so CJK headings get a real
 * link instead of `#`. Duplicates receive a numeric suffix, matching how
 * GitHub disambiguates repeated headings.
 */
function createSlugger() {
    const counts = new Map();
    return (text) => {
        const base = text
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s-]+/gu, '')
            .trim()
            .replace(/\s+/g, '-') || 'section';
        const seen = counts.get(base) ?? 0;
        counts.set(base, seen + 1);
        return seen === 0 ? base : `${base}-${seen}`;
    };
}
/** Generate the Markdown document for the given ApiDoc. */
function generateMarkdown(apiDoc, groupBy) {
    const groups = groupOperations(apiDoc.operations, groupBy);
    const slug = createSlugger();
    // Reserve the table-of-contents heading so a tag named 'Contents' links to
    // its own heading instead of the TOC.
    slug('Contents');
    // Assign anchors from the same slugger used for the headings so the table
    // of contents always links to an existing heading.
    const anchors = new Map();
    for (const group of groups)
        anchors.set(group.name, slug(group.name));
    const lines = [];
    lines.push(`# ${apiDoc.info.title}`);
    lines.push('');
    if (apiDoc.info.description) {
        lines.push(apiDoc.info.description);
        lines.push('');
    }
    lines.push(`*Total ${apiDoc.stats.total} · Public ${apiDoc.stats.public} · Protected ${apiDoc.stats.protected}*`);
    lines.push('');
    lines.push(`Base URL: \`${code(apiDoc.baseUrl)}\``);
    lines.push('');
    // Table of contents
    lines.push('## Contents');
    lines.push('');
    for (const group of groups) {
        lines.push(`- [${linkLabel(group.name)}](#${anchors.get(group.name)})`);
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
const NO_ROUTES_MESSAGE = 'auto-api-docs: no routes found. Run autoRouter()/staticAutoRouter() first, ' +
    'or pass a RouteInfo[] to generateApiDocs().';
function isRegistry(routes) {
    return (routes !== null &&
        typeof routes === 'object' &&
        Array.isArray(routes.all));
}
/**
 * Extract the RouteInfo[] from an app-like object or bare array.
 * Throws the same user-facing error for every unusable input instead of
 * letting a non-iterable value reach the normalizer.
 */
function extractRoutes(input) {
    // Bare array is always a route list — never treat it as an app-like object,
    // regardless of its element shapes.
    if (Array.isArray(input))
        return input;
    if (input !== null && typeof input === 'object') {
        if ('$routes' in input) {
            const $routes = input.$routes;
            if (isRegistry($routes) && $routes.all.length > 0)
                return $routes.all;
            throw new Error(NO_ROUTES_MESSAGE);
        }
        // A single route object passed by mistake is the most common shape here.
        if ('method' in input || 'path' in input) {
            throw new TypeError('auto-api-docs: expected a RouteInfo[] (or an app with $routes.all) but got a single route object. ' +
                'Wrap it in an array: generateApiDocs([route]).');
        }
    }
    throw new Error(NO_ROUTES_MESSAGE);
}
/**
 * Generate API documentation artifacts.
 *
 * @param input   An app-like object with `$routes.all`, or a bare RouteInfo[].
 * @param options Shared generator options (title, version, baseUrl, filters, formats).
 */
async function generateApiDocs(input, options = {}) {
    const routes = extractRoutes(input);
    if (routes.length === 0)
        throw new Error(NO_ROUTES_MESSAGE);
    const { operations, warnings, schemas } = await normalizeRoutes(routes, options);
    if (operations.length === 0) {
        warnings.push('All routes were filtered out (includeTags/excludeTags/includePaths/excludePaths); ' +
            'the generated documents are empty.');
    }
    const apiDoc = buildApiDoc(operations, options, schemas);
    const formats = options.formats;
    // When `formats` is provided it acts as an allowlist — only the explicitly
    // truthy formats are generated. When omitted, all four are produced.
    const wantOpenapi = formats ? (formats.openapi ?? false) : true;
    const wantHtml = formats ? (formats.html ?? false) : true;
    const wantPostman = formats ? (formats.postman ?? false) : true;
    const wantMarkdown = formats ? (formats.markdown ?? false) : true;
    const groupBy = options.groupBy ?? 'tag';
    const result = { warnings, stats: apiDoc.stats };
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
    try {
        mkdirSync(absoluteOut, { recursive: true });
    }
    catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`auto-api-docs: failed to create output directory ${absoluteOut}: ${reason}`);
    }
    const written = [];
    const write = (path, content) => {
        try {
            // Custom output paths may point into a sub-directory that does not exist yet.
            // Creating it here keeps the plugin from crashing at startup.
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, content, 'utf-8');
        }
        catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            throw new Error(`auto-api-docs: failed to write ${path}: ${reason}`);
        }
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
            const path = typeof sub === 'string' && sub.trim() !== ''
                ? resolve(absoluteOut, sub)
                : join(absoluteOut, defaultValue);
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
        // An empty string is not a filename; fall back to the conventional one.
        const path = typeof value === 'string' && value.trim() !== ''
            ? resolve(absoluteOut, value)
            : join(absoluteOut, defaultName);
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
/** True when `outputs.openapi` asks for neither JSON nor YAML. */
function isOpenapiFullyDisabled(openapi) {
    return typeof openapi === 'object' && openapi !== null && openapi.json === false && openapi.yaml === false;
}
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
 *   app.extend(autoApiDocs({ outputs: { html: './docs/api.html' } }))
 */
function autoApiDocs(options = {}) {
    // `outDir: ''` would resolve to the project root and scatter five files there.
    const outDir = options.outDir?.trim() ? options.outDir.trim() : './docs';
    const outputs = options.outputs ?? {};
    const logging = options.logging ?? true;
    const log = createLogger(options.onLog, logging);
    // Only generate what will actually be written. Generating four formats and
    // throwing three away wastes YAML/HTML serialization on every startup.
    const formats = options.formats ?? {
        openapi: outputs.openapi !== false && !isOpenapiFullyDisabled(outputs.openapi),
        html: outputs.html !== false,
        postman: outputs.postman !== false,
        markdown: outputs.markdown !== false,
    };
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
        const docs = await generateApiDocs(app, { ...options, formats });
        for (const warning of docs.warnings) {
            log('warn', `   ⚠️  ${warning}`);
        }
        const result = writeApiDocs(docs, outputs, outDir, log);
        const written = result.files;
        const builtFormats = [
            docs.openapi && 'openapi',
            docs.html && 'html',
            docs.postman && 'postman',
            docs.markdown && 'markdown',
        ].filter((f) => Boolean(f));
        const { stats } = docs;
        log('info', `📋 API documentation generated:`);
        log('info', `   Total: ${stats.total} endpoints (${stats.public} public, ${stats.protected} protected)`);
        log('info', `   Formats: ${builtFormats.join(', ')}`);
        if (stats.tags.length > 0)
            log('info', `   Tags: ${stats.tags.join(', ')}`);
        log('info', `   Output: ${outDir} (${written.length} file${written.length === 1 ? '' : 's'})`);
        if (written.length === 0) {
            log('warn', '   ⚠️  No files were written — every format is disabled in `outputs`.');
        }
    };
}

export { HTTP_METHODS, autoApiDocs, buildApiDoc, buildOpenApiSpec, buildPostmanCollection, convertPath, createSchemaRegistry, extractPathParams, generateApiDocs, generateHtml, generateMarkdown, generateOpenApi, generatePostman, groupByPath, groupByTag, groupOperations, isZodSchema, liftLocalRefs, matchesFilter, normalizeRoutes, resolveSchema, toJson, toYaml };
//# sourceMappingURL=index.js.map
