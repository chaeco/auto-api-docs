/**
 * Logger — same contract as @chaeco/auto-router's internal logger.
 * 日志工具，契约与 @chaeco/auto-router 内部一致。
 */

export type LogLevel = 'info' | 'warn' | 'error'
export type LogFn = (level: LogLevel, message: string) => void

export function createLogger(
  onLog: LogFn | undefined,
  logging: boolean,
): LogFn {
  return (level, message) => {
    if (onLog) {
      onLog(level, message)
      return
    }
    if (!logging) return
    if (level === 'info') console.log(message)
    else if (level === 'warn') console.warn(message)
    else console.error(message)
  }
}
