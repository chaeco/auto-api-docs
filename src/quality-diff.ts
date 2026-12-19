/** Consumer-oriented compatibility checks. Requests may widen; responses must keep their guarantees. */
import { HTTP_METHODS } from './http-methods'
import { array, entries, isObject, object, own, paramKey, pointer, resolve, snapshotOpenApi } from './quality-common'
import type { Emit, Obj } from './quality-common'

type Side = 'request' | 'response'

function parameterMap(root: Obj, path: Obj, op: Obj): Map<string, Obj> {
  const result = new Map<string, Obj>()
  for (const raw of [...array(path.parameters), ...array(op.parameters)]) {
    const value = object(resolve(root, raw))
    result.set(paramKey(value), value)
  }
  return result
}

function acceptedTypes(s: Obj): Set<string> {
  const types = new Set((typeof s.type === 'string' ? [s.type] : array(s.type)).map(String))
  if (types.has('number')) types.add('integer')
  if (types.size && s.nullable === true) types.add('null')
  return types
}

function authAlternatives(root: Obj, op: Obj): Obj[] {
  const values = array(op.security ?? root.security).map(object)
  return values.length ? values : [{}]
}

export function compareContracts(before: Obj, after: Obj, emit: Emit) {
  const oldObject = (value: unknown) => object(resolve(before, value))
  const newObject = (value: unknown) => object(resolve(after, value))
  const breaking = (rule: string, at: string, message: string) => emit('breaking.' + rule, at, message)
  const active = new Map<Obj, Set<Obj>>()
  const openSchema: Obj = {}

  function schema(a: unknown, b: unknown, p: string, side: Side) {
    const x = resolve(before, a)
    const y = resolve(after, b)
    if (x === y && !isObject(x)) return
    if (x === false || y === false) {
      if ((side === 'request' && y === false) || (side === 'response' && x === false)) {
        breaking('schema', p, 'Boolean schema changed incompatibly.')
      }
      return
    }
    const prev = isObject(x) ? x : openSchema
    const next = isObject(y) ? y : openSchema
    // Break recursive components only on revisiting the same pair of nodes.
    if (active.get(prev)?.has(next)) return
    if (!active.has(prev)) active.set(prev, new Set())
    active.get(prev)!.add(next)

    const from = side === 'request' ? prev : next
    const to = side === 'request' ? next : prev
    const source = acceptedTypes(from)
    const target = acceptedTypes(to)
    if (target.size && (!source.size || [...source].some(t => !target.has(t)))) {
      breaking('schema-type', p + '/type', side + ' schema changed the set of accepted types.')
    }
    const allowed = (value: Obj) => own(value, 'const') ? [value.const] : array(value.enum)
    const choices = new Set(allowed(to).map(snapshotOpenApi))
    if (choices.size && (!allowed(from).length || allowed(from).some(v => !choices.has(snapshotOpenApi(v))))) {
      breaking('schema-enum', p + '/enum', side + ' enum or constant changed incompatibly.')
    }
    for (const keyword of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems']) {
      const limit = to[keyword]
      const prior = from[keyword]
      if (typeof limit === 'number' && (typeof prior !== 'number' ||
          (keyword.startsWith('min') ? prior < limit : prior > limit))) {
        breaking('schema-bound', p + '/' + keyword, side + ' value bounds changed incompatibly.')
      }
    }
    for (const name of array(to.required)) {
      if (array(from.required).includes(name)) continue
      const field = object(object(to.properties)[String(name)])
      if ((side === 'request' && field.readOnly) || (side === 'response' && field.writeOnly)) continue
      breaking('schema-required', p + '/required',
        (side === 'request' ? 'New required request property: ' : 'Response property is no longer guaranteed: ') + name + '.')
    }
    const newProperties = object(next.properties)
    for (const [name, oldProp] of entries(prev.properties)) {
      const at = pointer(p + '/properties', name)
      if (!own(newProperties, name)) {
        if (side === 'response' || next.additionalProperties === false) {
          breaking('property-removed', at, 'Declared ' + side + ' property was removed.')
        }
      } else schema(oldProp, newProperties[name], at, side)
    }
    if (own(prev, 'items') || own(next, 'items')) schema(prev.items, next.items, p + '/items', side)
    for (const key of ['allOf', 'oneOf', 'anyOf', 'pattern', 'additionalProperties', 'format', 'not']) {
      if (snapshotOpenApi(prev[key] ?? null) !== snapshotOpenApi(next[key] ?? null)) {
        emit('review.schema', p + '/' + key, 'Check compatibility of the changed schema constraint.', 'warning')
      }
    }
    active.get(prev)!.delete(next)
    if (!active.get(prev)!.size) active.delete(prev)
  }

  function media(oldValue: Obj, nextValue: Obj, base: string, side: Side) {
    const next = object(nextValue.content)
    for (const [type, oldMedia] of entries(oldValue.content)) {
      const at = pointer(base + '/content', type)
      if (!own(next, type)) breaking('media-removed', at, 'Removed ' + side + ' media type.')
      else schema(object(oldMedia).schema, object(next[type]).schema, at + '/schema', side)
    }
  }

  function operation(prev: Obj, next: Obj, oldPath: Obj, newPath: Obj, at: string) {
    if (prev.operationId !== next.operationId) {
      emit('review.sdk-operation-id', at + '/operationId',
        'operationId changed. Review generated SDK member names; the HTTP method and path are unchanged.', 'warning')
    }
    const oldParams = parameterMap(before, oldPath, prev)
    const newParams = parameterMap(after, newPath, next)
    for (const [key, param] of newParams) {
      const oldParam = oldParams.get(key)
      if (param.required === true && oldParam?.required !== true) {
        breaking('parameter-required', at + '/parameters', 'A new parameter is required: ' + key + '.')
      }
      if (oldParam) {
        schema(oldParam.schema, param.schema, at + '/parameters', 'request')
        media(oldParam, param, at + '/parameters', 'request')
      }
    }
    for (const key of oldParams.keys()) {
      if (!newParams.has(key)) breaking('parameter-removed', at + '/parameters', 'Parameter no longer declared: ' + key + '.')
    }
    const oldBody = oldObject(prev.requestBody)
    const body = newObject(next.requestBody)
    if (body.required === true && oldBody.required !== true) {
      breaking('body-required', at + '/requestBody', 'A request body is now required.')
    }
    media(oldBody, body, at + '/requestBody', 'request')
    const nextResponses = object(next.responses)
    for (const [code, resp] of entries(prev.responses)) {
      if (code.startsWith('x-')) continue
      const p = pointer(at + '/responses', code)
      if (!own(nextResponses, code)) breaking('response-removed', p, 'Previously documented response status removed.')
      else media(oldObject(resp), newObject(nextResponses[code]), p, 'response')
    }
    // Every previously accepted auth alternative needs a compatible subset (including anonymous).
    const alternatives = authAlternatives(after, next)
    for (const old of authAlternatives(before, prev)) {
      if (!alternatives.some(candidate => entries(candidate).every(([key, scopes]) =>
        own(old, key) && array(scopes).every(scope => array(old[key]).includes(scope))))) {
        breaking('security', at + '/security', 'An authentication alternative was removed or more scopes are required.')
      }
    }
  }

  for (const [path, item] of entries(before.paths)) {
    if (path.startsWith('x-')) continue
    const oldPath = oldObject(item)
    const newPath = newObject(object(after.paths)[path])
    for (const name of HTTP_METHODS) {
      const key = name.toLowerCase()
      if (!own(oldPath, key)) continue
      const at = pointer('/paths', path) + '/' + key
      if (!own(newPath, key)) breaking('operation-removed', at, 'Operation removed from the contract.')
      else operation(oldObject(oldPath[key]), newObject(newPath[key]), oldPath, newPath, at)
    }
  }
  const nextSchemes = object(object(after.components).securitySchemes)
  for (const [name, entry] of entries(object(before.components).securitySchemes)) {
    if (!own(nextSchemes, name)) continue
    const oldScheme = oldObject(entry)
    const nextScheme = newObject(nextSchemes[name])
    const transport = (s: Obj) => s.type === 'apiKey'
      ? [s.type, s.in, s.in === 'header' ? String(s.name).toLowerCase() : s.name]
      : [s.type, String(s.scheme ?? '').toLowerCase()]
    if (JSON.stringify(transport(oldScheme)) !== JSON.stringify(transport(nextScheme))) {
      breaking('security-transport', pointer('/components/securitySchemes', name), 'Authentication type or credential transport changed.')
    }
  }
  if (snapshotOpenApi(before.webhooks ?? null) !== snapshotOpenApi(after.webhooks ?? null)) {
    emit('review.webhooks', '/webhooks', 'Review webhook changes separately from HTTP operations.', 'warning')
  }
}
