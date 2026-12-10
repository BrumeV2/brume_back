import { LoggerService } from '@nestjs/common';
import { FileLogWriter, isFileLoggingEnabled } from './file-log-writer';
import {
  isLogLevelEnabled,
  resolveLogLevel,
  StructuredLogLevel,
} from './log-level';
import { sanitizeString, sanitizeValue } from './log-sanitizer';
import { getRequestLogContext } from './request-context';

export type LogWriter = (line: string, level: StructuredLogLevel) => void;

export interface StructuredLoggerOptions {
  level?: StructuredLogLevel;
  defaultContext?: string;
  writer?: LogWriter;
  fileWriter?: FileLogWriter | false;
}

const defaultWriter: LogWriter = (line, level) => {
  if (level === 'error' || level === 'fatal' || level === 'warn') {
    process.stderr.write(`${line}\n`);
    return;
  }
  process.stdout.write(`${line}\n`);
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tryParseJsonObject(raw: string): Record<string, unknown> | undefined {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isPlainObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function looksLikeStackTrace(value: string): boolean {
  return /\n\s+at\s/.test(value);
}

export class StructuredLogger implements LoggerService {
  private readonly level: StructuredLogLevel;
  private readonly defaultContext: string;
  private readonly writer: LogWriter;
  private readonly fileWriter?: FileLogWriter;

  constructor(options: StructuredLoggerOptions = {}) {
    this.level = options.level ?? resolveLogLevel();
    this.defaultContext = options.defaultContext ?? 'Application';
    this.writer = options.writer ?? defaultWriter;
    if (options.fileWriter instanceof FileLogWriter) {
      this.fileWriter = options.fileWriter;
    } else if (
      options.fileWriter !== false &&
      !options.writer &&
      isFileLoggingEnabled()
    ) {
      this.fileWriter = new FileLogWriter();
    }
  }

  getLevel(): StructuredLogLevel {
    return this.level;
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    const context = this.extractContext(optionalParams);
    this.emit('info', message, context);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    const { trace, context } = this.extractErrorParams(optionalParams);
    this.emit('error', message, context, trace);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    const context = this.extractContext(optionalParams);
    this.emit('warn', message, context);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    const context = this.extractContext(optionalParams);
    this.emit('debug', message, context);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    const context = this.extractContext(optionalParams);
    this.emit('verbose', message, context);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    const { trace, context } = this.extractErrorParams(optionalParams);
    this.emit('fatal', message, context, trace);
  }

  private extractContext(optionalParams: unknown[]): string {
    const last = optionalParams[optionalParams.length - 1];
    return typeof last === 'string' && last.trim().length > 0
      ? last
      : this.defaultContext;
  }

  private extractErrorParams(optionalParams: unknown[]): {
    trace?: string;
    context: string;
  } {
    if (optionalParams.length === 0) {
      return { context: this.defaultContext };
    }
    if (optionalParams.length === 1) {
      const only = optionalParams[0];
      if (typeof only === 'string' && looksLikeStackTrace(only)) {
        return { trace: only, context: this.defaultContext };
      }
      if (only instanceof Error && only.stack) {
        return { trace: only.stack, context: this.defaultContext };
      }
      return {
        context:
          typeof only === 'string' && only.trim().length > 0
            ? only
            : this.defaultContext,
      };
    }

    const last = optionalParams[optionalParams.length - 1];
    const first = optionalParams[0];
    const context =
      typeof last === 'string' && last.trim().length > 0
        ? last
        : this.defaultContext;
    const trace =
      typeof first === 'string' && first.trim().length > 0
        ? first
        : first instanceof Error && first.stack
          ? first.stack
          : undefined;
    return { trace, context };
  }

  private emit(
    level: StructuredLogLevel,
    rawMessage: unknown,
    context: string,
    trace?: string,
  ): void {
    if (!isLogLevelEnabled(level, this.level)) {
      return;
    }

    const store = getRequestLogContext();
    const record: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      context,
    };

    if (store?.requestId) {
      record.requestId = store.requestId;
    }

    const structuredPayload =
      typeof rawMessage === 'string'
        ? tryParseJsonObject(rawMessage)
        : isPlainObject(rawMessage)
          ? rawMessage
          : undefined;

    if (structuredPayload) {
      const sanitized = sanitizeValue(structuredPayload) as Record<
        string,
        unknown
      >;
      const {
        timestamp: _ignoredTimestamp,
        level: _ignoredLevel,
        context: payloadContext,
        message: payloadMessage,
        ...rest
      } = sanitized;
      void _ignoredTimestamp;
      void _ignoredLevel;

      if (typeof payloadContext === 'string' && payloadContext.length > 0) {
        record.context = payloadContext;
      }

      Object.assign(record, rest);

      if (typeof payloadMessage === 'string' && payloadMessage.length > 0) {
        record.message = payloadMessage;
      } else if (typeof rest.event === 'string' && rest.event.length > 0) {
        record.message = rest.event;
      } else {
        record.message = 'Structured log event';
      }
    } else if (rawMessage instanceof Error) {
      record.message = sanitizeString(rawMessage.message || rawMessage.name);
      if (!trace && rawMessage.stack) {
        record.trace = sanitizeString(rawMessage.stack);
      }
    } else if (typeof rawMessage === 'string') {
      record.message = sanitizeString(rawMessage);
    } else {
      record.message = sanitizeValue(rawMessage);
    }

    if (trace) {
      record.trace = sanitizeString(trace);
    }

    const serialized = JSON.stringify(record);
    this.writer(serialized, level);
    this.fileWriter?.write(serialized);
  }
}
