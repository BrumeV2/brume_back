import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { getOptionalEnv, InvalidEnvException } from '../../config/config';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DAILY_LOG_PATTERN = /^(\d{2})-(\d{2})-(\d{4})\.log(\.gz)?$/;

export const DEFAULT_LOG_DIR = 'storage/logs';
export const DEFAULT_COMPRESS_AFTER_DAYS = 3;
export const DEFAULT_RETENTION_DAYS = 15;

export interface FileLogWriterOptions {
  directory?: string;
  compressAfterDays?: number;
  retentionDays?: number;
  now?: () => Date;
}

export interface MaintenanceSummary {
  compressed: string[];
  deleted: string[];
}

export function formatDailyLogFilename(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear());
  return `${day}-${month}-${year}.log`;
}

export function parseDailyLogFilename(
  filename: string,
): { utcMidnightMs: number; compressed: boolean } | undefined {
  const match = DAILY_LOG_PATTERN.exec(filename);
  if (!match) {
    return undefined;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return undefined;
  }
  return {
    utcMidnightMs: candidate.getTime(),
    compressed: Boolean(match[4]),
  };
}

function parsePositiveDays(
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = getOptionalEnv(key);
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new InvalidEnvException(
      key,
      `entier compris entre ${min} et ${max}`,
      raw,
    );
  }
  return parsed;
}

export function isFileLoggingEnabled(): boolean {
  const raw = getOptionalEnv('LOG_TO_FILE');
  if (raw !== undefined) {
    const normalized = raw.toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    throw new InvalidEnvException(
      'LOG_TO_FILE',
      'booleen ("true" ou "false")',
      raw,
    );
  }
  const env = (getOptionalEnv('NODE_ENV') ?? 'development').toLowerCase();
  return env !== 'test';
}

export class FileLogWriter {
  readonly directory: string;
  readonly compressAfterDays: number;
  readonly retentionDays: number;
  private readonly now: () => Date;
  private lastMaintenanceDay?: string;

  constructor(options: FileLogWriterOptions = {}) {
    this.directory = resolve(
      options.directory ?? getOptionalEnv('LOG_DIR') ?? DEFAULT_LOG_DIR,
    );
    this.compressAfterDays =
      options.compressAfterDays ??
      parsePositiveDays(
        'LOG_COMPRESS_AFTER_DAYS',
        DEFAULT_COMPRESS_AFTER_DAYS,
        1,
        365,
      );
    this.retentionDays =
      options.retentionDays ??
      parsePositiveDays('LOG_RETENTION_DAYS', DEFAULT_RETENTION_DAYS, 1, 3650);
    if (this.retentionDays < this.compressAfterDays) {
      throw new InvalidEnvException(
        'LOG_RETENTION_DAYS',
        `entier superieur ou egal a LOG_COMPRESS_AFTER_DAYS (${this.compressAfterDays})`,
        String(this.retentionDays),
      );
    }
    this.now = options.now ?? (() => new Date());
  }

  write(line: string): void {
    try {
      const currentDate = this.now();
      const filename = formatDailyLogFilename(currentDate);
      this.ensureDirectory();
      if (this.lastMaintenanceDay !== filename) {
        this.lastMaintenanceDay = filename;
        this.runMaintenance(currentDate);
      }
      appendFileSync(join(this.directory, filename), `${line}\n`, 'utf8');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      process.stderr.write(
        `${JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          context: 'FileLogWriter',
          event: 'LOG_FILE_WRITE_FAILED',
          message: `Impossible d ecrire dans le fichier de log : ${reason}`,
        })}\n`,
      );
    }
  }

  runMaintenance(referenceDate: Date = this.now()): MaintenanceSummary {
    const summary: MaintenanceSummary = { compressed: [], deleted: [] };
    if (!existsSync(this.directory)) {
      return summary;
    }

    const todayUtcMs = Date.UTC(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate(),
    );

    const entries = readdirSync(this.directory);
    for (const filename of entries) {
      const parsed = parseDailyLogFilename(filename);
      if (!parsed) {
        continue;
      }

      const ageDays = Math.floor(
        (todayUtcMs - parsed.utcMidnightMs) / MS_PER_DAY,
      );
      const fullPath = join(this.directory, filename);

      if (ageDays >= this.retentionDays) {
        unlinkSync(fullPath);
        summary.deleted.push(filename);
        continue;
      }

      if (!parsed.compressed && ageDays >= this.compressAfterDays) {
        const gzFilename = `${filename}.gz`;
        const gzPath = join(this.directory, gzFilename);
        const tmpPath = `${gzPath}.tmp`;
        const compressedBuffer = gzipSync(readFileSync(fullPath));
        writeFileSync(tmpPath, compressedBuffer);
        renameSync(tmpPath, gzPath);
        unlinkSync(fullPath);
        summary.compressed.push(gzFilename);
      }
    }

    return summary;
  }

  private ensureDirectory(): void {
    if (!existsSync(this.directory)) {
      mkdirSync(this.directory, { recursive: true });
    }
  }
}
