/**
 * Group operations for HTML, Postman, and Markdown output.
 * 为 HTML、Postman、Markdown 输出提供分组逻辑。
 */

import type { ApiOperation } from './types'
import { compareStrings } from './http-methods'

type Group = { name: string; operations: ApiOperation[] }

/** Deterministic ordering for groups: sort by name, 'Default' last. */
function sortGroups(groups: Group[]): Group[] {
  return [...groups].sort((a, b) => {
    if (a.name === 'Default') return b.name === 'Default' ? 0 : 1
    if (b.name === 'Default') return -1
    return compareStrings(a.name, b.name)
  })
}

function push(groupMap: Map<string, ApiOperation[]>, name: string, op: ApiOperation): void {
  const list = groupMap.get(name)
  if (list) list.push(op)
  else groupMap.set(name, [op])
}

/** Group operations by their first tag (untagged → 'Default'). */
export function groupByTag(operations: ApiOperation[]): Group[] {
  const groups = new Map<string, ApiOperation[]>()
  for (const op of operations) {
    push(groups, op.tags.length > 0 ? op.tags[0] : 'Default', op)
  }
  return sortGroups([...groups.entries()].map(([name, ops]) => ({ name, operations: ops })))
}

/**
 * Group operations by path segment (root → 'Default').
 *
 * A global router prefix (`prefix: '/api'`) would otherwise collapse every
 * endpoint into a single `api` folder, which makes the option useless. So when
 * *all* operations share the same first segment, grouping starts at the next
 * segment; a route with only the shared prefix lands in 'Default'.
 */
export function groupByPath(operations: ApiOperation[]): Group[] {
  const firstSegments = operations.map(op => op.path.split('/').filter(Boolean)[0] ?? '')
  const shared =
    firstSegments.length > 0 && firstSegments.every(seg => seg === firstSegments[0])
      ? firstSegments[0]
      : ''
  const offset = shared ? 1 : 0

  const groups = new Map<string, ApiOperation[]>()
  for (const op of operations) {
    const segments = op.path.split('/').filter(Boolean)
    const name = segments.length > offset ? segments[offset] : 'Default'
    push(groups, name, op)
  }
  return sortGroups([...groups.entries()].map(([name, ops]) => ({ name, operations: ops })))
}

/** Group by the configured strategy. */
export function groupOperations(operations: ApiOperation[], groupBy: 'tag' | 'path'): Group[] {
  return groupBy === 'path' ? groupByPath(operations) : groupByTag(operations)
}
