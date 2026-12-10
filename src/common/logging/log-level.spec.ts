import { InvalidEnvException } from '../../config/config';
import { isLogLevelEnabled, resolveLogLevel } from './log-level';

describe('log-level', () => {
  describe('resolveLogLevel', () => {
    it('applique les niveaux par defaut selon NODE_ENV', () => {
      expect(resolveLogLevel(undefined, 'development')).toBe('debug');
      expect(resolveLogLevel(undefined, 'production')).toBe('info');
      expect(resolveLogLevel(undefined, 'test')).toBe('info');
    });

    it('accepte les niveaux valides et les alias insensibles a la casse', () => {
      expect(resolveLogLevel('ERROR', 'development')).toBe('error');
      expect(resolveLogLevel('warn', 'development')).toBe('warn');
      expect(resolveLogLevel('warning', 'development')).toBe('warn');
      expect(resolveLogLevel('log', 'development')).toBe('info');
      expect(resolveLogLevel('INFO', 'development')).toBe('info');
      expect(resolveLogLevel('debug', 'production')).toBe('debug');
      expect(resolveLogLevel('verbose', 'production')).toBe('verbose');
    });

    it('rejette un niveau LOG_LEVEL invalide', () => {
      expect(() => resolveLogLevel('trace', 'development')).toThrow(
        InvalidEnvException,
      );
    });
  });

  describe('isLogLevelEnabled', () => {
    it('masque debug et verbose lorsque le niveau configure est info', () => {
      expect(isLogLevelEnabled('fatal', 'info')).toBe(true);
      expect(isLogLevelEnabled('error', 'info')).toBe(true);
      expect(isLogLevelEnabled('warn', 'info')).toBe(true);
      expect(isLogLevelEnabled('info', 'info')).toBe(true);
      expect(isLogLevelEnabled('debug', 'info')).toBe(false);
      expect(isLogLevelEnabled('verbose', 'info')).toBe(false);
    });

    it('autorise debug lorsque le niveau configure est debug', () => {
      expect(isLogLevelEnabled('debug', 'debug')).toBe(true);
      expect(isLogLevelEnabled('verbose', 'debug')).toBe(false);
    });
  });
});
