/**
 * Supported structured log severity levels.
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Structured key-value metadata attached to log entries.
 */
export type LogMeta = Record<string, unknown>;

/**
 * Structured JSON logger contract.
 */
export interface Logger {
  debug(message: string, meta?: LogMeta): void;
  info(message: string, meta?: LogMeta): void;
  warn(message: string, meta?: LogMeta): void;
  error(message: string, meta?: LogMeta): void;
}

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN = /(key|token|secret|password|authorization|credential)/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) {
    return '[Truncated]';
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      sanitized[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? '[REDACTED]'
        : sanitizeValue(entry, depth + 1);
    }
    return sanitized;
  }
  return value;
}

/**
 * Options for configuring a structured JSON logger instance.
 */
export interface LoggerOptions {
  level?: LogLevel;
  service?: string;
  writeStdout?: (line: string) => void;
  writeStderr?: (line: string) => void;
}

/**
 * Creates a structured JSON logger that emits single-line JSON records without console.log.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const minPriority = LEVEL_PRIORITY[options.level ?? 'info'];
  const service = options.service ?? 'mandimitra';
  const writeStdout = options.writeStdout ?? ((line: string) => process.stdout.write(`${line}\n`));
  const writeStderr = options.writeStderr ?? ((line: string) => process.stderr.write(`${line}\n`));

  function emit(level: LogLevel, message: string, meta?: LogMeta): void {
    if (LEVEL_PRIORITY[level] < minPriority) {
      return;
    }
    const payload: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      service,
      message,
    };
    if (meta && Object.keys(meta).length > 0) {
      payload['meta'] = sanitizeValue(meta);
    }
    const line = JSON.stringify(payload);
    if (level === 'error') {
      writeStderr(line);
      return;
    }
    writeStdout(line);
  }

  return {
    debug: (message, meta) => emit('debug', message, meta),
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
  };
}
