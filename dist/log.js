/**
 * Logger — same contract as @chaeco/auto-router's internal logger.
 * 日志工具，契约与 @chaeco/auto-router 内部一致。
 */
export function createLogger(onLog, logging) {
    return (level, message) => {
        if (onLog) {
            onLog(level, message);
            return;
        }
        if (!logging)
            return;
        if (level === 'info')
            console.log(message);
        else if (level === 'warn')
            console.warn(message);
        else
            console.error(message);
    };
}
//# sourceMappingURL=log.js.map