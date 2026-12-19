/** Shared OpenAPI value checks. No credentials are inferred or handled here. */
import type { ApiExamples, ApiSecurityRequirement, ApiServer, Schema } from './types'

export function record(value: unknown): value is Schema {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function objectAt(value: unknown, at: string): Schema {
  if (!record(value)) throw new TypeError('auto-api-docs: expected an object at ' + at)
  return value
}

export function securityAt(value: unknown, at: string): ApiSecurityRequirement[] {
  if (!Array.isArray(value) || value.some(entry => !record(entry) ||
    Object.values(entry).some(scopes => !Array.isArray(scopes) || scopes.some(s => typeof s !== 'string')))) {
    throw new TypeError('auto-api-docs: expected an array of security requirements at ' + at)
  }
  return value
}

/** Alternatives include anonymous access if any requirement is the empty object. */
export function needsAuth(security: ApiSecurityRequirement[]): boolean {
  return security.length > 0 && security.every(entry => Object.keys(entry).length > 0)
}

export function serversAt(value: unknown, at: string): ApiServer[] {
  if (!Array.isArray(value)) throw new TypeError('auto-api-docs: expected a server array at ' + at)
  value.forEach((item, index) => {
    if (!record(item) || typeof item.url !== 'string' || !item.url.trim()) {
      throw new TypeError('auto-api-docs: expected a server URL at ' + at + '/' + index)
    }
    if (item.variables !== undefined) {
      for (const [key, variable] of Object.entries(objectAt(item.variables, at + '/variables'))) {
        if (!record(variable) || typeof variable.default !== 'string') {
          throw new TypeError('auto-api-docs: missing server variable default at ' + at + '/variables/' + key)
        }
      }
    }
  })
  return value
}

export function serverUrl(server: ApiServer): string {
  return server.url.replace(/\{([^}]+)\}/g, (token, key) => server.variables?.[key]?.default ?? token)
}

export function examplesAt(value: object, at: string): ApiExamples {
  const data = value as Schema
  if (data.examples !== undefined) {
    if (data.example !== undefined) throw new TypeError('auto-api-docs: use example or examples, not both at ' + at)
    const examples = objectAt(data.examples, at + '/examples')
    for (const [name, item] of Object.entries(examples)) {
      objectAt(item, at + '/examples/' + name)
    }
    return { examples: examples as ApiExamples['examples'] }
  }
  return data.example !== undefined ? { example: data.example } : {}
}

/** Read a local JSON Pointer without traversing inherited object properties. */
export function pointer(root: unknown, ref: string): unknown {
  if (ref === '#') return root
  if (!ref.startsWith('#/')) return undefined
  let cursor = root
  let path: string
  try { path = decodeURIComponent(ref.slice(2)) } catch { return undefined }
  for (const raw of path.split('/')) {
    if (/~(?![01])/.test(raw)) return undefined
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~')
    if (!cursor || typeof cursor !== 'object' || !Object.hasOwn(cursor, key)) return undefined
    cursor = (cursor as Schema)[key]
  }
  return cursor
}

export function fieldsExcept(record: Schema, keys: string[]): Schema {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)))
}
