// ============================================================
// Winston Logger with Hourly File Rotation
// Mirrors polymarket-crypto-up-down-oracle logging pattern
// ============================================================

import winston from 'winston';
import Transport from 'winston-transport';
import path from 'path';
import fs from 'fs';

const { combine, timestamp, printf, colorize, errors } = winston.format;

const LOG_LEVEL = process.env.LOG_LEVEL || 'info';

// Log directory at project root
const logDir = path.join(process.cwd(), 'logs');

if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

// Custom log format: "YYYY-MM-DD HH:mm:ss.SSS [level] message {meta}"
const logFormat = printf(({ level, message, timestamp: ts, ...meta }) => {
  const metaStr = Object.keys(meta).length > 0 && meta.stack === undefined
    ? ` ${JSON.stringify(meta)}`
    : '';
  const stack = meta.stack ? `\n${meta.stack}` : '';
  return `${ts} [${level}] ${message}${metaStr}${stack}`;
});

// ============================================================
// Hourly File Transport - auto-rotates every hour
// ============================================================

class HourlyFileTransport extends Transport {
  private prefix: string;
  private currentHour = '';
  private stream: fs.WriteStream | null = null;
  private keywords: string[] | null;

  constructor(opts: Transport.TransportStreamOptions & {
    prefix: string;
    keywords?: string[];
  }) {
    super(opts);
    this.prefix = opts.prefix;
    this.keywords = opts.keywords || null;
  }

  private getHourKey(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const h = String(now.getHours()).padStart(2, '0');
    return `${y}-${m}-${d}-${h}`;
  }

  private ensureStream(): fs.WriteStream {
    const hour = this.getHourKey();
    if (hour !== this.currentHour || !this.stream) {
      if (this.stream) {
        this.stream.end();
      }
      this.currentHour = hour;
      const filePath = path.join(logDir, `${this.prefix}-${hour}.log`);
      this.stream = fs.createWriteStream(filePath, { flags: 'a' });
    }
    return this.stream;
  }

  log(info: Record<string, unknown>, callback: () => void): void {
    const msgSymbol = Symbol.for('message');
    const output = ((info as Record<string | symbol, unknown>)[msgSymbol] as string) || '';

    // Keyword filter: skip lines that don't match any keyword
    if (this.keywords) {
      const lower = output.toLowerCase();
      const match = this.keywords.some(kw => lower.includes(kw));
      if (!match) {
        callback();
        return;
      }
    }

    const stream = this.ensureStream();
    stream.write(output + '\n');
    callback();
  }

  close(): void {
    if (this.stream) {
      this.stream.end();
      this.stream = null;
    }
  }
}

// ============================================================
// Trading keywords for filtered log
// ============================================================

const TRADING_KEYWORDS = [
  '[signal', '[trade', '[settle', '[position',
  '[skip]', '[window]', '[entry]', '[order',
  'confidence', 'execute', 'settlement',
  'realized', 'direction', 'entry price',
  '[w1]', '[w2]', '[w3]', '[risk]',
  'capital_deployed', 'edge', 'kelly',
  '[actual-temp', '[cycle]', 'expired',
];

// ============================================================
// Create Winston Logger
// ============================================================

const logger = winston.createLogger({
  level: LOG_LEVEL,
  format: combine(
    errors({ stack: true }),
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
    logFormat,
  ),
  transports: [
    // 1. Console (colorized)
    new winston.transports.Console({
      format: combine(
        colorize(),
        timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
        logFormat,
      ),
    }),

    // 2. Full system log: weather-YYYY-MM-DD-HH.log
    new HourlyFileTransport({ prefix: 'weather' }),

    // 3. Trading only: trading-YYYY-MM-DD-HH.log
    new HourlyFileTransport({ prefix: 'trading', keywords: TRADING_KEYWORDS }),

    // 4. Errors only: error-YYYY-MM-DD-HH.log
    new HourlyFileTransport({ prefix: 'error', level: 'error' }),
  ],
});

// ============================================================
// Log File Helper Functions (for API access)
// ============================================================

export function listLogFiles(prefix?: string): string[] {
  try {
    const files = fs.readdirSync(logDir)
      .filter(f => f.endsWith('.log'))
      .filter(f => !prefix || f.startsWith(prefix + '-'))
      .sort();
    return files;
  } catch {
    return [];
  }
}

export function readLogFile(filename: string, lines = 200): string[] {
  const sanitized = path.basename(filename);
  if (!sanitized.endsWith('.log')) return [];
  const filePath = path.join(logDir, sanitized);
  if (!path.resolve(filePath).startsWith(path.resolve(logDir))) return [];
  try {
    if (!fs.existsSync(filePath)) return [];
    const content = fs.readFileSync(filePath, 'utf-8');
    const allLines = content.split('\n').filter((l: string) => l.trim());
    return allLines.slice(-lines);
  } catch {
    return [];
  }
}

export function searchLogFile(filename: string, keyword: string, limit = 100): string[] {
  const sanitized = path.basename(filename);
  if (!sanitized.endsWith('.log')) return [];
  const filePath = path.join(logDir, sanitized);
  if (!path.resolve(filePath).startsWith(path.resolve(logDir))) return [];
  try {
    if (!fs.existsSync(filePath)) return [];
    const content = fs.readFileSync(filePath, 'utf-8');
    const lower = keyword.toLowerCase();
    const matches = content.split('\n')
      .filter((l: string) => l.toLowerCase().includes(lower));
    return matches.slice(-limit);
  } catch {
    return [];
  }
}

export default logger;
