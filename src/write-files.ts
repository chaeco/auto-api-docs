/**
 * Write generated artifacts to disk.
 * 将生成的产物写入磁盘。
 */

import { existsSync, lstatSync, mkdirSync, realpathSync, statSync, writeFileSync } from 'fs'
import { basename, dirname, join, resolve, sep } from 'path'
import type { ApiDocsOutputOptions, GeneratedDocs } from './types'
import type { LogFn } from './log'

export interface WriteResult {
  files: string[]
}

/**
 * Write the requested outputs into `outDir`. Mirrors auto-router's plugin
 * conventions: a format is enabled by default at its conventional filename;
 * `outputs` can disable it (`false`) or point it at a custom path.
 */
export function writeApiDocs(
  docs: GeneratedDocs,
  outputs: ApiDocsOutputOptions,
  outDir: string,
  log: LogFn,
): WriteResult {
  const absoluteOut = resolve(outDir)
  if (existsSync(absoluteOut) && !statSync(absoluteOut).isDirectory()) {
    throw new Error('auto-api-docs: failed to create output directory ' + absoluteOut + ': not a directory')
  }
  const plan = new Map<string, string>()
  const targets = new Set<string>()
  const inodes = new Set<string>()
  // Existing parents may be symlinks. Reject aliases (including case-only differences)
  // and file/directory conflicts before creating a directory or truncating any file.
  function canonical(path: string): string {
    if (existsSync(path)) return realpathSync(path)
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('auto-api-docs: dangling output symlink at ' + path + '. Choose a real destination.')
    }
    const parent = dirname(path)
    return parent === path ? path : join(canonical(parent), basename(path))
  }
  const write = (path: string, content: string) => {
    const key = canonical(path).normalize('NFC').toLowerCase()
    const stat = existsSync(path) ? statSync(path, { bigint: true }) : undefined
    const inode = stat && stat.ino !== 0n ? stat.dev + ':' + stat.ino : undefined
    if ((inode && inodes.has(inode)) ||
        [...targets].some(target => target === key || target.startsWith(key + sep) || key.startsWith(target + sep))) {
      throw new Error('auto-api-docs: conflicting output paths at ' + path + '. Choose distinct filenames for each format.')
    }
    targets.add(key)
    if (inode) inodes.add(inode)
    plan.set(path, content)
  }

  // --- OpenAPI (json + yaml) -------------------------------------------------
  const openapi = outputs.openapi
  if (openapi !== false && docs.openapi) {
    const jsonContent = docs.openapi.json
    const yamlContent = docs.openapi.yaml

    // Resolve per-file path: explicit string path, false → skip, default → convention.
    const resolveOpenapiFile = (
      key: 'json' | 'yaml',
      defaultValue: string,
      content: string,
    ) => {
      const sub = openapi && typeof openapi === 'object' ? openapi[key] : undefined
      if (sub === false) return
      const path =
        typeof sub === 'string' && sub.trim() !== ''
          ? resolve(absoluteOut, sub)
          : join(absoluteOut, defaultValue)
      write(path, content)
    }

    resolveOpenapiFile('json', 'openapi.json', jsonContent)
    resolveOpenapiFile('yaml', 'openapi.yaml', yamlContent)
  }

  // --- html / postman / markdown (single file each) -----------------------------
  const singles: Array<{ key: 'html' | 'postman' | 'markdown'; defaultName: string }> = [
    { key: 'html', defaultName: 'index.html' },
    { key: 'postman', defaultName: 'postman-collection.json' },
    { key: 'markdown', defaultName: 'api.md' },
  ]

  for (const { key, defaultName } of singles) {
    const value = outputs[key]
    if (value === false) continue
    const content = docs[key]
    if (content === undefined) continue

    // An empty string is not a filename; fall back to the conventional one.
    const path =
      typeof value === 'string' && value.trim() !== ''
        ? resolve(absoluteOut, value)
        : join(absoluteOut, defaultName)
    write(path, content)
  }

  try {
    mkdirSync(absoluteOut, { recursive: true })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`auto-api-docs: failed to create output directory ${absoluteOut}: ${reason}`)
  }

  const written: string[] = []
  for (const [path, content] of plan) {
    try {
      // Custom output paths may point into a sub-directory that does not exist yet.
      // Creating it here keeps the plugin from crashing at startup.
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, content, 'utf-8')
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`auto-api-docs: failed to write ${path}: ${reason}`)
    }
    written.push(path)
    log('info', `   📄 ${path}`)
  }

  return { files: written }
}
