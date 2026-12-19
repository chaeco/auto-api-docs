/**
 * Reproducible files for a local Git / pull-request workflow. Generating a
 * bundle never writes a worktree, calls a forge, or approves its own changes.
 */
import { createHash } from 'node:crypto'
import { buildOpenApiSpec } from './openapi'
import { checkOpenApi, snapshotOpenApi } from './quality'
import type { ApiDoc } from './types'

export interface ReviewBundle {
  report: ReturnType<typeof checkOpenApi>
  files: {
    'openapi.json': string
    'review.json': string
    'review.md': string
  }
}

/** Escape contract text before placing it on a single line in Markdown. */
function text(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/[&<>\[\]_*~`|@\\]/g, ch => '&#' + ch.charCodeAt(0) + ';')
}

/**
 * Run the same offline subset as CI and render its result, without presenting
 * a missing baseline as compatibility approval. The caller controls publication.
 */
export function buildReviewBundle(head: ApiDoc, base?: ApiDoc): ReviewBundle {
  const current = buildOpenApiSpec(head)
  const baseline = base && buildOpenApiSpec(base)
  const report = checkOpenApi(current, baseline ? { baseline } : {})
  const changes = report.diagnostics.filter(d => d.code.startsWith('breaking.'))
  // The offline gate skips diffing if either contract has a lint error.
  const invalid = report.diagnostics.some(d => d.severity === 'error' && !d.code.startsWith('breaking.'))
  const comparison = !base ? 'not-requested' : invalid ? 'skipped' : 'compared'
  const snapshot = snapshotOpenApi(current)
  const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')
  const metadata = {
    snapshotSha256: digest(snapshot),
    baselineSha256: baseline ? digest(snapshotOpenApi(baseline)) : null,
    comparison,
    title: head.info.title,
    version: head.info.version,
    baseline: base?.info.version ?? null,
    operationCount: head.operations.length,
    breakingChanges: comparison === 'compared' ? changes.length : null,
  }
  const notes = [
    '# API contract review',
    '',
    '- API: ' + text(head.info.title) + ' (' + text(head.info.version) + ')',
    '- Operations: ' + head.operations.length,
    '- Snapshot SHA-256: ' + metadata.snapshotSha256,
    ...(base ? [
      '- Baseline: ' + text(base.info.version) + ' (SHA-256: ' + metadata.baselineSha256 + ')',
      invalid ? '- Comparison skipped: fix contract errors first.' : '- Detected breaking changes: ' + changes.length,
    ] : ['- Baseline: not supplied; compatibility was not checked.']),
    '- Gate: ' + (report.ok ? 'pass' : 'fail') + ' (' + report.errors + ' errors, ' + report.warnings + ' warnings)',
    '- Coverage: ' + text(report.coverage) + '. Review unsupported schema and behavior changes manually.',
    '',
    '## Findings',
    '',
    ...(report.diagnostics.length
      ? report.diagnostics.map(d => '- **' + d.severity + '** ' + text(d.code) + ' at ' +
          text(d.pointer || '(root)') + ': ' + text(d.message))
      : ['No findings within the checks above.']),
    '',
    '## Reviewer checklist',
    '',
    '- [ ] Review the contract diff against the last accepted version.',
    '- [ ] Confirm changes to access requirements, errors, examples and client behavior.',
    '- [ ] Update affected consumers and migration notes before accepting a new baseline.',
    '',
  ]
  return {
    report,
    files: {
      'openapi.json': snapshot,
      'review.json': JSON.stringify({ ...metadata, ...report }, null, 2) + '\n',
      'review.md': notes.join('\n'),
    },
  }
}
