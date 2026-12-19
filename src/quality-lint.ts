/** Validate the most useful self-contained OpenAPI contracts produced and consumed by this package. */
import { HTTP_METHODS } from './http-methods'
import { array, entries, isObject, nonempty, object, own, paramKey, pointer, resolve } from './quality-common'
import type { Emit, Obj } from './quality-common'
import { schemaChecks } from './quality-schema'

export function inspectContract(root: Obj, emit: Emit) {
  const ids = new Map<string, Obj>()
  const shapes = new Set<string>()
  const visited = new Set<Obj>()
  const components = object(root.components)
  const checks = schemaChecks(root, emit)
  const is31 = String(root.openapi).startsWith('3.1.')
  if (typeof root.openapi !== 'string' || !/^3\.[01]\.\d+$/.test(root.openapi)) {
    emit('lint.version', '/openapi', 'Expected an OpenAPI 3.0.x or 3.1.x document.')
  }
  const info = object(root.info)
  for (const field of ['title', 'version']) {
    if (!nonempty(info[field])) emit('lint.info', '/info/' + field, 'Supply a non-empty info.' + field + ' string.')
  }
  if (own(root, 'paths') ? !isObject(root.paths) : !(is31 && (isObject(root.webhooks) || isObject(root.components)))) {
    emit('lint.paths', '/paths', 'Expected a paths object.')
  }
  if (is31 && own(root, 'webhooks') && !isObject(root.webhooks)) emit('lint.webhooks', '/webhooks', 'Expected a webhooks map.')
  if (!is31 && own(root, 'webhooks')) emit('lint.webhooks', '/webhooks', 'Webhooks require OpenAPI 3.1.')
  if (own(root, 'components') && !isObject(root.components)) emit('lint.components', '/components', 'Expected a components object.')

  function refObject(raw: unknown, p: string): Obj | undefined {
    const value = resolve(root, raw, p, emit)
    if (isObject(value)) return value
    if (value !== undefined) emit('lint.object', p, 'Expected an object or object reference.')
  }

  function scheme(raw: unknown, at: string) {
    const value = refObject(raw, at)
    if (!value) return
    switch (value.type) {
      case 'apiKey':
        if (!nonempty(value.name) || !['header', 'query', 'cookie'].includes(String(value.in))) {
          emit('lint.api-key', at, 'API key schemes need a name and a header, query or cookie location.')
        }
        return
      case 'http':
        if (!nonempty(value.scheme)) emit('lint.http-scheme', at + '/scheme', 'Specify the HTTP scheme.')
        return
      case 'openIdConnect':
        if (!nonempty(value.openIdConnectUrl)) emit('lint.discovery-url', at + '/openIdConnectUrl', 'Provide the discovery URL.')
        return
      case 'oauth2':
        if (!isObject(value.flows)) emit('lint.oauth-flows', at + '/flows', 'Declare an OAuth flows object.')
        return
      case 'mutualTLS':
        if (is31) return
    }
    emit('lint.security-type', at + '/type', 'Unknown security scheme type for this OpenAPI version.')
  }

  function security(value: unknown, p: string) {
    if (value === undefined) return
    if (!Array.isArray(value)) emit('lint.security', p, 'Expected an array of security requirements.')
    array(value).forEach((item, index) => {
      const at = pointer(p, index)
      if (!isObject(item)) emit('lint.security', at, 'Invalid security requirement.')
      for (const [name, scopes] of entries(item)) {
        const target = pointer(at, name)
        if (!own(object(components.securitySchemes), name)) emit('lint.security-scheme', target, 'Security scheme is not declared.')
        if (!Array.isArray(scopes) || !scopes.every(scope => typeof scope === 'string')) {
          emit('lint.security-scopes', target, 'Expected an array of scope names.')
        }
      }
    })
  }

  function content(raw: unknown, p: string) {
    if (!isObject(raw) || !Object.keys(raw).length) emit('lint.content', p, 'Expected a nonempty media type map.')
    for (const [type, item] of entries(raw)) {
      const at = pointer(p, type)
      if (!isObject(item)) emit('lint.media', at, 'Expected a media type object.')
      else checks.media(item, at)
    }
  }

  function parameter(raw: unknown, p: string, header = false): Obj | undefined {
    const value = refObject(raw, p)
    if (!value) return
    if (!header && (!nonempty(value.name) || !['header', 'path', 'cookie', 'query'].includes(String(value.in)))) {
      emit('lint.parameter', p, 'A parameter needs a name and a valid location.')
    }
    if (value.in === 'path' && value.required !== true) emit('lint.path-required', p + '/required', 'Path parameters must be required.')
    if (own(value, 'schema') === own(value, 'content')) emit('lint.parameter-schema', p, 'Use exactly one of schema or content.')
    if (own(value, 'content')) {
      content(value.content, p + '/content')
      if (isObject(value.content) && Object.keys(value.content).length !== 1) {
        emit('lint.parameter-content', p + '/content', 'A parameter content map must contain exactly one media type.')
      }
    }
    checks.media(value, p)
    return value
  }

  function parameters(raw: unknown, p: string): Map<string, Obj> {
    const result = new Map<string, Obj>()
    if (raw !== undefined && !Array.isArray(raw)) emit('lint.parameters', p, 'Expected a list of parameters.')
    array(raw).forEach((item, index) => {
      const at = pointer(p, index)
      const param = parameter(item, at)
      if (!param) return
      const key = paramKey(param)
      if (result.has(key)) emit('lint.duplicate-parameter', at, 'Duplicate parameter name and location.')
      result.set(key, param)
    })
    return result
  }

  function body(raw: unknown, p: string) {
    const item = refObject(raw, p)
    if (item) content(item.content, p + '/content')
  }

  function response(raw: unknown, p: string) {
    const value = refObject(raw, p)
    if (!value) return
    if (typeof value.description !== 'string') emit('lint.response-description', p + '/description', 'Response requires a description.')
    if (own(value, 'content')) content(value.content, p + '/content')
    for (const [name, item] of entries(value.headers)) parameter(item, pointer(p + '/headers', name), true)
    for (const [name, item] of entries(value.links)) refObject(item, pointer(p + '/links', name))
  }

  function callbacks(raw: unknown, at: string) {
    const cb = refObject(raw, at)
    for (const [expression, path] of entries(cb)) {
      if (!expression.startsWith('x-')) pathItem(path, pointer(at, expression))
    }
  }

  function pathItem(raw: unknown, at: string, route?: string) {
    const item = refObject(raw, at)
    if (!item || visited.has(item)) return
    // Only the active traversal chain is guarded. Shared path items must be checked at each mounted path.
    visited.add(item)
    const common = parameters(item.parameters, at + '/parameters')
    for (const method of HTTP_METHODS) {
      const verb = method.toLowerCase()
      if (!own(item, verb)) continue
      const p = at + '/' + verb
      const op = refObject(item[verb], p)
      if (!op) continue
      if (own(op, 'operationId')) {
        if (!nonempty(op.operationId) || (ids.has(op.operationId) && ids.get(op.operationId) !== op)) {
          emit('lint.operation-id', p + '/operationId', 'Supply a unique nonempty operationId.')
        } else ids.set(op.operationId, op)
      }
      security(op.security, p + '/security')
      const params = new Map([...common, ...parameters(op.parameters, p + '/parameters')])
      if (route !== undefined) {
        const placeholders = new Set(Array.from(route.matchAll(/\{([^{}]+)\}/g), match => match[1]))
        for (const name of placeholders) {
          if (!params.has('path:' + name)) emit('lint.missing-path-param', p + '/parameters', 'Missing path parameter: ' + name + '.')
        }
        for (const param of params.values()) {
          if (param.in === 'path' && !placeholders.has(String(param.name))) {
            emit('lint.unused-path-param', p + '/parameters', 'Path parameter is not in the route: ' + String(param.name) + '.')
          }
        }
      }
      if (own(op, 'requestBody')) body(op.requestBody, p + '/requestBody')
      const responses = entries(op.responses).filter(([code]) => !code.startsWith('x-'))
      if (!responses.length) emit('lint.responses', p + '/responses', 'Declare at least one response.')
      for (const [code, rawResponse] of responses) {
        const target = pointer(p + '/responses', code)
        if (!/^(default|[1-5](?:\d{2}|XX))$/.test(code)) emit('lint.status', target, 'Invalid response code.')
        response(rawResponse, target)
      }
      for (const [name, cb] of entries(op.callbacks)) callbacks(cb, pointer(p + '/callbacks', name))
    }
    visited.delete(item)
  }

  security(root.security, '/security')
  for (const [name, item] of entries(root.paths)) {
    if (name.startsWith('x-')) continue
    const at = pointer('/paths', name)
    if (!name.startsWith('/') || /[?#]/.test(name)) emit('lint.path', at, 'Expected an absolute path without a query or fragment.')
    const shape = name.replace(/\{[^{}]+\}/g, '{}')
    if (shapes.has(shape)) emit('lint.duplicate-path', at, 'Another path has the same template shape.')
    shapes.add(shape)
    pathItem(item, at, name)
  }
  for (const [name, item] of entries(root.webhooks)) pathItem(item, pointer('/webhooks', name))
  for (const [kind, group] of entries(components)) {
    if (kind.startsWith('x-')) continue
    const base = pointer('/components', kind)
    if (!isObject(group)) emit('lint.component-map', base, 'Expected a named component map.')
    for (const [name, item] of entries(group)) {
      const at = pointer(base, name)
      switch (kind) {
        case 'securitySchemes': scheme(item, at); break
        case 'schemas': checks.schema(item, at); break
        case 'parameters': parameter(item, at); break
        case 'headers': parameter(item, at, true); break
        case 'requestBodies': body(item, at); break
        case 'responses': response(item, at); break
        case 'callbacks': callbacks(item, at); break
        case 'pathItems': pathItem(item, at); break
        default: refObject(item, at)
      }
    }
  }
}
