import { runWithRequestContext } from './request-context';
import { StructuredLogger } from './structured.logger';

describe('StructuredLogger', () => {
  it('produit une ligne JSON contenant timestamp, level, context et message', () => {
    const lines: string[] = [];
    const logger = new StructuredLogger({
      level: 'info',
      writer: (line) => lines.push(line),
    });

    logger.log('Serveur demarre', 'Bootstrap');

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      level: 'info',
      context: 'Bootstrap',
      message: 'Serveur demarre',
    });
    expect(typeof parsed.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(String(parsed.timestamp)))).toBe(false);
  });

  it('propage automatiquement le requestId depuis le contexte asynchrone', () => {
    const lines: string[] = [];
    const logger = new StructuredLogger({
      level: 'debug',
      writer: (line) => lines.push(line),
    });

    runWithRequestContext({ requestId: 'req-abc-123' }, () => {
      logger.debug('Etape interne', 'CartService');
      logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'OUT_OF_STOCK',
          message: 'Stock insuffisant',
        }),
        'CartService',
      );
    });

    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0]) as Record<string, unknown>;
    const second = JSON.parse(lines[1]) as Record<string, unknown>;
    expect(first.requestId).toBe('req-abc-123');
    expect(second).toMatchObject({
      level: 'warn',
      context: 'CartService',
      requestId: 'req-abc-123',
      event: 'CART_ITEM_ADD_REJECTED',
      reason: 'OUT_OF_STOCK',
      message: 'Stock insuffisant',
    });
  });

  it('masque les messages debug et verbose quand le niveau est info', () => {
    const lines: string[] = [];
    const logger = new StructuredLogger({
      level: 'info',
      writer: (line) => lines.push(line),
    });

    logger.debug('Detail debug invisible', 'CartController');
    logger.verbose('Detail verbose invisible', 'CartController');
    logger.log('Message info visible', 'CartController');

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(parsed.level).toBe('info');
    expect(parsed.message).toBe('Message info visible');
  });

  it('filtre automatiquement les informations sensibles dans les logs JSON', () => {
    const lines: string[] = [];
    const logger = new StructuredLogger({
      level: 'info',
      writer: (line) => lines.push(line),
    });

    logger.warn(
      JSON.stringify({
        event: 'AUTH_LOGIN_REJECTED',
        password: 'SuperSecretPassword!',
        token: 'Bearer secret-token-value',
        cookie: 'brume_session=cookie-secret',
        email: 'client@brume.fr',
      }),
      'PasswordAuthService',
    );

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('SuperSecretPassword!');
    expect(lines[0]).not.toContain('secret-token-value');
    expect(lines[0]).not.toContain('cookie-secret');
    expect(lines[0]).not.toContain('client@brume.fr');
  });

  it('journalise la trace technique en error sans ecraser le contexte', () => {
    const lines: string[] = [];
    const logger = new StructuredLogger({
      level: 'info',
      writer: (line) => lines.push(line),
    });

    logger.error(
      JSON.stringify({ event: 'HTTP_ERROR', status: 503 }),
      'TypeError: Erreur interne\n    at DemoService.run (/app/src/demo.ts:12:5)',
      'ApiExceptionFilter',
    );

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      level: 'error',
      context: 'ApiExceptionFilter',
      event: 'HTTP_ERROR',
      status: 503,
    });
    expect(String(parsed.trace)).toContain('at DemoService.run');
  });
});
