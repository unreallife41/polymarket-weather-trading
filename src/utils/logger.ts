// ============================================================
// Simple Logger Utility
// ============================================================

/**
 * Log levels in order of severity
 */
export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

/**
 * Logger interface
 */
export interface Logger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

/**
 * Get current log level from environment variable
 * Defaults to INFO if not set or invalid
 */
function getLogLevel(): LogLevel {
  const level = process.env.LOG_LEVEL?.toUpperCase();

  switch (level) {
    case 'DEBUG':
      return LogLevel.DEBUG;
    case 'INFO':
      return LogLevel.INFO;
    case 'WARN':
      return LogLevel.WARN;
    case 'ERROR':
      return LogLevel.ERROR;
    default:
      return LogLevel.INFO;
  }
}

/**
 * Format timestamp as YYYY-MM-DD HH:mm:ss
 */
function formatTimestamp(): string {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');

  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

/**
 * Format log message
 * Format: [YYYY-MM-DD HH:mm:ss] [LEVEL] [module] message
 */
function formatMessage(level: string, module: string, message: string): string {
  const timestamp = formatTimestamp();
  return `[${timestamp}] [${level}] [${module}] ${message}`;
}

/**
 * Serialize arguments for logging
 */
function serializeArgs(args: unknown[]): string {
  if (args.length === 0) return '';

  const serialized = args.map(arg => {
    if (arg === null) return 'null';
    if (arg === undefined) return 'undefined';
    if (typeof arg === 'string') return arg;
    if (typeof arg === 'number') return String(arg);
    if (typeof arg === 'boolean') return String(arg);
    if (arg instanceof Error) {
      return `${arg.name}: ${arg.message}\n${arg.stack || ''}`;
    }

    try {
      return JSON.stringify(arg, null, 2);
    } catch {
      return String(arg);
    }
  });

  return ' ' + serialized.join(' ');
}

/**
 * Create a logger instance for a specific module
 *
 * @param module - Module name (e.g., 'forecast', 'trading', 'api')
 * @returns Logger instance with debug/info/warn/error methods
 */
export function createLogger(module: string): Logger {
  const currentLevel = getLogLevel();

  const log = (level: LogLevel, levelName: string, message: string, args: unknown[]): void => {
    if (level < currentLevel) {
      return; // Skip if below current log level
    }

    const formattedMessage = formatMessage(levelName, module, message);
    const serializedArgs = serializeArgs(args);
    const fullMessage = formattedMessage + serializedArgs;

    switch (level) {
      case LogLevel.DEBUG:
      case LogLevel.INFO:
        console.log(fullMessage);
        break;
      case LogLevel.WARN:
        console.warn(fullMessage);
        break;
      case LogLevel.ERROR:
        console.error(fullMessage);
        break;
    }
  };

  return {
    debug(message: string, ...args: unknown[]): void {
      log(LogLevel.DEBUG, 'DEBUG', message, args);
    },

    info(message: string, ...args: unknown[]): void {
      log(LogLevel.INFO, 'INFO', message, args);
    },

    warn(message: string, ...args: unknown[]): void {
      log(LogLevel.WARN, 'WARN', message, args);
    },

    error(message: string, ...args: unknown[]): void {
      log(LogLevel.ERROR, 'ERROR', message, args);
    },
  };
}

/**
 * Default logger instance (for general use)
 */
export const logger = createLogger('system');
