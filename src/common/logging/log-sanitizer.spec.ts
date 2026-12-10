import {
  REDACTED,
  sanitizeStack,
  sanitizeString,
  sanitizeValue,
} from './log-sanitizer';

describe('log-sanitizer', () => {
  it('masque les cles sensibles de maniere recursive dans les objets', () => {
    const result = sanitizeValue({
      event: 'AUTH_TEST',
      status: 401,
      code: 'INVALID_CREDENTIALS',
      password: 'MonSuperPassword123!',
      accessToken: 'tok_secret_123',
      nested: {
        cookie: 'brume_session=abc123',
        authorization: 'Bearer xyz987',
        email: 'camille@brume.test',
        firstName: 'Camille',
        phone: '+33612345678',
      },
    }) as Record<string, unknown>;

    expect(result.event).toBe('AUTH_TEST');
    expect(result.status).toBe(401);
    expect(result.code).toBe('INVALID_CREDENTIALS');
    expect(result.password).toBe(REDACTED);
    expect(result.accessToken).toBe(REDACTED);
    expect(result.nested).toEqual({
      cookie: REDACTED,
      authorization: REDACTED,
      email: REDACTED,
      firstName: REDACTED,
      phone: REDACTED,
    });
  });

  it('filtre les secrets, tokens, cookies et emails dans les chaines', () => {
    const raw =
      'Header Authorization: Bearer secret-jwt-42 Cookie brume_session=sess12345 url=/api/auth?token=tok999&password=pass123&code=oauth456 user=alice@example.com';
    const sanitized = sanitizeString(raw);

    expect(sanitized).not.toContain('secret-jwt-42');
    expect(sanitized).not.toContain('sess12345');
    expect(sanitized).not.toContain('tok999');
    expect(sanitized).not.toContain('pass123');
    expect(sanitized).not.toContain('oauth456');
    expect(sanitized).not.toContain('alice@example.com');
    expect(sanitized).toContain(REDACTED);
  });

  it('gere les references circulaires sans lever d exception', () => {
    const payload: Record<string, unknown> = { event: 'LOOP' };
    payload.self = payload;

    const sanitized = sanitizeValue(payload) as Record<string, unknown>;
    expect(sanitized.event).toBe('LOOP');
    expect(sanitized.self).toBe('[CIRCULAR]');
  });

  it('nettoie la trace technique sans exposer les messages SQL ni secrets', () => {
    const dbErr = Object.assign(new Error('SQL values password=topsecret'), {
      driverError: { code: '42P01' },
    });
    const dbTrace = sanitizeStack(dbErr);
    expect(dbTrace).toBeDefined();
    expect(dbTrace).toContain('Error');
    expect(dbTrace).toContain('at ');
    expect(dbTrace).not.toContain('SQL values');
    expect(dbTrace).not.toContain('topsecret');

    const appErr = new TypeError('Token Bearer secret-tok-1 invalide');
    const appTrace = sanitizeStack(appErr);
    expect(appTrace).toContain('TypeError');
    expect(appTrace).toContain('at ');
    expect(appTrace).not.toContain('secret-tok-1');
  });
});
