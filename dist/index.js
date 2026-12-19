import { parse, stringify } from 'yaml';
import { realpath, stat, readFile } from 'node:fs/promises';
import { extname, resolve as resolve$2, dirname, relative, sep, isAbsolute } from 'node:path';
import { existsSync, statSync, mkdirSync, writeFileSync, realpathSync, lstatSync } from 'fs';
import { resolve as resolve$3, join as join$1, dirname as dirname$1, sep as sep$1, basename } from 'path';
import { createHash } from 'node:crypto';

function record(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function objectAt(value, at) {
    if (!record(value))
        throw new TypeError('auto-api-docs: expected an object at ' + at);
    return value;
}
function securityAt(value, at) {
    if (!Array.isArray(value) || value.some(entry => !record(entry) ||
        Object.values(entry).some(scopes => !Array.isArray(scopes) || scopes.some(s => typeof s !== 'string')))) {
        throw new TypeError('auto-api-docs: expected an array of security requirements at ' + at);
    }
    return value;
}
/** Alternatives include anonymous access if any requirement is the empty object. */
function needsAuth(security) {
    return security.length > 0 && security.every(entry => Object.keys(entry).length > 0);
}
function serversAt(value, at) {
    if (!Array.isArray(value))
        throw new TypeError('auto-api-docs: expected a server array at ' + at);
    value.forEach((item, index) => {
        if (!record(item) || typeof item.url !== 'string' || !item.url.trim()) {
            throw new TypeError('auto-api-docs: expected a server URL at ' + at + '/' + index);
        }
        if (item.variables !== undefined) {
            for (const [key, variable] of Object.entries(objectAt(item.variables, at + '/variables'))) {
                if (!record(variable) || typeof variable.default !== 'string') {
                    throw new TypeError('auto-api-docs: missing server variable default at ' + at + '/variables/' + key);
                }
            }
        }
    });
    return value;
}
function serverUrl(server) {
    return server.url.replace(/\{([^}]+)\}/g, (token, key) => server.variables?.[key]?.default ?? token);
}
function examplesAt(value, at) {
    const data = value;
    if (data.examples !== undefined) {
        if (data.example !== undefined)
            throw new TypeError('auto-api-docs: use example or examples, not both at ' + at);
        const examples = objectAt(data.examples, at + '/examples');
        for (const [name, item] of Object.entries(examples)) {
            objectAt(item, at + '/examples/' + name);
        }
        return { examples: examples };
    }
    return data.example !== undefined ? { example: data.example } : {};
}
/** Read a local JSON Pointer without traversing inherited object properties. */
function pointer$1(root, ref) {
    if (ref === '#')
        return root;
    if (!ref.startsWith('#/'))
        return undefined;
    let cursor = root;
    let path;
    try {
        path = decodeURIComponent(ref.slice(2));
    }
    catch {
        return undefined;
    }
    for (const raw of path.split('/')) {
        if (/~(?![01])/.test(raw))
            return undefined;
        const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
        if (!cursor || typeof cursor !== 'object' || !Object.hasOwn(cursor, key))
            return undefined;
        cursor = cursor[key];
    }
    return cursor;
}
function fieldsExcept(record, keys) {
    return Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));
}

const maps = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']);
const skip = new Set(['example', 'examples', 'default', 'enum', 'const']);
function contractWarnings(doc, warnings) {
    const seen = new Set();
    const components = { ...doc.components, schemas: doc.schemas };
    function visit(node, at, map = false) {
        if (!node || typeof node !== 'object' || seen.has(node))
            return;
        seen.add(node);
        if (record(node) && !map) {
            if (typeof node.$id === 'string')
                return; // the schema declares its own resolution scope
            const ref = node.$ref;
            if (typeof ref === 'string') {
                if (!ref.startsWith('#')) {
                    warnings.push(at + ': external schema reference retained; no network or file lookup performed.');
                }
                else if (ref.startsWith('#/components/') && pointer$1({ components }, ref) === undefined) {
                    warnings.push(at + ': unresolved schema reference ' + ref);
                }
            }
        }
        for (const [key, item] of Object.entries(node)) {
            if (!map && (skip.has(key) || key.startsWith('x-')))
                continue;
            visit(item, at + '/' + key, !map && maps.has(key));
        }
    }
    function checkSecurity(requirements, at) {
        for (const entry of requirements ?? []) {
            for (const name of Object.keys(entry)) {
                if (!Object.hasOwn(doc.securitySchemes ?? {}, name))
                    warnings.push(at + ': undefined security scheme ' + name);
            }
        }
    }
    checkSecurity(doc.security, '#/security');
    visit(doc.schemas, '#/components/schemas', true);
    for (const [key, scheme] of Object.entries(doc.securitySchemes ?? {})) {
        if (!record(scheme))
            throw new TypeError('auto-api-docs: expected a security scheme at ' + key);
        if (!['apiKey', 'http', 'oauth2', 'openIdConnect', 'mutualTLS'].includes(String(scheme.type))) {
            warnings.push('#/components/securitySchemes/' + key + ': unknown scheme type retained as metadata.');
        }
    }
    for (const op of doc.operations) {
        const label = op.method + ' ' + op.openapiPath;
        if (op.security !== doc.security)
            checkSecurity(op.security, label);
        for (const match of op.openapiPath.matchAll(/\{([^{}]+)\}/g)) {
            if (!op.parameters.some(p => p.name === match[1] && p.in === 'path')) {
                warnings.push(label + ': missing path parameter ' + match[1]);
            }
        }
        for (const p of op.parameters)
            visit(p.schema, label + '/' + p.in + '/' + p.name);
        for (const [type, media] of Object.entries(op.requestBody?.content ?? {})) {
            visit(media.schema, label + '/requestBody/' + type);
        }
        for (const response of op.responses) {
            for (const [type, media] of Object.entries(response.content ?? {})) {
                visit(media.schema, label + '/responses/' + response.status + '/' + type);
            }
        }
    }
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
 * Sort rank for a method. Unknown/extension methods (PROPFIND, …) rank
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
/** Use Postman/framework notation without altering wildcard filter suffixes. */
function toColonPath(path) {
    return path.replace(BRACE_PARAM_RE, ':$1');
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
    // Canonicalize first so braces and stars inside constraints cannot become
    // phantom parameters, and mixed path syntaxes retain first-appearance order.
    const names = new Set();
    for (const match of convertPath(path).matchAll(BRACE_PARAM_RE))
        names.add(match[1]);
    return [...names];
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
    // A bare route array can use OpenAPI braces on either side of the match.
    // Do not turn the filter's trailing wildcard into a named path parameter.
    const normalizedPath = trimTrailingSlash(toColonPath(routePath));
    const normalizedPattern = trimTrailingSlash(toColonPath(pathPattern));
    const isWildcard = normalizedPattern.endsWith('/*');
    const basePattern = isWildcard ? normalizedPattern.slice(0, -2) : normalizedPattern;
    if (isWildcard) {
        return normalizedPath.length > basePattern.length + 1 && normalizedPath.startsWith(basePattern + '/');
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
        if (current === null || typeof current !== 'object' || !Object.hasOwn(current, token))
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
    const literalMaps = new Set();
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
        const ref = literalMaps.has(node) ? undefined : record.$ref;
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
        for (const [key, value] of Object.entries(record)) {
            if (!literalMaps.has(node)) {
                if (['example', 'examples', 'enum', 'default', 'const'].includes(key))
                    continue;
                if (['properties', 'patternProperties', '$defs', 'definitions'].includes(key))
                    literalMaps.add(value);
            }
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
    'headerParams',
    'cookieParams',
    'security',
    'servers',
    'callbacks',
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
    'examples',
    'style',
    'explode',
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
function applyParamSpec(param, spec) {
    if (!spec)
        return;
    if (spec.description)
        param.description = spec.description;
    if (spec.style !== undefined)
        param.style = spec.style;
    if (spec.explode !== undefined)
        param.explode = spec.explode;
    if (spec.examples || spec.schema)
        Object.assign(param, examplesAt(spec, param.name));
}
async function resolveContent(source, label, resolve) {
    const entries = [];
    for (const [media, raw] of Object.entries(source)) {
        const item = objectAt(raw, label + ' ' + media);
        const wrapped = !isZodSchema(item) && isPlainObject$1(item.schema);
        const schema = await resolve((wrapped ? item.schema : item), label + ' ' + media);
        if (schema) {
            const result = { schema };
            if (wrapped) {
                Object.assign(result, examplesAt(item, label));
                if (isPlainObject$1(item.encoding))
                    result.encoding = item.encoding;
            }
            entries.push([media, result]);
        }
    }
    return Object.fromEntries(entries);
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
        applyParamSpec(param, spec);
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
        applyParamSpec(param, spec);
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
    if (isPlainObject$1(rb) && isPlainObject$1(rb.content) && !isZodSchema(rb)) {
        const content = await resolveContent(rb.content, method + ' ' + path + ' requestBody', resolve);
        if (!Object.keys(content).length)
            throw new TypeError('auto-api-docs: empty request content on ' + path);
        return { required: rb.required !== false, description: readString(rb, 'description'), content };
    }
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
            content: { [spec.contentType ?? 'application/json']: { schema, ...examplesAt(spec, path) } },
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
            const content = await resolveContent(spec.content, method + ' ' + path + ' response ' + status, resolve);
            if (Object.keys(content).length > 0)
                response.content = content;
        }
        else if (spec.schema !== undefined) {
            const schema = await resolve(spec.schema, `${method} ${path} response ${status}`);
            if (schema)
                response.content = { 'application/json': { schema, ...examplesAt(spec, path) } };
        }
        if (spec.headers)
            response.headers = objectAt(spec.headers, path + '/headers');
        if (spec.links)
            response.links = objectAt(spec.links, path + '/links');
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
async function normalizeRoute(route, options, context, operationId) {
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
    // Older registries set a route-level flag. It takes precedence over the
    // documentation-only metadata used with current routers.
    const flag = toBoolean(route.requiresAuth) ?? toBoolean(meta.requiresAuth);
    let security;
    if (flag !== undefined) {
        security = flag ? [{ bearerAuth: [] }] : [];
    }
    else if (meta.security !== undefined || options.security !== undefined) {
        security = securityAt(meta.security ?? options.security, method + ' ' + path + '/security');
    }
    const requiresAuth = security ? needsAuth(security) : false;
    const openapiPath = convertPath(path);
    const schemaOptions = { zodToJsonSchema: context.options.zodToJsonSchema };
    const resolve = async (value, label) => {
        const resolved = await resolveSchema(value, schemaOptions, label);
        if (!resolved)
            return undefined;
        const modern = options.openapiVersion === '3.1.0';
        if (modern && resolved.$id)
            return structuredClone(resolved);
        const schema = liftLocalRefs(resolved, context.schemas, context.warnings);
        if (modern && resolved.$schema !== undefined)
            schema.$schema = resolved.$schema;
        return schema;
    };
    const parameters = [
        ...(await buildPathParameters(method, path, meta, resolve)),
        ...(await buildQueryParameters(method, path, meta, resolve, context)),
    ];
    for (const location of ['header', 'cookie']) {
        const map = meta[location + 'Params'];
        if (!map)
            continue;
        for (const [name, raw] of Object.entries(objectAt(map, path + '/' + location))) {
            const spec = isZodSchema(raw) ? { schema: raw } : objectAt(raw, name);
            const schema = spec.schema ? await resolve(spec.schema, path + ' ' + name) : schemaFromParamSpec(spec);
            const param = { name, in: location, required: spec.required ?? false, schema: schema ?? {} };
            applyParamSpec(param, spec);
            parameters.push(param);
        }
    }
    return {
        ...(security && { security }),
        ...(meta.callbacks !== undefined && { callbacks: objectAt(meta.callbacks, path + '/callbacks') }),
        ...(meta.servers !== undefined && { servers: serversAt(meta.servers, path + '/servers') }),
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
    const declared = options.components?.schemas;
    if (declared !== undefined) {
        for (const [name, schema] of Object.entries(objectAt(declared, 'components/schemas'))) {
            context.schemas.set(name, objectAt(schema, 'components/schemas/' + name));
        }
    }
    const candidates = [];
    const seen = new Set();
    const operations = [];
    for (const route of routes) {
        if (route === null || typeof route !== 'object') {
            warnings.push('Skipped a route entry that is not an object.');
            continue;
        }
        if (!('path' in route) && 'pattern' in route && 'handler' in route) {
            throw new TypeError('auto-api-docs: a Worker dispatch manifest is not a documentation source. Pass { method, path, meta } descriptors or import an OpenAPI contract instead.');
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
        candidates.push({ route, method, id: '', path: path.startsWith('/') ? path : '/' + path, explicit: readString(asMeta(route.meta), 'operationId') });
    }
    // SDK member names belong to the whole source, not a filtered view or the input iteration order.
    const namingOrder = [...candidates].sort((a, b) => Number(Boolean(b.explicit)) - Number(Boolean(a.explicit)) ||
        compareStrings(a.path, b.path) || compareStrings(a.method, b.method));
    const owners = new Map();
    for (const candidate of namingOrder) {
        const { method, path, explicit } = candidate;
        const base = deriveOperationId(method, path, explicit);
        const label = method + ' ' + path;
        if (explicit && owners.has(base)) {
            throw new TypeError('auto-api-docs: duplicate explicit operationId "' + base + '" on ' + owners.get(base) + ' and ' + label + '. Use unique names before generating the SDK.');
        }
        let id = base;
        let suffix = 2;
        while (owners.has(id))
            id = base + '-' + suffix++;
        if (id !== base)
            warnings.push('Derived operationId collision for ' + label + ': using "' + id + '". Set explicit names for a stable SDK.');
        owners.set(id, label);
        candidate.id = id;
    }
    for (const { route, id } of candidates) {
        const operation = await normalizeRoute(route, options, context, id);
        if (!operation)
            continue;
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
    // The renderer keeps the first operation in the final order. Report that
    // same winner even if sorting moved a framework path ahead of a braced one.
    const seenOpenapi = new Map();
    for (const operation of operations) {
        const key = `${operation.method} ${operation.path}`;
        const openapiKey = `${operation.method} ${operation.openapiPath}`;
        const previous = seenOpenapi.get(openapiKey);
        if (previous) {
            warnings.push(`Route "${key}" collides with "${previous}" after OpenAPI path conversion ` +
                `(both become ${openapiKey}); only the first is emitted in the OpenAPI spec.`);
        }
        else {
            seenOpenapi.set(openapiKey, key);
        }
    }
    const schemas = Object.fromEntries(context.schemas);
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
        ...(options.description?.trim() && { description: options.description.trim() }),
    };
}
/** Build the full ApiDoc from operations + options (+ lifted schemas). */
function buildApiDoc(operations, options, schemas) {
    const protectedCount = operations.filter(o => o.requiresAuth).length;
    const tags = [...new Set(operations.flatMap(o => o.tags))].sort(compareStrings);
    const servers = options.servers && serversAt(options.servers, 'servers');
    // A legacy baseUrl may mirror the default environment but must not
    // silently point Postman and the HTML workbench at different hosts.
    const primary = servers?.length ? serverUrl(servers[0]).replace(/\/+$/, '') || '/' : '/';
    if (options.baseUrl?.trim() && servers && (options.baseUrl.trim().replace(/\/+$/, '') || '/') !== primary) {
        throw new TypeError('auto-api-docs: either omit baseUrl or match the first server URL');
    }
    const schemes = {
        ...objectAt(options.components?.securitySchemes ?? {}, 'components/securitySchemes'),
        ...options.securitySchemes,
    };
    const bearer = operations.some(op => op.security
        ? op.security.some(entry => Object.hasOwn(entry, 'bearerAuth'))
        : op.requiresAuth);
    if (bearer && !schemes.bearerAuth)
        schemes.bearerAuth = { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' };
    if (options.openapiVersion !== undefined && !['3.0.3', '3.1.0'].includes(options.openapiVersion)) {
        throw new TypeError('auto-api-docs: use openapiVersion 3.0.3 or 3.1.0');
    }
    if (options.webhooks && options.openapiVersion !== '3.1.0') {
        throw new TypeError('auto-api-docs: webhooks require openapiVersion 3.1.0');
    }
    return {
        ...(options.openapiVersion && { openapiVersion: options.openapiVersion }),
        ...(servers && { servers }),
        ...(options.security && { security: securityAt(options.security, 'security') }),
        ...(options.components && { components: options.components }),
        ...(Object.keys(schemes).length > 0 && { securitySchemes: schemes }),
        ...(options.webhooks && { webhooks: options.webhooks }),
        info: normalizeInfo(options),
        baseUrl: servers ? primary : normalizeBaseUrl(options.baseUrl),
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
 * Trusted OpenAPI 3.0/3.1 input. Import is data-only: no URLs are fetched,
 * callback paths never become executable endpoints, and examples stay data.
 */
function parseDocument(input, at) {
    if (typeof input !== 'string')
        return objectAt(structuredClone(input), at);
    try {
        return objectAt(parse(input, { maxAliasCount: 50, uniqueKeys: true }), at);
    }
    catch (error) {
        const reason = error instanceof Error ? error.message.split('\n')[0] : 'malformed input';
        throw new TypeError('auto-api-docs: invalid JSON/YAML at ' + at + ': ' + reason);
    }
}
/** Dereference containers, but retain schema pointers so recursive types stay finite. */
function resolve$1(value, at, ctx) {
    let item = objectAt(value, at);
    const seen = new Set();
    while (item.$ref !== undefined) {
        const ref = item.$ref;
        if (typeof ref !== 'string' || !ref.startsWith('#/')) {
            throw new TypeError('auto-api-docs: expected a bundled local reference at ' + at);
        }
        if (seen.has(ref))
            throw new TypeError('auto-api-docs: cyclic container reference at ' + at);
        seen.add(ref);
        const target = pointer$1(ctx.root, ref);
        if (!record(target))
            throw new TypeError('auto-api-docs: unresolved reference ' + ref + ' at ' + at);
        const overrides = ctx.version.startsWith('3.1.') ? fieldsExcept(item, ['$ref']) : {};
        item = { ...target, ...overrides };
    }
    return item;
}
function readExamples(item, at, ctx) {
    const data = examplesAt(item, at);
    if (data.examples) {
        data.examples = Object.fromEntries(Object.entries(data.examples).map(([name, value]) => [
            name, resolve$1(value, at + '/examples/' + name, ctx),
        ]));
    }
    return data;
}
function schemaAt(value, at, ctx) {
    if (typeof value === 'boolean' && ctx.version.startsWith('3.1.')) {
        return value ? {} : { not: {} };
    }
    return objectAt(value, at);
}
function contentAt(value, at, ctx) {
    const entries = Object.entries(objectAt(value, at));
    if (!entries.length)
        ctx.warnings.push(at + ': no media types declared.');
    return Object.fromEntries(entries.map(([media, raw]) => {
        const item = objectAt(raw, at + '/' + media);
        return [media, {
                ...item,
                schema: item.schema === undefined ? {} : schemaAt(item.schema, at + '/' + media + '/schema', ctx),
                ...readExamples(item, at + '/' + media, ctx),
            }];
    }));
}
function parametersAt(value, at, ctx) {
    if (value === undefined)
        return [];
    if (!Array.isArray(value))
        throw new TypeError('auto-api-docs: expected a parameter array at ' + at);
    const seen = new Set();
    return value.map((raw, i) => {
        const path = at + '/' + i;
        const item = resolve$1(raw, path, ctx);
        const name = item.name;
        const location = item.in;
        if (typeof name !== 'string' || !name || (location !== 'path' && location !== 'query' &&
            location !== 'header' && location !== 'cookie'))
            throw new TypeError('auto-api-docs: invalid parameter at ' + path);
        if (seen.has(location + ':' + name))
            throw new TypeError('auto-api-docs: duplicate parameter at ' + path);
        seen.add(location + ':' + name);
        if (location === 'path' && item.required !== true)
            ctx.warnings.push(path + ': path parameters must be required.');
        if (item.content !== undefined && item.schema !== undefined)
            throw new TypeError('auto-api-docs: parameter has both content and schema at ' + path);
        let schema = item.schema;
        if (item.content !== undefined) {
            const types = Object.values(contentAt(item.content, path + '/content', ctx));
            if (types.length !== 1)
                throw new TypeError('auto-api-docs: exactly one parameter content type required at ' + path);
            schema = types[0].schema;
            ctx.warnings.push(path + ': parameter content retained; interactive clients use the schema, not a custom serializer.');
        }
        if (schema === undefined)
            throw new TypeError('auto-api-docs: missing parameter schema at ' + path);
        const extra = fieldsExcept(item, ['name', 'in', 'required', 'schema', 'style', 'explode', 'description', 'example', 'examples']);
        return {
            name, in: location, required: location === 'path' || item.required === true,
            schema: schemaAt(schema, path + '/schema', ctx),
            ...(typeof item.description === 'string' && { description: item.description }),
            ...(typeof item.style === 'string' && { style: item.style }),
            ...(typeof item.explode === 'boolean' && { explode: item.explode }),
            ...readExamples(item, path, ctx),
            ...(Object.keys(extra).length && { extra }),
        };
    });
}
function readBody(value, at, ctx) {
    const item = resolve$1(value, at, ctx);
    return {
        required: item.required === true,
        ...(typeof item.description === 'string' && { description: item.description }),
        content: contentAt(item.content, at + '/content', ctx),
        extra: fieldsExcept(item, ['required', 'description', 'content']),
    };
}
function responsesAt(value, at, ctx) {
    const entries = Object.entries(objectAt(value, at)).filter(([name]) => !name.startsWith('x-'));
    if (!entries.length)
        throw new TypeError('auto-api-docs: missing responses at ' + at);
    return entries.map(([status, raw]) => {
        const path = at + '/' + status;
        const response = resolve$1(raw, path, ctx);
        if (!/^(default|[1-5](?:[0-9]{2}|XX))$/.test(status))
            ctx.warnings.push(path + ': unsupported response status.');
        if (typeof response.description !== 'string')
            throw new TypeError('auto-api-docs: expected response description at ' + path);
        return {
            status, description: response.description,
            ...(response.content !== undefined && { content: contentAt(response.content, path + '/content', ctx) }),
            ...(response.headers !== undefined && { headers: objectAt(response.headers, path + '/headers') }),
            ...(response.links !== undefined && { links: objectAt(response.links, path + '/links') }),
            extra: fieldsExcept(response, ['description', 'content', 'headers', 'links']),
        };
    });
}
function operationsAt(path, value, ctx, security, pathMetadata) {
    const prefix = '#/paths/' + path.replace(/~/g, '~0').replace(/\//g, '~1');
    const pathItem = resolve$1(value, prefix, ctx);
    const inherited = parametersAt(pathItem.parameters, prefix + '/parameters', ctx);
    const servers = pathItem.servers !== undefined ? serversAt(pathItem.servers, prefix + '/servers') : undefined;
    const ops = [];
    const other = [];
    for (const [verb, raw] of Object.entries(pathItem)) {
        if (verb === 'parameters')
            continue;
        const at = prefix + '/' + verb;
        if (!isHttpMethod(verb)) {
            if (!['description', 'summary', 'servers'].includes(verb) && !verb.startsWith('x-')) {
                ctx.warnings.push(at + ': unrecognized path field preserved but not rendered.');
            }
            other.push([verb, raw]);
            continue;
        }
        const item = objectAt(raw, at);
        const method = verb.toUpperCase();
        const params = new Map(inherited.map(p => [p.in + ':' + p.name, p]));
        for (const p of parametersAt(item.parameters, at + '/parameters', ctx))
            params.set(p.in + ':' + p.name, p);
        const auth = item.security === undefined ? security : securityAt(item.security, at + '/security');
        const endpoints = item.servers !== undefined ? serversAt(item.servers, at + '/servers') : servers;
        const id = typeof item.operationId === 'string' && item.operationId ? item.operationId :
            verb.toLowerCase() + '_' + (path.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root');
        const tags = item.tags === undefined ? [] : item.tags;
        if (!Array.isArray(tags) || tags.some(tag => typeof tag !== 'string')) {
            throw new TypeError('auto-api-docs: invalid tags at ' + at);
        }
        const extra = fieldsExcept(item, ['summary', 'description', 'tags', 'operationId', 'deprecated', 'parameters',
            'requestBody', 'responses', 'security', 'servers', 'callbacks']);
        for (const key of Object.keys(extra)) {
            if (key !== 'externalDocs' && !key.startsWith('x-'))
                ctx.warnings.push(at + '/' + key + ': unknown operation field preserved.');
        }
        const extensions = Object.fromEntries(Object.entries(objectAt(item.responses, at + '/responses')).filter(([key]) => key.startsWith('x-')));
        ops.push({
            method, path, openapiPath: path, operationId: id, tags, deprecated: item.deprecated === true,
            summary: typeof item.summary === 'string' ? item.summary : method + ' ' + path,
            ...(typeof item.description === 'string' && { description: item.description }),
            parameters: [...params.values()], security: auth, requiresAuth: needsAuth(auth),
            ...(endpoints && { servers: endpoints }),
            ...(item.callbacks !== undefined && { callbacks: objectAt(item.callbacks, at + '/callbacks') }),
            ...(item.requestBody !== undefined && { requestBody: readBody(item.requestBody, at + '/requestBody', ctx) }),
            responses: responsesAt(item.responses, at + '/responses', ctx),
            ...(Object.keys(extensions).length && { responseExtensions: extensions }),
            ...(Object.keys(extra).length && { extra }),
        });
    }
    if (!ops.length && pathItem.parameters)
        other.push(['parameters', pathItem.parameters]);
    if (other.length || !ops.length)
        pathMetadata[path] = Object.fromEntries(other);
    return ops;
}
/** Import a parsed object, raw YAML or JSON. This function never reads files or contacts servers. */
function importOpenApi(input) {
    const root = parseDocument(input, 'OpenAPI document');
    const version = root.openapi;
    if (typeof version !== 'string' || !/^3\.(?:0|1)\.\d+$/.test(version)) {
        throw new TypeError('auto-api-docs: expected openapi 3.0.x or 3.1.x at #/openapi');
    }
    const ctx = { root, warnings: [], version };
    const info = objectAt(root.info, '#/info');
    if (typeof info.title !== 'string' || !info.title.trim() || typeof info.version !== 'string' || !info.version.trim()) {
        throw new TypeError('auto-api-docs: expected title and version strings at #/info');
    }
    if (root.webhooks !== undefined && version.startsWith('3.0.')) {
        throw new TypeError('auto-api-docs: webhooks require OpenAPI 3.1');
    }
    const components = root.components !== undefined ? objectAt(root.components, '#/components') : {};
    const schemas = Object.fromEntries(Object.entries(objectAt(components.schemas ?? {}, '#/components/schemas'))
        .map(([key, value]) => [key, schemaAt(value, '#/components/schemas/' + key, ctx)]));
    const schemes = objectAt(components.securitySchemes ?? {}, '#/components/securitySchemes');
    const securitySchemes = Object.fromEntries(Object.entries(schemes).map(([key, scheme]) => [key, resolve$1(scheme, '#/components/securitySchemes/' + key, ctx)]));
    const security = root.security === undefined ? [] : securityAt(root.security, '#/security');
    const servers = root.servers === undefined ? [] : serversAt(root.servers, '#/servers');
    const paths = root.paths === undefined && version.startsWith('3.1.') &&
        (root.webhooks !== undefined || root.components !== undefined) ? {} : objectAt(root.paths, '#/paths');
    const operations = [];
    const pathMetadata = {};
    const ids = new Set();
    for (const [path, value] of Object.entries(paths)) {
        if (path.startsWith('x-')) {
            pathMetadata[path] = value;
            continue;
        }
        if (!path.startsWith('/'))
            throw new TypeError('auto-api-docs: path must start with / at #/paths/' + path);
        for (const op of operationsAt(path, value, ctx, security, pathMetadata)) {
            if (ids.has(op.operationId))
                ctx.warnings.push('Duplicate operationId "' + op.operationId + '" at ' + path);
            ids.add(op.operationId);
            operations.push(op);
        }
    }
    const apiDoc = {
        ...buildApiDoc(operations, {}, schemas),
        info: info, openapiVersion: version, components, securitySchemes, pathMetadata,
        servers, baseUrl: servers.length ? serverUrl(servers[0]).replace(/\/$/, '') || '/' : '/',
        ...(root.security !== undefined && { security }),
        ...(root.webhooks !== undefined && { webhooks: objectAt(root.webhooks, '#/webhooks') }),
        extra: fieldsExcept(root, ['openapi', 'info', 'servers', 'components', 'security', 'paths', 'webhooks']),
    };
    for (const key of Object.keys(apiDoc.extra ?? {})) {
        if (!['jsonSchemaDialect', 'externalDocs', 'tags'].includes(key) && !key.startsWith('x-')) {
            ctx.warnings.push('#/' + key + ': unknown document field preserved.');
        }
    }
    contractWarnings(apiDoc, ctx.warnings);
    return { apiDoc, warnings: ctx.warnings };
}

/**
 * OpenAPI 3.0 / 3.1 spec generator — produces the spec object plus JSON and YAML strings.
 * OpenAPI 3.0 / 3.1 规范生成器 — 输出规范对象以及 JSON/YAML 字符串。
 */
function buildParameter(param) {
    const p = {
        name: param.name,
        in: param.in,
        required: param.required,
        ...param.extra,
        ...(!param.extra?.content && { schema: param.schema }),
        ...(param.style !== undefined && { style: param.style }),
        ...(param.explode !== undefined && { explode: param.explode }),
        ...examplesAt(param, param.name),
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
    // An explicit [] makes the operation public even with global security.
    operation.security = op.security ?? (op.requiresAuth ? [{ bearerAuth: [] }] : []);
    if (op.servers)
        operation.servers = op.servers;
    if (op.callbacks)
        operation.callbacks = op.callbacks;
    if (op.parameters.length > 0) {
        operation.parameters = op.parameters.map(buildParameter);
    }
    if (op.requestBody) {
        const body = {
            ...op.requestBody.extra,
            required: op.requestBody.required,
            content: op.requestBody.content,
        };
        if (op.requestBody.description)
            body.description = op.requestBody.description;
        operation.requestBody = body;
    }
    const responses = { ...op.responseExtensions };
    for (const response of op.responses) {
        const r = { description: response.description };
        Object.assign(r, response.extra);
        if (response.content)
            r.content = response.content;
        if (response.headers)
            r.headers = response.headers;
        if (response.links)
            r.links = response.links;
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
    const paths = structuredClone(apiDoc.pathMetadata ?? {});
    const schemes = { ...apiDoc.securitySchemes };
    const hasBearer = apiDoc.operations.some(op => op.security
        ? op.security.some(requirement => Object.hasOwn(requirement, 'bearerAuth'))
        : op.requiresAuth);
    if (hasBearer && !schemes.bearerAuth) {
        schemes.bearerAuth = { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' };
    }
    for (const op of apiDoc.operations) {
        const pathItem = (paths[op.openapiPath] ??= {});
        const method = op.method.toLowerCase();
        if (method in pathItem)
            continue;
        pathItem[method] = buildOperation(op);
    }
    const spec = {
        ...apiDoc.extra,
        openapi: apiDoc.openapiVersion ?? '3.0.3',
        info: { ...apiDoc.info },
        servers: apiDoc.servers ?? [{ url: apiDoc.baseUrl }],
        paths,
        components: {
            ...apiDoc.components,
            ...(Object.keys(schemes).length && { securitySchemes: schemes }),
        },
    };
    if (apiDoc.security)
        spec.security = apiDoc.security;
    if (apiDoc.webhooks)
        spec.webhooks = apiDoc.webhooks;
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

/** Static reader styles and browser logic. No API traffic or third-party assets. */
const CSS = `:root{
  color-scheme:light;--bg:#fff;--paper:#fff;--quiet:#f6f7f8;--ink:#1c232b;--muted:#58616b;
  --line:#dfe3e6;--edge:#a5adb6;--wash:#e9f4ef;--accent:#056445;--danger:#ae3028;
  --post:#175da9;--put:#92510c;--patch:#713ba7
}
[data-theme="dark"]{
  color-scheme:dark;--bg:#151719;--paper:#191c1f;--quiet:#202428;--ink:#eceff2;--muted:#b0b7c0;
  --line:#373c42;--edge:#6b737d;--wash:#1b382f;--accent:#7cebb1;--danger:#ff9a91;
  --post:#89bfff;--put:#f8bc75;--patch:#cbabff
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.55 system-ui,-apple-system,sans-serif;overflow-wrap:anywhere}
h1,h2,h3,h4,p,pre{margin:0}
h1,h2,h3{line-height:1.28;letter-spacing:-.02em}
h1{font-size:1.06rem;display:flex;align-items:baseline;gap:10px;min-width:0}
h2{font-size:clamp(1.3rem,2.2vw,1.63rem)}
h3{font-size:1.1rem;display:flex;align-items:baseline;gap:12px;margin-bottom:10px}
h4{font-size:.92rem;margin:16px 0 8px}
code,pre,kbd,.badge{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
button,input{font:inherit;color:inherit}
button{border:0;background:none;padding:0;cursor:pointer}
button:disabled{opacity:.55;cursor:default}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
header{background:var(--paper);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:3}
.bar,.layout{max-width:1380px;margin:auto;padding-inline:clamp(14px,3vw,44px)}
.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:54px;padding-block:6px}
.version,.count,.muted,.base,.stats,footer,#results{color:var(--muted);font-size:.82rem;letter-spacing:normal;font-weight:400}
.version{font-family:ui-monospace,monospace}
#theme{display:flex;flex-shrink:0;gap:14px;font-size:.82rem;color:var(--muted)}
#theme button{min-height:32px;font-weight:500}
#theme button:hover,#theme [aria-pressed="true"]{color:var(--ink);text-decoration:underline;text-underline-offset:5px;text-decoration-color:var(--accent);text-decoration-thickness:2px}
.layout{display:grid;grid-template-columns:258px minmax(0,1fr);gap:clamp(22px,3vw,42px)}
aside{border-right:1px solid var(--line);padding-right:14px;min-width:0}
.groups{position:sticky;top:56px;max-height:calc(100vh - 56px);overflow:auto;padding:28px 4px 8px}
.groups strong{display:block;font-size:.82rem;font-weight:500;color:var(--muted);margin:0 8px 8px}
.chips{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
.chip{display:flex;justify-content:space-between;align-items:center;gap:8px;text-align:left;padding:7px 8px;border-radius:3px;font-weight:550}
.chip[aria-pressed=true],nav a[aria-current]{color:var(--accent);background:var(--wash)}
.chip span{color:var(--muted);font-size:.77rem;font-weight:400;font-variant-numeric:tabular-nums}
main{min-width:0;padding-block:30px}
.intro{display:flex;align-items:baseline;justify-content:space-between;gap:8px 16px;flex-wrap:wrap}
.stats{display:flex;gap:14px;flex-wrap:wrap;font-variant-numeric:tabular-nums}
.stats b{color:var(--ink);font-weight:550}
.base{margin-top:10px}
.base code{color:var(--ink);margin-left:6px}
.description{margin-top:8px;max-width:76ch;color:var(--muted)}
.toolbar{display:flex;align-items:center;gap:16px;margin-block:22px}
.search{display:flex;align-items:center;gap:8px;flex:1;color:var(--muted);background:var(--paper);padding-inline:9px;border:1px solid var(--edge);border-radius:3px}
.search:focus-within{border-color:var(--accent);outline:1px solid var(--accent)}
#search{min-width:0;width:100%;height:36px;background:none;border:none;outline:none;color:var(--ink)}
#search::placeholder{color:var(--muted)}
#expand,#reset{font-weight:550;color:var(--accent);min-height:36px}
#expand:hover,#reset:hover{text-decoration:underline}
section.tag{margin-top:28px}
.path-group{border-top:1px solid var(--line)}
details.op{border-bottom:1px solid var(--line);scroll-margin-top:78px}
summary{cursor:pointer;list-style:none;padding:12px 8px}
summary::-webkit-details-marker{display:none}
summary:hover,.chip:hover,details.op[open]>summary{background:var(--quiet)}
.row{display:grid;grid-template-columns:62px minmax(0,1fr) minmax(0,1fr) auto 14px;gap:12px;align-items:center}
.row:after{content:'';width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
details[open] .row:after{transform:rotate(225deg)}
.badge{color:var(--muted);font-size:.79rem;font-weight:700;line-height:1.5}
.badge[data-method=GET]{color:var(--accent)}
.badge[data-method=POST]{color:var(--post)}
.badge[data-method=PUT]{color:var(--put)}
.badge[data-method=PATCH]{color:var(--patch)}
.badge[data-method=DELETE]{color:var(--danger)}
.path{font-size:.9rem;font-weight:600}
.op-summary{color:var(--muted);font-size:.88rem}
.flags{display:flex;gap:10px;align-items:center;color:var(--muted)}
.lock{position:relative;border:1.5px solid currentColor;width:13px;height:10px;border-radius:2px;margin-top:5px}
.lock:before{content:'';position:absolute;bottom:100%;left:1.5px;width:6px;height:6px;border:1.5px solid currentColor;border-bottom:none;border-radius:6px 6px 0 0}
.deprecated{color:var(--danger);font-size:.8rem}
.op-body{padding:0 8px 20px}
.op-desc{padding-top:12px}
.table-wrap,pre{overflow:auto;max-height:28rem;border:1px solid var(--line);border-radius:3px}
pre{background:var(--quiet);padding:12px;font-size:13px;margin-top:8px}
table{width:100%;border-collapse:collapse;font-size:.85rem}
th,td{text-align:left;vertical-align:top;padding:8px 10px}
th{background:var(--quiet);white-space:nowrap;color:var(--muted);font-weight:550}
td{border-top:1px solid var(--line)}
td code{white-space:pre-wrap;font-size:.8rem}
td:first-child{font-weight:600}
.table-wrap[aria-label="Parameters"] td:nth-child(2){white-space:nowrap}
.empty{padding:32px 0;text-align:center}
footer{padding:18px 0;border-top:1px solid var(--line);margin-top:32px}
@media (prefers-reduced-motion:no-preference){
  summary,button{transition:background .16s,color .16s}
  .row:after{transition:transform .18s}
  details[open] .op-body{animation:reveal .18s ease-out}
  @keyframes reveal{from{opacity:0;transform:translateY(-4px)}}
}
@media(min-width:981px){.path.full{grid-column:2/4}}
@media(max-width:980px){
  .layout{grid-template-columns:220px minmax(0,1fr)}
  .row{grid-template-columns:70px minmax(0,1fr) auto 12px;gap:8px}
  .row:after{grid-area:1/4}
  .op-summary{grid-row:2;grid-column:2/-1}
  .toolbar{flex-wrap:wrap;gap:8px}
  .search{flex-basis:100%}
  #expand{margin-left:auto;border:0}
}
.bar h1{margin-right:auto}
.layout.wide{display:block}
#menu,.fold,.close{display:grid;place-items:center;border-radius:3px;width:34px;min-height:34px;flex:none}
#menu{color:var(--muted)}
#menu:hover,.fold:hover,.close:hover,nav a:hover{background:var(--quiet)}
.branch{display:flex;align-items:center;gap:4px}
.branch .chip{flex:1;min-width:0}
.fold:before{content:'';width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
.fold[aria-expanded=true]:before{transform:rotate(45deg)}
nav{border-left:1px solid var(--line);padding-left:6px;margin:0 0 8px 10px}
nav a{display:flex;align-items:baseline;gap:8px;padding:6px 5px;font:12px/1.55 ui-monospace,monospace;border-radius:3px;text-decoration:none;color:var(--ink)}
nav .badge{font-size:11px;min-width:47px}
.op-tools{display:flex;align-items:center;gap:18px;padding-top:14px;font-size:.9rem}
.op-tools a{color:var(--accent);text-underline-offset:3px}
dialog{color:inherit;background:var(--paper);border:1px solid var(--edge);padding:0;border-radius:5px}
dialog::backdrop{background:rgb(13 18 24 / .36)}
body:has(dialog[open]){overflow:hidden}
#drawer{margin:0;width:min(340px,92vw);height:100%;max-height:100%;border-radius:0;padding:14px}
#drawer .groups{position:static;max-height:none;padding-top:10px}
#drawer .close{margin-left:auto}
.close{font-size:24px}
@media(prefers-reduced-motion:no-preference){
  .fold:before{transition:transform .15s}
  dialog[open]{animation:reveal .16s ease-out}
  #drawer[open]{animation:slide .15s ease-out}
  @keyframes slide{from{transform:translateX(-24px);opacity:.65}}
}
@media(max-width:760px){
  header{position:static}
  .bar{flex-wrap:wrap;gap:0 8px}
  #theme button,#menu,.close,.fold,.chip{min-height:40px}
  #search{height:40px;font-size:16px}
  .layout{display:block}
  aside{border-right:0;padding:0}
  .groups{position:static;max-height:none;padding:16px 0 0}
  kbd{display:none}
  #theme{margin-left:auto}
  main{padding-block:20px}
  .toolbar{margin:16px 0 8px}
  section.tag{margin-top:14px}
  .op-body,summary{padding:12px 4px}
  .op-body{padding-top:1px}
  .row{grid-template-columns:58px minmax(0,1fr) 10px}
  .row:after{grid-area:1/3}
  .flags{grid-area:2/1;flex-direction:column;gap:2px}
  .flags:empty{display:none}
  .op-summary{align-self:center}
  .deprecated{font-size:.7rem}
  .table-wrap{font-size:13px}
  .table-wrap table{min-width:440px}
}
@media(max-width:360px){
  .bar{display:grid;grid-template-columns:auto minmax(0,1fr)}
  #theme{grid-column:2;margin-left:0}
}
.versions{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;font-size:.82rem;color:var(--muted);margin-bottom:12px}
.versions a,#versions-found a{color:var(--accent);text-underline-offset:3px}
.versions a[aria-current]{color:var(--ink);font-weight:600;text-decoration:none}
#versions-found,#schemas{margin-top:22px}
#versions-found a:not([hidden]){display:block;padding-block:6px}
#schemas details,.aux{border-top:1px solid var(--line);margin-top:12px}
.aux summary,#schemas summary{padding:9px 4px}
.tag+.aux{border:0}
.aux summary:before,#schemas summary:before{content:'▸ ';color:var(--accent)}
.aux[open]>summary:before,#schemas [open]>summary:before{content:'▾ '}
.aux pre{white-space:pre-wrap}
.media-name{display:block;font-weight:600}
.media-name:not(:first-child){margin-top:12px}
@media print{
  header{position:static}
  #theme,.toolbar,aside,#menu,.op-tools,dialog{display:none}
  .layout{display:block}
  details.op{break-inside:avoid}
  pre,.table-wrap{max-height:none;overflow:visible;white-space:pre-wrap}
}`;
/** Resolve the preference before CSS is parsed; storage may be unavailable on file: URLs. */
const THEME_INIT = `(function(){
  var mode = 'system';
  try { mode = localStorage.getItem('api-docs-theme'); } catch (_) {}
  if (mode !== 'dark' && mode !== 'light') mode = 'system';
  var root = document.documentElement;
  root.dataset.mode = mode;
  root.dataset.theme = mode === 'system'
    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : mode;
})();`;
/** Use the same navigation tree in the sidebar and the native mobile dialog. */
const NAVIGATION = `  var panel = document.getElementById('sidebar');
  var rail = panel.querySelector('.groups');
  var menu = document.getElementById('menu');
  var drawer = document.getElementById('drawer');
  var mobile = window.matchMedia && window.matchMedia('(max-width: 760px)');
  var collapsed = false;

  function layout() {
    var narrow = mobile && mobile.matches;
    if (!narrow && drawer.open) drawer.close();
    if (narrow && rail.parentNode !== drawer) drawer.append(rail);
    if (!narrow && rail.parentNode !== panel) panel.append(rail);
    panel.hidden = !!narrow || collapsed;
    panel.parentNode.classList.toggle('wide', panel.hidden);
    menu.setAttribute('aria-controls', narrow ? 'drawer' : 'sidebar');
    menu.setAttribute('aria-expanded', String(narrow ? drawer.open : !collapsed));
    menu.title = menu.getAttribute('aria-expanded') === 'true' ? 'Hide navigation' : 'Show navigation';
    menu.setAttribute('aria-label', menu.title);
  }
  menu.onclick = function(){
    if (mobile && mobile.matches) drawer.showModal();
    else collapsed = !collapsed;
    layout();
  };
  drawer.querySelector('button').onclick = function(){ drawer.close(); };
  drawer.addEventListener('close', layout);
  if (mobile && mobile.addEventListener) mobile.addEventListener('change', layout);
  layout();

  // The rail and the operation permalink share one stable fragment. Only send
  // focus into an operation after an explicit navigation, never while filtering.
  groups.forEach(function(group, index){
    var chip = chips[index + 1];
    var links = document.createElement('nav');
    var fold = document.createElement('button');
    var branch = document.createElement('div');
    var label = group.el.dataset.group;
    links.id = 'links-' + index;
    links.setAttribute('aria-label', label);
    fold.className = 'fold';
    fold.setAttribute('aria-controls', links.id);
    fold.setAttribute('aria-label', 'Endpoints in ' + label);
    function reveal(open) {
      links.hidden = !open;
      fold.setAttribute('aria-expanded', String(open));
    }
    fold.onclick = function(){ reveal(links.hidden); };
    chip.addEventListener('click', function(){ reveal(true); });
    branch.className = 'branch';
    chip.before(branch);
    branch.append(chip, fold);
    branch.after(links);
    reveal(index === 0 || groups.length < 5);
    group.items.forEach(function(item){
      var link = document.createElement('a');
      var path = item.querySelector('.path').textContent;
      var method = item.querySelector('.badge').cloneNode(true);
      link.href = '#' + encodeURIComponent(item.id);
      link.title = item.querySelector('.op-summary')?.textContent || path;
      link.append(method, document.createTextNode(path));
      links.append(link);
      var actions = document.createElement('div');
      var anchor = document.createElement('a');
      actions.className = 'op-tools';
      anchor.href = link.hash;
      anchor.textContent = 'Permalink';
      actions.append(anchor);
      item.querySelector('.op-body').prepend(actions);
      function repeat() {
        if (drawer.open) drawer.close();
        if (location.hash === link.hash) follow();
      }
      link.onclick = anchor.onclick = repeat;
    });
  });

  function follow(){
    var item;
    try { item = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (_) {}
    if (!item || !item.matches('details.op')) {
      rail.querySelectorAll('a[aria-current]').forEach(function(link){ link.removeAttribute('aria-current'); });
      return;
    }
    if (!visible.includes(item)) {
      selected = chips[0];
      search.value = '';
      apply();
    }
    rail.querySelectorAll('a').forEach(function(link){
      if (link.hash === location.hash) {
        if (link.parentNode.hidden) link.parentNode.previousElementSibling.querySelector('.fold').click();
        link.setAttribute('aria-current', 'location');
      } else link.removeAttribute('aria-current');
    });
    item.open = true;
    item.querySelector('summary').focus({preventScroll:true});
    if (item.scrollIntoView) item.scrollIntoView({block:'start'});
    updateExpand();
  }
  window.addEventListener('hashchange', follow);
  follow();`;
const SCRIPT = `(function(){
  var root = document.documentElement;
  var media = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  var modes = document.querySelectorAll('#theme button');
  function updateTheme() {
    var mode = root.dataset.mode;
    root.dataset.theme = mode === 'system' ? (media && media.matches ? 'dark' : 'light') : mode;
    modes.forEach(function(button){
      button.setAttribute('aria-pressed', String(mode === button.dataset.mode));
    });
  }
  modes.forEach(function(button){
    button.addEventListener('click', function(){
      root.dataset.mode = button.dataset.mode;
      updateTheme();
      try { localStorage.setItem('api-docs-theme', root.dataset.mode); } catch (_) {}
    });
  });
  if (media && media.addEventListener) media.addEventListener('change', updateTheme);
  updateTheme();

  var search = document.getElementById('search');
  var empty = document.getElementById('empty');
  var results = document.getElementById('results');
  var expand = document.getElementById('expand');
  var chips = document.querySelectorAll('.chip');
  var selected = chips[0];
  var matches = document.getElementById('versions-found');
  var schemas = document.getElementById('schemas');
  var index = new Map();
  function searchable(item) {
    if (!index.has(item)) {
      var extra = Array.from(item.querySelectorAll('td,h4,.media-name,.auth-info'), function(el){
        return el.textContent;
      });
      index.set(item, [item.dataset.search, document.querySelector('.version').textContent].concat(extra).join(' ').toLowerCase());
    }
    return index.get(item);
  }
  var visible = [];
  var groups = Array.from(document.querySelectorAll('section.tag'), function(section){
    return {
      el: section, count: section.querySelector('.count'),
      items: Array.from(section.querySelectorAll('details.op'))
    };
  });

  function count(n) { return n + (n === 1 ? ' endpoint' : ' endpoints'); }
  function updateExpand() {
    expand.disabled = visible.length === 0;
    expand.textContent = !expand.disabled && visible.every(function(el){return el.open;})
      ? 'Collapse all' : 'Expand all';
  }

  function apply() {
    var q = search.value.trim().toLowerCase();
    var terms = q.split(/\\s+/);
    function test(text) { return terms.every(function(word){ return text.includes(word); }); }
    visible = [];
    chips.forEach(function(chip){
      chip.classList.toggle('active', chip === selected);
      chip.setAttribute('aria-pressed', String(chip === selected));
    });
    groups.forEach(function(group){
      var total = 0;
      var active = selected === chips[0] || group.el.dataset.group === selected.dataset.tag;
      group.items.forEach(function(item){
        var show = active && (!q || test(searchable(item)));
        item.style.display = show ? '' : 'none';
        if (show) { visible.push(item); total++; }
      });
      group.el.style.display = total ? '' : 'none';
      group.count.textContent = count(total);
    });
    var others = 0;
    [matches, schemas].forEach(function(section){
      if (!section) return;
      var n = 0;
      section.querySelectorAll('[data-index]').forEach(function(node){
        node.hidden = (!q && section === matches) || (!!q && !test(node.dataset.index + (section === schemas ? " " + node.textContent.toLowerCase() : "")));
        if (!node.hidden) n++;
      });
      section.hidden = !n;
      if (q) others += n;
    });
    empty.hidden = visible.length !== 0 || others !== 0;
    results.textContent = count(visible.length);
    updateExpand();
  }

  chips.forEach(function(chip){
    chip.addEventListener('click', function(){
      if (drawer.open) drawer.close();
      selected = chip;
      apply();
      // The sticky group rail may have been used far below the first result.
      if (search.getBoundingClientRect().top < 0 && search.scrollIntoView) {
        search.scrollIntoView({block:'center'});
      }
    });
  });
  search.addEventListener('input', apply);
  document.addEventListener('keydown', function(event){
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || document.querySelector('dialog[open]')) return;
    if (event.key === '/' && event.target !== search) {
      event.preventDefault();
      search.focus();
    } else if (event.key === 'Escape' && event.target === search) {
      search.value = '';
      apply();
    }
  });
  document.getElementById('reset').addEventListener('click', function(){
    selected = chips[0];
    search.value = '';
    apply();
    search.focus();
  });
  expand.addEventListener('click', function(){
    var open = visible.some(function(item){return !item.open;});
    visible.forEach(function(item){item.open = open;});
    updateExpand();
  });
  // Opening a large group emits one toggle per row. Recount at most once per frame.
  var queued = false;
  document.addEventListener('toggle', function(event){
    if (!window.requestAnimationFrame) return updateExpand();
    if (event.target.matches('details.op') && !queued) {
      queued = true;
      window.requestAnimationFrame(function(){ queued = false; updateExpand(); });
    }
  }, true);

  apply();
  window.addEventListener('pageshow', apply);
${NAVIGATION}
})();`;

/** Explicit server choice, and supported header credentials scoped to one dialog. */
const accessScript = String.raw `
  const credentials = get('credentials');
  const environments = get('environments');
  function resetAccess(){
    credentials.replaceChildren();
    environments.replaceChildren();
  }

  function setupAccess(item){
    const schemes = item.querySelector('[data-security]');
    const alternatives = schemes ? JSON.parse(schemes.dataset.security) : [];
    if (alternatives.length) {
      const choice = document.createElement('select');
      choice.id = 'scheme';
      choice.add(new Option('No automatic credentials', ''));
      alternatives.forEach((set, n) => {
        if (!set.length) return;
        const option = new Option(set.map(s => s.text).join(' + '), String(n));
        option.disabled = set.some(s => s.type === 'unsupported');
        choice.add(option);
      });
      if (choice.options.length > 1) {
        const fields = document.createElement('div');
        choice.onchange = () => {
          fields.replaceChildren();
          if (!choice.value) return;
          for (const spec of alternatives[Number(choice.value)]) {
            if (spec.type === 'unsupported') continue;
            const input = document.createElement('input');
            input.type = 'password';
            input.setAttribute('autocomplete', 'off');
            input.spellcheck = false;
            input.dataset.header = spec.key;
            input.dataset.scheme = spec.type;
            addLabel(fields, spec.text, input);
          }
        };
        addLabel(credentials, 'Authentication', choice);
        credentials.append(fields);
        if (alternatives.some(set => set.some(s => s.type === 'unsupported'))) {
          const note = document.createElement('p');
          note.className = 'muted';
          note.textContent = 'Cookie, query-key and OAuth flows are documentation only. No credentials are collected for them.';
          credentials.append(note);
        }
      }
    }

    const choices = JSON.parse(item.dataset.servers || document.querySelector('.base').dataset.servers || '[]');
    if (!choices.length) return;
    const list = document.createElement('select');
    list.id = 'environment';
    choices.forEach((entry, i) => list.add(new Option(entry.description || entry.url, String(i))));
    const variables = document.createElement('div');
    addLabel(environments, 'Environment', list);
    environments.append(variables);
    function choose(){
      variables.replaceChildren();
      const entry = choices[Number(list.value)];
      const vars = new Map();
      function refresh(){
        const raw = entry.url.replace(/\{([^{}]+)\}/g, (match, name) => vars.get(name)?.value || match);
        server.value = raw.startsWith('/') && !raw.startsWith('//') && /^https?:$/.test(location.protocol)
          ? location.origin + raw : raw;
        forgetCredentials();
      }
      for (const [key, variable] of Object.entries(entry.variables || {})) {
        const input = document.createElement(variable.enum?.length ? 'select' : 'input');
        if (variable.enum?.length) variable.enum.forEach(value => input.add(new Option(value, value)));
        input.value = variable.default;
        input.autocomplete = 'off';
        input.oninput = refresh;
        vars.set(key, input);
        addLabel(variables, key, input);
      }
      refresh();
    }
    list.onchange = choose;
    choose();
  }

  function forgetCredentials(){
    headers.value = '';
    credentials.querySelectorAll('input').forEach(input => { input.value = ''; });
    params.querySelectorAll('[data-in="header"]').forEach(input => { input.value = ''; });
  }
  server.addEventListener('input', forgetCredentials);

  function authorize(data){
    for (const input of credentials.querySelectorAll('input')) {
      const {header, scheme} = input.dataset;
      if (!input.value.trim() && !data.redact) throw Error('Enter the selected credential or choose no credentials.');
      if (data.fields.has(header)) throw Error('Declare authentication only once.');
      if (!data.redact && data.url.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(data.url.hostname)) {
        throw Error('Credential fields require HTTPS or a local development server.');
      }
      putHeader(data.fields, header, (scheme === 'bearer' ? 'Bearer ' : '') + (data.redact ? 'REDACTED' : input.value.trim()));
    }
  }
`;

/** Typed editor for the subset of JSON Schema that can map to browser fields.
 * Schemas and examples come from the already-escaped reference markup once.
 * Nested or composite values retain an explicit JSON editor. No remote resolution.
 */
const fieldScript = String.raw `
  const typeChoice = get('content-type');
  const mode = get('body-mode');
  const examples = get('example');
  const bodyFields = get('body-fields');
  const definitions = new Map();
  let bodySchema, values;
  const json = value => JSON.stringify(value, null, 2);
  function parsed(el) {
    try { return JSON.parse(el.textContent); } catch (_) { return {}; }
  }
  document.querySelectorAll('[data-schema]').forEach(el => definitions.set(el.dataset.schema, parsed(el)));
  function resolve(schema){
    const seen = new Set();
    while (typeof schema?.$ref === 'string' && schema.$ref.startsWith('#/components/schemas/') && !seen.has(schema)) {
      seen.add(schema);
      const name = schema.$ref.slice(21).replace(/~1/g, '/').replace(/~0/g, '~');
      if (!definitions.has(name)) break;
      schema = definitions.get(name);
    }
    return schema && typeof schema === 'object' ? schema : {};
  }

  function check(value, schema, name, depth = 0){
    schema = resolve(schema);
    const type = schema.type;
    const mismatch = () => { throw Error('Check ' + name + ' (' + (type || 'value') + ').'); };
    if (Array.isArray(schema.enum) && !schema.enum.some(v => json(v) === json(value))) mismatch();
    if (value === null && (schema.nullable || type === 'null')) return;
    if (type === 'integer' && !Number.isInteger(value)) mismatch();
    if (type === 'number' && !Number.isFinite(value)) mismatch();
    if (type === 'boolean' && typeof value !== 'boolean') mismatch();
    if (type === 'string' && typeof value !== 'string') mismatch();
    if (typeof value === 'number' && (value < schema.minimum || value > schema.maximum)) mismatch();
    if (typeof value === 'string' && (value.length < schema.minLength || value.length > schema.maxLength)) mismatch();
    if (depth > 12) return;
    if (type === 'array') {
      if (!Array.isArray(value) || value.length < schema.minItems || value.length > schema.maxItems) mismatch();
      value.forEach((item,i) => check(item, schema.items, name + '[' + i + ']', depth + 1));
    }
    if (type === 'object' || schema.properties) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) mismatch();
      for (const key of Array.isArray(schema.required) ? schema.required : []) {
        if (!Object.hasOwn(value,key) && !resolve(schema.properties?.[key]).readOnly) throw Error('Enter a value for ' + key + '.');
      }
      for (const [key, field] of Object.entries(schema.properties || {})) {
        if (Object.hasOwn(value,key)) check(value[key], field, key, depth + 1);
      }
    }
  }

  function control(parent, key, source, required, location, initial) {
    const schema = resolve(source);
    const file = location === 'file';
    const list = !file && (Array.isArray(schema.enum) ? schema.enum : (schema.type === 'boolean' ? [true,false] : null));
    const structured = schema.type === 'array' || schema.type === 'object' || schema.properties || schema.$ref;
    const el = document.createElement(list ? 'select' : !file && structured ? 'textarea' : 'input');
    el.dataset.key = key;
    el.dataset.in = location;
    el.autocomplete = 'off';
    el.spellcheck = false;
    el.required = required;
    if (file) {
      el.type = 'file';
      el.multiple = schema.type === 'array';
    } else if (list) {
      el.add(new Option('Choose…', ''));
      list.forEach(value => el.add(new Option(String(value), String(value))));
    } else if (structured) {
      el.rows = 2;
      el.placeholder = schema.type === 'array' ? 'JSON array: []' : 'JSON value';
    } else if (schema.type === 'integer' || schema.type === 'number') {
      el.type = 'number';
      el.step = schema.type === 'integer' ? '1' : 'any';
    } else if (schema.format === 'password') el.type = 'password';
    if (!file && initial !== undefined) el.value = structured ? JSON.stringify(initial) : String(initial);
    if (!el.placeholder && schema.example != null) el.placeholder = String(schema.example);
    const type = schema.type || (structured ? 'JSON' : '');
    const hint = [location, type, required ? 'required' : ''].filter(Boolean).join(' · ');
    addLabel(parent, key, el, hint);
    return function read(validate = true){
      if (file) {
        if (required && !el.files.length) throw Error('Choose a file for ' + key + '.');
        return Array.from(el.files);
      }
      if (el.validity?.badInput) throw Error('Check ' + key + '.');
      if (el.value === '') {
        if (required && validate) throw Error('Enter a value for ' + key + '.');
        return undefined;
      }
      let value = el.value;
      if (list) value = list[el.selectedIndex - 1];
      else if (structured) {
        try { value = JSON.parse(value); } catch (_) { throw Error('Enter valid JSON for ' + key + '.'); }
      } else if (el.type === 'number') value = Number(value);
      if (validate) check(value, schema, key);
      return value;
    };
  }

  function parameters(item){
    const readers = [];
    item.querySelectorAll('tr[data-in]').forEach(row => {
      const key = row.cells[0].textContent;
      const schema = resolve(parsed(row.cells[4].querySelector('code')));
      const where = row.dataset.in;
      if (where === 'cookie') {
        const notice = document.createElement('p');
        notice.className = 'muted';
        notice.textContent = key + ': cookie parameters are read-only.';
        params.append(notice);
        return;
      }
      const read = control(params,key,schema,row.hasAttribute('data-required'),where,schema.default);
      const input = params.lastElementChild.querySelector('[data-key]');
      const samples = row.querySelectorAll('[data-example]');
      if (samples.length) {
        const choice = document.createElement('select');
        choice.add(new Option('Load example…', ''));
        samples.forEach((sample,i) => choice.add(new Option(sample.dataset.example, String(i))));
        choice.onchange = () => {
          if (choice.value === '') return;
          const value = parsed(samples[Number(choice.value)]);
          input.value = typeof value === 'object' ? json(value) : String(value);
        };
        addLabel(params,key + ' example',choice);
      }
      readers.push(data => {
        const value = read();
        if (value === undefined) return;
        const vals = (Array.isArray(value) ? value : [value]).map(v =>
          data.redact ? 'REDACTED' : typeof v === 'object' ? JSON.stringify(v) : String(v));
        if (where === 'path') data.path.set(key, vals.map(encodeURIComponent).join(','));
        else if (where === 'header') putHeader(data.fields, key, vals.join(','));
        else if (where === 'query') {
          if (row.hasAttribute('data-joined')) data.url.searchParams.append(key, vals.join(','));
          else vals.forEach(v => data.url.searchParams.append(key, v));
        }
      });
    });
    return readers;
  }

  function multipart(){ return /^multipart\/form-data(?:;|$)/i.test(media); }
  function encoded(){ return /^application\/x-www-form-urlencoded(?:;|$)/i.test(media); }

  function setupBody(item){
    const sections = item.querySelectorAll('div[data-media]');
    typeChoice.replaceChildren();
    sections.forEach(el => typeChoice.add(new Option(el.dataset.media, el.dataset.media)));
    get('body-settings').hidden = get('payload').hidden || !sections.length;
    typeChoice.parentElement.hidden = sections.length < 2;
    if (get('body-settings').hidden) return;

    function load(){
      media = typeChoice.value;
      const section = sections[typeChoice.selectedIndex];
      bodySchema = resolve(parsed(section.querySelector('pre')));
      const properties = Object.entries(bodySchema.properties || {}).filter(([,p]) => !resolve(p).readOnly);
      const forms = properties.length && (multipart() || encoded() || isJson(media));
      const samples = [...section.querySelectorAll('[data-example]')];
      const base = bodySchema.default;
      examples.replaceChildren(new Option('Load example…', ''));
      samples.forEach((el,i) => examples.add(new Option(el.dataset.example, String(i))));
      if (bodySchema.example !== undefined) examples.add(new Option('Schema example','schema'));
      examples.parentElement.hidden = examples.options.length < 2;
      mode.parentElement.hidden = !forms || multipart() || encoded();
      mode.value = forms ? 'fields' : 'raw';
      get('media').textContent = media + (body.required ? ' · required' : '');
      get('body-help').textContent = multipart() ? 'Only files you choose are included when you send.' :
        bodySchema.$ref || bodySchema.oneOf || bodySchema.anyOf || bodySchema.allOf
          ? 'Composite or recursive schema: review the JSON against the reference.' : '';
      body.placeholder = isJson(media) ? (bodySchema.type === 'array' ? '[ ]' : '{ }') : 'Request text';

      function fill(seed){
        const object = seed && typeof seed === 'object' && !Array.isArray(seed) ? seed : {};
        bodyFields.replaceChildren();
        get('payload').hidden = mode.value === 'fields';
        const missing = new Set(Array.isArray(bodySchema.required) ? bodySchema.required : []);
        const readers = properties.map(([key, source]) => {
          const schema = resolve(source);
          const file = multipart() && (schema.format === 'binary' || resolve(schema.items).format === 'binary');
          const initial = Object.hasOwn(object,key) ? object[key] : schema.default;
          return [key, file, control(bodyFields,key,schema,missing.has(key),file ? 'file' : 'body',initial)];
        });
        if (mode.value === 'raw') bodyFields.replaceChildren();
        values = (validate, data) => {
          const draft = Object.assign(Object.create(null),object);
          const form = multipart() ? new FormData() : encoded() ? new URLSearchParams() : null;
          let count = 0;
          for (const [key,file,read] of readers) {
            const value = read(validate);
            if (value === undefined) { delete draft[key]; continue; }
            draft[key] = value;
            if (form) {
              for (const v of Array.isArray(value) ? value : [value]) {
                const part = file ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
                form.append(key, data.redact ? 'REDACTED' : part);
                count++;
              }
            }
          }
          if (form) return count ? form : undefined;
          return Object.keys(draft).length || body.required ? json(draft) : '';
        };
      }
      function populate(value){
        body.value = value === undefined ? '' : isJson(media) || typeof value === 'object' ? json(value) : String(value);
        fill(value);
      }
      populate(base);
      examples.onchange = () => {
        if (examples.value === '') return;
        populate(examples.value === 'schema' ? bodySchema.example : parsed(samples[Number(examples.value)]));
      };
      mode.onchange = () => {
        try {
          if (mode.value === 'raw') {
            body.value = values(false, {});
            bodyFields.replaceChildren();
            get('payload').hidden = false;
          } else {
            const seed = body.value.trim() ? JSON.parse(body.value) : {};
            if (!seed || Array.isArray(seed) || typeof seed !== 'object') throw Error('Expected object.');
            fill(seed);
          }
        } catch (_) {
          mode.value = mode.value === 'raw' ? 'fields' : 'raw';
          show('Check the JSON before changing editors.', true);
        }
      };
    }
    typeChoice.onchange = load;
    load();
  }

  let readParameters = [];
  function mountFields(item){
    readParameters = parameters(item);
    setupBody(item);
  }
  function resetFields(){
    values = bodySchema = null;
    readParameters = [];
    bodyFields.replaceChildren();
    examples.onchange = mode.onchange = typeChoice.onchange = null;
    get('body-settings').hidden = true;
  }

  function structuredBody(data){
    if (get('body-settings').hidden) return;
    if (mode.value === 'fields') {
      const result = values(true, data);
      if (multipart() || encoded()) {
        if (data.fields.has('content-type')) throw Error('Remove Content-Type so the browser can encode the form.');
        if (!result && body.required) throw Error('Fill in the required form.');
        if (result) data.options.body = result;
        data.handled = true;
        return;
      }
      data.source = result;
    }
    if (data.source && isJson(media)) {
      let value;
      try { value = JSON.parse(data.source); } catch (_) { throw Error('Check the JSON request body.'); }
      check(value, bodySchema, 'body');
    }
  }
`;

/** Clipboard operations are explicit. Previews never include entered values or files. */
const snippetScript = String.raw `
  const code = get('snippet');
  const copy = get('copy-code');
  function hideSnippet() {
    get('curl').setAttribute('aria-pressed', 'false');
    get('fetch-code').setAttribute('aria-pressed', 'false');
    get('code-view').hidden = true;
    code.value = '';
    copy.textContent = 'Copy';
  }

  function redactedBody(text,type) {
    if (!isJson(type)) return 'REDACTED';
    try {
      const data = JSON.parse(text);
      // Keep the shape, not the payload. Only the form's declared keys qualify.
      const known = new Set(Array.from(get('body-fields').querySelectorAll('[data-key]'), el => el.dataset.key));
      if (!data || typeof data !== 'object' || Array.isArray(data)) return JSON.stringify('REDACTED');
      const structure = Object.create(null);
      for (const [name,value] of Object.entries(data)) {
        if (!known.has(name)) return JSON.stringify('REDACTED');
        structure[name] = Array.isArray(value) ? ['REDACTED'] : 'REDACTED';
      }
      return JSON.stringify(structure);
    } catch (_) { return 'REDACTED'; }
  }

  function snippet(curl) {
    hideSnippet();
    let data;
    try { data = request(true); }
    catch (error) { show(error.message, true); return; }

    const {url, options} = data;
    const values = {};
    options.headers.forEach((value, key) => {
      const format = key === 'content-type' && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(value);
      Object.defineProperty(values, key, {value:format ? value : 'REDACTED', enumerable:true});
    });
    const literal = JSON.stringify;
    const quote = value => "'" + value.replace(/'/g, "'\\''") + "'";
    const lines = [];
    if (curl) {
      const parts = ['curl -X ' + quote(method) + ' ' + quote(url)];
      for (const [key, value] of Object.entries(values)) parts.push('-H ' + quote(key + ': ' + value));
      if (options.body instanceof FormData) {
        for (const name of options.body.keys()) parts.push('--form-string ' + quote(name + '=REDACTED'));
      } else if (options.body) parts.push('--data-raw ' + quote(options.body instanceof URLSearchParams ? options.body.toString() : options.body));
      lines.push(parts.join(' \\\n  '));
    } else {
      const requestOptions = {method, credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', headers:values};
      if (options.body instanceof FormData) {
        lines.push('const body = new FormData();');
        for (const name of options.body.keys()) lines.push('body.append(' + literal(name) + ', "REDACTED");');
      } else if (options.body) requestOptions.body = options.body instanceof URLSearchParams ? options.body.toString() : options.body;
      const opts = literal(requestOptions, null, 2);
      lines.push('await fetch(' + literal(url) + ', ' + (lines.length ? '{body, ...' + opts + '}' : opts) + ');');
    }
    code.value = lines.join('\n');
    get('code-view').hidden = false;
    get(curl ? 'curl' : 'fetch-code').setAttribute('aria-pressed', 'true');
    code.scrollTop = 0;
    code.focus();
  }

  get('curl').onclick = () => snippet(true);
  get('fetch-code').onclick = () => snippet(false);
  copy.onclick = async function(){
    try {
      await navigator.clipboard.writeText(code.value);
      copy.textContent = 'Copied';
    } catch (_) {
      code.focus();
      code.select();
      copy.textContent = 'Select & copy manually';
    }
  };
  dialog.addEventListener('input', hideSnippet);
  dialog.addEventListener('change', hideSnippet);
`;

function requestAssets(doc) {
    const fields = doc.operations.some(op => op.parameters.length || op.requestBody);
    const access = Boolean(doc.servers?.length || doc.security?.length || doc.operations.some(op => op.security?.length || op.requiresAuth || op.servers?.length));
    return {
        ui: REQUEST_UI,
        css: REQUEST_CSS + (fields || access ? MENU_CSS : ''),
        script: `<script>${script(fields, access)}</script>`,
    };
}
// Keep request UI and code separate so read-only output omits both at build time.
const REQUEST_UI = `<dialog id="request" aria-labelledby="request-title">
  <div class="window-head">
    <h2 id="request-title"><code id="request-path"></code></h2>
    <button class="close" aria-label="Close request" autofocus>×</button>
  </div>
  <div class="workbench">
    <div class="composer">
      <fieldset>
        <legend>Request</legend>
        <div id="environments"></div>
        <label class="destination">Base URL<input id="server" type="url" spellcheck="false" autocomplete="off" placeholder="https://your-api.example" required></label>
        <div id="credentials"></div>
        <div id="params"></div>
        <label>Headers <small>One per line</small>
          <textarea id="headers" rows="2" autocomplete="off" spellcheck="false" placeholder="Accept: application/json"></textarea>
        </label>
        <div id="body-settings" hidden>
          <div class="choices">
            <label>Content type<select id="content-type"></select></label>
            <label>Example<select id="example"></select></label>
            <label>Body editor<select id="body-mode"><option value="fields">Fields</option><option value="raw">JSON</option></select></label>
          </div>
          <p id="body-help" class="muted"></p>
          <div id="body-fields"></div>
        </div>
        <label id="payload">Body <small id="media"></small>
          <textarea id="body" rows="5" autocomplete="off" spellcheck="false"></textarea>
        </label>
      </fieldset>
      <p id="notice" class="muted"></p>
      <div class="controls"><button id="send" class="primary">Send</button><button id="cancel" hidden>Cancel</button></div>
    </div>
    <div class="result">
      <h3>Response</h3>
      <p id="outcome" role="status" aria-live="polite"></p>
      <pre id="output" tabindex="0" hidden></pre>
      <details id="metadata" hidden><summary>Response headers</summary><pre tabindex="0"></pre></details>
      <div class="samples">
        <h3>Request code</h3>
        <button id="curl" aria-controls="code-view" aria-pressed="false">cURL</button>
        <button id="fetch-code" aria-controls="code-view" aria-pressed="false">fetch</button>
      </div>
      <div id="code-view" hidden>
        <p class="muted">Input values and files are redacted. Check the destination before sharing.</p>
        <textarea id="snippet" rows="9" readonly spellcheck="false" aria-label="Redacted request code"></textarea>
        <button id="copy-code">Copy</button>
      </div>
    </div>
  </div>
</dialog>`;
// Decorative only: the native select handles every pointer and keyboard event.
function chevron(hex) {
    return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 9 6'%3E%3Cpath d='m1 1 3.5 3.5L8 1' fill='none' stroke='%23${hex}' stroke-width='1.3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`;
}
// Do not ship select-only styles or sizing code to simple, parameter-free APIs.
const MENU_CSS = `.composer select{
  /* Keep the native menu. The 9px chevron starts 7px after the selected text. */
  appearance:none;field-sizing:content;width:auto;max-width:100%;justify-self:start;
  font:400 .84rem/1.4 system-ui;padding:4px 24px 4px 8px;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;
  background:var(--quiet) ${chevron('58616b')} no-repeat right 8px center/9px 6px
}
[data-theme=dark] .composer select{background-image:${chevron('b0b7c0')}}
@media(forced-colors:active){
  .composer select,[data-theme=dark] .composer select{appearance:auto;background-image:none;padding-right:6px}
}
.composer select:hover{border-color:var(--muted)}
@media(max-width:760px){.composer select{font-size:16px}}`;
const MENU_SCRIPT = String.raw `
  // Older engines size a select for its longest option. Measure only the displayed
  // label; recompute after dependent selects have been recreated by the form.
  const contentSizing = window.CSS?.supports?.('field-sizing', 'content');
  function fitMenus(){
    if (!dialog.open) return;
    const ruler = contentSizing ? null : document.createElement('span');
    if (ruler) {
      ruler.style.cssText = 'position:fixed;visibility:hidden;white-space:pre';
      dialog.append(ruler);
    }
    dialog.querySelectorAll('select').forEach(menu => {
      const label = menu.selectedOptions[0]?.label || '';
      menu.title = label;
      if (!ruler || !menu.getClientRects().length) return;
      const style = getComputedStyle(menu);
      ruler.style.font = style.font;
      ruler.textContent = label;
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
      menu.style.width = Math.ceil(ruler.getBoundingClientRect().width + padding + borders) + 'px';
    });
    ruler?.remove();
  }
  dialog.addEventListener('change', e => { if (e.target.matches('select')) fitMenus(); });
  if (!contentSizing) window.addEventListener('resize', fitMenus);
`;
const REQUEST_CSS = `.primary{padding:6px 13px;background:var(--accent);color:var(--paper);font-weight:600;border-radius:3px}
#request{width:min(1056px,95vw);max-height:92vh;max-height:92dvh}
.window-head{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:14px;padding:8px 18px;background:var(--paper);border-bottom:1px solid var(--line)}
.window-head h2{min-width:0;font-size:1rem;letter-spacing:0;max-height:4em;overflow:auto}
.window-head .close{margin-left:auto}
.workbench{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr)}
.composer,.result{padding:18px 20px;min-width:0}
.composer fieldset{margin:0;padding:0;border:0;min-width:0}
.composer legend,.result h3{padding:0;font:600 .94rem/1.4 system-ui;margin:0}
.composer label:not([hidden]){display:block;min-width:0;font-size:.82rem;font-weight:500;margin-top:11px}
.composer small{color:var(--muted);font-size:.76rem;font-weight:400;margin-left:6px}
.composer input,.composer textarea,.composer select,#snippet{
  display:block;min-width:0;width:100%;margin-top:4px;border:1px solid var(--edge);border-radius:3px;
  color:var(--ink);background-color:var(--paper);font:13px/1.5 ui-monospace,monospace;padding:5px 8px
}
.composer textarea,#snippet{resize:vertical}
.composer input,.composer select{min-height:32px}
.composer :is(input,textarea,select):focus,#snippet:focus{border-color:var(--accent);outline:1px solid var(--accent);outline-offset:0}
.composer :is(input,textarea)::placeholder{color:var(--muted);opacity:1}
.composer :is(input,textarea,select),.result :is(button,textarea,pre){scroll-margin-top:60px}
.composer label.destination,#environments label,#credentials label{
  display:grid;align-items:center;grid-template-columns:min(10rem,35%) minmax(0,1fr);
  column-gap:10px;margin-top:9px
}
#environments small:empty,#credentials small:empty{display:none}
.composer .destination input,#environments :is(select,input),#credentials :is(select,input){margin:0}
#params,#body-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,178px),1fr));gap:0 12px}
.choices{display:flex;gap:10px}
.choices label{flex:1}
.choices label:first-child{flex:1.5}
#notice,.controls,#metadata{margin-top:12px}
.controls{display:flex;align-items:center;gap:18px}
#cancel{color:var(--danger);font-weight:600}
.result{background:var(--quiet);border-left:1px solid var(--line)}
.samples{display:flex;align-items:center;gap:15px;padding-top:10px;margin-top:18px;border-top:1px solid var(--line)}
.samples h3{margin-right:auto}
.samples button,#copy-code{color:var(--accent);font:550 .82rem/1.4 system-ui;min-height:32px}
.samples button[aria-pressed=true],.samples button:hover,#copy-code:hover{text-decoration:underline;text-underline-offset:4px}
#copy-code{margin-top:4px}
#snippet{white-space:pre-wrap;overflow-wrap:anywhere}
#body-help:not(:empty),#credentials p,#code-view p{margin-top:6px}
#credentials input{font-family:system-ui}
.composer input[type=file]{white-space:normal}
#body-settings{margin-top:14px;border-top:1px solid var(--line)}
.result pre{background:transparent;white-space:pre-wrap;overflow-wrap:anywhere;border:0;border-radius:0;padding:2px 0}
#outcome{font-size:.86rem;margin-top:8px;color:var(--muted)}
.result:has(#output:not([hidden])) #outcome:not(.error){font:600 .86rem/1.55 ui-monospace,monospace;color:var(--accent)}
#outcome.error{color:var(--danger)}
#metadata summary{list-style:disclosure-closed inside;padding:3px 0;font-size:.82rem}
#metadata[open] summary{list-style:disclosure-open inside}
@media(min-width:761px){
  #request[open]{display:grid;grid-template-rows:auto minmax(0,1fr);overflow:hidden}
  .workbench{min-height:0}
  .composer,.result{overflow:auto;overscroll-behavior:contain;min-height:0}
}
@media(min-width:761px) and (max-width:960px){
  .choices{display:block}
  .composer .choices label:not([hidden]){display:grid;grid-template-columns:7.3rem minmax(0,1fr);gap:10px;align-items:center}
  .choices select{margin-top:0}
}
@media(max-width:760px){
  #request{width:100%;max-width:100%;max-height:100vh;max-height:100dvh;border:0;border-radius:0}
  .workbench,.choices{display:block}
  .window-head{padding:5px 12px}
  .window-head h2{font-size:.92rem}
  .composer,.result{padding:15px}
  .result{border-left:0;border-top:1px solid var(--line)}
  .composer label.destination,#environments label,#credentials label{display:block}
  .composer .destination input,#environments :is(select,input),#credentials :is(select,input){margin-top:4px}
  .composer input,.composer textarea,#snippet{font-size:16px}
  #server{font-family:system-ui}
  .composer input,.composer select,.samples button,#copy-code,.primary,#cancel{min-height:40px}
}
@media print{#request,.try{display:none}}`;
function script(fields, access) {
    return String.raw `(function(){
  const get = id => document.getElementById(id);
  const dialog = get('request');
  const server = get('server');
  const params = get('params');
  const body = get('body');
  const headers = get('headers');
  const send = get('send');
  const cancel = get('cancel');
  const metadata = get('metadata');
  const output = get('output');
  let method, route, media, pending;

  function addLabel(parent, text, input, hint){
    const label = document.createElement('label');
    const small = document.createElement('small');
    small.textContent = hint || '';
    label.append(text, small, input);
    parent.append(label);
  }
  ${fields ? fieldScript : ''}
  ${access ? accessScript : ''}
  ${snippetScript}

  ${fields || access ? MENU_SCRIPT : ''}
  // Changing destinations must not reuse free-form headers either.
  server.addEventListener('input', () => { headers.value = ''; });

  function show(message, error) {
    get('outcome').textContent = message;
    get('outcome').classList.toggle('error', !!error);
    if (error && dialog.open && window.matchMedia && window.matchMedia('(max-width: 760px)').matches) {
      get('outcome').scrollIntoView?.({block:'center'});
    }
  }

  function resetResponse(){
    metadata.hidden = output.hidden = true;
    metadata.open = false;
    metadata.querySelector('pre').textContent = output.textContent = '';
    show('No request sent.');
    dialog.querySelector('.result').scrollTop = 0;
  }

  function busy(value){
    const restore = document.activeElement === send || document.activeElement === cancel;
    dialog.querySelector('fieldset').disabled = send.disabled = value;
    cancel.hidden = !value;
    if (restore && dialog.open) (value ? cancel : send).focus({preventScroll:true});
  }

  function stop(){
    if (!pending) return;
    pending.abort();
    pending = null;
    busy(false);
    show('Request cancelled. The server may already have received it.');
  }

  function clear(){
    stop();
    params.replaceChildren();
    hideSnippet();
    ${fields ? 'resetFields();' : ''}
    ${access ? 'resetAccess();' : ''}
    server.value = body.value = headers.value = '';
    resetResponse();
  }

  function open(item){
    clear();
    method = item.querySelector('.badge').textContent;
    route = item.dataset.route || item.querySelector('.path').textContent;
    get('request-path').textContent = method + ' ' + route;
    server.value = document.querySelector('.base code').textContent;
    if (/^\/(?!\/)/.test(server.value) && /^https?:$/.test(location.protocol)) server.value = location.origin + server.value;
    media = '';
    get('payload').hidden = method === 'GET' || method === 'HEAD';
    body.required = item.hasAttribute('data-body-required');
    get('media').textContent = (media || 'JSON by default') + (body.required ? ' · required' : '');
    body.placeholder = !media || isJson(media) ? '{ }' : 'Request text';
    ${access ? 'setupAccess(item);' : ''}
    ${fields ? 'mountFields(item);' : ''}
    get('notice').textContent = (item.querySelector('.lock') ? 'Protected endpoint. ' : '') +
      'Sends a real request directly to this URL. No cookies or automatic credentials. Fields are cleared on close.';
    send.textContent = 'Send ' + method;
    dialog.showModal();
    ${fields || access ? 'fitMenus();' : ''}
    dialog.scrollTop = 0;
    dialog.querySelector('.composer').scrollTop = 0;
    dialog.querySelector('.result').scrollTop = 0;
  }

  function isJson(type) {
    return /[+/]json\s*(?:;|$)/i.test(type);
  }

  // Preserve the server's mount path. Route text never chooses a different host.
  function target(){
    const value = server.value.trim();
    let url;
    try { url = new URL(value); } catch (_) {}
    if (!url || !/^https?:\/\//i.test(value) || url.username || url.password || /[?#\\{}]/.test(value)) {
      throw Error('Enter an HTTP(S) base URL without credentials, query or fragment.');
    }
    return url;
  }

  function putHeader(fields, key, value) {
    if (/^(cookie2?|set-cookie|host|content-length|origin|referer|proxy-.*|sec-.*)$/i.test(key)) {
      throw Error('Browser-managed headers cannot be set here.');
    }
    try { fields.set(key, value); } catch (_) { throw Error('Check the header names and values.'); }
  }

  function request(redact = false){
    const url = target();
    const fields = new Headers();
    for (const line of headers.value.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const split = line.indexOf(':');
      const key = line.slice(0, split).trim();
      if (split < 1 || !key) throw Error('Use one Header: value pair per line.');
      putHeader(fields, key, line.slice(split + 1).trim());
    }
    const options = {method, headers:fields, credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer'};
    const path = new Map();
    const data = {url, fields, path, options, redact, source:body.value};
    ${fields ? 'readParameters.forEach(read => read(data)); structuredBody(data);' : ''}
    ${access ? 'authorize(data);' : ''}
    const filled = route.replace(/\{(\w+)\}/g, (_, key) => path.get(key) || '{' + key + '}');
    if (!filled.startsWith('/') || /[{}\\?#]/.test(filled) || /(^|\/)(\.|%2e){1,2}(\/|$)/i.test(filled)) {
      throw Error('This route has an unsupported path or unresolved parameters.');
    }
    url.pathname = url.pathname.replace(/\/+$/, '') + filled;
    if (method !== 'GET' && method !== 'HEAD' && !data.handled) {
      const raw = data.source;
      if (body.required && !raw.trim()) throw Error('Enter the required request body.');
      if (raw) {
        const type = fields.get('content-type') || media || 'application/json';
        if (media && type.split(';')[0].trim().toLowerCase() !== media.split(';')[0].trim().toLowerCase()) {
          throw Error('Use the declared content type: ' + media);
        }
        if (/^(multipart\/|image\/|audio\/|video\/|application\/octet-stream)/i.test(type)) {
          throw Error('Select a declared multipart form or use a text body.');
        }
        if (isJson(type)) {
          try { JSON.parse(raw); } catch (_) { throw Error('Check the JSON request body.'); }
        }
        putHeader(fields, 'Content-Type', type);
        options.body = redact ? redactedBody(raw,type) : raw;
      }
    }
    return {url:url.href, options};
  }

  // Bound the response preview, including for streaming endpoints.
  async function preview(response) {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '', remaining = 512 * 1024;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      text += decoder.decode(value.subarray(0, remaining), {stream:true});
      remaining -= value.length;
      if (remaining < 0) {
        await reader.cancel();
        return text + decoder.decode() + '\n… Preview limited to 512 KiB.';
      }
    }
    text += decoder.decode();
    if (isJson(response.headers.get('content-type') || '')) {
      try { return JSON.stringify(JSON.parse(text), null, 2); } catch (_) {}
    }
    return text;
  }

  send.onclick = async function(){
    if (pending || !dialog.open) return;
    resetResponse();
    let data;
    try { data = request(); }
    catch (error) { show(error.message, true); return; }
    const controller = new AbortController();
    pending = controller;
    busy(true);
    show('Sending…');
    const started = performance.now();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(data.url, {...data.options, signal:controller.signal});
      const text = await preview(response);
      if (controller !== pending) return;
      const ms = Math.round(performance.now() - started);
      show('HTTP ' + response.status + ' ' + response.statusText + ' · ' + ms + ' ms', !response.ok);
      output.textContent = text || 'Empty response body.';
      output.hidden = false;
      const lines = [];
      response.headers.forEach((v,k) => { if (k !== 'set-cookie') lines.push(k + ': ' + v); });
      metadata.querySelector('pre').textContent = lines.join('\n');
      metadata.hidden = !lines.length;
    } catch (_) {
      if (controller !== pending) return;
      show(controller.signal.aborted ? 'Timed out after 30 seconds.' :
        'Request failed. Check the server, browser CORS policy, HTTPS or a blocked redirect.', true);
    } finally {
      clearTimeout(timeout);
      if (controller === pending) {
        pending = null;
        busy(false);
        if (window.matchMedia && window.matchMedia('(max-width: 760px)').matches) {
          get('outcome').scrollIntoView?.({block:'center'});
        }
      }
    }
  };

  // Editing the target or body must not attribute the previous result to it.
  const invalidate = () => { if (!pending && !output.hidden) resetResponse(); };
  dialog.addEventListener('input', invalidate);
  dialog.addEventListener('change', invalidate);
  cancel.onclick = stop;
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { if (!dialog.open) clear(); });
  window.addEventListener('pagehide', () => { if (dialog.open) dialog.close(); clear(); });
  document.querySelectorAll('details.op').forEach(item => {
    if (/^(CONNECT|TRACE|TRACK)$/i.test(item.querySelector('.badge').textContent)) return;
    const button = document.createElement('button');
    button.className = 'primary try';
    button.textContent = 'Try it';
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = () => open(item);
    item.querySelector('.op-tools').prepend(button);
  });
})();`;
}

/**
 * Self-contained static HTML documentation generator.
 * 自包含的静态 HTML 文档生成器。
 *
 * The output is a single file with zero external resources: inline `<style>`
 * and `<script>`, system font stack, system/light/dark themes, endpoint navigation and an optional request console.
 */
function esc(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
function schemaJson(schema) {
    try {
        return JSON.stringify(schema, null, 2) ?? String(schema);
    }
    catch {
        return String(schema);
    }
}
/** Keep wide tables keyboard-scrollable without forcing the whole page wider. */
function table(title, headings, rows) {
    const columns = headings.map(label => `<th scope="col">${label}</th>`).join('');
    return `<h4>${title}</h4><div class="table-wrap" role="region" aria-label="${title}" tabindex="0">` +
        `<table><thead><tr>${columns}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
/** Build offline links only. Do not fetch other versions or external examples. */
function versionLinks(manifest, current) {
    if (!manifest)
        return ['', ''];
    function safe(href) {
        if (!href || /[\u0000-\u0020\\?]/.test(href) || href.startsWith('//'))
            return false;
        try {
            const url = new URL(href, 'https://docs.invalid/');
            return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
        }
        catch {
            return false;
        }
    }
    const active = current ?? manifest.defaultVersion;
    const links = manifest.versions.filter(v => safe(v.href)).map(v => `<a href="${esc(v.href)}"${v.id === active ? ' aria-current="page"' : ''}>${esc(v.label)}</a>`).join('');
    const results = manifest.search.filter(entry => entry.version !== active && safe(entry.href)).map(entry => {
        const version = manifest.versions.find(v => v.id === entry.version);
        const label = [version?.label || entry.version, entry.method, entry.path, entry.summary].filter(Boolean).join(' · ');
        const index = [label, entry.version, entry.operationId, ...entry.tags, ...(version?.aliases ?? [])].join(' ').toLowerCase();
        return `<a hidden data-index="${esc(index)}" href="${esc(entry.href)}">${esc(label)}</a>`;
    }).join('');
    return [links ? `<div class="versions" role="navigation" aria-label="Versions">Versions ${links}</div>` : '',
        results ? `<section id="versions-found" hidden><h3>Other versions</h3>${results}</section>` : ''];
}
function additionalData(title, value) {
    if (!value || typeof value !== 'object' || !Object.keys(value).length)
        return '';
    return `<details class="aux"><summary>${title}</summary><pre tabindex="0">${esc(schemaJson(value))}</pre></details>`;
}
function definitions(doc) {
    const rows = Object.entries(doc.schemas ?? {}).map(([name, schema]) => `<details data-index="${esc(name.toLowerCase())}">` +
        `<summary>${esc(name)}</summary><pre data-schema="${esc(name)}" tabindex="0">${esc(schemaJson(schema))}</pre></details>`);
    return (rows.length ? `<section id="schemas"><h3>Schemas</h3>${rows.join('')}</section>` : '') +
        additionalData('Webhooks', doc.webhooks) + additionalData('Security schemes', doc.securitySchemes);
}
/** Keep example payloads inert. External example URLs are informational only. */
function examples$1(source) {
    const entries = Object.entries(source.examples ?? {});
    if (source.example !== undefined)
        entries.unshift(['Example', { value: source.example }]);
    return entries.map(([name, example]) => {
        if (!example || example.value === undefined)
            return '<p class="muted">External example not loaded: ' + esc(name) + '</p>';
        const label = example.summary || name;
        return `<details class="aux"><summary>${esc(label)}</summary>` +
            `<pre data-example="${esc(label)}" tabindex="0">${esc(schemaJson(example.value))}</pre></details>`;
    }).join('');
}
function paramTable$1(parameters) {
    if (parameters.length === 0)
        return '';
    const rows = parameters.map(p => {
        const attrs = [`data-in="${esc(p.in)}"`, p.required ? 'data-required' : ''];
        if ('explode' in p && p.explode === false)
            attrs.push('data-joined');
        return `<tr ${attrs.filter(Boolean).join(' ')}><td><code>${esc(p.name)}</code></td><td>${esc(p.in)}</td>` +
            `<td>${p.required ? 'Yes' : 'No'}</td><td>${esc(p.description ?? '')}</td>` +
            `<td><code>${esc(schemaJson(p.schema))}</code>${examples$1(p)}</td></tr>`;
    }).join('');
    return table('Parameters', ['Name', 'In', 'Required', 'Description', 'Schema'], rows);
}
function requestBodyBlock$1(op) {
    if (!op.requestBody)
        return '';
    const description = op.requestBody.description ? `<p class="muted">${esc(op.requestBody.description)}</p>` : '';
    const required = op.requestBody.required ? '' : ' <span class="muted">(optional)</span>';
    const blocks = Object.entries(op.requestBody.content).map(([type, item]) => `<div data-media="${esc(type)}"><code class="media-name">${esc(type)}</code>` +
        `<pre tabindex="0">${esc(schemaJson(item.schema ?? {}))}</pre>${examples$1(item)}</div>`);
    return `<h4>Request body${required}</h4>${description}${blocks.join('')}`;
}
function responsesTable$1(op) {
    const single = op.responses[0];
    if (op.responses.length === 1 && single.status === 'default' && !single.content && !single.headers && !single.links) {
        return `<h4>Responses</h4><p><code>default</code> · ${esc(single.description)}</p>`;
    }
    const rows = op.responses.map(r => {
        const schemas = Object.entries(r.content ?? {}).map(([type, item]) => `<code class="media-name">${esc(type)}</code><code>${esc(schemaJson(item.schema ?? {}))}</code>${examples$1(item)}`).join('');
        return `<tr><td>${esc(r.status)}</td><td>${esc(r.description)}` +
            additionalData('Headers', r.headers) + additionalData('Links', r.links) + `</td><td>${schemas}</td></tr>`;
    }).join('');
    return table('Responses', ['Status', 'Description', 'Schema'], rows);
}
function securityInfo(op, doc, tryIt) {
    const security = op.security ?? doc.security ?? (op.requiresAuth ? [{ bearerAuth: [] }] : []);
    if (!security?.length)
        return '';
    const alternatives = security.map(requirement => Object.entries(requirement).map(([id, scopes]) => {
        const scheme = doc.securitySchemes?.[id] ?? (id === 'bearerAuth' ? { type: 'http', scheme: 'bearer' } : undefined);
        const type = scheme?.type === 'http' && String(scheme.scheme).toLowerCase() === 'bearer' ? 'bearer'
            : scheme?.type === 'apiKey' && scheme.in === 'header' && typeof scheme.name === 'string' ? 'header' : 'unsupported';
        const key = type === 'header' ? String(scheme?.name) : 'Authorization';
        const description = type === 'unsupported' ? String(scheme?.type ?? 'external') + ' · documentation only'
            : type === 'header' ? key : 'Bearer';
        const text = id + ' (' + description + ')' + (scopes.length ? ': ' + scopes.join(', ') : '');
        return { type, key, text };
    }));
    const text = alternatives.map(set => set.map(s => s.text).join(' + ') || 'Anonymous').join(' or ');
    const attrs = tryIt ? ' data-security="' + esc(JSON.stringify(alternatives)) + '"' : '';
    return `<p class="auth-info muted"${attrs}>Authentication: ${esc(text)}</p>`;
}
function renderOperation$1(op, doc, tryIt) {
    const auth = op.requiresAuth ? '<span class="lock" role="img" aria-label="Protected" title="Protected"></span>' : '';
    const deprecated = op.deprecated ? ' <span class="deprecated">deprecated</span>' : '';
    const method = op.method.toUpperCase();
    // Normalization falls back to the method + path, which this row already shows.
    const summary = op.summary === `${method} ${op.path}` ? '' : op.summary;
    const caption = summary ? `<span class="op-summary">${esc(summary)}</span>` : '';
    const detail = op.description === summary ? '' : op.description;
    const description = detail ? `<p class="op-desc">${esc(detail)}</p>` : '';
    const search = [method, op.path, summary, detail, ...op.tags, op.operationId, op.openapiPath].filter(Boolean).join(' ');
    let attrs = '';
    if (tryIt) {
        if (op.openapiPath !== op.path)
            attrs += ` data-route="${esc(op.openapiPath)}"`;
        if (op.requestBody?.required)
            attrs += ' data-body-required';
        if (op.servers?.length)
            attrs += ` data-servers="${esc(JSON.stringify(op.servers))}"`;
    }
    return `<details class="op" id="op-${esc(op.operationId)}"${attrs} data-search="${esc(search.toLowerCase())}">
  <summary><span class="row"><span class="badge" data-method="${esc(method)}">${esc(method)}</span><code class="path${summary ? '' : ' full'}">${esc(op.path)}</code>${caption}<span class="flags">${auth}${deprecated}</span></span></summary>
  <div class="op-body">${description}${securityInfo(op, doc, tryIt)}${additionalData('Operation servers', op.servers)}${paramTable$1(op.parameters)}${requestBodyBlock$1(op)}${responsesTable$1(op)}${additionalData('Callbacks', op.callbacks)}</div>
</details>`;
}
const indentOptional = (markup) => markup ? '    ' + markup : '';
/** Generate self-contained HTML. Set `tryIt: false` for a read-only reference. */
function generateHtml(apiDoc, groupBy, options = {}) {
    const tryIt = options.tryIt !== false;
    const [versions, results] = versionLinks(options.versions, options.currentVersion);
    const request = tryIt ? requestAssets(apiDoc) : { ui: '', css: '', script: '' };
    const servers = tryIt && apiDoc.servers?.length ? ` data-servers="${esc(JSON.stringify(apiDoc.servers))}"` : '';
    const groups = groupOperations(apiDoc.operations, groupBy);
    const stats = apiDoc.stats;
    // Chips must mirror the rendered sections. Using `stats.tags` here would add
    // chips for secondary tags that never own a section, so they filter to nothing.
    const chips = [`<button class="chip active" data-tag="__all__">All endpoints<span>${stats.total}</span></button>`];
    for (const group of groups) {
        chips.push(`<button class="chip" data-tag="${esc(group.name)}">${esc(group.name)}<span>${group.operations.length}</span></button>`);
    }
    const sections = groups
        .map(group => {
        const body = group.operations.map(op => renderOperation$1(op, apiDoc, tryIt)).join('');
        return `<section class="tag" data-group="${esc(group.name)}"><h3>${esc(group.name)} ` +
            `<span class="count">${group.operations.length} endpoint${group.operations.length === 1 ? '' : 's'}</span></h3>` +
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
<style>${CSS}${request.css}</style>
<noscript><style>#theme,.toolbar,aside,#menu{display:none}.layout{display:block}</style></noscript>
</head>
<body>
<header><div class="bar">
  <button id="menu" aria-label="Show navigation" aria-controls="sidebar">
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
      <rect x="2" y="3" width="16" height="14" rx="2"/><path d="M7 3v14"/>
    </svg>
  </button>
  <h1>${esc(apiDoc.info.title)} <span class="version">v${esc(apiDoc.info.version)}</span></h1>
  <div id="theme" role="group" aria-label="Color theme">
    <button data-mode="system">System</button><button data-mode="light">Light</button><button data-mode="dark">Dark</button>
  </div>
</div></header>
<div class="layout">
  <aside id="sidebar"><div class="groups"><strong>Groups</strong><div class="chips" role="group" aria-label="Filter by group">${chips.join('')}</div></div></aside>
  <main>
${indentOptional(versions)}
    <div class="intro">
      <h2>Endpoint reference</h2>
      <div class="stats"><span><b>${stats.total}</b> endpoint${stats.total === 1 ? '' : 's'}</span><span><b>${stats.public}</b> public</span><span><b>${stats.protected}</b> protected</span></div>
    </div>
    <p class="base"${servers}>Base URL <code>${esc(apiDoc.baseUrl)}</code></p>
${indentOptional(additionalData('Servers', apiDoc.servers))}
    ${apiDoc.info.description ? `<p class="description">${esc(apiDoc.info.description)}</p>` : ''}
    <div class="toolbar">
      <label class="search">
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input id="search" type="search" placeholder="Search APIs, types, versions…" aria-label="Search endpoints" aria-keyshortcuts="/">
        <kbd aria-hidden="true">/</kbd>
      </label>
      <span id="results" role="status"></span>
      <button id="expand">Expand all</button>
    </div>
    <div id="empty" class="empty" hidden>No endpoints match your search. <button id="reset">Reset filters</button></div>
${indentOptional(results)}
${indentOptional(sections)}
${indentOptional(definitions(apiDoc))}
    <footer>Generated with @chaeco/auto-api-docs</footer>
  </main>
</div>
<dialog id="drawer" aria-label="Endpoint navigation"><button class="close" aria-label="Close navigation" autofocus>×</button></dialog>
${request.ui}
<script>${SCRIPT}</script>
${request.script}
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
function explicit(item) {
    if (item.example !== undefined)
        return item.example;
    const named = Object.values(item.examples ?? {}).find(example => example.value !== undefined);
    return named ? named.value : item.schema.example;
}
function sampleText(value) {
    if (value === undefined)
        return '';
    return typeof value === 'string' ? value : JSON.stringify(value);
}
function buildUrl(op, base) {
    // Framework modifiers are not part of a Postman variable's name. Use the
    // normalized template for both URL representations, including wildcards.
    const path = toColonPath(op.openapiPath);
    const segments = path.split('/').filter(Boolean);
    const pathParams = op.parameters.filter(p => p.in === 'path');
    const queryParams = op.parameters.filter(p => p.in === 'query');
    const url = {
        raw: base + path,
        host: [base],
        path: segments,
    };
    if (pathParams.length > 0) {
        url.variable = pathParams.map(p => ({
            key: p.name,
            value: sampleText(explicit(p)),
            description: p.description,
        }));
    }
    if (queryParams.length > 0) {
        url.query = queryParams.map(p => ({
            key: p.name,
            value: sampleText(explicit(p)),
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
function exampleFromSchema(schema, depth = 0, doc) {
    if (!isPlainObject(schema) || depth > 8)
        return null;
    if (schema.example !== undefined)
        return schema.example;
    if (typeof schema.$ref === 'string' && doc) {
        const target = pointer$1({ components: { schemas: doc.schemas } }, schema.$ref);
        if (target)
            return exampleFromSchema(target, depth + 1, doc);
    }
    if (Array.isArray(schema.examples) && schema.examples.length)
        return schema.examples[0];
    if (schema.const !== undefined)
        return schema.const;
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
        return exampleFromSchema(branch, depth + 1, doc);
    const type = schema.type ?? (isPlainObject(schema.properties) ? 'object' : undefined);
    if (type === 'object') {
        const example = {};
        const props = isPlainObject(schema.properties) ? schema.properties : {};
        for (const [name, prop] of Object.entries(props)) {
            example[name] = exampleFromSchema(prop, depth + 1, doc);
        }
        return example;
    }
    if (type === 'array') {
        return isPlainObject(schema.items) ? [exampleFromSchema(schema.items, depth + 1, doc)] : [];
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
function formFields(schema, allowFiles, sample) {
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
        const value = isPlainObject(sample) && Object.hasOwn(sample, key) ? sample[key] : exampleFromSchema(prop);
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
function buildBody(mediaType, schema, doc, sample) {
    // Parameters describe the encoding or boundary, not the body mode.
    const type = mediaType.split(';', 1)[0].trim().toLowerCase();
    if (type.includes('json')) {
        return {
            mode: 'raw',
            raw: JSON.stringify(sample !== undefined ? sample : exampleFromSchema(schema, 0, doc), null, 2),
            options: { raw: { language: 'json' } },
        };
    }
    if (type === 'application/x-www-form-urlencoded') {
        return { mode: 'urlencoded', urlencoded: formFields(schema, false, sample) };
    }
    if (type === 'multipart/form-data') {
        return { mode: 'formdata', formdata: formFields(schema, true, sample) };
    }
    const example = sample !== undefined ? sample : exampleFromSchema(schema, 0, doc);
    return {
        mode: 'raw',
        raw: typeof example === 'string' ? example : '',
        options: { raw: { language: 'text' } },
    };
}
function buildRequest(op, doc, base, mediaType, sample) {
    const request = {
        method: op.method,
        header: op.parameters.filter(p => p.in === 'header').map(p => ({
            key: p.name,
            value: /^(authorization|cookie)$/i.test(p.name) ? '' : sampleText(explicit(p)),
            disabled: !p.required,
        })),
        url: buildUrl(op, base),
    };
    const names = op.security?.length === 1 ? Object.keys(op.security[0]) : [];
    const scheme = names.length === 1 ? doc.securitySchemes?.[names[0]] : undefined;
    if (op.requiresAuth && ((!op.security || (names.length === 1 && names[0] === 'bearerAuth' && !scheme)) ||
        (scheme?.type === 'http' && scheme.scheme === 'bearer'))) {
        request.auth = {
            type: 'bearer',
            bearer: [{ key: 'token', value: '{{token}}', type: 'string' }],
        };
    }
    if (op.requiresAuth && scheme?.type === 'apiKey' && scheme.in === 'header') {
        request.auth = { type: 'apikey', apikey: [
                { key: 'key', value: scheme.name, type: 'string' },
                { key: 'value', value: '{{apiKey_' + names[0] + '}}', type: 'string' },
                { key: 'in', value: 'header', type: 'string' },
            ] };
    }
    if (op.requestBody && mediaType) {
        const schema = op.requestBody.content[mediaType]?.schema;
        const resolved = typeof schema?.$ref === 'string'
            ? pointer$1({ components: { schemas: doc.schemas } }, schema.$ref) ?? schema : schema;
        const body = buildBody(mediaType, resolved, doc, sample);
        // Multipart boundaries are generated by Postman; a manual header breaks them.
        if (body.mode === 'raw') {
            request.header.push({ key: 'Content-Type', value: mediaType });
        }
        request.body = body;
    }
    return request;
}
function savedResponses(op, doc) {
    const saved = [];
    for (const response of op.responses) {
        // Postman response codes are integers. Keep ranges and default in the
        // item description instead of inventing a concrete status.
        if (!/^[1-5]\d\d$/.test(response.status))
            continue;
        const media = Object.entries(response.content ?? {});
        const base = { status: response.description, code: Number(response.status) };
        const name = response.status + ' ' + response.description;
        if (!media.length)
            saved.push({ ...base, name, body: '' });
        for (const [type, entry] of media) {
            const named = Object.entries(entry.examples ?? {}).filter(([, item]) => item.value !== undefined);
            const cases = named.length ? named.map(([key, item]) => ({ key, value: item.value })) :
                [{ key: '', value: explicit(entry) }];
            for (const item of cases) {
                const value = item.value !== undefined ? item.value : exampleFromSchema(entry.schema, 0, doc);
                const body = /[+/]json(?:;|$)/i.test(type) ? JSON.stringify(value, null, 2) : typeof value === 'string' ? value : '';
                saved.push({ ...base, name: [name, type, item.key].filter(Boolean).join(' · '), body,
                    header: [{ key: 'Content-Type', value: type }] });
            }
        }
    }
    return saved;
}
function buildItems(op, doc, base) {
    const media = Object.entries(op.requestBody?.content ?? {});
    const variants = [];
    for (const [type, entry] of media) {
        const named = Object.entries(entry.examples ?? {}).filter(([, item]) => item.value !== undefined);
        if (named.length) {
            for (const [name, item] of named)
                variants.push({ media: type, sample: item.value, name });
        }
        else
            variants.push({ media: type, sample: explicit(entry) });
    }
    if (!variants.length)
        variants.push({});
    const saved = savedResponses(op, doc);
    const other = op.responses.filter(r => !/^[1-5]\d\d$/.test(r.status));
    const description = [op.description, op.deprecated ? '(deprecated)' : undefined,
        ...other.map(r => r.status + ': ' + r.description),
        ...(op.parameters.filter(p => p.in === 'cookie').map(p => 'Cookie parameter: ' + p.name + ' (configure manually)')),
        ...(op.security?.length ? ['Security: ' + JSON.stringify(op.security)] : [])]
        .filter(Boolean).join('\n\n');
    return variants.map(({ media, sample, name }) => ({
        name: variants.length > 1 ? [op.summary, media, name].filter(Boolean).join(' · ') : op.summary,
        request: buildRequest(op, doc, base, media, sample),
        ...(saved.length && { response: saved }),
        ...(description && { description }),
    }));
}
/** Build the full Postman collection v2.1 object. */
function buildPostmanCollection(apiDoc, groupBy) {
    const groups = groupOperations(apiDoc.operations, groupBy);
    const endpoints = new Map();
    const variables = [];
    for (const op of apiDoc.operations) {
        if (!op.servers?.length)
            continue;
        const url = serverUrl(op.servers[0]).replace(/\/$/, '');
        const key = 'server_' + (variables.length + 1);
        variables.push({ key, value: url, type: 'string' });
        endpoints.set(op, '{{' + key + '}}');
    }
    const collection = {
        info: {
            name: apiDoc.info.title,
            schema: POSTMAN_SCHEMA,
            version: apiDoc.info.version,
        },
        variable: [
            { key: 'baseUrl', value: apiDoc.baseUrl, type: 'string' },
            { key: 'token', value: '', type: 'string' },
            ...variables,
            ...Object.entries(apiDoc.securitySchemes ?? {})
                .filter(([, scheme]) => scheme.type === 'apiKey' && scheme.in === 'header')
                .map(([key]) => ({ key: 'apiKey_' + key, value: '', type: 'string' })),
        ],
        item: groups.map(group => ({
            name: group.name,
            item: group.operations.flatMap(op => buildItems(op, apiDoc, endpoints.get(op) ?? '{{baseUrl}}')),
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
function jsonBlock(value) {
    return '\n\n```json\n' + JSON.stringify(value, null, 2) + '\n```\n';
}
function examples(label, entry) {
    if (entry.example !== undefined)
        return '**' + label + ' · example**' + jsonBlock(entry.example);
    return Object.entries(entry.examples ?? {}).map(([name, item]) => {
        const heading = '**' + label + ' · `' + code(name) + '`**';
        return heading + (item.summary ? ': ' + item.summary : '') +
            (item.description ? '\n\n' + item.description : '') +
            (item.value !== undefined ? jsonBlock(item.value) : '\n\nExternal example (not fetched): ' + code(item.externalValue ?? item.$ref ?? '') + '\n');
    }).join('\n');
}
function requestBodyBlock(op) {
    if (!op.requestBody)
        return '';
    const description = op.requestBody.description ? '\n*' + op.requestBody.description + '*\n' : '';
    const required = op.requestBody.required ? '' : ' *(optional)*';
    return description + Object.entries(op.requestBody.content).map(([type, media]) => '\n**Request body**' + required + ' (`' + code(type) + '`):' + jsonBlock(media.schema) +
        examples('Request ' + code(type), media)).join('\n');
}
function responsesTable(op) {
    const outlines = [];
    const rows = op.responses.map(response => {
        const cells = Object.entries(response.content ?? {}).map(([type, media]) => {
            const label = code(response.status) + ' · ' + code(type);
            const block = examples(label, media);
            if (block)
                outlines.push(block);
            return '`' + cell(code(type)) + '` · `' + cell(code(schemaText(media.schema))) + '`';
        });
        if (response.headers)
            outlines.push('**' + code(response.status) + ' headers**' + jsonBlock(response.headers));
        if (response.links)
            outlines.push('**' + code(response.status) + ' links**' + jsonBlock(response.links));
        return '| ' + cell(response.status) + ' | ' + cell(response.description) + ' | ' + cells.join('<br>') + ' |';
    });
    return '\n| Status | Description | Schema |\n| --- | --- | --- |\n' +
        rows.join('\n') + '\n\n' + outlines.join('\n');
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
    if (op.security?.length)
        parts.push('**Security**' + jsonBlock(op.security));
    if (op.servers?.length)
        parts.push('**Operation servers**' + jsonBlock(op.servers));
    if (op.callbacks)
        parts.push('**Callbacks (documentation only)**' + jsonBlock(op.callbacks));
    const params = paramTable(op.parameters);
    if (params)
        parts.push(`**Parameters:**${params}\n`);
    for (const param of op.parameters) {
        const block = examples(code(param.name), param);
        if (block)
            parts.push(block);
    }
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
    if (apiDoc.servers?.length)
        lines.push('## Servers', jsonBlock(apiDoc.servers));
    if (apiDoc.securitySchemes)
        lines.push('## Security schemes', jsonBlock(apiDoc.securitySchemes));
    if (apiDoc.schemas) {
        lines.push('## Schemas', '');
        for (const [name, schema] of Object.entries(apiDoc.schemas))
            lines.push('### ' + code(name), jsonBlock(schema));
    }
    if (apiDoc.webhooks)
        lines.push('## Webhooks (documentation only)', jsonBlock(apiDoc.webhooks));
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
/** Route adapters and OpenAPI import both terminate at one IR, before rendering. */
async function buildContract(input, options = {}) {
    if (input && !Array.isArray(input) && typeof input === 'object' &&
        ('openapi' in input || ('operations' in input && 'info' in input && 'stats' in input))) {
        const imported = 'openapi' in input
            ? importOpenApi(input)
            : { apiDoc: structuredClone(input), warnings: [] };
        const doc = imported.apiDoc;
        if (options.openapiVersion && options.openapiVersion !== (doc.openapiVersion ?? '3.0.3')) {
            throw new TypeError('auto-api-docs: importing a document cannot convert its OpenAPI dialect');
        }
        const keys = ['components', 'webhooks', 'security', 'securitySchemes', 'servers'];
        for (const key of keys) {
            if (options[key] !== undefined)
                throw new TypeError('auto-api-docs: set ' + key + ' on the input document');
        }
        const retained = doc.operations.filter(op => {
            const matches = (pattern) => matchesFilter(op.path, op.method, pattern);
            return (!options.includeTags?.length || op.tags.some(tag => options.includeTags?.includes(tag))) &&
                !op.tags.some(tag => options.excludeTags?.includes(tag)) &&
                (!options.includePaths?.length || options.includePaths.some(matches)) && !options.excludePaths?.some(matches);
        });
        if (retained.length < doc.operations.length) {
            const paths = new Set(retained.map(op => op.openapiPath));
            doc.operations = retained;
            doc.stats = buildApiDoc(retained, {}).stats;
            doc.pathMetadata = Object.fromEntries(Object.entries(doc.pathMetadata ?? {}).filter(([key]) => paths.has(key)));
            if (!retained.length)
                imported.warnings.push('All operations were filtered out.');
        }
        if (options.baseUrl?.trim()) {
            doc.baseUrl = options.baseUrl.trim().replace(/\/+$/, '') || '/';
            doc.servers = [{ url: doc.baseUrl }];
        }
        if (options.title?.trim())
            doc.info.title = options.title.trim();
        if (options.version?.trim())
            doc.info.version = options.version.trim();
        if (options.description?.trim())
            doc.info.description = options.description.trim();
        if (!('openapi' in input))
            contractWarnings(doc, imported.warnings);
        return imported;
    }
    const routes = extractRoutes(input);
    if (routes.length === 0)
        throw new Error(NO_ROUTES_MESSAGE);
    const { operations, warnings, schemas } = await normalizeRoutes(routes, options);
    if (!operations.length) {
        warnings.push('All routes were filtered out (includeTags/excludeTags/includePaths/excludePaths); ' +
            'the generated documents are empty.');
    }
    const apiDoc = buildApiDoc(operations, options, schemas);
    contractWarnings(apiDoc, warnings);
    return { apiDoc, warnings };
}
/**
 * Generate API documentation artifacts.
 *
 * @param input   A route registry app, bare route list, parsed OpenAPI object or ApiDoc.
 * @param options Shared generator options (title, version, baseUrl, filters, formats).
 */
async function generateApiDocs(input, options = {}) {
    const { apiDoc, warnings } = await buildContract(input, options);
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
        result.html = generateHtml(apiDoc, groupBy, { tryIt: options.htmlTryIt });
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

/** Opt-in, bounded local-file bundler. Nothing here performs network I/O. */
function isInside(root, path) {
    const rel = relative(root, path);
    return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}
/** Import a trusted local spec. Only supplied allowedRoots enable sibling references. */
async function importOpenApiFile(file, options = {}) {
    const roots = await Promise.all((options.allowedRoots ?? []).map(root => realpath(root)));
    const main = await realpath(file);
    const files = new Map();
    let total = 0;
    async function document(path) {
        const known = files.get(path);
        if (known)
            return known;
        const details = await stat(path);
        total += details.size;
        if (!details.isFile() || files.size >= 32 || total > 16 * 1024 * 1024) {
            throw new TypeError('auto-api-docs: expected at most 32 local files and 16 MiB total');
        }
        const doc = parseDocument(await readFile(path, 'utf8'), 'local OpenAPI file');
        files.set(path, doc);
        return doc;
    }
    const root = await document(main);
    const names = new Map();
    const bundled = {};
    const existing = record(root.components) && record(root.components.schemas) ? root.components.schemas : {};
    let visits = 0;
    // Literal map keys such as "default" (responses) and "value" (properties)
    // may themselves hold a Reference Object, not an example payload.
    const mapKeys = new Set(['properties', 'patternProperties', 'schemas', 'responses', 'examples',
        'headers', 'parameters', 'requestBodies', 'securitySchemes', 'content', 'links', 'callbacks',
        'paths', 'webhooks', '$defs', 'definitions', 'dependentSchemas']);
    async function walk(node, path, schema, depth, map = false) {
        if (depth > 120 || ++visits > 250000)
            throw new TypeError('auto-api-docs: reference tree exceeds import limits');
        if (Array.isArray(node)) {
            const result = [];
            for (const item of node)
                result.push(await walk(item, path, schema, depth + 1));
            return result;
        }
        if (!record(node))
            return node;
        const result = [];
        for (const [key, value] of Object.entries(node)) {
            // Example payloads are user data, not reference-bearing specification nodes.
            if (!map && (['example', 'value', 'enum', 'default', 'const'].includes(key) ||
                (key === 'examples' && schema) || key.startsWith('x-'))) {
                result.push([key, value]);
                continue;
            }
            if (map || key !== '$ref' || typeof value !== 'string' || (value.startsWith('#') && path === main)) {
                result.push([key, await walk(value, path, schema || (!map && (key === 'schema' || key === 'schemas')), depth + 1, !map && mapKeys.has(key))]);
                continue;
            }
            const [location, fragment = ''] = value.split('#', 2);
            if (!roots.length)
                throw new TypeError('auto-api-docs: file references require explicit allowedRoots');
            const target = decodeURIComponent(location);
            if (/^[a-z][a-z0-9+.-]*:|^[/\\]/i.test(target) || (target && !/^\.(?:json|ya?ml)$/i.test(extname(target)))) {
                throw new TypeError('auto-api-docs: only relative JSON/YAML references are supported; no remote requests');
            }
            const candidate = target ? resolve$2(dirname(path), target) : path;
            if (!roots.some(dir => isInside(dir, candidate)))
                throw new TypeError('auto-api-docs: reference outside allowedRoots');
            const source = await realpath(candidate);
            if (!roots.some(dir => isInside(dir, source)))
                throw new TypeError('auto-api-docs: reference outside allowedRoots');
            const identity = source + '#' + fragment;
            const targetNode = pointer$1(await document(source), '#' + fragment);
            if (targetNode === undefined)
                throw new TypeError('auto-api-docs: unresolved local reference ' + value);
            if (schema) {
                let name = names.get(identity);
                if (!name) {
                    const base = (fragment.split('/').pop() || target.split('/').pop() || 'External').replace(/[^\w.-]/g, '_');
                    name = base;
                    let n = 1;
                    while (Object.hasOwn(existing, name) || Object.hasOwn(bundled, name) || name === '__proto__')
                        name = base + '_' + ++n;
                    names.set(identity, name);
                    bundled[name] = {};
                    bundled[name] = await walk(targetNode, source, true, depth + 1);
                }
                result.push(['$ref', '#/components/schemas/' + name]);
            }
            else {
                const item = objectAt(await walk(targetNode, source, false, depth + 1), value);
                result.push(...Object.entries(item));
            }
        }
        return Object.fromEntries(result);
    }
    const spec = objectAt(await walk(root, main, false, 0), 'document');
    if (Object.keys(bundled).length) {
        const components = objectAt(spec.components ?? {}, 'components');
        spec.components = { ...components, schemas: { ...objectAt(components.schemas ?? {}, 'schemas'), ...bundled } };
    }
    return importOpenApi(spec);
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
    const absoluteOut = resolve$3(outDir);
    if (existsSync(absoluteOut) && !statSync(absoluteOut).isDirectory()) {
        throw new Error('auto-api-docs: failed to create output directory ' + absoluteOut + ': not a directory');
    }
    const plan = new Map();
    const targets = new Set();
    const inodes = new Set();
    // Existing parents may be symlinks. Reject aliases (including case-only differences)
    // and file/directory conflicts before creating a directory or truncating any file.
    function canonical(path) {
        if (existsSync(path))
            return realpathSync(path);
        if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
            throw new Error('auto-api-docs: dangling output symlink at ' + path + '. Choose a real destination.');
        }
        const parent = dirname$1(path);
        return parent === path ? path : join$1(canonical(parent), basename(path));
    }
    const write = (path, content) => {
        const key = canonical(path).normalize('NFC').toLowerCase();
        const stat = existsSync(path) ? statSync(path, { bigint: true }) : undefined;
        const inode = stat && stat.ino !== 0n ? stat.dev + ':' + stat.ino : undefined;
        if ((inode && inodes.has(inode)) ||
            [...targets].some(target => target === key || target.startsWith(key + sep$1) || key.startsWith(target + sep$1))) {
            throw new Error('auto-api-docs: conflicting output paths at ' + path + '. Choose distinct filenames for each format.');
        }
        targets.add(key);
        if (inode)
            inodes.add(inode);
        plan.set(path, content);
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
                ? resolve$3(absoluteOut, sub)
                : join$1(absoluteOut, defaultValue);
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
            ? resolve$3(absoluteOut, value)
            : join$1(absoluteOut, defaultName);
        write(path, content);
    }
    try {
        mkdirSync(absoluteOut, { recursive: true });
    }
    catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`auto-api-docs: failed to create output directory ${absoluteOut}: ${reason}`);
    }
    const written = [];
    for (const [path, content] of plan) {
        try {
            // Custom output paths may point into a sub-directory that does not exist yet.
            // Creating it here keeps the plugin from crashing at startup.
            mkdirSync(dirname$1(path), { recursive: true });
            writeFileSync(path, content, 'utf-8');
        }
        catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            throw new Error(`auto-api-docs: failed to write ${path}: ${reason}`);
        }
        written.push(path);
        log('info', `   📄 ${path}`);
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

/** Shared JSON primitives: code-unit ordering, portable diagnostics and document-local references. */
function reporter(failOnWarnings) {
    const entries = new Map();
    const emit = (code, pointer, message, severity = 'error') => {
        const entry = { code, pointer, message, severity };
        entries.set(JSON.stringify(entry), entry);
    };
    return {
        emit,
        report() {
            const diagnostics = [...entries.values()].sort((a, b) => compareStrings(a.pointer, b.pointer) || compareStrings(a.code, b.code) || compareStrings(a.message, b.message));
            const errors = diagnostics.filter(d => d.severity === 'error').length;
            const warnings = diagnostics.length - errors;
            return { ok: errors === 0 && !(failOnWarnings && warnings), coverage: 'offline-subset', errors, warnings, diagnostics };
        },
    };
}
function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
const object = (value) => isObject(value) ? value : {};
const array = (value) => Array.isArray(value) ? value : [];
const own = (value, key) => Object.hasOwn(value, key);
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const entries = (value) => Object.entries(object(value));
const pointer = (base, key) => base + '/' + String(key).replace(/~/g, '~0').replace(/\//g, '~1');
/** Stable textual snapshots, not cryptographic canonicalization. Avoid reordering arrays. */
function snapshotOpenApi(input) {
    const stack = new Set();
    const invalid = () => new TypeError('[@chaeco/auto-api-docs] Supply a finite, acyclic JSON value to snapshotOpenApi.');
    function normalize(value) {
        if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value))
            return value;
        if (typeof value !== 'object' || stack.has(value) || stack.size > 256)
            throw invalid();
        stack.add(value);
        let result;
        if (Array.isArray(value))
            result = Array.from(value, normalize);
        else {
            const proto = Object.getPrototypeOf(value);
            if (proto !== null && Object.getPrototypeOf(proto) !== null)
                throw invalid();
            const src = object(value);
            result = Object.fromEntries(Object.keys(src).sort(compareStrings).map(k => [k, normalize(src[k])]));
        }
        stack.delete(value);
        return result;
    }
    return JSON.stringify(normalize(input), null, 2) + '\n';
}
/** A reference check never loads files, resolves URLs, or runs user code. */
function lookup(root, ref) {
    if (ref === '#')
        return root;
    if (!ref.startsWith('#/'))
        return undefined;
    let path;
    try {
        path = decodeURIComponent(ref.slice(2));
    }
    catch {
        return undefined;
    }
    let value = root;
    for (const token of path.split('/')) {
        if (/~(?![01])/.test(token))
            return undefined;
        const key = token.replace(/~1/g, '/').replace(/~0/g, '~');
        if (Array.isArray(value)) {
            if (!/^(0|[1-9]\d*)$/.test(key))
                return undefined;
            value = value[Number(key)];
        }
        else {
            if (!isObject(value) || !own(value, key))
                return undefined;
            value = value[key];
        }
    }
    return value;
}
/** Follow reference chains only. Child schema descent is handled separately (recursive models are legal). */
function resolve(root, input, at = '', emit) {
    let value = input;
    const seen = new Set();
    while (isObject(value) && own(value, '$ref')) {
        const ref = value.$ref;
        const p = at + '/$ref';
        if (!nonempty(ref)) {
            emit?.('lint.invalid-ref', p, 'Provide a non-empty reference string.');
            return undefined;
        }
        if (ref !== '#' && !ref.startsWith('#/')) {
            emit?.('lint.unsupported-ref', p, 'Not a local JSON pointer. Bundle references before running the offline check.', 'warning');
            return undefined;
        }
        if (seen.has(ref)) {
            emit?.('lint.ref-cycle', p, 'Reference chain has no concrete target.');
            return undefined;
        }
        seen.add(ref);
        value = lookup(root, ref);
        if (value === undefined)
            emit?.('lint.unresolved-ref', p, 'Local reference target does not exist.');
    }
    return value;
}
function paramKey(param) {
    const name = String(param.name);
    return String(param.in) + ':' + (param.in === 'header' ? name.toLowerCase() : name);
}

/** Consumer-oriented compatibility checks. Requests may widen; responses must keep their guarantees. */
function parameterMap(root, path, op) {
    const result = new Map();
    for (const raw of [...array(path.parameters), ...array(op.parameters)]) {
        const value = object(resolve(root, raw));
        result.set(paramKey(value), value);
    }
    return result;
}
function acceptedTypes(s) {
    const types = new Set((typeof s.type === 'string' ? [s.type] : array(s.type)).map(String));
    if (types.has('number'))
        types.add('integer');
    if (types.size && s.nullable === true)
        types.add('null');
    return types;
}
function authAlternatives(root, op) {
    const values = array(op.security ?? root.security).map(object);
    return values.length ? values : [{}];
}
function compareContracts(before, after, emit) {
    const oldObject = (value) => object(resolve(before, value));
    const newObject = (value) => object(resolve(after, value));
    const breaking = (rule, at, message) => emit('breaking.' + rule, at, message);
    const active = new Map();
    const openSchema = {};
    function schema(a, b, p, side) {
        const x = resolve(before, a);
        const y = resolve(after, b);
        if (x === y && !isObject(x))
            return;
        if (x === false || y === false) {
            if ((side === 'request' && y === false) || (side === 'response' && x === false)) {
                breaking('schema', p, 'Boolean schema changed incompatibly.');
            }
            return;
        }
        const prev = isObject(x) ? x : openSchema;
        const next = isObject(y) ? y : openSchema;
        // Break recursive components only on revisiting the same pair of nodes.
        if (active.get(prev)?.has(next))
            return;
        if (!active.has(prev))
            active.set(prev, new Set());
        active.get(prev).add(next);
        const from = side === 'request' ? prev : next;
        const to = side === 'request' ? next : prev;
        const source = acceptedTypes(from);
        const target = acceptedTypes(to);
        if (target.size && (!source.size || [...source].some(t => !target.has(t)))) {
            breaking('schema-type', p + '/type', side + ' schema changed the set of accepted types.');
        }
        const allowed = (value) => own(value, 'const') ? [value.const] : array(value.enum);
        const choices = new Set(allowed(to).map(snapshotOpenApi));
        if (choices.size && (!allowed(from).length || allowed(from).some(v => !choices.has(snapshotOpenApi(v))))) {
            breaking('schema-enum', p + '/enum', side + ' enum or constant changed incompatibly.');
        }
        for (const keyword of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems']) {
            const limit = to[keyword];
            const prior = from[keyword];
            if (typeof limit === 'number' && (typeof prior !== 'number' ||
                (keyword.startsWith('min') ? prior < limit : prior > limit))) {
                breaking('schema-bound', p + '/' + keyword, side + ' value bounds changed incompatibly.');
            }
        }
        for (const name of array(to.required)) {
            if (array(from.required).includes(name))
                continue;
            const field = object(object(to.properties)[String(name)]);
            if ((side === 'request' && field.readOnly) || (side === 'response' && field.writeOnly))
                continue;
            breaking('schema-required', p + '/required', (side === 'request' ? 'New required request property: ' : 'Response property is no longer guaranteed: ') + name + '.');
        }
        const newProperties = object(next.properties);
        for (const [name, oldProp] of entries(prev.properties)) {
            const at = pointer(p + '/properties', name);
            if (!own(newProperties, name)) {
                if (side === 'response' || next.additionalProperties === false) {
                    breaking('property-removed', at, 'Declared ' + side + ' property was removed.');
                }
            }
            else
                schema(oldProp, newProperties[name], at, side);
        }
        if (own(prev, 'items') || own(next, 'items'))
            schema(prev.items, next.items, p + '/items', side);
        for (const key of ['allOf', 'oneOf', 'anyOf', 'pattern', 'additionalProperties', 'format', 'not']) {
            if (snapshotOpenApi(prev[key] ?? null) !== snapshotOpenApi(next[key] ?? null)) {
                emit('review.schema', p + '/' + key, 'Check compatibility of the changed schema constraint.', 'warning');
            }
        }
        active.get(prev).delete(next);
        if (!active.get(prev).size)
            active.delete(prev);
    }
    function media(oldValue, nextValue, base, side) {
        const next = object(nextValue.content);
        for (const [type, oldMedia] of entries(oldValue.content)) {
            const at = pointer(base + '/content', type);
            if (!own(next, type))
                breaking('media-removed', at, 'Removed ' + side + ' media type.');
            else
                schema(object(oldMedia).schema, object(next[type]).schema, at + '/schema', side);
        }
    }
    function operation(prev, next, oldPath, newPath, at) {
        if (prev.operationId !== next.operationId) {
            emit('review.sdk-operation-id', at + '/operationId', 'operationId changed. Review generated SDK member names; the HTTP method and path are unchanged.', 'warning');
        }
        const oldParams = parameterMap(before, oldPath, prev);
        const newParams = parameterMap(after, newPath, next);
        for (const [key, param] of newParams) {
            const oldParam = oldParams.get(key);
            if (param.required === true && oldParam?.required !== true) {
                breaking('parameter-required', at + '/parameters', 'A new parameter is required: ' + key + '.');
            }
            if (oldParam) {
                schema(oldParam.schema, param.schema, at + '/parameters', 'request');
                media(oldParam, param, at + '/parameters', 'request');
            }
        }
        for (const key of oldParams.keys()) {
            if (!newParams.has(key))
                breaking('parameter-removed', at + '/parameters', 'Parameter no longer declared: ' + key + '.');
        }
        const oldBody = oldObject(prev.requestBody);
        const body = newObject(next.requestBody);
        if (body.required === true && oldBody.required !== true) {
            breaking('body-required', at + '/requestBody', 'A request body is now required.');
        }
        media(oldBody, body, at + '/requestBody', 'request');
        const nextResponses = object(next.responses);
        for (const [code, resp] of entries(prev.responses)) {
            if (code.startsWith('x-'))
                continue;
            const p = pointer(at + '/responses', code);
            if (!own(nextResponses, code))
                breaking('response-removed', p, 'Previously documented response status removed.');
            else
                media(oldObject(resp), newObject(nextResponses[code]), p, 'response');
        }
        // Every previously accepted auth alternative needs a compatible subset (including anonymous).
        const alternatives = authAlternatives(after, next);
        for (const old of authAlternatives(before, prev)) {
            if (!alternatives.some(candidate => entries(candidate).every(([key, scopes]) => own(old, key) && array(scopes).every(scope => array(old[key]).includes(scope))))) {
                breaking('security', at + '/security', 'An authentication alternative was removed or more scopes are required.');
            }
        }
    }
    for (const [path, item] of entries(before.paths)) {
        if (path.startsWith('x-'))
            continue;
        const oldPath = oldObject(item);
        const newPath = newObject(object(after.paths)[path]);
        for (const name of HTTP_METHODS) {
            const key = name.toLowerCase();
            if (!own(oldPath, key))
                continue;
            const at = pointer('/paths', path) + '/' + key;
            if (!own(newPath, key))
                breaking('operation-removed', at, 'Operation removed from the contract.');
            else
                operation(oldObject(oldPath[key]), newObject(newPath[key]), oldPath, newPath, at);
        }
    }
    const nextSchemes = object(object(after.components).securitySchemes);
    for (const [name, entry] of entries(object(before.components).securitySchemes)) {
        if (!own(nextSchemes, name))
            continue;
        const oldScheme = oldObject(entry);
        const nextScheme = newObject(nextSchemes[name]);
        const transport = (s) => s.type === 'apiKey'
            ? [s.type, s.in, s.in === 'header' ? String(s.name).toLowerCase() : s.name]
            : [s.type, String(s.scheme ?? '').toLowerCase()];
        if (JSON.stringify(transport(oldScheme)) !== JSON.stringify(transport(nextScheme))) {
            breaking('security-transport', pointer('/components/securitySchemes', name), 'Authentication type or credential transport changed.');
        }
    }
    if (snapshotOpenApi(before.webhooks ?? null) !== snapshotOpenApi(after.webhooks ?? null)) {
        emit('review.webhooks', '/webhooks', 'Review webhook changes separately from HTTP operations.', 'warning');
    }
}

/** Offline example checks. Only traverse declared schema positions, never example payloads as references. */
const types = ['object', 'array', 'integer', 'number', 'boolean', 'string', 'null'];
function matchesType(value, type) {
    if (type === 'null')
        return value === null;
    if (type === 'integer')
        return Number.isInteger(value);
    if (type === 'array')
        return Array.isArray(value);
    if (type === 'object')
        return isObject(value);
    return typeof value === type;
}
/** Return only a mismatch description: never copy real example values into a CI log. */
function mismatch(root, raw, value, depth = 0) {
    if (depth > 256)
        return 'Example nesting is beyond the offline check limit.';
    const schema = resolve(root, raw);
    if (schema === false)
        return 'The schema does not accept any value.';
    if (!isObject(schema))
        return;
    if (value === null && schema.nullable === true && /^3\.0\./.test(String(root.openapi)))
        return;
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (schema.type !== undefined && !allowed.some(t => matchesType(value, t)))
        return 'Example does not match the declared type.';
    if (Array.isArray(schema.enum) && !schema.enum.some(o => snapshotOpenApi(o) === snapshotOpenApi(value))) {
        return 'Example is outside the declared enum.';
    }
    if (own(schema, 'const') && snapshotOpenApi(schema.const) !== snapshotOpenApi(value)) {
        return 'Example does not match the declared constant.';
    }
    if (typeof value === 'number') {
        if (typeof schema.minimum === 'number' && value < schema.minimum)
            return 'Example is less than the minimum.';
        if (typeof schema.maximum === 'number' && value > schema.maximum)
            return 'Example exceeds the maximum.';
    }
    if (typeof value === 'string') {
        const size = Array.from(value).length;
        if (typeof schema.minLength === 'number' && size < schema.minLength)
            return 'Example is shorter than minLength.';
        if (typeof schema.maxLength === 'number' && size > schema.maxLength)
            return 'Example is longer than maxLength.';
    }
    if (Array.isArray(value)) {
        if (typeof schema.minItems === 'number' && value.length < schema.minItems)
            return 'Example has fewer than minItems.';
        if (typeof schema.maxItems === 'number' && value.length > schema.maxItems)
            return 'Example has more than maxItems.';
        if (schema.items !== undefined && !schema.prefixItems) {
            for (const item of value) {
                const error = mismatch(root, schema.items, item, depth + 1);
                if (error)
                    return error;
            }
        }
    }
    if (isObject(value)) {
        const props = object(schema.properties);
        for (const name of array(schema.required)) {
            const prop = object(resolve(root, props[String(name)]));
            // A schema can serve both directions. Leave direction-specific validation to a full schema checker.
            if (typeof name === 'string' && !own(value, name) && !prop.readOnly && !prop.writeOnly) {
                return 'Example is missing a required property: ' + name + '.';
            }
        }
        for (const [name, field] of entries(value)) {
            if (!own(props, name) && schema.patternProperties)
                continue;
            const error = mismatch(root, own(props, name) ? props[name] : schema.additionalProperties, field, depth + 1);
            if (error)
                return error;
        }
    }
}
function schemaChecks(root, emit) {
    const is31 = String(root.openapi).startsWith('3.1.');
    function example(schema, sample, at) {
        const error = mismatch(root, schema, sample);
        if (error)
            emit('lint.example-mismatch', at, error);
    }
    function schema(raw, at) {
        const resolved = resolve(root, raw, at, emit);
        if (resolved === undefined)
            return;
        if (is31 && typeof resolved === 'boolean')
            return;
        if (!isObject(resolved)) {
            emit('lint.schema', at, 'Expected a schema object' + (is31 ? ' or boolean.' : '.'));
            return;
        }
        // Recurse only into inline children. Component refs are checked at their declarations.
        const s = object(raw);
        if (s.type !== undefined) {
            const names = is31 && Array.isArray(s.type) ? s.type : [s.type];
            if (!names.length || new Set(names).size !== names.length ||
                !names.every(t => typeof t === 'string' && types.includes(t) && (is31 || t !== 'null'))) {
                emit('lint.schema-type', at + '/type', 'Invalid schema type for this OpenAPI version.');
            }
            if (!is31 && s.type === 'array' && !own(s, 'items')) {
                emit('lint.schema-items', at + '/items', 'OpenAPI 3.0 arrays require items.');
            }
        }
        if (s.required !== undefined && (!Array.isArray(s.required) ||
            !s.required.every(n => typeof n === 'string') || new Set(s.required).size !== s.required.length)) {
            emit('lint.schema-required', at + '/required', 'Expected a list of unique property names.');
        }
        if (s.enum !== undefined && !array(s.enum).length)
            emit('lint.schema-enum', at + '/enum', 'Provide a nonempty enum array.');
        for (const key of ['properties', 'patternProperties', '$defs', 'dependentSchemas']) {
            if (s[key] !== undefined && !isObject(s[key]))
                emit('lint.schema-map', at + '/' + key, 'Expected a schema map.');
            for (const [name, item] of entries(s[key]))
                schema(item, pointer(at + '/' + key, name));
        }
        for (const key of ['items', 'not', 'if', 'then', 'else', 'contains', 'additionalProperties', 'propertyNames']) {
            if (s[key] !== undefined && !(key === 'additionalProperties' && typeof s[key] === 'boolean'))
                schema(s[key], at + '/' + key);
        }
        for (const key of ['oneOf', 'allOf', 'anyOf', 'prefixItems']) {
            if (s[key] === undefined)
                continue;
            if (!array(s[key]).length)
                emit('lint.schema-list', at + '/' + key, 'Expected a nonempty schema array.');
            array(s[key]).forEach((entry, i) => schema(entry, at + '/' + key + '/' + i));
        }
        if (['oneOf', 'allOf', 'anyOf', 'not', 'if', 'pattern', 'patternProperties', 'prefixItems', '$dynamicRef']
            .some(key => own(s, key))) {
            emit('lint.partial-schema', at, 'Some constraints require a full JSON Schema checker; example checking is partial.', 'warning');
        }
        if (own(s, 'example'))
            example(s, s.example, at + '/example');
        array(s.examples).forEach((item, i) => example(s, item, at + '/examples/' + i));
    }
    function media(value, at) {
        if (own(value, 'schema'))
            schema(value.schema, at + '/schema');
        if (own(value, 'example')) {
            example(value.schema, value.example, at + '/example');
            if (own(value, 'examples'))
                emit('lint.examples', at, 'Choose either example or examples.');
        }
        if (value.examples !== undefined && !isObject(value.examples))
            emit('lint.examples', at + '/examples', 'Expected an examples map.');
        for (const [name, raw] of entries(value.examples)) {
            const p = pointer(at + '/examples', name);
            const entry = resolve(root, raw, p, emit);
            if (entry === undefined)
                continue;
            if (!isObject(entry) || (own(entry, 'value') && own(entry, 'externalValue'))) {
                emit('lint.examples', p, 'Expected an example object with at most one of value and externalValue.');
            }
            else if (own(entry, 'value'))
                example(value.schema, entry.value, p + '/value');
            else if (own(entry, 'externalValue'))
                emit('lint.external-example', p, 'External example was not loaded.', 'warning');
        }
    }
    return { schema, media };
}

/** Validate the most useful self-contained OpenAPI contracts produced and consumed by this package. */
function inspectContract(root, emit) {
    const ids = new Map();
    const shapes = new Set();
    const visited = new Set();
    const components = object(root.components);
    const checks = schemaChecks(root, emit);
    const is31 = String(root.openapi).startsWith('3.1.');
    if (typeof root.openapi !== 'string' || !/^3\.[01]\.\d+$/.test(root.openapi)) {
        emit('lint.version', '/openapi', 'Expected an OpenAPI 3.0.x or 3.1.x document.');
    }
    const info = object(root.info);
    for (const field of ['title', 'version']) {
        if (!nonempty(info[field]))
            emit('lint.info', '/info/' + field, 'Supply a non-empty info.' + field + ' string.');
    }
    if (own(root, 'paths') ? !isObject(root.paths) : !(is31 && (isObject(root.webhooks) || isObject(root.components)))) {
        emit('lint.paths', '/paths', 'Expected a paths object.');
    }
    if (is31 && own(root, 'webhooks') && !isObject(root.webhooks))
        emit('lint.webhooks', '/webhooks', 'Expected a webhooks map.');
    if (!is31 && own(root, 'webhooks'))
        emit('lint.webhooks', '/webhooks', 'Webhooks require OpenAPI 3.1.');
    if (own(root, 'components') && !isObject(root.components))
        emit('lint.components', '/components', 'Expected a components object.');
    function refObject(raw, p) {
        const value = resolve(root, raw, p, emit);
        if (isObject(value))
            return value;
        if (value !== undefined)
            emit('lint.object', p, 'Expected an object or object reference.');
    }
    function scheme(raw, at) {
        const value = refObject(raw, at);
        if (!value)
            return;
        switch (value.type) {
            case 'apiKey':
                if (!nonempty(value.name) || !['header', 'query', 'cookie'].includes(String(value.in))) {
                    emit('lint.api-key', at, 'API key schemes need a name and a header, query or cookie location.');
                }
                return;
            case 'http':
                if (!nonempty(value.scheme))
                    emit('lint.http-scheme', at + '/scheme', 'Specify the HTTP scheme.');
                return;
            case 'openIdConnect':
                if (!nonempty(value.openIdConnectUrl))
                    emit('lint.discovery-url', at + '/openIdConnectUrl', 'Provide the discovery URL.');
                return;
            case 'oauth2':
                if (!isObject(value.flows))
                    emit('lint.oauth-flows', at + '/flows', 'Declare an OAuth flows object.');
                return;
            case 'mutualTLS':
                if (is31)
                    return;
        }
        emit('lint.security-type', at + '/type', 'Unknown security scheme type for this OpenAPI version.');
    }
    function security(value, p) {
        if (value === undefined)
            return;
        if (!Array.isArray(value))
            emit('lint.security', p, 'Expected an array of security requirements.');
        array(value).forEach((item, index) => {
            const at = pointer(p, index);
            if (!isObject(item))
                emit('lint.security', at, 'Invalid security requirement.');
            for (const [name, scopes] of entries(item)) {
                const target = pointer(at, name);
                if (!own(object(components.securitySchemes), name))
                    emit('lint.security-scheme', target, 'Security scheme is not declared.');
                if (!Array.isArray(scopes) || !scopes.every(scope => typeof scope === 'string')) {
                    emit('lint.security-scopes', target, 'Expected an array of scope names.');
                }
            }
        });
    }
    function content(raw, p) {
        if (!isObject(raw) || !Object.keys(raw).length)
            emit('lint.content', p, 'Expected a nonempty media type map.');
        for (const [type, item] of entries(raw)) {
            const at = pointer(p, type);
            if (!isObject(item))
                emit('lint.media', at, 'Expected a media type object.');
            else
                checks.media(item, at);
        }
    }
    function parameter(raw, p, header = false) {
        const value = refObject(raw, p);
        if (!value)
            return;
        if (!header && (!nonempty(value.name) || !['header', 'path', 'cookie', 'query'].includes(String(value.in)))) {
            emit('lint.parameter', p, 'A parameter needs a name and a valid location.');
        }
        if (value.in === 'path' && value.required !== true)
            emit('lint.path-required', p + '/required', 'Path parameters must be required.');
        if (own(value, 'schema') === own(value, 'content'))
            emit('lint.parameter-schema', p, 'Use exactly one of schema or content.');
        if (own(value, 'content')) {
            content(value.content, p + '/content');
            if (isObject(value.content) && Object.keys(value.content).length !== 1) {
                emit('lint.parameter-content', p + '/content', 'A parameter content map must contain exactly one media type.');
            }
        }
        checks.media(value, p);
        return value;
    }
    function parameters(raw, p) {
        const result = new Map();
        if (raw !== undefined && !Array.isArray(raw))
            emit('lint.parameters', p, 'Expected a list of parameters.');
        array(raw).forEach((item, index) => {
            const at = pointer(p, index);
            const param = parameter(item, at);
            if (!param)
                return;
            const key = paramKey(param);
            if (result.has(key))
                emit('lint.duplicate-parameter', at, 'Duplicate parameter name and location.');
            result.set(key, param);
        });
        return result;
    }
    function body(raw, p) {
        const item = refObject(raw, p);
        if (item)
            content(item.content, p + '/content');
    }
    function response(raw, p) {
        const value = refObject(raw, p);
        if (!value)
            return;
        if (typeof value.description !== 'string')
            emit('lint.response-description', p + '/description', 'Response requires a description.');
        if (own(value, 'content'))
            content(value.content, p + '/content');
        for (const [name, item] of entries(value.headers))
            parameter(item, pointer(p + '/headers', name), true);
        for (const [name, item] of entries(value.links))
            refObject(item, pointer(p + '/links', name));
    }
    function callbacks(raw, at) {
        const cb = refObject(raw, at);
        for (const [expression, path] of entries(cb)) {
            if (!expression.startsWith('x-'))
                pathItem(path, pointer(at, expression));
        }
    }
    function pathItem(raw, at, route) {
        const item = refObject(raw, at);
        if (!item || visited.has(item))
            return;
        // Only the active traversal chain is guarded. Shared path items must be checked at each mounted path.
        visited.add(item);
        const common = parameters(item.parameters, at + '/parameters');
        for (const method of HTTP_METHODS) {
            const verb = method.toLowerCase();
            if (!own(item, verb))
                continue;
            const p = at + '/' + verb;
            const op = refObject(item[verb], p);
            if (!op)
                continue;
            if (own(op, 'operationId')) {
                if (!nonempty(op.operationId) || (ids.has(op.operationId) && ids.get(op.operationId) !== op)) {
                    emit('lint.operation-id', p + '/operationId', 'Supply a unique nonempty operationId.');
                }
                else
                    ids.set(op.operationId, op);
            }
            security(op.security, p + '/security');
            const params = new Map([...common, ...parameters(op.parameters, p + '/parameters')]);
            if (route !== undefined) {
                const placeholders = new Set(Array.from(route.matchAll(/\{([^{}]+)\}/g), match => match[1]));
                for (const name of placeholders) {
                    if (!params.has('path:' + name))
                        emit('lint.missing-path-param', p + '/parameters', 'Missing path parameter: ' + name + '.');
                }
                for (const param of params.values()) {
                    if (param.in === 'path' && !placeholders.has(String(param.name))) {
                        emit('lint.unused-path-param', p + '/parameters', 'Path parameter is not in the route: ' + String(param.name) + '.');
                    }
                }
            }
            if (own(op, 'requestBody'))
                body(op.requestBody, p + '/requestBody');
            const responses = entries(op.responses).filter(([code]) => !code.startsWith('x-'));
            if (!responses.length)
                emit('lint.responses', p + '/responses', 'Declare at least one response.');
            for (const [code, rawResponse] of responses) {
                const target = pointer(p + '/responses', code);
                if (!/^(default|[1-5](?:\d{2}|XX))$/.test(code))
                    emit('lint.status', target, 'Invalid response code.');
                response(rawResponse, target);
            }
            for (const [name, cb] of entries(op.callbacks))
                callbacks(cb, pointer(p + '/callbacks', name));
        }
        visited.delete(item);
    }
    security(root.security, '/security');
    for (const [name, item] of entries(root.paths)) {
        if (name.startsWith('x-'))
            continue;
        const at = pointer('/paths', name);
        if (!name.startsWith('/') || /[?#]/.test(name))
            emit('lint.path', at, 'Expected an absolute path without a query or fragment.');
        const shape = name.replace(/\{[^{}]+\}/g, '{}');
        if (shapes.has(shape))
            emit('lint.duplicate-path', at, 'Another path has the same template shape.');
        shapes.add(shape);
        pathItem(item, at, name);
    }
    for (const [name, item] of entries(root.webhooks))
        pathItem(item, pointer('/webhooks', name));
    for (const [kind, group] of entries(components)) {
        if (kind.startsWith('x-'))
            continue;
        const base = pointer('/components', kind);
        if (!isObject(group))
            emit('lint.component-map', base, 'Expected a named component map.');
        for (const [name, item] of entries(group)) {
            const at = pointer(base, name);
            switch (kind) {
                case 'securitySchemes':
                    scheme(item, at);
                    break;
                case 'schemas':
                    checks.schema(item, at);
                    break;
                case 'parameters':
                    parameter(item, at);
                    break;
                case 'headers':
                    parameter(item, at, true);
                    break;
                case 'requestBodies':
                    body(item, at);
                    break;
                case 'responses':
                    response(item, at);
                    break;
                case 'callbacks':
                    callbacks(item, at);
                    break;
                case 'pathItems':
                    pathItem(item, at);
                    break;
                default: refObject(item, at);
            }
        }
    }
}

/** Pure, offline quality gates. No files, network access, validators or external commands are implicit. */
function inspect(input, emit) {
    if (!isObject(input)) {
        emit('lint.document', '', 'Supply a parsed OpenAPI object.');
        return;
    }
    try {
        snapshotOpenApi(input);
    }
    catch {
        emit('lint.invalid-json', '', 'Expected an acyclic, finite JSON document.');
        return;
    }
    inspectContract(input, emit);
    return input;
}
/** Check the current document; any supplied baseline is checked before compatibility comparison. */
function checkOpenApi(current, options = {}) {
    const { emit, report } = reporter(options.failOnWarnings === true);
    const document = inspect(current, emit);
    if (document && options.snapshot !== undefined && options.snapshot !== snapshotOpenApi(document)) {
        emit('snapshot.stale', '', 'The contract differs from the checked-in snapshot. Review the change before regenerating it.');
    }
    if (options.baseline !== undefined) {
        const previous = inspect(options.baseline, (code, at, message, severity) => {
            emit('baseline.' + code, at, 'Baseline: ' + message, severity);
        });
        if (document && previous && !report().diagnostics.some(d => d.severity === 'error' && d.code !== 'snapshot.stale'))
            compareContracts(previous, document, emit);
    }
    return report();
}
/** Check a parsed 3.0 or 3.1 document using the documented offline subset. */
function lintOpenApi(input) {
    return checkOpenApi(input);
}
/** Compare the consumer-facing contract of two parsed OpenAPI documents. */
function diffOpenApi(previous, current) {
    return checkOpenApi(current, { baseline: previous });
}

/**
 * Pure static multi-version references. Each page is independent; the embedded
 * search index consists only of public operation metadata, never request values.
 */
function invalid(message) {
    throw new Error('[auto-api-docs] Version manifest: ' + message);
}
/** Reserve names case-insensitively, including on case-sensitive build hosts. */
function reserve(routes, name, canonical) {
    if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(name) ||
        name.endsWith('.') || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
        invalid('use an alphanumeric ID or alias with only dot, dash or underscore (1–80 characters)');
    }
    const key = name.toLowerCase();
    if (key === 'index' || routes.has(key)) {
        invalid('choose a unique ID or alias other than index: ' + name);
    }
    routes.set(key, canonical);
}
/**
 * Index every canonical document exactly once, retaining caller-defined order.
 * Aliases resolve to canonical routes rather than producing duplicate hits.
 */
function buildVersionManifest(sources, options = {}) {
    if (!sources.length)
        invalid('provide at least one document');
    const routes = new Map();
    const search = [];
    const versions = sources.map(({ id, doc, label, aliases = [] }) => {
        reserve(routes, id, id);
        for (const alias of aliases)
            reserve(routes, alias, id);
        const href = './' + id + '.html';
        const ids = new Set();
        for (const op of doc.operations) {
            if (!op.operationId || ids.has(op.operationId)) {
                invalid('assign each operation a unique nonempty operationId in ' + id);
            }
            ids.add(op.operationId);
            search.push({
                version: id,
                method: op.method,
                path: op.openapiPath,
                operationId: op.operationId,
                summary: op.summary,
                tags: [...op.tags],
                href: href + '#op-' + encodeURIComponent(op.operationId),
            });
        }
        return { id, label: label?.trim() || id, href, aliases: [...aliases] };
    });
    const selected = options.defaultVersion ?? sources[0].id;
    const defaultVersion = routes.get(selected.toLowerCase());
    if (!defaultVersion)
        invalid('choose a known default ID or alias: ' + selected);
    return { defaultVersion, versions, search };
}
/**
 * Render sibling HTML files. Aliases and the default index share canonical page
 * bytes so deep links work offline, without server redirects or startup fetches.
 */
function generateVersionedDocs(sources, options = {}) {
    const manifest = buildVersionManifest(sources, options);
    const files = { 'versions.json': JSON.stringify(manifest, null, 2) + '\n' };
    for (const { id, doc, aliases = [] } of sources) {
        const html = generateHtml(doc, options.groupBy ?? 'tag', {
            tryIt: options.tryIt,
            versions: manifest,
            currentVersion: id,
        });
        files[id + '.html'] = html;
        if (manifest.defaultVersion === id)
            files['index.html'] = html;
        for (const alias of aliases)
            files[alias + '.html'] = html;
    }
    return { manifest, files };
}

function isSchema(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** Preserve literal types only where JSON and TypeScript agree on the value. */
function literal(value) {
    if (value === null || ['string', 'boolean', 'number'].includes(typeof value))
        return JSON.stringify(value);
    return 'unknown';
}
function join(values, delimiter) {
    const unique = [...new Set(values)];
    return unique.length === 0 ? 'unknown' : unique.length === 1 ? unique[0] : '(' + unique.join(delimiter) + ')';
}
function objectType(schema, nested) {
    const properties = isSchema(schema.properties) ? schema.properties : {};
    const required = new Set(Array.isArray(schema.required) ? schema.required : []);
    const fields = Object.keys(properties).sort(compareStrings).map(name => JSON.stringify(name) + (required.has(name) ? ': ' : '?: ') + nested(properties[name]));
    if (!fields.length) {
        return 'Record<string, ' + (schema.additionalProperties === false ? 'never' : nested(schema.additionalProperties)) + '>';
    }
    // A typed index signature would constrain *declared* fields as well.
    if (schema.additionalProperties !== false)
        fields.push('[key: string]: unknown');
    return '{ ' + fields.join('; ') + ' }';
}
function sdkType(value, schemas, seen = new Set(), depth = 0, budget = { nodes: 4096 }) {
    if (!isSchema(value) || depth > 20)
        return 'unknown';
    // Shared component subtrees may grow exponentially even without cycles.
    if (--budget.nodes < 0) {
        throw new Error('[auto-api-docs] TypeScript SDK: simplify schemas with over 4096 expanded nodes per type.');
    }
    const nested = (v) => sdkType(v, schemas, seen, depth + 1, budget);
    const ref = value.$ref;
    let type;
    if (typeof ref === 'string') {
        const key = ref.startsWith('#/components/schemas/') ? ref.slice('#/components/schemas/'.length) : '';
        // Protect the generator against recursive schemas; do not invent a
        // structural type for the point where the recursion stops.
        if (!key || seen.has(key) || !Object.hasOwn(schemas, key))
            return 'unknown';
        type = sdkType(schemas[key], schemas, new Set([...seen, key]), depth + 1, budget);
    }
    else if (Array.isArray(value.enum)) {
        type = join(value.enum.map(literal), ' | ');
    }
    else if (Object.hasOwn(value, 'const')) {
        type = literal(value.const);
    }
    else if (Array.isArray(value.oneOf)) {
        type = join(value.oneOf.map(nested), ' | ');
    }
    else if (Array.isArray(value.anyOf)) {
        type = join(value.anyOf.map(nested), ' | ');
    }
    else if (Array.isArray(value.allOf)) {
        type = join(value.allOf.map(nested), ' & ');
    }
    else if (Array.isArray(value.type)) {
        type = join(value.type.map(t => typeof t === 'string' ? nested({ ...value, type: t }) : 'unknown'), ' | ');
    }
    else {
        switch (value.type ?? (value.properties ? 'object' : undefined)) {
            case 'null':
            case 'string':
            case 'boolean':
                type = value.type;
                break;
            case 'number':
            case 'integer':
                type = 'number';
                break;
            case 'object':
                type = objectType(value, nested);
                break;
            case 'array':
                type = 'ReadonlyArray<' + nested(value.items) + '>';
                break;
            default: type = 'unknown';
        }
    }
    return value.nullable === true ? join([type, 'null'], ' | ') : type;
}

function unsupported(op, feature) {
    throw new Error('[auto-api-docs] TypeScript SDK: ' + op.operationId + ' — ' + feature +
        '; adjust the contract or exclude this operation before generation.');
}
function mediaKind(contentType) {
    const mime = contentType.split(';')[0].trim().toLowerCase();
    if (mime === 'application/json' || mime.endsWith('+json'))
        return 'json';
    if (mime.startsWith('text/'))
        return 'text';
    return undefined;
}
function parameterType(params, schemas) {
    if (!params.length)
        return '';
    const key = params[0].in;
    const entries = params.map(p => JSON.stringify(p.name) + (p.required ? ': ' : '?: ') + sdkType(p.schema, schemas));
    return key + (params.some(p => p.required) ? ': ' : '?: ') + '{ ' + entries.join('; ') + ' }';
}
function describe(op, schemas) {
    const method = op.method.toUpperCase();
    if (!isHttpMethod(method) || method === 'TRACE')
        unsupported(op, 'method unsupported by Fetch');
    const path = op.openapiPath;
    if (!path.startsWith('/') || /[?#\\]/.test(path))
        unsupported(op, 'expected an absolute pathname');
    if (path.split('/').some(part => /^(?:\.|%2e){1,2}$/i.test(part)))
        unsupported(op, 'relative path segment');
    const keys = new Set();
    const pathParams = op.parameters.filter(p => p.in === 'path');
    const query = op.parameters.filter(p => p.in === 'query');
    const headers = op.parameters.filter(p => p.in === 'header');
    for (const p of op.parameters) {
        const key = p.in + ':' + (p.in === 'header' ? p.name.toLowerCase() : p.name);
        if (!p.name || keys.has(key))
            unsupported(op, 'missing or duplicate parameter ' + key);
        keys.add(key);
        const style = p.style;
        if (p.in === 'cookie')
            unsupported(op, 'cookie parameters are not supported');
        if (style && style !== (p.in === 'query' ? 'form' : 'simple'))
            unsupported(op, 'unsupported style ' + style);
        if (p.extra?.allowReserved === true || p.extra?.content)
            unsupported(op, 'custom serialization for ' + key);
        const root = { components: { schemas } };
        const shape = resolve(root, p.schema);
        const scalar = (value) => isObject(value) && !value.properties &&
            !value.oneOf && !value.anyOf && !value.allOf && !value.items &&
            (value.type === undefined || ['string', 'number', 'integer', 'boolean'].includes(String(value.type)));
        const array = p.in === 'query' && isObject(shape) && shape.type === 'array' &&
            (shape.items === undefined || scalar(resolve(root, shape.items)));
        if (!array && !scalar(shape))
            unsupported(op, 'complex parameter ' + key);
        if (p.in === 'path' && (!p.required || !path.includes('{' + p.name + '}'))) {
            unsupported(op, 'path parameter missing its required placeholder: ' + p.name);
        }
    }
    const placeholders = [...path.matchAll(/\{([^{}]+)\}/g)].map(match => match[1]);
    if (placeholders.some(k => !keys.has('path:' + k)) || /[{}]/.test(path.replace(/\{[^{}]+\}/g, ''))) {
        unsupported(op, 'unbound path placeholder');
    }
    const requiredHeaders = headers.filter(p => p.required).map(p => p.name);
    const fields = [
        parameterType(pathParams, schemas),
        parameterType(query, schemas),
        'headers' + (requiredHeaders.length ? '' : '?') + ': Record<string, string>' +
            (requiredHeaders.length ? ' & { ' + requiredHeaders.map(key => JSON.stringify(key) + ': string').join('; ') + ' }' : ''),
        'signal?: AbortSignal',
    ].filter(Boolean);
    let input = '{ ' + fields.join('; ') + ' }';
    const content = op.requestBody?.content ?? {};
    const media = Object.keys(content).sort(compareStrings);
    if (op.requestBody) {
        if (method === 'GET' || method === 'HEAD' || media.length === 0)
            unsupported(op, 'invalid request body');
        const kinds = media.map(name => {
            const kind = mediaKind(name);
            if (!kind)
                unsupported(op, 'unsupported request media type ' + name);
            const bodyType = kind === 'text' ? 'string' : sdkType(content[name].schema, schemas);
            return '{ contentType' + (media.length === 1 ? '?' : '') + ': ' + JSON.stringify(name) + '; body: ' + bodyType + ' }';
        });
        if (!op.requestBody.required)
            kinds.push('{ contentType?: never; body?: never }');
        input += ' & (' + kinds.join(' | ') + ')';
    }
    const statuses = new Set();
    const status = op.responses.map(r => {
        if (!r.status || statuses.has(r.status))
            unsupported(op, 'missing or duplicate response status ' + r.status);
        statuses.add(r.status);
        const alternatives = Object.values(r.content ?? {}).map(entry => sdkType(entry.schema, schemas));
        return JSON.stringify(r.status) + ': ' + ([...new Set(alternatives)].join(' | ') || 'unknown');
    });
    return {
        input,
        output: '{ ' + status.join('; ') + ' }',
        spec: {
            method, path, requiredHeaders,
            query: query.map(p => [p.name, p.required, p.explode !== false]),
            requiredBody: !!op.requestBody?.required,
            media: media.map(m => [m, mediaKind(m)]),
        },
    };
}
const CLIENT = String.raw `
type Input = {
  path?: Record<string, unknown>
  query?: Record<string, unknown>
  headers?: Record<string, string>
  signal?: AbortSignal
  body?: unknown
  contentType?: string
}

function scalar(value: unknown, key: string): string {
  if (typeof value !== 'string' && typeof value !== 'boolean' &&
      !(typeof value === 'number' && Number.isFinite(value))) {
    throw new TypeError('Expected a string, boolean or finite number for ' + key)
  }
  return String(value)
}

/** Pass credentials explicitly in request headers. Responses are not coerced. */
export function createClient(baseUrl: string, fetchImpl: typeof fetch = globalThis.fetch) {
  const root = new URL(baseUrl)
  if (!/^https?:$/.test(root.protocol) || root.username || root.password || root.search || root.hash) {
    throw new TypeError('Supply an HTTP(S) base URL without credentials, query or fragment')
  }

  async function request<K extends keyof Operations>(
    id: K, ...args: {} extends Operations[K] ? [options?: Operations[K]] : [options: Operations[K]]
  ): Promise<Response> {
    const spec = operations.get(id)
    if (!spec) throw new TypeError('Unknown operation ' + id)
    const options = (args[0] ?? {}) as Input
    const path = spec.path.replace(/\{([^{}]+)\}/g, (_, name: string) => {
      if (!options.path || !Object.hasOwn(options.path, name)) throw new TypeError('Missing path parameter ' + name)
      const part = scalar(options.path[name], name)
      if (!part || part === '.' || part === '..') throw new TypeError('Invalid path parameter ' + name)
      return encodeURIComponent(part)
    })
    const url = new URL(root)
    url.pathname = root.pathname.replace(/\/+$/, '') + path
    for (const [name, required, explode] of spec.query) {
      const value = options.query && Object.hasOwn(options.query, name) ? options.query[name] : undefined
      if (value === undefined) {
        if (required) throw new TypeError('Missing query parameter ' + name)
        continue
      }
      const items = (Array.isArray(value) ? value : [value]).map(item => scalar(item, name))
      if (required && !items.length) throw new TypeError('Empty query parameter ' + name)
      if (explode) for (const item of items) url.searchParams.append(name, item)
      else url.searchParams.append(name, items.join(','))
    }
    const headers = new Headers(options.headers)
    for (const key of spec.requiredHeaders) {
      if (!headers.has(key)) throw new TypeError('Missing header ' + key)
    }
    let body: string | undefined
    if (options.body === undefined) {
      if (spec.requiredBody) throw new TypeError('Missing request body')
    } else {
      const selected = options.contentType ?? (spec.media.length === 1 ? spec.media[0]?.[0] : undefined)
      const media = spec.media.find(([type]) => type === selected)
      if (!media) throw new TypeError('Select a declared request content type')
      if (headers.has('content-type') && headers.get('content-type') !== media[0]) {
        throw new TypeError('Content-Type conflicts with the selected request body')
      }
      headers.set('content-type', media[0])
      body = media[1] === 'json' ? JSON.stringify(options.body) : options.body as string
      if (typeof body !== 'string') throw new TypeError('Expected a serializable request body')
    }
    const init: RequestInit = { method: spec.method, headers, credentials: 'omit' }
    if (body !== undefined) init.body = body
    if (options.signal !== undefined) init.signal = options.signal
    return fetchImpl(url.href, init)
  }
  return { request }
}
`;
/**
 * Derive request types and status-specific response body types in memory.
 * Reject ambiguous or unsupported shapes instead of silently losing parameters.
 */
function generateTypeScriptSdk(doc) {
    const names = new Set();
    const inputs = [];
    const outputs = [];
    const rows = [];
    for (const op of doc.operations) {
        if (!op.operationId?.trim() || names.has(op.operationId))
            unsupported(op, 'supply a unique operationId');
        names.add(op.operationId);
        const id = JSON.stringify(op.operationId);
        const { input, output, spec } = describe(op, doc.schemas ?? {});
        inputs.push('  ' + id + ': ' + input);
        outputs.push('  ' + id + ': ' + output);
        rows.push('  [' + id + ', ' + JSON.stringify(spec) + '],');
    }
    return `// Generated by @chaeco/auto-api-docs. Requires Fetch and ES2022.
export interface Operations {
${inputs.join('\n')}
}

/** Reference types only. Validate untrusted response data before relying on it. */
export interface ResponseBodies {
${outputs.join('\n')}
}

type Spec = {
  method: string
  path: string
  requiredHeaders: string[]
  query: [string, boolean, boolean][]
  requiredBody: boolean
  media: [string, 'json' | 'text'][]
}
const operations = new Map<string, Spec>([
${rows.join('\n')}
])
${CLIENT}`;
}

/**
 * Reproducible files for a local Git / pull-request workflow. Generating a
 * bundle never writes a worktree, calls a forge, or approves its own changes.
 */
/** Escape contract text before placing it on a single line in Markdown. */
function text(value) {
    return value.replace(/[\r\n\t]+/g, ' ').replace(/[&<>\[\]_*~`|@\\]/g, ch => '&#' + ch.charCodeAt(0) + ';');
}
/**
 * Run the same offline subset as CI and render its result, without presenting
 * a missing baseline as compatibility approval. The caller controls publication.
 */
function buildReviewBundle(head, base) {
    const current = buildOpenApiSpec(head);
    const baseline = base && buildOpenApiSpec(base);
    const report = checkOpenApi(current, baseline ? { baseline } : {});
    const changes = report.diagnostics.filter(d => d.code.startsWith('breaking.'));
    // The offline gate skips diffing if either contract has a lint error.
    const invalid = report.diagnostics.some(d => d.severity === 'error' && !d.code.startsWith('breaking.'));
    const comparison = !base ? 'not-requested' : invalid ? 'skipped' : 'compared';
    const snapshot = snapshotOpenApi(current);
    const digest = (value) => createHash('sha256').update(value, 'utf8').digest('hex');
    const metadata = {
        snapshotSha256: digest(snapshot),
        baselineSha256: baseline ? digest(snapshotOpenApi(baseline)) : null,
        comparison,
        title: head.info.title,
        version: head.info.version,
        baseline: base?.info.version ?? null,
        operationCount: head.operations.length,
        breakingChanges: comparison === 'compared' ? changes.length : null,
    };
    const notes = [
        '# API contract review',
        '',
        '- API: ' + text(head.info.title) + ' (' + text(head.info.version) + ')',
        '- Operations: ' + head.operations.length,
        '- Snapshot SHA-256: ' + metadata.snapshotSha256,
        ...(base ? [
            '- Baseline: ' + text(base.info.version) + ' (SHA-256: ' + metadata.baselineSha256 + ')',
            invalid ? '- Comparison skipped: fix contract errors first.' : '- Detected breaking changes: ' + changes.length,
        ] : ['- Baseline: not supplied; compatibility was not checked.']),
        '- Gate: ' + (report.ok ? 'pass' : 'fail') + ' (' + report.errors + ' errors, ' + report.warnings + ' warnings)',
        '- Coverage: ' + text(report.coverage) + '. Review unsupported schema and behavior changes manually.',
        '',
        '## Findings',
        '',
        ...(report.diagnostics.length
            ? report.diagnostics.map(d => '- **' + d.severity + '** ' + text(d.code) + ' at ' +
                text(d.pointer || '(root)') + ': ' + text(d.message))
            : ['No findings within the checks above.']),
        '',
        '## Reviewer checklist',
        '',
        '- [ ] Review the contract diff against the last accepted version.',
        '- [ ] Confirm changes to access requirements, errors, examples and client behavior.',
        '- [ ] Update affected consumers and migration notes before accepting a new baseline.',
        '',
    ];
    return {
        report,
        files: {
            'openapi.json': snapshot,
            'review.json': JSON.stringify({ ...metadata, ...report }, null, 2) + '\n',
            'review.md': notes.join('\n'),
        },
    };
}

export { HTTP_METHODS, autoApiDocs, buildApiDoc, buildContract, buildOpenApiSpec, buildPostmanCollection, buildReviewBundle, buildVersionManifest, checkOpenApi, convertPath, createSchemaRegistry, diffOpenApi, extractPathParams, generateApiDocs, generateHtml, generateMarkdown, generateOpenApi, generatePostman, generateTypeScriptSdk, generateVersionedDocs, groupByPath, groupByTag, groupOperations, importOpenApi, importOpenApiFile, isZodSchema, liftLocalRefs, lintOpenApi, matchesFilter, normalizeRoutes, resolveSchema, snapshotOpenApi, toJson, toYaml };
//# sourceMappingURL=index.js.map
