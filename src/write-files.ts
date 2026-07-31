/**
 * Write generated artifacts to disk.
 * 将生成的产物写入磁盘。
 */

import { mkdirSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import type { ApiDocsOutputOptions, GeneratedDocs } from './types.js'
import type { LogFn } from './log.js'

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
  mkdirSync(absoluteOut, { recursive: true })

  const written: string[] = []
  const write = (path: string, content: string) => {
    writeFileSync(path, content, 'utf-8')
    written.push(path)
    log('info', `   📄 ${path}`)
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
      const path = typeof sub === 'string' ? resolve(absoluteOut, sub) : join(absoluteOut, defaultValue)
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

    const path = typeof value === 'string' ? resolve(absoluteOut, value) : join(absoluteOut, defaultName)
    write(path, content)
  }

  return { files: written }
}
