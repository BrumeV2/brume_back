import appConfig, { getAppConfig, AppConfig } from './app.config';
import databaseConfig, {
  getDatabaseConfig,
  DatabaseConfig,
} from './database.config';
import { AuthConfig } from './auth.config';
import {
  getOptionalEnv,
  getRequiredEnv,
  getRequiredEnvNumber,
  getRequiredEnvBoolean,
  parseAbsoluteUrl,
  parseCorsOrigins,
  MissingEnvException,
  InvalidEnvException,
} from './config';

export {
  appConfig,
  getAppConfig,
  databaseConfig,
  getDatabaseConfig,
  AuthConfig,
  getOptionalEnv,
  getRequiredEnv,
  getRequiredEnvNumber,
  getRequiredEnvBoolean,
  parseAbsoluteUrl,
  parseCorsOrigins,
  MissingEnvException,
  InvalidEnvException,
};
export type { AppConfig, DatabaseConfig };
export const configurationLoaders = [appConfig, databaseConfig];
