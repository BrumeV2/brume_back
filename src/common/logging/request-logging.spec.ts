import {
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ApiExceptionFilter } from '../filters/api-exception.filter';
import { logRequest } from './request-logging';
import { StructuredLogger } from './structured.logger';

@Controller('demo')
class DemoLoggingController {
  private readonly logger = new Logger(DemoLoggingController.name);

  @Get('items/:id')
  getItem(@Param('id') id: string) {
    this.logger.debug(`Detail debug pour ${id}`);
    this.logger.log(
      JSON.stringify({
        event: 'DEMO_ITEM_READ',
        message: 'Consultation de la fiche demo',
      }),
    );
    return { ok: true };
  }

  @Post('login-test')
  loginTest(@Body() body: { email?: string; password?: string }) {
    void body;
    this.logger.warn(
      JSON.stringify({
        event: 'AUTH_LOGIN_REJECTED',
        reason: 'INVALID_CREDENTIALS',
        message: 'Refus de connexion : identifiants invalides',
      }),
    );
    throw new UnauthorizedException({
      code: 'INVALID_CREDENTIALS',
      message: 'Email ou mot de passe incorrect.',
    });
  }

  @Get('boom')
  boom() {
    throw new TypeError('Crash interne inattendu avec token=secret-crash-99');
  }
}

describe('Journalisation HTTP structuree et correlation par X-Request-ID', () => {
  async function createTestApp(level: 'info' | 'debug' = 'info') {
    const lines: string[] = [];
    const structuredLogger = new StructuredLogger({
      level,
      writer: (line) => lines.push(line),
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [DemoLoggingController],
    }).compile();

    const app = moduleRef.createNestApplication({ logger: structuredLogger });
    app.useLogger(structuredLogger);
    app.setGlobalPrefix('api');
    app.use(logRequest);
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();

    return {
      app,
      server: app.getHttpServer() as Parameters<typeof request>[0],
      lines,
      parsedLogs: () =>
        lines.map((line) => JSON.parse(line) as Record<string, unknown>),
    };
  }

  it('journalise une requete reussie avec methode, modele de route, statut, duree et X-Request-ID partage', async () => {
    const { app, server, parsedLogs } = await createTestApp('info');
    try {
      const response = await request(server)
        .get('/api/demo/items/12345?token=secret-query-token&email=a@b.fr')
        .expect(200);

      const requestId = response.headers['x-request-id'];
      expect(requestId).toMatch(/^[a-f0-9-]{36}$/);

      const logs = parsedLogs().filter(
        (entry) => entry.requestId === requestId,
      );
      const businessLog = logs.find(
        (entry) => entry.event === 'DEMO_ITEM_READ',
      );
      const httpLog = logs.find((entry) => entry.event === 'HTTP_REQUEST');
      const debugLog = logs.find((entry) => entry.level === 'debug');

      expect(businessLog).toMatchObject({
        level: 'info',
        context: 'DemoLoggingController',
        requestId,
      });
      expect(httpLog).toMatchObject({
        level: 'info',
        context: 'HttpRequest',
        requestId,
        method: 'GET',
        route: '/api/demo/items/:id',
        status: 200,
      });
      expect(typeof httpLog?.durationMs).toBe('number');
      // Niveau info : le message debug doit etre masque.
      expect(debugLog).toBeUndefined();

      // Aucune fuite de query string ni d'identifiant brut d'URL dans les logs.
      const serialized = JSON.stringify(logs);
      expect(serialized).not.toContain('secret-query-token');
      expect(serialized).not.toContain('a@b.fr');
      expect(serialized).not.toContain('/12345');
    } finally {
      await app.close();
    }
  });

  it('ne reproduit jamais un mot de passe, jeton ou cookie dans aucun log', async () => {
    const { app, server, lines } = await createTestApp('debug');
    try {
      const response = await request(server)
        .post('/api/demo/login-test?token=query-secret-tok')
        .set('Authorization', 'Bearer bearer-secret-tok')
        .set('Cookie', 'brume_session=cookie-secret-sess')
        .send({
          email: 'client.prive@brume.test',
          password: 'UltraSecretPassword99!',
        })
        .expect(401);

      const requestId = response.headers['x-request-id'];
      expect(requestId).toBeDefined();

      const allOutput = lines.join('\n');
      expect(allOutput).toContain('AUTH_LOGIN_REJECTED');
      expect(allOutput).not.toContain('UltraSecretPassword99!');
      expect(allOutput).not.toContain('bearer-secret-tok');
      expect(allOutput).not.toContain('cookie-secret-sess');
      expect(allOutput).not.toContain('query-secret-tok');
      expect(allOutput).not.toContain('client.prive@brume.test');
    } finally {
      await app.close();
    }
  });

  it('permet de diagnostiquer une erreur inattendue dans les logs sans exposer la trace au client', async () => {
    const { app, server, parsedLogs } = await createTestApp('info');
    try {
      const response = await request(server).get('/api/demo/boom').expect(503);

      const requestId = response.headers['x-request-id'];
      expect(response.body).toMatchObject({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        requestId,
      });
      const clientPayload = JSON.stringify(response.body);
      expect(clientPayload).not.toContain('TypeError');
      expect(clientPayload).not.toContain('Crash interne');
      expect(clientPayload).not.toContain('trace');
      expect(clientPayload).not.toContain('stack');
      expect(clientPayload).not.toContain('secret-crash-99');

      const errorLog = parsedLogs().find(
        (entry) =>
          entry.requestId === requestId && entry.event === 'HTTP_ERROR',
      );
      expect(errorLog).toMatchObject({
        level: 'error',
        context: 'ApiExceptionFilter',
        requestId,
        method: 'GET',
        route: '/api/demo/boom',
        status: 503,
        errorName: 'TypeError',
      });
      expect(String(errorLog?.trace)).toContain('TypeError');
      expect(String(errorLog?.trace)).toContain('at ');
      expect(String(errorLog?.trace)).not.toContain('secret-crash-99');
    } finally {
      await app.close();
    }
  });
});
