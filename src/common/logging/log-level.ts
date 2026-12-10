import { getOptionalEnv, InvalidEnvException } from '../../config/config';

export type StructuredLogLevel =
  'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'verbose';

const LEVEL_WEIGHT: Record<StructuredLogLevel, number> = {
  fatal: 0,
  error: 1,
  warn: 2,
  info: 3,
  debug: 4,
  verbose: 5,
};

const LEVEL_ALIASES: Record<string, StructuredLogLevel> = {
  fatal: 'fatal',
  error: 'error',
  warn: 'warn',
  warning: 'warn',
  info: 'info',
  log: 'info',
  debug: 'debug',
  verbose: 'verbose',
};

export function resolveLogLevel(
  rawLevel: string | undefined = getOptionalEnv('LOG_LEVEL'),
  nodeEnv: string = getOptionalEnv('NODE_ENV') ?? 'development',
): StructuredLogLevel {
  const trimmed = rawLevel?.trim();
  if (trimmed) {
    const normalized = LEVEL_ALIASES[trimmed.toLowerCase()];
    if (!normalized) {
      throw new InvalidEnvException(
        'LOG_LEVEL',
        'niveau parmi fatal, error, warn, info, log, debug, verbose',
        trimmed,
      );
    }
    return normalized;
  }

  const env = nodeEnv.trim().toLowerCase();
  if (env === 'production' || env === 'test') {
    return 'info';
  }
  return 'debug';
}

export function isLogLevelEnabled(
  level: StructuredLogLevel,
  configuredLevel: StructuredLogLevel,
): boolean {
  return LEVEL_WEIGHT[level] <= LEVEL_WEIGHT[configuredLevel];
}
