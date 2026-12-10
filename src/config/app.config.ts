import { registerAs } from '@nestjs/config';
import {
  resolveLogLevel,
  type StructuredLogLevel,
} from '../common/logging/log-level';
import { getRequiredEnv, getRequiredEnvNumber } from './config';

export interface AppConfig {
  port: number;
  corsOrigin: string[];
  logLevel: StructuredLogLevel;
}

export const getAppConfig = (): AppConfig => ({
  port: getRequiredEnvNumber('PORT'),
  corsOrigin: getRequiredEnv('CORS_ORIGIN')
    .split(',')
    .map((origin) => origin.trim()),
  logLevel: resolveLogLevel(),
});

export default registerAs('app', getAppConfig);
