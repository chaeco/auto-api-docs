/**
 * Write generated artifacts to disk.
 * 将生成的产物写入磁盘。
 */
import type { ApiDocsOutputOptions, GeneratedDocs } from './types.js';
import type { LogFn } from './log.js';
export interface WriteResult {
    files: string[];
}
/**
 * Write the requested outputs into `outDir`. Mirrors auto-router's plugin
 * conventions: a format is enabled by default at its conventional filename;
 * `outputs` can disable it (`false`) or point it at a custom path.
 */
export declare function writeApiDocs(docs: GeneratedDocs, outputs: ApiDocsOutputOptions, outDir: string, log: LogFn): WriteResult;
//# sourceMappingURL=write-files.d.ts.map