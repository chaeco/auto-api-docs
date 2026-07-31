/**
 * Group operations for HTML, Postman, and Markdown output.
 * 为 HTML、Postman、Markdown 输出提供分组逻辑。
 */

import type { ApiOperation } from './types.js'

/** Deterministic ordering for groups: sort by name, 'Default' last. */
function sortGroups<T>(groups: Array<{ name: string } & T>): Array<{ name: string } & T> {
  return [...groups].sort((a, b) => {
    if (a.name === 'Default') return 1
    if (b.name === 'Default') return -1
    return a.name.localeCompare(b.name)
  })
}

/** Group operations by their first tag (untagged → 'Default'). */
export function groupByTag(operations: ApiOperation[]): Array<{ name: string; operations: ApiOperation[] }> {
  const groups = new Map<string, ApiOperation[]>()
  for (const op of operations) {
    const name = op.tags.length > 0 ? op.tags[0] : 'Default'
    const list = groups.get(name)
    if (list) list.push(op)
    else groups.set(name, [op])
  }
  return sortGroups([...groups.entries()].map(([name, ops]) => ({ name, operations: ops })))
}

/** Group operations by their first path segment (root → 'Default'). */
export function groupByPath(operations: ApiOperation[]): Array<{ name: string; operations: ApiOperation[] }> {
  const groups = new Map<string, ApiOperation[]>()
  for (const op of operations) {
    const segments = op.path.split('/').filter(Boolean)
    const name = segments.length > 0 ? segments[0] : 'Default'
    const list = groups.get(name)
    if (list) list.push(op)
    else groups.set(name, [op])
  }
  return sortGroups([...groups.entries()].map(([name, ops]) => ({ name, operations: ops })))
}

/** Group by the configured strategy. */
export function groupOperations(
  operations: ApiOperation[],
  groupBy: 'tag' | 'path',
): Array<{ name: string; operations: ApiOperation[] }> {
  return groupBy === 'path' ? groupByPath(operations) : groupByTag(operations)
}
