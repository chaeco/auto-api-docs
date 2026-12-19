/**
 * Surface unresolved contract dependencies to every renderer without
 * dereferencing schema cycles or treating examples as schema definitions.
 * Run lintOpenApi for a policy check; these notes do not replace that gate.
 */
import type { ApiDoc, ApiSecurityRequirement } from './types'
import { pointer, record } from './contract-values'

const maps = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'])
const skip = new Set(['example', 'examples', 'default', 'enum', 'const'])

export function contractWarnings(doc: ApiDoc, warnings: string[]): void {
  const seen = new Set<object>()
  const components = { ...doc.components, schemas: doc.schemas }
  function visit(node: unknown, at: string, map = false): void {
    if (!node || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    if (record(node) && !map) {
      if (typeof node.$id === 'string') return // the schema declares its own resolution scope
      const ref = node.$ref
      if (typeof ref === 'string') {
        if (!ref.startsWith('#')) {
          warnings.push(at + ': external schema reference retained; no network or file lookup performed.')
        } else if (ref.startsWith('#/components/') && pointer({ components }, ref) === undefined) {
          warnings.push(at + ': unresolved schema reference ' + ref)
        }
      }
    }
    for (const [key, item] of Object.entries(node)) {
      if (!map && (skip.has(key) || key.startsWith('x-'))) continue
      visit(item, at + '/' + key, !map && maps.has(key))
    }
  }

  function checkSecurity(requirements: ApiSecurityRequirement[] | undefined, at: string) {
    for (const entry of requirements ?? []) {
      for (const name of Object.keys(entry)) {
        if (!Object.hasOwn(doc.securitySchemes ?? {}, name)) warnings.push(at + ': undefined security scheme ' + name)
      }
    }
  }

  checkSecurity(doc.security, '#/security')
  visit(doc.schemas, '#/components/schemas', true)
  for (const [key, scheme] of Object.entries(doc.securitySchemes ?? {})) {
    if (!record(scheme)) throw new TypeError('auto-api-docs: expected a security scheme at ' + key)
    if (!['apiKey', 'http', 'oauth2', 'openIdConnect', 'mutualTLS'].includes(String(scheme.type))) {
      warnings.push('#/components/securitySchemes/' + key + ': unknown scheme type retained as metadata.')
    }
  }
  for (const op of doc.operations) {
    const label = op.method + ' ' + op.openapiPath
    if (op.security !== doc.security) checkSecurity(op.security, label)
    for (const match of op.openapiPath.matchAll(/\{([^{}]+)\}/g)) {
      if (!op.parameters.some(p => p.name === match[1] && p.in === 'path')) {
        warnings.push(label + ': missing path parameter ' + match[1])
      }
    }
    for (const p of op.parameters) visit(p.schema, label + '/' + p.in + '/' + p.name)
    for (const [type, media] of Object.entries(op.requestBody?.content ?? {})) {
      visit(media.schema, label + '/requestBody/' + type)
    }
    for (const response of op.responses) {
      for (const [type, media] of Object.entries(response.content ?? {})) {
        visit(media.schema, label + '/responses/' + response.status + '/' + type)
      }
    }
  }
}
