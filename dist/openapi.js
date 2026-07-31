/**
 * OpenAPI 3.0 spec generator — produces the spec object plus JSON and YAML strings.
 * OpenAPI 3.0 规范生成器 — 输出规范对象以及 JSON/YAML 字符串。
 */
import { stringify } from 'yaml';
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
export function buildOpenApiSpec(apiDoc) {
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
        ;
        spec.components.securitySchemes = {
            bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        };
    }
    return spec;
}
/** Serialize the spec to pretty JSON. */
export function toJson(spec) {
    return JSON.stringify(spec, null, 2);
}
/** Serialize the spec to YAML (insertion-order preserving, no aliases). */
export function toYaml(spec) {
    return stringify(spec, { aliasDuplicateObjects: false });
}
/** Generate the full OpenAPI artifact set for the given document. */
export function generateOpenApi(apiDoc) {
    const spec = buildOpenApiSpec(apiDoc);
    return { spec, json: toJson(spec), yaml: toYaml(spec) };
}
//# sourceMappingURL=openapi.js.map