/**
 * Logger — same contract as @chaeco/auto-router's internal logger.
 * 日志工具，契约与 @chaeco/auto-router 内部一致。
 */
export type LogLevel = 'info' | 'warn' | 'error';
export type LogFn = (level: LogLevel, message: string) => void;
export declare function createLogger(onLog: LogFn | undefined, logging: boolean): LogFn;
//# sourceMappingURL=log.d.ts.map