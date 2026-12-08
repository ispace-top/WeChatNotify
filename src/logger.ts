/**
 * 极简分级日志（无第三方依赖）。
 *
 * 通过 LOG_LEVEL 环境变量控制输出级别：debug / info / warn / error，默认 info。
 * 注意：不要在这里打印 CORP_SECRET、access_token 等敏感信息。
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

let currentLevel: LogLevel = 'info';

export function setLogLevel(level?: string): void {
  const normalized = (level ?? '').trim().toLowerCase();
  if (normalized in LEVEL_WEIGHT) {
    currentLevel = normalized as LogLevel;
  }
}

export function getLogLevel(): LogLevel {
  return currentLevel;
}

function stringifyMeta(meta: Record<string, unknown>): string {
  try {
    return JSON.stringify(meta);
  } catch {
    return '[meta 序列化失败]';
  }
}

function emit(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[currentLevel]) return;
  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${message}${meta === undefined ? '' : ` ${stringifyMeta(meta)}`}`;
  if (level === 'warn' || level === 'error') {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => emit('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emit('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit('error', message, meta),
};
