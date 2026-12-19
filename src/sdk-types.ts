/**
 * Compile a structural subset of JSON Schema to TypeScript source. Unknown
 * constructs widen to unknown; the generated client never claims to validate
 * response values. Names and enum members are always string literals, not code.
 */
import type { Schema } from './types'
import { compareStrings } from './http-methods'

function isSchema(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Preserve literal types only where JSON and TypeScript agree on the value. */
function literal(value: unknown): string {
  if (value === null || ['string', 'boolean', 'number'].includes(typeof value)) return JSON.stringify(value)
  return 'unknown'
}

function join(values: string[], delimiter: string): string {
  const unique = [...new Set(values)]
  return unique.length === 0 ? 'unknown' : unique.length === 1 ? unique[0] : '(' + unique.join(delimiter) + ')'
}

function objectType(schema: Schema, nested: (s: unknown) => string): string {
  const properties = isSchema(schema.properties) ? schema.properties : {}
  const required = new Set(Array.isArray(schema.required) ? schema.required : [])
  const fields = Object.keys(properties).sort(compareStrings).map(name =>
    JSON.stringify(name) + (required.has(name) ? ': ' : '?: ') + nested(properties[name]))
  if (!fields.length) {
    return 'Record<string, ' + (schema.additionalProperties === false ? 'never' : nested(schema.additionalProperties)) + '>'
  }
  // A typed index signature would constrain *declared* fields as well.
  if (schema.additionalProperties !== false) fields.push('[key: string]: unknown')
  return '{ ' + fields.join('; ') + ' }'
}

export function sdkType(
  value: unknown,
  schemas: Record<string, Schema>,
  seen: Set<string> = new Set(),
  depth = 0,
  budget = { nodes: 4096 },
): string {
  if (!isSchema(value) || depth > 20) return 'unknown'
  // Shared component subtrees may grow exponentially even without cycles.
  if (--budget.nodes < 0) {
    throw new Error('[auto-api-docs] TypeScript SDK: simplify schemas with over 4096 expanded nodes per type.')
  }
  const nested = (v: unknown) => sdkType(v, schemas, seen, depth + 1, budget)
  const ref = value.$ref
  let type: string
  if (typeof ref === 'string') {
    const key = ref.startsWith('#/components/schemas/') ? ref.slice('#/components/schemas/'.length) : ''
    // Protect the generator against recursive schemas; do not invent a
    // structural type for the point where the recursion stops.
    if (!key || seen.has(key) || !Object.hasOwn(schemas, key)) return 'unknown'
    type = sdkType(schemas[key], schemas, new Set([...seen, key]), depth + 1, budget)
  } else if (Array.isArray(value.enum)) {
    type = join(value.enum.map(literal), ' | ')
  } else if (Object.hasOwn(value, 'const')) {
    type = literal(value.const)
  } else if (Array.isArray(value.oneOf)) {
    type = join(value.oneOf.map(nested), ' | ')
  } else if (Array.isArray(value.anyOf)) {
    type = join(value.anyOf.map(nested), ' | ')
  } else if (Array.isArray(value.allOf)) {
    type = join(value.allOf.map(nested), ' & ')
  } else if (Array.isArray(value.type)) {
    type = join(value.type.map(t => typeof t === 'string' ? nested({ ...value, type: t }) : 'unknown'), ' | ')
  } else {
    switch (value.type ?? (value.properties ? 'object' : undefined)) {
      case 'null': case 'string': case 'boolean': type = value.type as string; break
      case 'number': case 'integer': type = 'number'; break
      case 'object': type = objectType(value, nested); break
      case 'array': type = 'ReadonlyArray<' + nested(value.items) + '>'; break
      default: type = 'unknown'
    }
  }
  return value.nullable === true ? join([type, 'null'], ' | ') : type
}
