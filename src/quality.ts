/** Pure, offline quality gates. No files, network access, validators or external commands are implicit. */
import { compareContracts } from './quality-diff'
import { inspectContract } from './quality-lint'
import { isObject, reporter, snapshotOpenApi } from './quality-common'
import type { ContractReport, Emit, Obj } from './quality-common'

export type { ContractDiagnostic, ContractReport } from './quality-common'
export { snapshotOpenApi }

export interface ContractCheckOptions {
  baseline?: unknown
  /** Exact canonical text produced by snapshotOpenApi, including its final newline. */
  snapshot?: string
  failOnWarnings?: boolean
}

function inspect(input: unknown, emit: Emit): Obj | undefined {
  if (!isObject(input)) {
    emit('lint.document', '', 'Supply a parsed OpenAPI object.')
    return
  }
  try { snapshotOpenApi(input) } catch {
    emit('lint.invalid-json', '', 'Expected an acyclic, finite JSON document.')
    return
  }
  inspectContract(input, emit)
  return input
}

/** Check the current document; any supplied baseline is checked before compatibility comparison. */
export function checkOpenApi(current: unknown, options: ContractCheckOptions = {}): ContractReport {
  const { emit, report } = reporter(options.failOnWarnings === true)
  const document = inspect(current, emit)
  if (document && options.snapshot !== undefined && options.snapshot !== snapshotOpenApi(document)) {
    emit('snapshot.stale', '', 'The contract differs from the checked-in snapshot. Review the change before regenerating it.')
  }
  if (options.baseline !== undefined) {
    const previous = inspect(options.baseline, (code, at, message, severity) => {
      emit('baseline.' + code, at, 'Baseline: ' + message, severity)
    })
    if (document && previous && !report().diagnostics.some(d => d.severity === 'error' && d.code !== 'snapshot.stale')) compareContracts(previous, document, emit)
  }
  return report()
}

/** Check a parsed 3.0 or 3.1 document using the documented offline subset. */
export function lintOpenApi(input: unknown): ContractReport {
  return checkOpenApi(input)
}

/** Compare the consumer-facing contract of two parsed OpenAPI documents. */
export function diffOpenApi(previous: unknown, current: unknown): ContractReport {
  return checkOpenApi(current, { baseline: previous })
}
