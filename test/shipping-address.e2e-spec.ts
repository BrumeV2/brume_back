import { IndexCheckoutExpiration1796860900000 } from '../src/database/migrations/1796860900000-IndexCheckoutExpiration';
import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { CheckoutContext } from '../src/modules/cart/interfaces/checkout-context.interface';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import type { OpenAPIObject } from '@nestjs/swagger';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { configureApp } from '../src/app.setup';
import { AuthModule } from '../src/modules/auth/auth.module';
import { SessionsService } from '../src/modules/auth/sessions.service';
import { User } from '../src/modules/users/entities/user.entity';
import { CartModule } from '../src/modules/cart/cart.module';
import { CartCacheService } from '../src/modules/cart/cart-cache.service';
import { CheckoutContextService } from '../src/modules/cart/checkout-context.service';
import { Checkout } from '../src/modules/cart/entities/checkout.entity';
import { ProductsModule } from '../src/modules/products/products.module';
import { ShippingModule } from '../src/modules/shipping/shipping.module';
import { ShippingConfig } from '../src/config/shipping.config';
import type { ShippingAddressResponseDto } from '../src/modules/shipping/dto/shipping-address.dto';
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
import { AddCheckoutShippingOffers1796947200000 } from '../src/database/migrations/1796947200000-AddCheckoutShippingOffers';
import { Product } from '../src/modules/products/entities/product.entity';
import { ProductFormat } from '../src/modules/products/entities/product-format.entity';
import { Packaging } from '../src/modules/products/enums/packaging.enum';
import { CaffeineLevel } from '../src/modules/products/enums/caffeine-level.enum';
import { ConsumptionMoment } from '../src/modules/products/enums/consumption-moment.enum';
import type { ShippingOffersResponseDto } from '../src/modules/shipping/dto/shipping-offers.dto';

// Real PostgreSQL, real SessionGuard/ValidationPipe/HTTP, only Shippo HTTP is mocked.
describe('US-026 shipping addresses (PostgreSQL + HTTP)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let alice: User;
  let bob: User;
  let aliceToken: string;
  let bobToken: string;
  let contextId: string;
  let fetchMock: jest.SpiedFunction<typeof fetch>;
  const origin = 'http://localhost:5173';
  const address = {
    firstName: 'Élodie',
    lastName: "D'Angelo",
    line1: '10 rue de la Paix',
    line2: 'Appartement 2',
    postalCode: '75002',
    city: 'Paris',
    country: 'FR',
  };
  const path = () => `/api/checkout/${contextId}/shipping-address`;
  const auth = () => `Bearer ${aliceToken}`;
  const put = (body: object = address) =>
    request(app.getHttpServer())
      .put(path())
      .set('Authorization', auth())
      .send(body);
  const get = () =>
    request(app.getHttpServer()).get(path()).set('Authorization', auth());
  const bodyOf = (response: { body: unknown }) =>
    response.body as ShippingAddressResponseDto;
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
              SHIPPO_API_KEY: 'shippo_test_fake',
              SHIPPO_TIMEOUT_MS: '20',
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
            AddCheckoutShippingOffers1796947200000,
          ],
          migrationsRun: true,
          synchronize: false,
          retryAttempts: 0,
        }),
        AuthModule,
        CartModule,
        ProductsModule,
        ShippingModule,
      ],
    }).compile();
    app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DataSource);
  });
  beforeEach(async () => {
    if (!db) return;
    await db.query('TRUNCATE TABLE utilisateurs CASCADE');
    app.get(CartCacheService).clear();
    const users = db.getRepository(User);
    alice = await users.save(
      users.create({ email: 'shipping-alice@example.test' }),
    );
    bob = await users.save(
      users.create({ email: 'shipping-bob@example.test' }),
    );
    aliceToken = await app.get(SessionsService).create(alice);
    bobToken = await app.get(SessionsService).create(bob);
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected unmocked Shippo call'));
    await request(app.getHttpServer())
      .post('/api/cart/items')
      .set('Authorization', auth())
      .send({ giftCard: { amount: 5000 }, quantity: 1 })
      .expect(201);
    const validation = await request(app.getHttpServer())
      .post('/api/cart/validate')
      .set('Authorization', auth())
      .expect(200);
    contextId = (validation.body as { checkoutContextId: string })
      .checkoutContextId;
    const config = app.get(ShippingConfig);
    Object.assign(config, {
      allowedCountries: ['FR'],
      requireProviderValidation: false,
      apiKey: 'shippo_test_fake',
    });
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
  });

  it('creates a durable context using the real authenticated cart, stores, reads and modifies the address', async () => {
    expect(
      await db.getRepository(Checkout).findOneByOrFail({ id: contextId }),
    ).toMatchObject({ userId: alice.id, address: null });
    expect(bodyOf(await get().expect(200))).toMatchObject({
      address: null,
      validationStatus: null,
      warnings: [],
    });
    const saved = bodyOf(
      await put({
        ...address,
        firstName: '  Élodie  ',
        line1: ' 10   rue de la Paix ',
        country: ' fr ',
      }).expect(200),
    );
    expect(saved).toMatchObject({
      address,
      validationStatus: 'local_only',
      warnings: ['ADDRESS_VALIDATION_UNAVAILABLE'],
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(bodyOf(await get().expect(200))).toEqual(saved);
    await put({
      ...address,
      line2: undefined,
      line1: '12 rue de la Paix',
    }).expect(200);
    expect(bodyOf(await get().expect(200)).address).toEqual({
      ...address,
      line2: undefined,
      line1: '12 rue de la Paix',
    });
    expect(
      (await db.getRepository(Checkout).findOneByOrFail({ id: contextId }))
        .address?.line1,
    ).toBe('12 rue de la Paix');
    // Destroy the volatile context; the address and editable durable snapshot survive.
    app.get(CheckoutContextService).remove(`user:${alice.id}`);
    await put(address).expect(200);
    expect(bodyOf(await get().expect(200)).address).toEqual(address);
  });

  it.each([
    {},
    { ...address, firstName: '' },
    { ...address, lastName: '   ' },
    { ...address, line1: 42 },
    { ...address, line1: 'a'.repeat(201) },
    { ...address, city: 'Paris\nsecret' },
    { ...address, country: 'ZZ' },
    { ...address, country: 'FRA' },
    { ...address, postalCode: 'wrong' },
    { ...address, line2: null },
    { ...address, region: '' },
    { ...address, userId: 'spoofed' },
    { ...address, phone: 'unexpected' },
  ])(
    'rejects invalid/unexpected fields and preserves the previous address (%j)',
    async (candidate) => {
      const old = bodyOf(await put().expect(200));
      await put(candidate).expect(400);
      expect(bodyOf(await get().expect(200))).toEqual(old);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it.each(['20000', '97100', '98700'])(
    'rejects unserved FR postal zone %s with 422',
    async (postalCode) => {
      const old = bodyOf(await put().expect(200));
      expect(
        (await put({ ...address, postalCode }).expect(422)).body,
      ).toMatchObject({ code: 'SHIPPING_ZONE_NOT_SERVED' });
      expect(bodyOf(await get().expect(200))).toEqual(old);
    },
  );
  it('rejects an unserved country', async () => {
    expect(
      (
        await put({ ...address, country: 'DE', postalCode: '10117' }).expect(
          422,
        )
      ).body,
    ).toMatchObject({ code: 'SHIPPING_ZONE_NOT_SERVED' });
  });
  it('requires authentication and protects cookie mutations against CSRF', async () => {
    await request(app.getHttpServer()).get(path()).expect(401);
    await request(app.getHttpServer())
      .put(path())
      .set('Origin', origin)
      .set('X-CSRF-Protection', '1')
      .send(address)
      .expect(401);
    await request(app.getHttpServer())
      .put(path())
      .set('Cookie', `brume_session=${aliceToken}`)
      .send(address)
      .expect(403);
    await request(app.getHttpServer())
      .put(path())
      .set('Cookie', `brume_session=${aliceToken}`)
      .set('Origin', origin)
      .set('X-CSRF-Protection', '1')
      .send(address)
      .expect(200);
  });
  it('hides another user checkout for GET and PUT before any provider call', async () => {
    await put().expect(200);
    await request(app.getHttpServer())
      .get(path())
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .put(path())
      .set('Authorization', `Bearer ${bobToken}`)
      .send(address)
      .expect(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('hides nonexistent checkout and rejects malformed IDs', async () => {
    contextId = randomUUID();
    await get().expect(404);
    await put().expect(404);
    contextId = 'invalid';
    await get().expect(400);
    await put().expect(400);
  });
  it('prevents anonymous cart headers/cookies from impersonating a user checkout', async () => {
    for (const spoof of [
      { 'X-Cart-Id': `user:${alice.id}` },
      { Cookie: `brume_cart=user:${alice.id}` },
    ]) {
      const response = await request(app.getHttpServer())
        .post('/api/cart/validate')
        .set('Origin', origin)
        .set('X-CSRF-Protection', '1')
        .set(spoof)
        .expect(200);
      expect((response.body as { status: string }).status).toBe('empty');
      expect(response.headers['x-cart-id']).not.toBe(`user:${alice.id}`);
    }
  });
  it.each(['blocked', 'empty', 'changed', 'expired', 'finalized'])(
    'rejects a %s checkout and preserves its address',
    async (state) => {
      const old = bodyOf(await put().expect(200));
      const repo = db.getRepository(Checkout);
      const row = await repo.findOneByOrFail({ id: contextId });
      if (state === 'expired') row.snapshot.expiresAt = Date.now() - 1;
      else if (state === 'finalized') row.finalizedAt = new Date();
      else row.snapshot.status = state as 'blocked' | 'empty' | 'changed';
      await repo.save(row);
      expect(
        (await put({ ...address, line1: '12 rue de la Paix' }).expect(409))
          .body,
      ).toMatchObject({ code: 'CHECKOUT_NOT_EDITABLE' });
      expect(bodyOf(await get().expect(200))).toEqual(old);
    },
  );
  it('cannot reopen a finalized checkout by revalidating its cart', async () => {
    await put().expect(200);
    await db
      .getRepository(Checkout)
      .update(contextId, { finalizedAt: new Date() });
    await request(app.getHttpServer())
      .post('/api/cart/validate')
      .set('Authorization', auth())
      .expect(409);
    await put().expect(409);
  });
  it('returns an explicit failure if postal validation is required for FR test mode', async () => {
    Object.assign(app.get(ShippingConfig), { requireProviderValidation: true });
    expect((await put().expect(503)).body).toMatchObject({
      code: 'ADDRESS_VALIDATION_UNAVAILABLE',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('fails safely for missing required configuration', async () => {
    Object.assign(app.get(ShippingConfig), {
      requireProviderValidation: true,
      apiKey: '',
    });
    expect((await put().expect(503)).body).toMatchObject({
      code: 'SHIPPING_PROVIDER_UNAVAILABLE',
    });
  });

  const us = {
    ...address,
    country: 'US',
    line1: '215 Clayton St.',
    line2: '',
    city: 'San Francisco',
    postalCode: '94117',
    region: 'CA',
  };
  const shippoBody = {
    test: true,
    is_complete: true,
    street1: us.line1,
    street2: '',
    city: us.city,
    zip: us.postalCode,
    state: us.region,
    country: us.country,
    validation_results: { is_valid: true, messages: [] },
  };
  const usAddress = () => ({ ...us, line2: undefined });
  it('persists a genuinely checked test-US address with the verified status', async () => {
    Object.assign(app.get(ShippingConfig), { allowedCountries: ['US'] });
    fetchMock.mockResolvedValue(new Response(JSON.stringify(shippoBody)));
    const response = bodyOf(await put(usAddress()).expect(200));
    expect(response).toMatchObject({
      validationStatus: 'shippo_verified',
      warnings: [],
    });
    expect(bodyOf(await get().expect(200))).toEqual(response);
  });
  it.each(['invalid', 'correction', 'outage', 'timeout', 'auth', 'malformed'])(
    'preserves old address on provider %s',
    async (mode) => {
      const old = bodyOf(await put().expect(200));
      Object.assign(app.get(ShippingConfig), {
        allowedCountries: ['FR', 'US'],
      });
      if (mode === 'timeout')
        fetchMock.mockRejectedValue(
          new DOMException('timeout', 'TimeoutError'),
        );
      else if (mode === 'outage' || mode === 'auth')
        fetchMock.mockResolvedValue(
          new Response('secret', { status: mode === 'auth' ? 401 : 503 }),
        );
      else if (mode === 'malformed')
        fetchMock.mockResolvedValue(new Response('{}'));
      else
        fetchMock.mockResolvedValue(
          new Response(
            JSON.stringify({
              ...shippoBody,
              validation_results: {
                is_valid: mode !== 'invalid',
                messages:
                  mode === 'correction' ? [{ type: 'address_correction' }] : [],
              },
            }),
          ),
        );
      expect(
        (
          await put(usAddress()).expect(
            ['invalid', 'correction'].includes(mode) ? 422 : 503,
          )
        ).body,
      ).toMatchObject({
        code: ['invalid', 'correction'].includes(mode)
          ? 'INVALID_ADDRESS'
          : 'SHIPPING_PROVIDER_UNAVAILABLE',
      });
      expect(bodyOf(await get().expect(200))).toEqual(old);
    },
  );
  it('rechecks finalization under lock after Shippo returns', async () => {
    Object.assign(app.get(ShippingConfig), { allowedCountries: ['US'] });
    fetchMock.mockImplementation(async () => {
      await db
        .getRepository(Checkout)
        .update(contextId, { finalizedAt: new Date() });
      return new Response(JSON.stringify(shippoBody));
    });
    await put(usAddress()).expect(409);
    expect(bodyOf(await get().expect(200)).address).toBeNull();
  });
  it('rejects a checkout version changed while the provider request was running', async () => {
    Object.assign(app.get(ShippingConfig), { allowedCountries: ['US'] });
    fetchMock.mockImplementation(async () => {
      const repo = db.getRepository(Checkout);
      const row = await repo.findOneByOrFail({ id: contextId });
      row.snapshot.version += 1;
      await repo.save(row);
      return new Response(JSON.stringify(shippoBody));
    });
    await put(usAddress()).expect(409);
    expect(bodyOf(await get().expect(200)).address).toBeNull();
  });
  it('keeps the saved shipping snapshot when the user profile is edited or the cart revalidated', async () => {
    const old = bodyOf(await put().expect(200));
    await request(app.getHttpServer())
      .patch('/api/users/me')
      .set('Authorization', auth())
      .send({
        address: 'Autre adresse de profil',
        postalCode: '69001',
        city: 'Lyon',
      })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/cart/validate')
      .set('Authorization', auth())
      .expect(200);
    expect(bodyOf(await get().expect(200))).toEqual(old);
  });
  it('rechecks expiry after the external request', async () => {
    Object.assign(app.get(ShippingConfig), { allowedCountries: ['US'] });
    fetchMock.mockImplementation(async () => {
      const repo = db.getRepository(Checkout);
      const row = await repo.findOneByOrFail({ id: contextId });
      row.snapshot.expiresAt = Date.now() - 1;
      await repo.save(row);
      return new Response(JSON.stringify(shippoBody));
    });
    await put(usAddress()).expect(409);
    expect(bodyOf(await get().expect(200)).address).toBeNull();
  });
  it('round-trips the migration without altering historical tables (transaction rolled back)', async () => {
    const runner = db.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const indexMigration = new IndexCheckoutExpiration1796860900000();
      await indexMigration.down(runner);
      await indexMigration.up(runner);
      const indices = (await runner.query(
        "SELECT indexdef FROM pg_indexes WHERE indexname = 'IDX_checkout_expiration'",
      )) as { indexdef: string }[];
      expect(indices[0].indexdef).toContain('finalized_at IS NULL');
      const migration = new CreateCheckoutShippingAddresses1796860800000();
      await migration.down(runner);
      const absent = (await runner.query(
        "SELECT to_regclass('contextes_checkout') AS name",
      )) as { name: string | null }[];
      expect(absent[0].name).toBeNull();
      await migration.up(runner);
      const present = (await runner.query(
        "SELECT to_regclass('contextes_checkout') AS name",
      )) as { name: string | null }[];
      expect(present[0].name).toBe('contextes_checkout');
      expect(
        await runner.manager
          .getRepository(User)
          .findOneByOrFail({ id: alice.id }),
      ).toMatchObject({ email: alice.email });
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
    expect(
      await db.getRepository(Checkout).findOneByOrFail({ id: contextId }),
    ).toBeDefined();
  });
  describe('checkout UPSERT, retention and independent processes', () => {
    const repo = () => db.getRepository(Checkout);
    const service = (env = {}) =>
      new CheckoutContextService(repo(), new ConfigService(env));
    const current = async (): Promise<CheckoutContext> =>
      structuredClone(
        (await repo().findOneByOrFail({ id: contextId })).snapshot,
      );
    const expired = async (
      userId = alice.id,
      finalized = false,
      ageSeconds = 90000,
    ) => {
      const snapshot = await current();
      snapshot.id = randomUUID();
      snapshot.cartId = `user:${userId}`;
      snapshot.createdAt = new Date(
        Date.now() - (ageSeconds + 7200) * 1000,
      ).toISOString();
      snapshot.updatedAt = snapshot.createdAt;
      snapshot.expiresAt = Date.now() - ageSeconds * 1000;
      return repo().save(
        repo().create({
          id: snapshot.id,
          userId,
          snapshot,
          address,
          validationStatus: 'local_only',
          addressUpdatedAt: new Date(),
          finalizedAt: finalized ? new Date() : null,
        }),
      );
    };
    const proposal = async (offset = 1000) => ({
      ...(await current()),
      updatedAt: new Date(Date.now() + offset).toISOString(),
    });

    it('inserts and updates in one SQL call without changing an existing address', async () => {
      await put().expect(200);
      const query = jest.spyOn(repo(), 'query');
      const snapshot = await proposal();
      query.mockClear();
      await app.get(CheckoutContextService).persist(snapshot);
      expect(query).toHaveBeenCalledTimes(1);
      expect((await repo().findOneByOrFail({ id: contextId })).address).toEqual(
        address,
      );
      const next = { ...snapshot, id: randomUUID() };
      await service().persist(next);
      expect((await repo().findOneByOrFail({ id: next.id })).snapshot).toEqual(
        next,
      );
    });
    it('keeps active IDs from other instances, finalized contexts and other users', async () => {
      const abandoned = await expired();
      const finalized = await expired(alice.id, true);
      const other = {
        ...(await current()),
        id: randomUUID(),
        cartId: `user:${bob.id}`,
      };
      const independent = { ...(await current()), id: randomUUID() };
      await Promise.all([
        service().persist(independent),
        service().persist(other),
      ]);
      expect(await repo().count()).toBe(5);
      await service().purgeExpired();
      expect(await repo().findOneBy({ id: abandoned.id })).toBeNull();
      for (const id of [contextId, independent.id, other.id, finalized.id])
        expect(await repo().findOneBy({ id })).not.toBeNull();
    });
    it('keeps recently expired addresses only for the configured retention window', async () => {
      const recent = await expired(alice.id, false, 60);
      await service().purgeExpired();
      expect(await repo().findOneBy({ id: recent.id })).not.toBeNull();
      await service({ CHECKOUT_RETENTION_SECONDS: '0' }).purgeExpired();
      expect(await repo().findOneBy({ id: recent.id })).toBeNull();
      expect(await repo().findOneBy({ id: contextId })).not.toBeNull();
    });
    it('creates a new checkout after expiry and purges the abandoned one', async () => {
      const old = await current();
      old.expiresAt = Date.now() - 90000000;
      await repo().update(contextId, { snapshot: old, address });
      const contexts = app.get(CheckoutContextService);
      contexts.save(old);
      const validation = await request(app.getHttpServer())
        .post('/api/cart/validate')
        .set('Authorization', auth())
        .expect(200);
      const nextId = (validation.body as { checkoutContextId: string })
        .checkoutContextId;
      expect(nextId).not.toBe(contextId);
      await contexts.purgeExpired();
      expect(await repo().findOneBy({ id: contextId })).toBeNull();
      expect(await repo().findOneBy({ id: nextId })).not.toBeNull();
      expect(contexts.get(contextId)).toBeNull();
      expect(contexts.get(nextId)).not.toBeNull();
    });
    it('survives a restart without deleting another process active context', async () => {
      await put().expect(200);
      const restarted = service();
      const next = restarted.createOrUpdateContext({ ...(await current()) });
      expect(next.id).not.toBe(contextId);
      await restarted.persist(next);
      expect((await repo().findOneByOrFail({ id: contextId })).address).toEqual(
        address,
      );
      await restarted.purgeExpired();
      expect(await repo().count()).toBe(2);
    });
    it('rejects a wrong owner and a finalized context without changing their snapshots', async () => {
      const old = await current();
      await expect(
        service().persist({ ...(await proposal()), cartId: `user:${bob.id}` }),
      ).rejects.toMatchObject({ status: 409 });
      await repo().update(contextId, { finalizedAt: new Date() });
      await expect(service().persist(await proposal())).rejects.toMatchObject({
        status: 409,
      });
      expect(
        (await repo().findOneByOrFail({ id: contextId })).snapshot,
      ).toEqual(old);
    });
    it('compares timestamps by actual instant rather than lexicographic representation', async () => {
      const old = await current();
      const older = new Date(Date.parse(old.updatedAt) - 1000 + 7200000)
        .toISOString()
        .replace('Z', '+02:00');
      await expect(
        service().persist({ ...old, updatedAt: older }),
      ).rejects.toMatchObject({ status: 409 });
      const newer = new Date(Date.parse(old.updatedAt) + 1000 - 18000000)
        .toISOString()
        .replace('Z', '-05:00');
      await service().persist({ ...old, updatedAt: newer });
      expect(
        (await repo().findOneByOrFail({ id: contextId })).snapshot.updatedAt,
      ).toBe(newer);
    });
    it('accepts an identical retry and a higher version, but refuses ambiguous equal-time changes and lower versions', async () => {
      const old = await current();
      await service().persist(old);
      await expect(
        service().persist({ ...old, itemsCount: old.itemsCount + 1 }),
      ).rejects.toMatchObject({ status: 409 });
      const next = { ...old, version: old.version + 1 };
      await service().persist(next);
      await expect(service().persist(old)).rejects.toMatchObject({
        status: 409,
      });
      await expect(
        service().persist({
          ...old,
          updatedAt: new Date(Date.parse(old.updatedAt) + 1000).toISOString(),
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        (await repo().findOneByOrFail({ id: contextId })).snapshot,
      ).toEqual(next);
    });
    it('retains the newest snapshot during simultaneous writes and a late old request', async () => {
      const older = await proposal(1000);
      const newer = {
        ...older,
        updatedAt: new Date(Date.parse(older.updatedAt) + 1000).toISOString(),
        version: older.version + 1,
      };
      const results = await Promise.allSettled([
        service().persist(older),
        service().persist(newer),
      ]);
      expect(results[1].status).toBe('fulfilled');
      await expect(service().persist(older)).rejects.toMatchObject({
        status: 409,
      });
      expect(
        (await repo().findOneByOrFail({ id: contextId })).snapshot,
      ).toEqual(newer);
    });
    it('keeps the newer cache when an obsolete persistence is refused and removes superseded local IDs', async () => {
      const contexts = service();
      const old = await current();
      const next = { ...old, version: old.version + 1 };
      contexts.save(next);
      await contexts.persist(next);
      await expect(contexts.persist(old)).rejects.toMatchObject({
        status: 409,
      });
      expect(contexts.get(contextId)).toEqual(next);
      const other = { ...next, id: randomUUID() };
      contexts.save(other);
      expect(contexts.get(contextId)).toBeNull();
      expect(contexts.get(other.id)).toEqual(other);
    });
    it('never resurrects a purged expired context, even with concurrent persistence', async () => {
      const old = await expired();
      await Promise.allSettled([
        service().purgeExpired(),
        service().persist(old.snapshot),
      ]);
      expect(await repo().findOneBy({ id: old.id })).toBeNull();
      await expect(service().persist(old.snapshot)).rejects.toMatchObject({
        status: 409,
      });
      expect(await repo().findOneBy({ id: old.id })).toBeNull();
      expect(await repo().findOneBy({ id: contextId })).not.toBeNull();
    });
    it('does not delete any context when the new persistence fails, and discards its unpersisted cache proposal', async () => {
      const old = await expired();
      const contexts = service();
      const next = contexts.createOrUpdateContext({
        ...(await current()),
        cartId: `user:${randomUUID()}`,
      });
      await expect(contexts.persist(next)).rejects.toMatchObject({
        driverError: { code: '23503' },
      });
      expect(contexts.get(next.id)).toBeNull();
      expect(await repo().findOneBy({ id: old.id })).not.toBeNull();
      expect(await repo().findOneBy({ id: contextId })).not.toBeNull();
    });
    it('rolls back a failing UPSERT without erasing any previous data', async () => {
      const old = await current();
      await put().expect(200);
      await expect(
        service().persist({ ...old, updatedAt: 'invalid date' }),
      ).rejects.toMatchObject({ driverError: { code: '22007' } });
      expect(await repo().findOneByOrFail({ id: contextId })).toMatchObject({
        snapshot: old,
        address,
      });
    });
    it('purges abandoned data on the periodic timer without a returning user', async () => {
      const contexts = service({
        CHECKOUT_RETENTION_SECONDS: '0',
        CHECKOUT_CLEANUP_INTERVAL_SECONDS: '1',
      });
      await contexts.onModuleInit();
      try {
        const old = await expired();
        const deadline = Date.now() + 4000;
        while (await repo().existsBy({ id: old.id })) {
          if (Date.now() >= deadline)
            throw new Error('Periodic checkout cleanup did not run');
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        expect(await repo().findOneBy({ id: contextId })).not.toBeNull();
      } finally {
        await contexts.onModuleDestroy();
      }
    });
    it('preserves a row finalized while a concurrent purge waits on its PostgreSQL lock', async () => {
      const old = await expired();
      const runner = db.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      let cleanup: Promise<number> | undefined;
      try {
        await runner.query(
          'SELECT id FROM contextes_checkout WHERE id = $1 FOR UPDATE',
          [old.id],
        );
        cleanup = service().purgeExpired();
        const deadline = Date.now() + 4000;
        for (;;) {
          const waiting = await db.query<{ waiting: boolean }[]>(
            "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%DELETE FROM contextes_checkout%') AS waiting",
          );
          if (waiting[0].waiting) break;
          if (Date.now() >= deadline)
            throw new Error('Purge did not wait for the row lock');
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        await runner.query(
          'UPDATE contextes_checkout SET finalized_at = now() WHERE id = $1',
          [old.id],
        );
        await runner.commitTransaction();
        await cleanup;
        expect(
          (await repo().findOneByOrFail({ id: old.id })).finalizedAt,
        ).not.toBeNull();
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
        await cleanup;
      }
    });
    it('keeps every expired row if a restrictive order reference prevents deletion', async () => {
      const referenced = await expired();
      const other = await expired();
      await db.query(
        'CREATE TABLE us026_checkout_reference_test (checkout_id uuid REFERENCES contextes_checkout(id) ON DELETE RESTRICT)',
      );
      try {
        await db.query(
          'INSERT INTO us026_checkout_reference_test VALUES ($1)',
          [referenced.id],
        );
        await expect(service().purgeExpired()).rejects.toMatchObject({
          driverError: { code: '23503' },
        });
        expect(await repo().findOneBy({ id: referenced.id })).not.toBeNull();
        expect(await repo().findOneBy({ id: other.id })).not.toBeNull();
      } finally {
        await db.query('DROP TABLE us026_checkout_reference_test');
      }
    });
  });
  it('publishes the DTOs, authentication and business errors in Swagger', () => {
    const doc = SwaggerModule.createDocument(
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
    const operation = doc.paths['/api/checkout/{contextId}/shipping-address'];
    expect(operation?.get?.responses['200']).toBeDefined();
    for (const status of [
      '200',
      '400',
      '401',
      '403',
      '404',
      '409',
      '422',
      '503',
    ])
      expect(operation?.put?.responses[status]).toBeDefined();
    expect(doc.components?.schemas?.ShippingAddressDto).toBeDefined();
    const contract = parse(
      readFileSync('docs/contract/openapi.yaml', 'utf8'),
    ) as OpenAPIObject;
    const expected = contract.paths['/checkout/{contextId}/shipping-address'];
    expect(Object.keys(operation.put!.responses).sort()).toEqual(
      Object.keys(expected.put!.responses).sort(),
    );
    expect(
      Object.keys(
        (
          doc.components!.schemas!
            .ShippingAddressDto as import('@nestjs/swagger').SchemaObject
        ).properties!,
      ).sort(),
    ).toEqual(
      Object.keys(
        (
          contract.components!.schemas!
            .ShippingAddressInput as import('@nestjs/swagger').SchemaObject
        ).properties!,
      ).sort(),
    );
  });
  // US-027: real PostgreSQL + HTTP; only Shippo fetch and the clock are controlled.
  describe('US-027 shipping offers and selection', () => {
    let formats: ProductFormat[];
    const offersOf = (response: { body: unknown }) =>
      response.body as ShippingOffersResponseDto;
    const offersPath = (id = contextId) =>
      `/api/checkout/${id}/shipping-offers`;
    const methodPath = (id = contextId) =>
      `/api/checkout/${id}/shipping-method`;
    const refresh = (token = aliceToken, id = contextId) =>
      request(app.getHttpServer())
        .post(offersPath(id))
        .set('Authorization', `Bearer ${token}`);
    const read = (token = aliceToken, id = contextId) =>
      request(app.getHttpServer())
        .get(offersPath(id))
        .set('Authorization', `Bearer ${token}`);
    const select = (body: object, token = aliceToken, id = contextId) =>
      request(app.getHttpServer())
        .put(methodPath(id))
        .set('Authorization', `Bearer ${token}`)
        .send(body);
    const cart = (
      method: 'post' | 'patch' | 'delete',
      path: string,
      body?: object,
      token = aliceToken,
    ) =>
      request(app.getHttpServer())
        [method](`/api/cart${path}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);
    const validate = async (token = aliceToken) =>
      (
        (await cart('post', '/validate', undefined, token).expect(200))
          .body as {
          checkoutContextId: string;
        }
      ).checkoutContextId;
    const rate = (token: string, amount: string, extra = {}) => ({
      object_id: `rate_${token}_${amount}`,
      amount,
      currency: 'EUR',
      provider: token.startsWith('chrono') ? 'Chronopost' : 'Colissimo',
      servicelevel: { name: token, token },
      estimated_days: null,
      duration_terms: '',
      ...extra,
    });
    const shipment = (rates: unknown[]) =>
      new Response(
        JSON.stringify({
          object_id: 'shp_1',
          status: 'SUCCESS',
          test: true,
          rates,
        }),
      );
    const defaultRates = () => [
      rate('colissimo_home', '10.05'),
      rate('chronopost_13', '18.06', { estimated_days: 1 }),
      rate('colissimo_pick_up_point', '8.16'),
      rate('colissimo_home', '9.00', { currency: 'USD', object_id: 'usd' }),
    ];
    const shift = (ms: number) => {
      const now = Date.now();
      jest.spyOn(Date, 'now').mockReturnValue(now + ms);
    };
    const row = () =>
      db.getRepository(Checkout).findOneByOrFail({ id: contextId });
    const lines = async () =>
      (
        (await cart('post', '/validate').expect(200)).body as {
          cart: { items: { id: string; formatId: string }[] };
        }
      ).cart.items;

    beforeEach(async () => {
      if (!db) return;
      const product = await db.getRepository(Product).save(
        db.getRepository(Product).create({
          name: 'Thé test US-027',
          howMuchCaffeine: CaffeineLevel.LOW,
          moment: ConsumptionMoment.MORNING,
          formats: [
            {
              sku: 'US027-A',
              packaging: Packaging.BAG,
              quantity: 250,
              price: 1200,
              stock: 50,
            },
            {
              sku: 'US027-B',
              packaging: Packaging.TIN,
              quantity: 500,
              price: 1200,
              stock: 50,
            },
            {
              sku: 'US027-C',
              packaging: Packaging.BOX,
              quantity: 100,
              price: 2000,
              stock: 50,
            },
          ],
        }),
      );
      formats = [...product.formats].sort((a, b) => a.sku.localeCompare(b.sku));
      app.get(CartCacheService).clear();
      await cart('post', '/items', {
        formatId: formats[0].id,
        quantity: 2,
      }).expect(201);
      await cart('post', '/items', {
        formatId: formats[1].id,
        quantity: 1,
      }).expect(201);
      Object.assign(app.get(ShippingConfig), {
        sender: {
          name: 'Brume Test',
          street1: '1 rue Fictive',
          street2: '',
          city: 'Paris',
          zip: '75001',
          country: 'FR',
          phone: '',
        },
        parcelDimensionsCm: [30, 22, 10],
        packagingWeightG: 150,
        offerTtlSeconds: 900,
        serviceTokens: ['colissimo_home', 'chronopost_13'],
        excludedFrenchPrefixes: ['20', '97', '98'],
      });
      contextId = await validate();
      await put().expect(200);
      fetchMock.mockImplementation(() =>
        Promise.resolve(shipment(defaultRates())),
      );
    });
    afterEach(async () => {
      await db?.query('TRUNCATE TABLE products CASCADE');
    });

    it('rates the confirmed cart from backend data and returns only normalized, allowed EUR offers', async () => {
      expect(offersOf(await read().expect(200))).toMatchObject({
        status: 'REFRESH_REQUIRED',
        offers: [],
        shippingCents: null,
        totalCents: 3600,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      const body = offersOf(await refresh().expect(200));
      expect(body).toMatchObject({
        checkoutContextId: contextId,
        status: 'AVAILABLE',
        selectedOfferId: null,
        requiresSelection: true,
        itemsTotalCents: 3600,
        shippingCents: null,
        totalCents: 3600,
      });
      expect(
        body.offers.map((o) => [
          o.carrier,
          o.serviceCode,
          o.amountCents,
          o.currency,
          o.estimatedDays,
        ]),
      ).toEqual([
        ['Colissimo', 'colissimo_home', 1005, 'EUR', null],
        ['Chronopost', 'chronopost_13', 1806, 'EUR', 1],
      ]);
      expect(JSON.stringify(body)).not.toMatch(
        /rate_|shp_|providerAmount|Paix/,
      );
      const [url, options] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.goshippo.com/shipments/');
      const sent = JSON.parse(options!.body as string) as Record<
        string,
        unknown
      >;
      // 250 g × 2 + 500 g × 1 + 150 g packaging
      expect(sent).toMatchObject({
        address_from: { name: 'Brume Test', zip: '75001' },
        address_to: { zip: '75002', country: 'FR' },
        parcels: [{ weight: '1150', mass_unit: 'g', length: '30' }],
        async: false,
      });
      const stored = (await row()).shipping!;
      expect(stored.offers[0]).toMatchObject({
        rateId: 'rate_colissimo_home_10.05',
        shipmentId: 'shp_1',
        providerAmountCents: 1005,
      });
      expect(JSON.stringify(stored)).not.toContain('Paix');
      // Cached: neither GET nor a repeated refresh calls Shippo again.
      expect(offersOf(await read().expect(200)).offers).toEqual(body.offers);
      expect(offersOf(await refresh().expect(200)).offers).toEqual(body.offers);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('returns a single offer, and an explicit cached NO_OFFERS result', async () => {
      fetchMock.mockImplementation(() =>
        Promise.resolve(shipment([rate('colissimo_home', '10.05')])),
      );
      expect(offersOf(await refresh().expect(200)).offers).toHaveLength(1);
      await db.getRepository(Checkout).update(contextId, { shipping: null });
      fetchMock.mockImplementation(() =>
        Promise.resolve(shipment([rate('colissimo_pick_up_point', '8.16')])),
      );
      expect(offersOf(await refresh().expect(200))).toMatchObject({
        status: 'NO_OFFERS',
        offers: [],
        requiresSelection: true,
      });
      await refresh().expect(200);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('selects by id only, persists, updates the total idempotently and allows changing the choice', async () => {
      const [home, express] = offersOf(await refresh().expect(200)).offers;
      const selected = offersOf(await select({ offerId: home.id }).expect(200));
      expect(selected).toMatchObject({
        selectedOfferId: home.id,
        requiresSelection: false,
        shippingCents: 1005,
        totalCents: 4605,
      });
      expect(offersOf(await select({ offerId: home.id }).expect(200))).toEqual(
        selected,
      );
      expect(offersOf(await read().expect(200))).toEqual(selected);
      expect((await row()).shipping!.selectedOfferId).toBe(home.id);
      expect(
        offersOf(await select({ offerId: express.id }).expect(200)),
      ).toMatchObject({ shippingCents: 1806, totalCents: 5406 });
      for (const forged of [
        { offerId: home.id, amountCents: 1 },
        { offerId: home.id, currency: 'USD' },
        { amountCents: 0 },
        { offerId: 'rate_colissimo_home_10.05' },
      ])
        await select(forged).expect(400);
      expect(offersOf(await read().expect(200)).shippingCents).toBe(1806);
    });

    it('applies the existing D-008 free-shipping threshold to the billed amount only', async () => {
      await cart('patch', `/items/${(await lines())[0].id}`, {
        quantity: 4,
      }).expect(200);
      contextId = await validate();
      const body = offersOf(await refresh().expect(200));
      expect(body.itemsTotalCents).toBe(6000);
      expect(body.offers.map((o) => o.amountCents)).toEqual([0, 0]);
      expect((await row()).shipping!.offers[0].providerAmountCents).toBe(1005);
    });

    it('rejects unknown offers, offers from another checkout and access by another user', async () => {
      await refresh().expect(200);
      expect(
        (await select({ offerId: randomUUID() }).expect(422)).body,
      ).toMatchObject({ code: 'SHIPPING_OFFER_INVALID' });
      await cart(
        'post',
        '/items',
        { formatId: formats[2].id, quantity: 1 },
        bobToken,
      ).expect(201);
      const bobContext = await validate(bobToken);
      await request(app.getHttpServer())
        .put(`/api/checkout/${bobContext}/shipping-address`)
        .set('Authorization', `Bearer ${bobToken}`)
        .send(address)
        .expect(200);
      const bobOffer = offersOf(await refresh(bobToken, bobContext).expect(200))
        .offers[0];
      expect(
        (await select({ offerId: bobOffer.id }).expect(422)).body,
      ).toMatchObject({ code: 'SHIPPING_OFFER_INVALID' });
      await read(bobToken).expect(404);
      await refresh(bobToken).expect(404);
      await select({ offerId: bobOffer.id }, bobToken).expect(404);
      await read(aliceToken, bobContext).expect(404);
      await request(app.getHttpServer()).get(offersPath()).expect(401);
      await request(app.getHttpServer())
        .post(offersPath())
        .set('Origin', origin)
        .set('X-CSRF-Protection', '1')
        .expect(401);
    });

    it('expires offers with the clock: no selection, no amount, new rates on refresh', async () => {
      const [home] = offersOf(await refresh().expect(200)).offers;
      await select({ offerId: home.id }).expect(200);
      shift(899_000);
      expect(offersOf(await read().expect(200)).selectedOfferId).toBe(home.id);
      shift(900_000);
      expect(offersOf(await read().expect(200))).toMatchObject({
        status: 'REFRESH_REQUIRED',
        offers: [],
        selectedOfferId: null,
        requiresSelection: true,
        shippingCents: null,
        totalCents: 3600,
      });
      expect(
        (await select({ offerId: home.id }).expect(410)).body,
      ).toMatchObject({ code: 'SHIPPING_OFFER_EXPIRED' });
      const renewed = offersOf(await refresh().expect(200));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(renewed).toMatchObject({
        status: 'AVAILABLE',
        selectedOfferId: null,
      });
      expect(renewed.offers[0].id).not.toBe(home.id);
    });

    it('never lets an offer outlive its checkout context', async () => {
      const expiresAt = Date.now() + 60_000;
      const current = await row();
      current.snapshot.expiresAt = expiresAt;
      await db.getRepository(Checkout).save(current);
      expect(Date.parse(offersOf(await refresh().expect(200)).expiresAt!)).toBe(
        expiresAt,
      );
    });

    it.each([
      [
        'address',
        () => put({ ...address, line1: '12 rue de la Paix' }).expect(200),
      ],
      [
        'postal code',
        () =>
          put({ ...address, postalCode: '69002', city: 'Lyon' }).expect(200),
      ],
      [
        'quantity',
        async () => {
          await cart('patch', `/items/${(await lines())[0].id}`, {
            quantity: 3,
          }).expect(200);
          await validate();
        },
      ],
      [
        'added product',
        async () => {
          await cart('post', '/items', {
            formatId: formats[2].id,
            quantity: 1,
          }).expect(201);
          await validate();
        },
      ],
      [
        'removed product',
        async () => {
          await cart('delete', `/items/${(await lines())[1].id}`).expect(200);
          await validate();
        },
      ],
      [
        'variant swapped at same price and count',
        async () => {
          const items = await lines();
          await cart(
            'delete',
            `/items/${items.find((i) => i.formatId === formats[1].id)!.id}`,
          ).expect(200);
          await cart(
            'patch',
            `/items/${items.find((i) => i.formatId === formats[0].id)!.id}`,
            { quantity: 1 },
          ).expect(200);
          await cart('post', '/items', {
            formatId: formats[1].id,
            quantity: 2,
          }).expect(201);
          await validate();
        },
      ],
      [
        'catalogue weight',
        () =>
          db
            .getRepository(ProductFormat)
            .update(formats[0].id, { quantity: 300 }),
      ],
    ])(
      'invalidates the selection after a %s change and requires new rates',
      async (_name, change) => {
        const [home] = offersOf(await refresh().expect(200)).offers;
        await select({ offerId: home.id }).expect(200);
        await change();
        const stale = offersOf(await read().expect(200));
        expect(stale).toMatchObject({
          status: 'REFRESH_REQUIRED',
          offers: [],
          selectedOfferId: null,
          shippingCents: null,
        });
        expect(stale.totalCents).toBe(stale.itemsTotalCents);
        expect(
          (await select({ offerId: home.id }).expect(409)).body,
        ).toMatchObject({ code: 'SHIPPING_CONTEXT_CHANGED' });
        const renewed = offersOf(await refresh().expect(200));
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await select({ offerId: renewed.offers[0].id }).expect(200);
      },
    );

    it('caps Shippo calls per checkout without refusing a quick address correction', async () => {
      await refresh().expect(200);
      for (let n = 2; n <= 10; n++) {
        await put({ ...address, line1: `${n} rue de la Paix` }).expect(200);
        await refresh().expect(200);
      }
      await put({ ...address, line1: '11 rue de la Paix' }).expect(200);
      expect((await refresh().expect(429)).body).toMatchObject({
        code: 'RATE_LIMITED',
      });
      expect(fetchMock).toHaveBeenCalledTimes(10);
      shift(10 * 60_000 + 1);
      await refresh().expect(200);
      expect(fetchMock).toHaveBeenCalledTimes(11);
    });

    it('shares one budget across a burst of parallel refreshes', async () => {
      // A failing provider never yields fresh offers: every request needs a call.
      fetchMock.mockImplementation(() =>
        Promise.resolve(new Response('down', { status: 503 })),
      );
      const statuses = (
        await Promise.all(Array.from({ length: 15 }, () => refresh()))
      ).map((r) => r.status);
      expect(fetchMock).toHaveBeenCalledTimes(10);
      expect(statuses.filter((s) => s === 503)).toHaveLength(10);
      expect(statuses.filter((s) => s === 429)).toHaveLength(5);
    });

    it('expires offers when the served zones change', async () => {
      await refresh().expect(200);
      Object.assign(app.get(ShippingConfig), {
        excludedFrenchPrefixes: ['75'],
      });
      expect(offersOf(await read().expect(200)).status).toBe(
        'REFRESH_REQUIRED',
      );
    });

    it('keeps the selection when the cart is revalidated unchanged or an earlier step is viewed', async () => {
      const [home] = offersOf(await refresh().expect(200)).offers;
      await select({ offerId: home.id }).expect(200);
      await validate();
      await get().expect(200);
      expect(offersOf(await read().expect(200)).selectedOfferId).toBe(home.id);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
      [
        'cart',
        async () => {
          await cart('patch', `/items/${(await lines())[0].id}`, {
            quantity: 3,
          }).expect(200);
          await validate();
        },
      ],
      [
        'address',
        () =>
          put({ ...address, postalCode: '69002', city: 'Lyon' }).expect(200),
      ],
    ])(
      'discards a Shippo answer if the %s changed during the call',
      async (_name, change) => {
        fetchMock.mockImplementation(async () => {
          await change();
          return shipment(defaultRates());
        });
        expect((await refresh().expect(409)).body).toMatchObject({
          code: 'SHIPPING_CONTEXT_CHANGED',
        });
        // The call is counted, but no offer is attached to the changed context.
        expect((await row()).shipping).toMatchObject({
          offers: [],
          calls: [expect.any(Number)],
        });
      },
    );

    it('keeps the stored offers and selection when an older concurrent answer arrives late', async () => {
      let release!: () => void;
      fetchMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve(shipment(defaultRates()));
          }),
      );
      const pending = refresh().then((r) => r);
      while (!release) await new Promise((r) => setTimeout(r, 5));
      const [home] = offersOf(await refresh().expect(200)).offers;
      await select({ offerId: home.id }).expect(200);
      release();
      const body = offersOf(await pending);
      expect(body.selectedOfferId).toBe(home.id);
      expect((await row()).shipping!.selectedOfferId).toBe(home.id);
    });

    it('serializes concurrent selections to one consistent choice', async () => {
      const [home, express] = offersOf(await refresh().expect(200)).offers;
      const results = await Promise.all([
        select({ offerId: home.id }).expect(200),
        select({ offerId: express.id }).expect(200),
      ]);
      const final = (await row()).shipping!;
      expect([home.id, express.id]).toContain(final.selectedOfferId);
      expect(results.map((r) => offersOf(r).selectedOfferId)).toEqual([
        home.id,
        express.id,
      ]);
      expect(offersOf(await read().expect(200)).totalCents).toBe(
        final.selectedOfferId === home.id ? 4605 : 5406,
      );
    });

    it('rolls back a failed persistence without a partial selection', async () => {
      const [home] = offersOf(await refresh().expect(200)).offers;
      const { Repository } = await import('typeorm');
      jest
        .spyOn(Repository.prototype, 'save')
        .mockRejectedValueOnce(new Error('db down'));
      expect(
        (await select({ offerId: home.id }).expect(503)).body,
      ).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
      expect((await row()).shipping!.selectedOfferId).toBeNull();
    });

    it.each([
      [
        'finalized',
        'CHECKOUT_NOT_EDITABLE',
        (c: Checkout) => {
          c.finalizedAt = new Date();
        },
      ],
      [
        'expired',
        'CHECKOUT_NOT_EDITABLE',
        (c: Checkout) => {
          c.snapshot.expiresAt = Date.now() - 1;
        },
      ],
      [
        'empty',
        'CART_EMPTY',
        (c: Checkout) => {
          c.snapshot.status = 'empty';
        },
      ],
      [
        'unconfirmed',
        'CART_CHANGED',
        (c: Checkout) => {
          c.snapshot.status = 'changed';
        },
      ],
    ])(
      'refuses rating and selection for a %s checkout',
      async (_name, code, mutate) => {
        const [home] = offersOf(await refresh().expect(200)).offers;
        const current = await row();
        mutate(current);
        await db.getRepository(Checkout).save(current);
        expect((await refresh().expect(409)).body).toMatchObject({ code });
        expect(
          (await select({ offerId: home.id }).expect(409)).body,
        ).toMatchObject({ code });
        expect(fetchMock).toHaveBeenCalledTimes(1);
      },
    );

    it.each([
      [
        'missing address',
        422,
        'SHIPPING_ADDRESS_REQUIRED',
        () => db.getRepository(Checkout).update(contextId, { address: null }),
      ],
      [
        'unserved destination',
        422,
        'SHIPPING_ZONE_NOT_SERVED',
        () => {
          Object.assign(app.get(ShippingConfig), {
            excludedFrenchPrefixes: ['75'],
          });
        },
      ],
      [
        'missing sender',
        503,
        'SHIPPING_CONFIGURATION_INVALID',
        () => {
          Object.assign(app.get(ShippingConfig), { sender: null });
        },
      ],
      [
        'missing parcel size',
        503,
        'SHIPPING_CONFIGURATION_INVALID',
        () => {
          Object.assign(app.get(ShippingConfig), { parcelDimensionsCm: null });
        },
      ],
      [
        'item without weight',
        422,
        'SHIPPING_PARCEL_UNAVAILABLE',
        async () => {
          await cart('post', '/items', {
            giftCard: { amount: 5000 },
            quantity: 1,
          }).expect(201);
          await validate();
        },
      ],
    ])(
      'reports %s explicitly without calling Shippo',
      async (_name, status, code, setup) => {
        await Promise.resolve(setup());
        expect((await refresh().expect(status)).body).toMatchObject({ code });
        expect(fetchMock).not.toHaveBeenCalled();
      },
    );

    it.each([
      [
        'timeout',
        () => Promise.reject(new DOMException('timeout', 'TimeoutError')),
      ],
      ['network', () => Promise.reject(new TypeError('secret'))],
      ['401', () => Promise.resolve(new Response('secret', { status: 401 }))],
      ['429', () => Promise.resolve(new Response('secret', { status: 429 }))],
      ['500', () => Promise.resolve(new Response('secret', { status: 500 }))],
      ['malformed', () => Promise.resolve(new Response('{"rates":"x"}'))],
    ])(
      'reports a %s provider failure as 503, never as no offers',
      async (_name, failure) => {
        fetchMock.mockImplementation(failure);
        const body = (await refresh().expect(503)).body as {
          code: string;
          message: string;
        };
        expect(body).toMatchObject({ code: 'SHIPPING_PROVIDER_UNAVAILABLE' });
        expect(JSON.stringify(body)).not.toContain('secret');
        expect((await row()).shipping?.offers).toEqual([]);
        expect(offersOf(await read().expect(200)).status).toBe(
          'REFRESH_REQUIRED',
        );
      },
    );

    it('round-trips its migration', async () => {
      const runner = db.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        const migration = new AddCheckoutShippingOffers1796947200000();
        await migration.down(runner);
        await migration.up(runner);
        const columns = (await runner.query(
          "SELECT data_type FROM information_schema.columns WHERE table_name = 'contextes_checkout' AND column_name = 'livraison'",
        )) as { data_type: string }[];
        expect(columns).toEqual([{ data_type: 'jsonb' }]);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    });

    it('publishes the endpoints and business errors in Swagger and the contract', () => {
      const doc = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().build(),
      );
      const contract = parse(
        readFileSync('docs/contract/openapi.yaml', 'utf8'),
      ) as OpenAPIObject;
      for (const [path, method, statuses] of [
        ['/checkout/{contextId}/shipping-offers', 'get', ['200', '401', '404']],
        [
          '/checkout/{contextId}/shipping-offers',
          'post',
          ['200', '401', '404', '409', '422', '503'],
        ],
        [
          '/checkout/{contextId}/shipping-method',
          'put',
          ['200', '400', '401', '404', '409', '410', '422'],
        ],
      ] as const) {
        const generated = doc.paths[`/api${path}`]?.[method];
        for (const status of statuses)
          expect(generated?.responses[status]).toBeDefined();
        expect(
          Object.keys(contract.paths[path]?.[method]?.responses ?? {}),
        ).toEqual(expect.arrayContaining([...statuses]));
      }
    });
  });
});
