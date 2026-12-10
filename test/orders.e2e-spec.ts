import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import type { OpenAPIObject, SchemaObject } from '@nestjs/swagger';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { configureApp } from '../src/app.setup';
import { AuthModule } from '../src/modules/auth/auth.module';
import { SessionsService } from '../src/modules/auth/sessions.service';
import { User } from '../src/modules/users/entities/user.entity';
import { OrdersModule } from '../src/modules/orders/orders.module';
import { ProductsModule } from '../src/modules/products/products.module';
import { Order } from '../src/modules/orders/entities/order.entity';
import { OrderItem } from '../src/modules/orders/entities/order-item.entity';
import {
  OrderProductType,
  OrderStatus,
} from '../src/modules/orders/enums/order.enums';
import type { OrderDto } from '../src/modules/orders/dto/order.dto';
import type {
  OrderSummaryDto,
  OrderSummaryPageDto,
} from '../src/modules/orders/dto/order-summary.dto';
import { CreateGoogleAccountsAndSessions1793109589589 } from '../src/database/migrations/1793109589589-CreateGoogleAccountsAndSessions';
import { CreateAddresses1793261709905 } from '../src/database/migrations/1793261709905-CreateAddresses';
import { CreateCatalogue1793272229451 } from '../src/database/migrations/1793272229451-CreateCatalogue';
import { ReplaceAddressesWithProfiles1793280000000 } from '../src/database/migrations/1793280000000-ReplaceAddressesWithProfiles';
import { CreateProfileProducts1794926453490 } from '../src/database/migrations/1794926453490-CreateProfileProducts';
import { CreateEmailNotificationsAndPasswordAccounts1795100000000 } from '../src/database/migrations/1795100000000-CreateEmailNotificationsAndPasswordAccounts';
import { AddGenericEmailKind1795120000000 } from '../src/database/migrations/1795120000000-AddGenericEmailKind';
import { AddProductSearch1795564800000 } from '../src/database/migrations/1795564800000-AddProductSearch';
import { AddIngredientAliases1795651200000 } from '../src/database/migrations/1795651200000-AddIngredientAliases';
import { AddProductCreation1795737600000 } from '../src/database/migrations/1795737600000-AddProductCreation';
import { AddProductUpdate1795824000000 } from '../src/database/migrations/1795824000000-AddProductUpdate';
import { CreateCheckoutShippingAddresses1796860800000 } from '../src/database/migrations/1796860800000-CreateCheckoutShippingAddresses';
import { IndexCheckoutExpiration1796860900000 } from '../src/database/migrations/1796860900000-IndexCheckoutExpiration';
import { CreateOrders1797465600000 } from '../src/database/migrations/1797465600000-CreateOrders';

// Real PostgreSQL, real SessionGuard/ValidationPipe/exception filter and HTTP.
describe('US-050 order history (PostgreSQL + HTTP)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let alice: User;
  let bob: User;
  let aliceToken: string;
  let bobToken: string;
  let sequence = 0;
  const origin = 'http://localhost:5173';

  const list = (token: string, query = '') =>
    request(app.getHttpServer())
      .get(`/api/orders${query}`)
      .set('Authorization', `Bearer ${token}`);
  const detail = (token: string, id: string) =>
    request(app.getHttpServer())
      .get(`/api/orders/${id}`)
      .set('Authorization', `Bearer ${token}`);
  const pageOf = (response: { body: unknown }) =>
    response.body as OrderSummaryPageDto;

  /** Commande gelée telle que la créera US-029 ; `quantities` = une ligne par entrée. */
  async function seedOrder(
    owner: User,
    createdAt: string,
    quantities: number[],
    status = OrderStatus.DELIVERED,
  ): Promise<Order> {
    sequence += 1;
    const unit = 1290;
    const itemsTotal = quantities.reduce((sum, q) => sum + q * unit, 0);
    const orders = db.getRepository(Order);
    const order = await orders.save(
      orders.create({
        number: `BR-2026-${String(sequence).padStart(6, '0')}`,
        userId: owner.id,
        status,
        itemsTotalCents: itemsTotal,
        shippingCents: 590,
        totalCents: itemsTotal + 590,
        vatBreakdown: [],
        shippingAddress: {
          firstName: 'Camille',
          lastName: 'Martin',
          line1: '12 rue des Lilas',
          line2: null,
          postalCode: '69003',
          city: 'Lyon',
          country: 'FR',
          phone: '0612345678',
        },
        shippingMethodCode: 'HOME',
        shippingMethodName: 'Livraison à domicile',
        reservationExpiresAt: new Date(Date.parse(createdAt) + 1_800_000),
        paidAt:
          status === OrderStatus.PENDING_PAYMENT ? null : new Date(createdAt),
      }),
    );
    // created_at est géré par TypeORM : on antidate explicitement pour simuler l'historique.
    await db.query('UPDATE orders SET created_at = $1 WHERE id = $2', [
      createdAt,
      order.id,
    ]);
    await db.getRepository(OrderItem).save(
      quantities.map((quantity, index) => ({
        orderId: order.id,
        lineNumber: index + 1,
        productName: `Thé n°${index + 1}`,
        variantLabel: '100 g',
        sku: `EG-${index + 1}`,
        productType: OrderProductType.TEA,
        unitPriceCents: unit,
        vatRateBps: 550,
        quantity,
        lineTotalCents: unit * quantity,
      })),
    );
    return order;
  }

  beforeAll(async () => {
    const database = process.env.TEST_DB_NAME;
    if (!database?.endsWith('_test'))
      throw new Error('TEST_DB_NAME doit finir par _test (base jetable).');
    const fixture = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          skipProcessEnv: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              CORS_ORIGIN: origin,
              AUTH_SUCCESS_URL: `${origin}/compte`,
              AUTH_COOKIE_SECURE: 'false',
              EMAIL_ENABLED: 'false',
            }),
          ],
        }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: process.env.TEST_DB_HOST ?? '127.0.0.1',
          port: Number(process.env.TEST_DB_PORT ?? 5432),
          username: process.env.TEST_DB_USER ?? 'brume',
          password: process.env.TEST_DB_PASSWORD ?? 'change-me',
          database,
          autoLoadEntities: true,
          migrations: [
            CreateGoogleAccountsAndSessions1793109589589,
            CreateAddresses1793261709905,
            CreateCatalogue1793272229451,
            ReplaceAddressesWithProfiles1793280000000,
            CreateProfileProducts1794926453490,
            CreateEmailNotificationsAndPasswordAccounts1795100000000,
            AddGenericEmailKind1795120000000,
            AddProductSearch1795564800000,
            AddIngredientAliases1795651200000,
            AddProductCreation1795737600000,
            AddProductUpdate1795824000000,
            CreateCheckoutShippingAddresses1796860800000,
            IndexCheckoutExpiration1796860900000,
            CreateOrders1797465600000,
          ],
          migrationsRun: true,
          synchronize: false,
          retryAttempts: 0,
        }),
        AuthModule,
        ProductsModule, // métadonnées de product_formats (FK de traçabilité)
        OrdersModule,
      ],
    }).compile();
    app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DataSource);
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE orders, utilisateurs CASCADE');
    const users = db.getRepository(User);
    alice = await users.save(
      users.create({ email: 'orders-alice@example.test' }),
    );
    bob = await users.save(users.create({ email: 'orders-bob@example.test' }));
    aliceToken = await app.get(SessionsService).create(alice);
    bobToken = await app.get(SessionsService).create(bob);
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (app) await app.close();
  });

  it('finds every order, including old ones, across pages, newest first, each linked to its own detail', async () => {
    // 23 commandes sur trois ans, dont deux créées au même instant (départage par id).
    const seeded: Order[] = [];
    for (let i = 0; i < 21; i++) {
      const createdAt = new Date(Date.UTC(2023, 0, 15) + i * 50 * 86_400_000);
      seeded.push(
        await seedOrder(alice, createdAt.toISOString(), [1, (i % 3) + 1]),
      );
    }
    seeded.push(await seedOrder(alice, '2026-12-01T09:00:00.000Z', [2]));
    seeded.push(await seedOrder(alice, '2026-12-01T09:00:00.000Z', [1, 1, 1]));
    await seedOrder(bob, '2026-12-05T09:00:00.000Z', [4]);

    const collected: OrderSummaryDto[] = [];
    for (let page = 1; page <= 3; page++) {
      const response = await list(aliceToken, `?page=${page}&limit=10`).expect(
        200,
      );
      expect(pageOf(response).meta).toEqual({
        page,
        limit: 10,
        total: 23,
        totalPages: 3,
      });
      collected.push(...pageOf(response).data);
    }
    // Retrouvables : toutes, une seule fois, et aucune autre.
    expect(collected).toHaveLength(23);
    expect(new Set(collected.map((o) => o.id))).toEqual(
      new Set(seeded.map((o) => o.id)),
    );
    // Les plus récentes d'abord ; à date égale, ordre stable par id décroissant.
    const keys = collected.map((o) => [o.createdAt, o.id].join('|'));
    expect(keys).toEqual([...keys].sort().reverse());
    expect(collected.at(-1)!.createdAt).toBe('2023-01-15T00:00:00.000Z');
    // Au-delà de la dernière page : page vide mais total conservé.
    const beyond = await list(aliceToken, '?page=4&limit=10').expect(200);
    expect(pageOf(beyond)).toEqual({
      data: [],
      meta: { page: 4, limit: 10, total: 23, totalPages: 3 },
    });

    // Chaque résumé mène au bon détail, avec des informations cohérentes.
    for (const summary of collected) {
      const response = await detail(aliceToken, summary.id).expect(200);
      const order = response.body as OrderDto;
      expect(order).toMatchObject({
        id: summary.id,
        number: summary.number,
        status: summary.status,
        totalCents: summary.totalCents,
        createdAt: summary.createdAt,
      });
      expect(order.items.reduce((sum, item) => sum + item.quantity, 0)).toBe(
        summary.itemsCount,
      );
      expect(order.items.map((item) => item.sku)).toEqual(
        order.items.map((_, index) => `EG-${index + 1}`),
      );
    }
  });

  it('uses the contract default page size and exposes only summary fields', async () => {
    const order = await seedOrder(
      alice,
      '2026-11-02T10:00:00.000Z',
      [2, 1],
      OrderStatus.SHIPPED,
    );
    const response = await list(aliceToken).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(pageOf(response).meta).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
    expect(pageOf(response).data[0]).toEqual({
      id: order.id,
      number: order.number,
      status: 'SHIPPED',
      totalCents: 3 * 1290 + 590,
      itemsCount: 3,
      createdAt: '2026-11-02T10:00:00.000Z',
    });
  });

  it('distinguishes an empty history (200, total 0) from an error', async () => {
    await seedOrder(alice, '2026-11-02T10:00:00.000Z', [1]);
    const response = await list(bobToken).expect(200);
    expect(pageOf(response)).toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('reports a database outage as 503 SERVICE_UNAVAILABLE, never as an empty history', async () => {
    await seedOrder(alice, '2026-11-02T10:00:00.000Z', [1]);
    const repository = app.get<Repository<Order>>(getRepositoryToken(Order));
    jest.spyOn(repository, 'createQueryBuilder').mockImplementation(() => {
      throw new QueryFailedError(
        'SELECT …',
        [],
        new Error('connection terminated'),
      );
    });
    const response = await list(aliceToken).expect(503);
    expect(response.body).toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      path: '/api/orders',
    });
    expect(response.body).not.toHaveProperty('data');
    expect(JSON.stringify(response.body)).not.toContain(
      'connection terminated',
    );

    jest
      .spyOn(repository, 'findOne')
      .mockRejectedValue(
        new QueryFailedError(
          'SELECT …',
          [],
          new Error('connection terminated'),
        ),
      );
    await detail(aliceToken, randomUUID()).expect(503);
  });

  it('never lists nor reveals another customer orders', async () => {
    const aliceOrder = await seedOrder(alice, '2026-11-02T10:00:00.000Z', [1]);
    const bobOrder = await seedOrder(bob, '2026-11-03T10:00:00.000Z', [2]);

    const bobList = pageOf(await list(bobToken).expect(200));
    expect(bobList.data.map((o) => o.id)).toEqual([bobOrder.id]);

    // Le propriétaire ne peut pas être imposé par la requête.
    await list(bobToken, `?userId=${alice.id}`).expect(400);

    // Accès refusé au détail d'autrui : même réponse qu'une commande inexistante.
    const foreign = await detail(bobToken, aliceOrder.id).expect(404);
    const unknown = await detail(bobToken, randomUUID()).expect(404);
    expect(foreign.body).toMatchObject({ code: 'NOT_FOUND' });
    const { code, message, statusCode } = unknown.body as Record<
      string,
      unknown
    >;
    expect(foreign.body).toMatchObject({ code, message, statusCode });
    expect(JSON.stringify(foreign.body)).not.toContain(aliceOrder.number);
    await detail(aliceToken, aliceOrder.id).expect(200);
  });

  it('requires authentication', async () => {
    const order = await seedOrder(alice, '2026-11-02T10:00:00.000Z', [1]);
    await request(app.getHttpServer()).get('/api/orders').expect(401);
    await request(app.getHttpServer())
      .get(`/api/orders/${order.id}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/orders')
      .set('Authorization', 'Bearer not-a-session')
      .expect(401);
  });

  it('rejects invalid pagination and malformed ids', async () => {
    for (const query of [
      '?page=0',
      '?limit=0',
      '?limit=101',
      '?page=abc',
      '?page=1.5',
    ])
      await list(aliceToken, query)
        .expect(400)
        .expect((response) =>
          expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' }),
        );
    await detail(aliceToken, 'not-a-uuid').expect(400);
  });

  it('documents the routes consistently with the shared contract', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .addCookieAuth(
          'brume_session',
          { type: 'apiKey', in: 'cookie' },
          'sessionCookie',
        )
        .addBearerAuth({ type: 'http', scheme: 'bearer' }, 'accessToken')
        .build(),
    );
    const contract = parse(
      readFileSync('docs/contract/openapi.yaml', 'utf8'),
    ) as OpenAPIObject;
    for (const [path, method] of [
      ['/orders', 'get'],
      ['/orders/{id}', 'get'],
    ] as const) {
      const expected = contract.paths[path][method]!;
      const actual = document.paths[`/api${path}`][method]!;
      expect(Object.keys(actual.responses).sort()).toEqual(
        Object.keys(expected.responses).sort(),
      );
    }
    const params = document.paths['/api/orders'].get!.parameters!.map((p) =>
      'name' in p ? p.name : '',
    );
    expect(params.sort()).toEqual(['limit', 'page']);
    const schemas = document.components!.schemas!;
    const contractSchemas = contract.components!.schemas!;
    for (const [mine, theirs] of [
      ['OrderSummaryDto', 'OrderSummary'],
      ['OrderSummaryPageDto', 'OrderSummaryPage'],
      ['OrderDto', 'Order'],
      ['OrderItemDto', 'OrderItem'],
    ])
      expect(
        Object.keys((schemas[mine] as SchemaObject).properties!).sort(),
      ).toEqual(
        Object.keys(
          (contractSchemas[theirs] as SchemaObject).properties!,
        ).sort(),
      );
  });
});
