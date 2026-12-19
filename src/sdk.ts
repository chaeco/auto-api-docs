/**
 * Deterministic, zero-runtime-dependency TypeScript Fetch client generator.
 * It consumes normalized operations, not handwritten source strings or URLs.
 */
import type { ApiDoc, ApiOperation, ApiParam, Schema } from './types'
import { sdkType } from './sdk-types'
import { isObject, resolve } from './quality-common'
import { compareStrings, isHttpMethod } from './http-methods'

function unsupported(op: ApiOperation, feature: string): never {
  throw new Error('[auto-api-docs] TypeScript SDK: ' + op.operationId + ' — ' + feature +
    '; adjust the contract or exclude this operation before generation.')
}

function mediaKind(contentType: string): 'json' | 'text' | undefined {
  const mime = contentType.split(';')[0].trim().toLowerCase()
  if (mime === 'application/json' || mime.endsWith('+json')) return 'json'
  if (mime.startsWith('text/')) return 'text'
  return undefined
}

function parameterType(params: ApiParam[], schemas: Record<string, Schema>): string {
  if (!params.length) return ''
  const key = params[0].in
  const entries = params.map(p => JSON.stringify(p.name) + (p.required ? ': ' : '?: ') + sdkType(p.schema, schemas))
  return key + (params.some(p => p.required) ? ': ' : '?: ') + '{ ' + entries.join('; ') + ' }'
}

function describe(op: ApiOperation, schemas: Record<string, Schema>) {
  const method = op.method.toUpperCase()
  if (!isHttpMethod(method) || method === 'TRACE') unsupported(op, 'method unsupported by Fetch')
  const path = op.openapiPath
  if (!path.startsWith('/') || /[?#\\]/.test(path)) unsupported(op, 'expected an absolute pathname')
  if (path.split('/').some(part => /^(?:\.|%2e){1,2}$/i.test(part))) unsupported(op, 'relative path segment')
  const keys = new Set<string>()
  const pathParams = op.parameters.filter(p => p.in === 'path')
  const query = op.parameters.filter(p => p.in === 'query')
  const headers = op.parameters.filter(p => p.in === 'header')
  for (const p of op.parameters) {
    const key = p.in + ':' + (p.in === 'header' ? p.name.toLowerCase() : p.name)
    if (!p.name || keys.has(key)) unsupported(op, 'missing or duplicate parameter ' + key)
    keys.add(key)
    const style = p.style
    if (p.in === 'cookie') unsupported(op, 'cookie parameters are not supported')
    if (style && style !== (p.in === 'query' ? 'form' : 'simple')) unsupported(op, 'unsupported style ' + style)
    if (p.extra?.allowReserved === true || p.extra?.content) unsupported(op, 'custom serialization for ' + key)
    const root = { components: { schemas } }
    const shape = resolve(root, p.schema)
    const scalar = (value: unknown): boolean => isObject(value) && !value.properties &&
      !value.oneOf && !value.anyOf && !value.allOf && !value.items &&
      (value.type === undefined || ['string', 'number', 'integer', 'boolean'].includes(String(value.type)))
    const array = p.in === 'query' && isObject(shape) && shape.type === 'array' &&
      (shape.items === undefined || scalar(resolve(root, shape.items)))
    if (!array && !scalar(shape)) unsupported(op, 'complex parameter ' + key)
    if (p.in === 'path' && (!p.required || !path.includes('{' + p.name + '}'))) {
      unsupported(op, 'path parameter missing its required placeholder: ' + p.name)
    }
  }
  const placeholders = [...path.matchAll(/\{([^{}]+)\}/g)].map(match => match[1])
  if (placeholders.some(k => !keys.has('path:' + k)) || /[{}]/.test(path.replace(/\{[^{}]+\}/g, ''))) {
    unsupported(op, 'unbound path placeholder')
  }
  const requiredHeaders = headers.filter(p => p.required).map(p => p.name)
  const fields = [
    parameterType(pathParams, schemas),
    parameterType(query, schemas),
    'headers' + (requiredHeaders.length ? '' : '?') + ': Record<string, string>' +
      (requiredHeaders.length ? ' & { ' + requiredHeaders.map(key => JSON.stringify(key) + ': string').join('; ') + ' }' : ''),
    'signal?: AbortSignal',
  ].filter(Boolean)
  let input = '{ ' + fields.join('; ') + ' }'
  const content = op.requestBody?.content ?? {}
  const media = Object.keys(content).sort(compareStrings)
  if (op.requestBody) {
    if (method === 'GET' || method === 'HEAD' || media.length === 0) unsupported(op, 'invalid request body')
    const kinds = media.map(name => {
      const kind = mediaKind(name)
      if (!kind) unsupported(op, 'unsupported request media type ' + name)
      const bodyType = kind === 'text' ? 'string' : sdkType(content[name].schema, schemas)
      return '{ contentType' + (media.length === 1 ? '?' : '') + ': ' + JSON.stringify(name) + '; body: ' + bodyType + ' }'
    })
    if (!op.requestBody.required) kinds.push('{ contentType?: never; body?: never }')
    input += ' & (' + kinds.join(' | ') + ')'
  }
  const statuses = new Set<string>()
  const status = op.responses.map(r => {
    if (!r.status || statuses.has(r.status)) unsupported(op, 'missing or duplicate response status ' + r.status)
    statuses.add(r.status)
    const alternatives = Object.values(r.content ?? {}).map(entry => sdkType(entry.schema, schemas))
    return JSON.stringify(r.status) + ': ' + ([...new Set(alternatives)].join(' | ') || 'unknown')
  })
  return {
    input,
    output: '{ ' + status.join('; ') + ' }',
    spec: {
      method, path, requiredHeaders,
      query: query.map(p => [p.name, p.required, p.explode !== false]),
      requiredBody: !!op.requestBody?.required,
      media: media.map(m => [m, mediaKind(m)]),
    },
  }
}

const CLIENT = String.raw`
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
`

/**
 * Derive request types and status-specific response body types in memory.
 * Reject ambiguous or unsupported shapes instead of silently losing parameters.
 */
export function generateTypeScriptSdk(doc: ApiDoc): string {
  const names = new Set<string>()
  const inputs: string[] = []
  const outputs: string[] = []
  const rows: string[] = []
  for (const op of doc.operations) {
    if (!op.operationId?.trim() || names.has(op.operationId)) unsupported(op, 'supply a unique operationId')
    names.add(op.operationId)
    const id = JSON.stringify(op.operationId)
    const { input, output, spec } = describe(op, doc.schemas ?? {})
    inputs.push('  ' + id + ': ' + input)
    outputs.push('  ' + id + ': ' + output)
    rows.push('  [' + id + ', ' + JSON.stringify(spec) + '],')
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
${CLIENT}`
}
