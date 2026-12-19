/** Offline example checks. Only traverse declared schema positions, never example payloads as references. */
import { array, entries, isObject, object, own, pointer, resolve, snapshotOpenApi } from './quality-common'
import type { Emit, Obj } from './quality-common'

const types = ['object', 'array', 'integer', 'number', 'boolean', 'string', 'null']

function matchesType(value: unknown, type: unknown): boolean {
  if (type === 'null') return value === null
  if (type === 'integer') return Number.isInteger(value)
  if (type === 'array') return Array.isArray(value)
  if (type === 'object') return isObject(value)
  return typeof value === type
}

/** Return only a mismatch description: never copy real example values into a CI log. */
function mismatch(root: Obj, raw: unknown, value: unknown, depth = 0): string | undefined {
  if (depth > 256) return 'Example nesting is beyond the offline check limit.'
  const schema = resolve(root, raw)
  if (schema === false) return 'The schema does not accept any value.'
  if (!isObject(schema)) return
  if (value === null && schema.nullable === true && /^3\.0\./.test(String(root.openapi))) return
  const allowed = Array.isArray(schema.type) ? schema.type : [schema.type]
  if (schema.type !== undefined && !allowed.some(t => matchesType(value, t))) return 'Example does not match the declared type.'
  if (Array.isArray(schema.enum) && !schema.enum.some(o => snapshotOpenApi(o) === snapshotOpenApi(value))) {
    return 'Example is outside the declared enum.'
  }
  if (own(schema, 'const') && snapshotOpenApi(schema.const) !== snapshotOpenApi(value)) {
    return 'Example does not match the declared constant.'
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) return 'Example is less than the minimum.'
    if (typeof schema.maximum === 'number' && value > schema.maximum) return 'Example exceeds the maximum.'
  }
  if (typeof value === 'string') {
    const size = Array.from(value).length
    if (typeof schema.minLength === 'number' && size < schema.minLength) return 'Example is shorter than minLength.'
    if (typeof schema.maxLength === 'number' && size > schema.maxLength) return 'Example is longer than maxLength.'
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) return 'Example has fewer than minItems.'
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) return 'Example has more than maxItems.'
    if (schema.items !== undefined && !schema.prefixItems) {
      for (const item of value) {
        const error = mismatch(root, schema.items, item, depth + 1)
        if (error) return error
      }
    }
  }
  if (isObject(value)) {
    const props = object(schema.properties)
    for (const name of array(schema.required)) {
      const prop = object(resolve(root, props[String(name)]))
      // A schema can serve both directions. Leave direction-specific validation to a full schema checker.
      if (typeof name === 'string' && !own(value, name) && !prop.readOnly && !prop.writeOnly) {
        return 'Example is missing a required property: ' + name + '.'
      }
    }
    for (const [name, field] of entries(value)) {
      if (!own(props, name) && schema.patternProperties) continue
      const error = mismatch(root, own(props, name) ? props[name] : schema.additionalProperties, field, depth + 1)
      if (error) return error
    }
  }
}

export function schemaChecks(root: Obj, emit: Emit) {
  const is31 = String(root.openapi).startsWith('3.1.')
  function example(schema: unknown, sample: unknown, at: string) {
    const error = mismatch(root, schema, sample)
    if (error) emit('lint.example-mismatch', at, error)
  }

  function schema(raw: unknown, at: string) {
    const resolved = resolve(root, raw, at, emit)
    if (resolved === undefined) return
    if (is31 && typeof resolved === 'boolean') return
    if (!isObject(resolved)) {
      emit('lint.schema', at, 'Expected a schema object' + (is31 ? ' or boolean.' : '.'))
      return
    }
    // Recurse only into inline children. Component refs are checked at their declarations.
    const s = object(raw)
    if (s.type !== undefined) {
      const names = is31 && Array.isArray(s.type) ? s.type : [s.type]
      if (!names.length || new Set(names).size !== names.length ||
        !names.every(t => typeof t === 'string' && types.includes(t) && (is31 || t !== 'null'))) {
        emit('lint.schema-type', at + '/type', 'Invalid schema type for this OpenAPI version.')
      }
      if (!is31 && s.type === 'array' && !own(s, 'items')) {
        emit('lint.schema-items', at + '/items', 'OpenAPI 3.0 arrays require items.')
      }
    }
    if (s.required !== undefined && (!Array.isArray(s.required) ||
      !s.required.every(n => typeof n === 'string') || new Set(s.required).size !== s.required.length)) {
      emit('lint.schema-required', at + '/required', 'Expected a list of unique property names.')
    }
    if (s.enum !== undefined && !array(s.enum).length) emit('lint.schema-enum', at + '/enum', 'Provide a nonempty enum array.')
    for (const key of ['properties', 'patternProperties', '$defs', 'dependentSchemas']) {
      if (s[key] !== undefined && !isObject(s[key])) emit('lint.schema-map', at + '/' + key, 'Expected a schema map.')
      for (const [name, item] of entries(s[key])) schema(item, pointer(at + '/' + key, name))
    }
    for (const key of ['items', 'not', 'if', 'then', 'else', 'contains', 'additionalProperties', 'propertyNames']) {
      if (s[key] !== undefined && !(key === 'additionalProperties' && typeof s[key] === 'boolean')) schema(s[key], at + '/' + key)
    }
    for (const key of ['oneOf', 'allOf', 'anyOf', 'prefixItems']) {
      if (s[key] === undefined) continue
      if (!array(s[key]).length) emit('lint.schema-list', at + '/' + key, 'Expected a nonempty schema array.')
      array(s[key]).forEach((entry, i) => schema(entry, at + '/' + key + '/' + i))
    }
    if (['oneOf', 'allOf', 'anyOf', 'not', 'if', 'pattern', 'patternProperties', 'prefixItems', '$dynamicRef']
      .some(key => own(s, key))) {
      emit('lint.partial-schema', at, 'Some constraints require a full JSON Schema checker; example checking is partial.', 'warning')
    }
    if (own(s, 'example')) example(s, s.example, at + '/example')
    array(s.examples).forEach((item, i) => example(s, item, at + '/examples/' + i))
  }

  function media(value: Obj, at: string) {
    if (own(value, 'schema')) schema(value.schema, at + '/schema')
    if (own(value, 'example')) {
      example(value.schema, value.example, at + '/example')
      if (own(value, 'examples')) emit('lint.examples', at, 'Choose either example or examples.')
    }
    if (value.examples !== undefined && !isObject(value.examples)) emit('lint.examples', at + '/examples', 'Expected an examples map.')
    for (const [name, raw] of entries(value.examples)) {
      const p = pointer(at + '/examples', name)
      const entry = resolve(root, raw, p, emit)
      if (entry === undefined) continue
      if (!isObject(entry) || (own(entry, 'value') && own(entry, 'externalValue'))) {
        emit('lint.examples', p, 'Expected an example object with at most one of value and externalValue.')
      } else if (own(entry, 'value')) example(value.schema, entry.value, p + '/value')
      else if (own(entry, 'externalValue')) emit('lint.external-example', p, 'External example was not loaded.', 'warning')
    }
  }
  return { schema, media }
}
