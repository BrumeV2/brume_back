import { jest } from '@jest/globals';
import { UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ApiExceptionFilter } from '../../common/filters/api-exception.filter';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthConfig } from '../auth/auth.config';
import { SessionGuard } from '../auth/session.guard';
import { SessionsService } from '../auth/sessions.service';
import { AccountStatus, Role, User } from '../users/entities/user.entity';
import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminDashboardService } from './admin-dashboard.service';
import { IndicatorState } from './dto/admin-dashboard.dto';
import {
  ORDERS_METRICS_SOURCE,
  STOCK_METRICS_SOURCE,
  type OrdersMetricsSource,
  type StockMetricsSource,
} from './interfaces/dashboard-sources.interface';

const ADMIN_TOKEN = 'a'.repeat(43);
const CUSTOMER_TOKEN = 'c'.repeat(43);

describe('GET /api/admin/dashboard (US-079 — integration HTTP)', () => {
  async function createTestApp(
    stockSource: StockMetricsSource,
    ordersSource: OrdersMetricsSource,
  ) {
    const moduleRef = await Test.createTestingModule({
      controllers: [AdminDashboardController],
      providers: [
        RolesGuard,
        AdminDashboardService,
        { provide: STOCK_METRICS_SOURCE, useValue: stockSource },
        { provide: ORDERS_METRICS_SOURCE, useValue: ordersSource },
        { provide: APP_GUARD, useClass: SessionGuard },
        {
          provide: AuthConfig,
          useValue: { allowedOrigins: ['http://localhost:4200'] },
        },
        {
          provide: SessionsService,
          useValue: {
            authenticate: (token?: string) => {
              if (token === ADMIN_TOKEN) {
                return Promise.resolve({
                  id: 'sess-admin',
                  user: {
                    id: 'u-admin',
                    role: Role.ADMIN,
                    status: AccountStatus.ACTIVE,
                  } as User,
                });
              }
              if (token === CUSTOMER_TOKEN) {
                return Promise.resolve({
                  id: 'sess-cust',
                  user: {
                    id: 'u-cust',
                    role: Role.CUSTOMER,
                    status: AccountStatus.ACTIVE,
                  } as User,
                });
              }
              throw new UnauthorizedException({
                code: 'UNAUTHENTICATED',
                message: 'Authentification impossible.',
              });
            },
          },
        },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new ApiExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    return {
      app,
      server: app.getHttpServer() as Parameters<typeof request>[0],
    };
  }

  it('refuse un visiteur en 401, un client CUSTOMER en 403 et un days invalide en 400', async () => {
    const stockSource: StockMetricsSource = {
      loadPublishedProductsStock: jest.fn<
        StockMetricsSource['loadPublishedProductsStock']
      >(() =>
        Promise.resolve({
          status: 'OK',
          measuredAt: new Date().toISOString(),
          data: [],
        }),
      ),
    };
    const ordersSource: OrdersMetricsSource = {
      loadOrdersForWindow: jest.fn<OrdersMetricsSource['loadOrdersForWindow']>(
        () =>
          Promise.resolve({
            status: 'OK',
            measuredAt: new Date().toISOString(),
            data: [],
          }),
      ),
    };

    const { app, server } = await createTestApp(stockSource, ordersSource);
    try {
      await request(server).get('/api/admin/dashboard').expect(401);

      const denied = await request(server)
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${CUSTOMER_TOKEN}`)
        .expect(403);
      expect(denied.body).toMatchObject({ code: 'FORBIDDEN' });

      await request(server)
        .get('/api/admin/dashboard?days=99')
        .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
        .expect(400);
    } finally {
      await app.close();
    }
  });

  it('retourne 200 pour un ADMIN avec periode, actualisation et etats AVAILABLE / EMPTY / UNAVAILABLE distincts', async () => {
    const measuredAt = '2026-12-10T11:00:00.000Z';
    const stockSource: StockMetricsSource = {
      loadPublishedProductsStock: jest.fn<
        StockMetricsSource['loadPublishedProductsStock']
      >(() =>
        Promise.resolve({
          status: 'OK',
          measuredAt,
          data: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              name: 'Kukicha',
              origin: 'Japon',
              image: null,
              totalStock: 2,
            },
          ],
        }),
      ),
    };
    const ordersSource: OrdersMetricsSource = {
      loadOrdersForWindow: jest.fn<OrdersMetricsSource['loadOrdersForWindow']>(
        () =>
          Promise.resolve({
            status: 'OK',
            measuredAt,
            data: [],
          }),
      ),
    };

    const { app, server } = await createTestApp(stockSource, ordersSource);
    try {
      const res = await request(server)
        .get('/api/admin/dashboard?days=30')
        .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
        .expect(200);

      const body = res.body as Record<string, unknown>;
      expect(body.period).toMatchObject({
        days: 30,
        timezone: 'Europe/Paris',
      });
      expect(typeof body.refreshedAt).toBe('string');
      expect(body.stockBas).toMatchObject({
        state: IndicatorState.AVAILABLE,
        value: [{ name: 'Kukicha', stock: 2 }],
      });
      expect(body.ventes).toMatchObject({
        state: IndicatorState.EMPTY,
        value: null,
      });
      expect(body.abonnes).toMatchObject({
        state: IndicatorState.UNAVAILABLE,
        value: null,
      });
    } finally {
      await app.close();
    }
  });
});
