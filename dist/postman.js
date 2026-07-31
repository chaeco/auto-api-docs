/**
 * Postman Collection v2.1 generator.
 * Postman Collection v2.1 生成器。
 */
import { groupOperations } from './group-routes.js';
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
export function buildPostmanCollection(apiDoc, groupBy) {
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
        ;
        collection.info.description = apiDoc.info.description;
    }
    return collection;
}
/** Generate the Postman collection JSON string for the given document. */
export function generatePostman(apiDoc, groupBy) {
    const collection = buildPostmanCollection(apiDoc, groupBy);
    return { collection, json: JSON.stringify(collection, null, 2) };
}
//# sourceMappingURL=postman.js.map