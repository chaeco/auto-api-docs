/** Shared JSON primitives: code-unit ordering, portable diagnostics and document-local references. */
import { compareStrings } from './http-methods'

export interface ContractDiagnostic {
  severity: 'error' | 'warning'
  code: string
  /** RFC 6901 pointer; the empty string means the document root. */
  pointer: string
  message: string
}

export interface ContractReport {
  ok: boolean
  /** This built-in review is not a complete OpenAPI or JSON Schema validator. */
  coverage: 'offline-subset'
  errors: number
  warnings: number
  diagnostics: ContractDiagnostic[]
}

export type Obj = Record<string, unknown>
export type Emit = (code: string, pointer: string, message: string, severity?: ContractDiagnostic['severity']) => void

export function reporter(failOnWarnings: boolean) {
  const entries = new Map<string, ContractDiagnostic>()
  const emit: Emit = (code, pointer, message, severity = 'error') => {
    const entry = { code, pointer, message, severity }
    entries.set(JSON.stringify(entry), entry)
  }
  return {
    emit,
    report(): ContractReport {
      const diagnostics = [...entries.values()].sort((a, b) =>
        compareStrings(a.pointer, b.pointer) || compareStrings(a.code, b.code) || compareStrings(a.message, b.message))
      const errors = diagnostics.filter(d => d.severity === 'error').length
      const warnings = diagnostics.length - errors
      return { ok: errors === 0 && !(failOnWarnings && warnings), coverage: 'offline-subset', errors, warnings, diagnostics }
    },
  }
}

export function isObject(value: unknown): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export const object = (value: unknown): Obj => isObject(value) ? value : {}
export const array = (value: unknown): unknown[] => Array.isArray(value) ? value : []
export const own = (value: Obj, key: string): boolean => Object.hasOwn(value, key)
export const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
export const entries = (value: unknown): [string, unknown][] => Object.entries(object(value))
export const pointer = (base: string, key: string | number): string =>
  base + '/' + String(key).replace(/~/g, '~0').replace(/\//g, '~1')

/** Stable textual snapshots, not cryptographic canonicalization. Avoid reordering arrays. */
export function snapshotOpenApi(input: unknown): string {
  const stack = new Set<object>()
  const invalid = () => new TypeError('[@chaeco/auto-api-docs] Supply a finite, acyclic JSON value to snapshotOpenApi.')
  function normalize(value: unknown): unknown {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value
    if (typeof value !== 'object' || stack.has(value) || stack.size > 256) throw invalid()
    stack.add(value)
    let result: unknown
    if (Array.isArray(value)) result = Array.from(value, normalize)
    else {
      const proto = Object.getPrototypeOf(value)
      if (proto !== null && Object.getPrototypeOf(proto) !== null) throw invalid()
      const src = object(value)
      result = Object.fromEntries(Object.keys(src).sort(compareStrings).map(k => [k, normalize(src[k])]))
    }
    stack.delete(value)
    return result
  }
  return JSON.stringify(normalize(input), null, 2) + '\n'
}

/** A reference check never loads files, resolves URLs, or runs user code. */
export function lookup(root: Obj, ref: string): unknown {
  if (ref === '#') return root
  if (!ref.startsWith('#/')) return undefined
  let path: string
  try { path = decodeURIComponent(ref.slice(2)) } catch { return undefined }
  let value: unknown = root
  for (const token of path.split('/')) {
    if (/~(?![01])/.test(token)) return undefined
    const key = token.replace(/~1/g, '/').replace(/~0/g, '~')
    if (Array.isArray(value)) {
      if (!/^(0|[1-9]\d*)$/.test(key)) return undefined
      value = value[Number(key)]
    } else {
      if (!isObject(value) || !own(value, key)) return undefined
      value = value[key]
    }
  }
  return value
}

/** Follow reference chains only. Child schema descent is handled separately (recursive models are legal). */
export function resolve(root: Obj, input: unknown, at = '', emit?: Emit): unknown {
  let value = input
  const seen = new Set<string>()
  while (isObject(value) && own(value, '$ref')) {
    const ref = value.$ref
    const p = at + '/$ref'
    if (!nonempty(ref)) {
      emit?.('lint.invalid-ref', p, 'Provide a non-empty reference string.')
      return undefined
    }
    if (ref !== '#' && !ref.startsWith('#/')) {
      emit?.('lint.unsupported-ref', p, 'Not a local JSON pointer. Bundle references before running the offline check.', 'warning')
      return undefined
    }
    if (seen.has(ref)) {
      emit?.('lint.ref-cycle', p, 'Reference chain has no concrete target.')
      return undefined
    }
    seen.add(ref)
    value = lookup(root, ref)
    if (value === undefined) emit?.('lint.unresolved-ref', p, 'Local reference target does not exist.')
  }
  return value
}

export function paramKey(param: Obj): string {
  const name = String(param.name)
  return String(param.in) + ':' + (param.in === 'header' ? name.toLowerCase() : name)
}
