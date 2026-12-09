import { redact } from './core/errors.js';

export const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export type LogFields = Record<string, string | number | undefined>;
export type Logger = Record<LogLevel, (message: string, fields?: LogFields) => void>;

export function createLogger(level: LogLevel, token: string): Logger {
  const threshold = LOG_LEVELS.indexOf(level);
  const log =
    (lineLevel: LogLevel) =>
    (message: string, fields: LogFields = {}) => {
      if (LOG_LEVELS.indexOf(lineLevel) > threshold) return;
      const pairs = Object.entries(fields)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => ` ${key}=${value}`)
        .join('');
      const line = `[swo-logs-mcp] ${lineLevel} ${message}${pairs}`.replace(/[\r\n]+/g, ' ');
      process.stderr.write(`${redact(line, token)}\n`);
    };
  return { error: log('error'), warn: log('warn'), info: log('info'), debug: log('debug') };
}
