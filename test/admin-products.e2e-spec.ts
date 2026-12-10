import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { configureApp } from '../src/app.setup';
import { CreateGoogleAccountsAndSessions1793109589589 } from '../src/database/migrations/1793109589589-CreateGoogleAccountsAndSessions';
import { CreateCatalogue1793272229451 } from '../src/database/migrations/1793272229451-CreateCatalogue';
import { ReplaceAddressesWithProfiles1793280000000 } from '../src/database/migrations/1793280000000-ReplaceAddressesWithProfiles';
import { CreateProfileProducts1794926453490 } from '../src/database/migrations/1794926453490-CreateProfileProducts';
import { AddProductSearch1795564800000 } from '../src/database/migrations/1795564800000-AddProductSearch';
import { AddIngredientAliases1795651200000 } from '../src/database/migrations/1795651200000-AddIngredientAliases';
import { CreateEmailNotificationsAndPasswordAccounts1795100000000 } from '../src/database/migrations/1795100000000-CreateEmailNotificationsAndPasswordAccounts';
import { AddGenericEmailKind1795120000000 } from '../src/database/migrations/1795120000000-AddGenericEmailKind';
import { AddProductCreation1795737600000 } from '../src/database/migrations/1795737600000-AddProductCreation';
import { AddProductUpdate1795824000000 } from '../src/database/migrations/1795824000000-AddProductUpdate';
import { CreateAdminAuditLogs1795910400000 } from '../src/database/migrations/1795910400000-CreateAdminAuditLogs';
import { AdminAuditLog } from '../src/modules/admin-security/entities/admin-audit-log.entity';
import { AuthModule } from '../src/modules/auth/auth.module';
import { AccountToken } from '../src/modules/auth/entities/account-token.entity';
import { Mail } from '../src/modules/mail/entities/mail.entity';
import { AuthRateLimit } from '../src/modules/auth/entities/auth-rate-limit.entity';
import { OAuthTransaction } from '../src/modules/auth/entities/oauth-transaction.entity';
import { Session } from '../src/modules/auth/entities/session.entity';
import { SessionsService } from '../src/modules/auth/sessions.service';
import { AdminProductDto } from '../src/modules/products/dto/admin-product.dto';
import { CataloguePageDto } from '../src/modules/products/dto/catalogue-page.dto';
import { Box } from '../src/modules/products/entities/box.entity';
import { Ingredient } from '../src/modules/products/entities/ingredient.entity';
import { ProductFormat } from '../src/modules/products/entities/product-format.entity';
import { Product } from '../src/modules/products/entities/product.entity';
import { ProductChange } from '../src/modules/products/entities/product-change.entity';
import { ProfileProduct } from '../src/modules/products/entities/profile-product.entity';
import { IngredientType } from '../src/modules/products/enums/ingredient-type.enum';
import { ProductsModule } from '../src/modules/products/products.module';
import { Profile } from '../src/modules/users/entities/profile.entity';
import { Role, User } from '../src/modules/users/entities/user.entity';
import type { ProductChangeDto } from '../src/modules/products/dto/admin-product.dto';
import type { ProductDetailDto } from '../src/modules/products/dto/product-detail.dto';

interface ErrorBody {
  code: string;
  details?: { field: string; constraints: string[] }[];
}

// US-080 et US-081 : création et modification de produit en back-office (PostgreSQL + HTTP)
describe('Création et modification de produit (PostgreSQL + HTTP)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let sessionCookie: string;
  let customerCookie: string;
  let userId: string;
  let baseId: string;
  let flavorId: string;
  const origin = 'http://localhost:5173';

  beforeAll(async () => {
    const database = process.env.TEST_DB_NAME;
    if (!database || !database.endsWith('_test'))
      throw new Error(
        'Configurer TEST_DB_NAME avec une base jetable dont le nom finit par _test. Voir docs/AUTH.md.',
      );
    const fixture = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          skipProcessEnv: true,
          load: [
            () => ({
              CORS_ORIGIN: origin,
              AUTH_SUCCESS_URL: `${origin}/compte`,
              AUTH_COOKIE_SECURE: 'false',
              AUTH_RATE_LIMIT: '20',
              NODE_ENV: 'test',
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
          entities: [
            AccountToken,
            Mail,
            User,
            Session,
            OAuthTransaction,
            AuthRateLimit,
            Profile,
            Product,
            ProductFormat,
            Ingredient,
            Box,
            ProfileProduct,
            ProductChange,
            AdminAuditLog,
          ],
          migrations: [
            CreateGoogleAccountsAndSessions1793109589589,
            CreateCatalogue1793272229451,
            ReplaceAddressesWithProfiles1793280000000,
            CreateProfileProducts1794926453490,
            CreateEmailNotificationsAndPasswordAccounts1795100000000,
            AddGenericEmailKind1795120000000,
            AddProductSearch1795564800000,
            AddIngredientAliases1795651200000,
            AddProductCreation1795737600000,
            AddProductUpdate1795824000000,
            CreateAdminAuditLogs1795910400000,
          ],
          migrationsRun: true,
          synchronize: false,
          retryAttempts: 0,
        }),
        AuthModule,
        ProductsModule,
      ],
    }).compile();
    app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DataSource);

    await db.query(
      'TRUNCATE "product_changes", "profile_products", "box_products", "product_ingredients", "product_formats", "boxes", "products", "ingredients", "sessions", "profils", "utilisateurs" CASCADE',
    );
    const [user, customer] = await db.getRepository(User).save([
      db.getRepository(User).create({
        googleSub: 'admin-products-e2e',
        email: 'catalogue@example.test',
        role: Role.ADMIN,
        emailVerifiedAt: new Date(),
      }),
      db.getRepository(User).create({
        googleSub: 'customer-products-e2e',
        email: 'client@example.test',
        emailVerifiedAt: new Date(),
      }),
    ]);
    userId = user.id;
    sessionCookie = `brume_session=${await app.get(SessionsService).create(user)}`;
    customerCookie = `brume_session=${await app.get(SessionsService).create(customer)}`;

    const [base, flavor] = await db.getRepository(Ingredient).save([
      {
        name: 'Thé noir Assam',
        type: IngredientType.BASE,
        price: 300,
      },
      {
        name: 'Bergamote',
        type: IngredientType.ESSENTIAL_OIL,
        price: 200,
      },
    ]);
    baseId = base.id;
    flavorId = flavor.id;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  const payload = (overrides: Record<string, unknown> = {}) => ({
    name: 'Assam Bergamote',
    description: 'Thé noir corsé relevé de bergamote',
    origin: 'Inde',
    typeTea: 'noir',
    howMuchCaffeine: 'high',
    moment: 'morning',
    ingredientIds: [baseId, flavorId],
    formats: [
      {
        sku: 'ASB-BAG-100',
        packaging: 'bag',
        quantity: 100,
        price: 1290,
        stock: 12,
      },
      { sku: 'ASB-TIN-150', packaging: 'tin', quantity: 150, price: 2490 },
    ],
    ...overrides,
  });

  const post = (body: object, cookie: string | null = sessionCookie) => {
    const call = request(app.getHttpServer())
      .post('/api/admin/products')
      .set('Origin', origin)
      .set('X-CSRF-Protection', '1');
    return (cookie ? call.set('Cookie', cookie) : call).send(body);
  };

  const counts = async () => ({
    products: await db.getRepository(Product).count(),
    formats: await db.getRepository(ProductFormat).count(),
    links: Number(
      (
        await db.query<{ n: string }[]>(
          'SELECT count(*) AS n FROM product_ingredients',
        )
      )[0].n,
    ),
  });

  const catalogueIds = async () =>
    (
      (await request(app.getHttpServer()).get('/api/products?limit=100'))
        .body as CataloguePageDto
    ).data.map((product) => product.id);

  it('crée un produit complet en brouillon, invisible sur les routes publiques', async () => {
    const response = await post(payload()).expect(201);
    const product = response.body as AdminProductDto;

    expect(product).toMatchObject({
      name: 'Assam Bergamote',
      published: false,
      createdById: userId,
    });
    expect(product.formats).toEqual([
      expect.objectContaining({ sku: 'ASB-BAG-100', price: 1290, stock: 12 }),
      expect.objectContaining({ sku: 'ASB-TIN-150', price: 2490, stock: 0 }),
    ]);
    expect(product.ingredients.map((item) => item.id)).toEqual([
      baseId,
      flavorId,
    ]);
    expect(
      await db.getRepository(AdminAuditLog).findOneByOrFail({
        resourceId: product.id,
      }),
    ).toMatchObject({ actorId: userId, action: 'PRODUCT_CREATED' });

    // Persistance : produit, formats et liens ingrédients, auteur et état de publication
    const stored = await db.getRepository(Product).findOneOrFail({
      where: { id: product.id },
      relations: { formats: true, ingredients: true },
    });
    expect(stored.published).toBe(false);
    expect(stored.createdById).toBe(userId);
    expect(stored.formats).toHaveLength(2);
    expect(stored.ingredients).toHaveLength(2);

    // Brouillon : ni fiche, ni catalogue, ni similaires, ni filtres
    await request(app.getHttpServer())
      .get(`/api/products/${product.id}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/products/${product.id}/similar`)
      .expect(404);
    expect(await catalogueIds()).not.toContain(product.id);
    const filters = await request(app.getHttpServer())
      .get('/api/products/filters')
      .expect(200);
    expect(filters.body).toMatchObject({ origin: [], typeTea: [] });

    // État publiable : la publication suffit à le rendre visible
    await db.getRepository(Product).update(product.id, { published: true });
    await request(app.getHttpServer())
      .get(`/api/products/${product.id}`)
      .expect(200);
    expect(await catalogueIds()).toContain(product.id);
  });

  it('crée directement un produit publié si demandé', async () => {
    const response = await post(
      payload({
        name: 'Assam Nature',
        ingredientIds: [baseId],
        published: true,
        formats: [
          {
            sku: 'ASN-BAG-50',
            packaging: 'bag',
            quantity: 50,
            price: 590,
            stock: 3,
          },
        ],
      }),
    ).expect(201);
    const product = response.body as AdminProductDto;
    expect(product.published).toBe(true);
    const detail = await request(app.getHttpServer())
      .get(`/api/products/${product.id}`)
      .expect(200);
    expect(detail.body).toMatchObject({
      name: 'Assam Nature',
      availability: 'LOW_STOCK',
    });
  });

  it('refuse une référence déjà utilisée sans créer de doublon', async () => {
    const before = await counts();
    const response = await post(
      payload({
        name: 'Copie',
        formats: [
          { sku: 'NEW-BAG-250', packaging: 'bag', quantity: 250, price: 2900 },
          // insensible à la casse : normalisée en ASB-BAG-100
          { sku: 'asb-bag-100', packaging: 'tin', quantity: 100, price: 1900 },
        ],
      }),
    ).expect(409);
    expect(response.body as ErrorBody).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'formats.1.sku', constraints: ['unique'] }],
    });
    expect(await counts()).toEqual(before);
  });

  it('ne crée qu’un produit quand deux créations concurrentes partagent une référence', async () => {
    const before = await counts();
    const body = (name: string) =>
      payload({
        name,
        formats: [
          { sku: 'RACE-BAG-100', packaging: 'bag', quantity: 100, price: 990 },
        ],
      });
    const statuses = (
      await Promise.all([post(body('Course A')), post(body('Course B'))])
    )
      .map((response) => response.status)
      .sort();
    expect(statuses).toEqual([201, 409]);
    const after = await counts();
    expect(after.products).toBe(before.products + 1);
    expect(after.formats).toBe(before.formats + 1);
    expect(after.links).toBe(before.links + 2);
  });

  it.each([
    [
      'ingrédient inconnu',
      { ingredientIds: ['00000000-0000-4000-8000-000000000999'] },
      'ingredientIds',
    ],
    ['sans format', { formats: [] }, 'formats'],
    ['sans ingrédient', { ingredientIds: [] }, 'ingredientIds'],
    [
      'format invalide',
      { formats: [{ sku: 'BAD-1', packaging: 'bag', quantity: 50, price: 0 }] },
      'formats.0.price',
    ],
    [
      'couple conditionnement + grammage répété',
      {
        formats: [
          { sku: 'DUP-1', packaging: 'bag', quantity: 50, price: 590 },
          { sku: 'DUP-2', packaging: 'bag', quantity: 50, price: 690 },
        ],
      },
      'formats',
    ],
    ['caféine inconnue', { howMuchCaffeine: 'extreme' }, 'howMuchCaffeine'],
    ['champ inconnu', { price: 1000 }, 'price'],
  ])(
    'refuse des données invalides sans produit partiel : %s',
    async (_label, overrides, field) => {
      const before = await counts();
      const response = await post(payload(overrides)).expect(400);
      const body = response.body as ErrorBody;
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(body.details!.map((detail) => detail.field)).toContain(field);
      expect(await counts()).toEqual(before);
    },
  );

  it('exige une session et la protection CSRF', async () => {
    const before = await counts();
    await post(payload({ formats: [] }), null).expect(401);
    await request(app.getHttpServer())
      .post('/api/admin/products')
      .set('Cookie', sessionCookie)
      .send(payload())
      .expect(403);
    expect(await counts()).toEqual(before);
  });

  it('réserve la création au rôle ADMIN', async () => {
    const before = await counts();
    const response = await post(
      payload({
        name: 'Client',
        formats: [{ sku: 'CLI-1', packaging: 'bag', quantity: 10, price: 100 }],
      }),
      customerCookie,
    ).expect(403);
    expect((response.body as ErrorBody).code).toBe('FORBIDDEN');
    expect(await counts()).toEqual(before);
  });

  describe('US-081 : modification', () => {
    let product: AdminProductDto;
    let bag: AdminProductDto['formats'][number];
    let tin: AdminProductDto['formats'][number];

    const patch = (
      id: string,
      body: object,
      cookie: string | null = sessionCookie,
    ) => {
      const call = request(app.getHttpServer())
        .patch(`/api/admin/products/${id}`)
        .set('Origin', origin)
        .set('X-CSRF-Protection', '1');
      return (cookie ? call.set('Cookie', cookie) : call).send(body);
    };

    const adminGet = (path: string) =>
      request(app.getHttpServer())
        .get(`/api/admin/products/${path}`)
        .set('Cookie', sessionCookie);

    // État complet en base : produit, formats, composition et journal
    const state = async (id: string) => ({
      product: await db.getRepository(Product).findOneByOrFail({ id }),
      formats: await db
        .getRepository(ProductFormat)
        .find({ where: { product: { id } }, order: { sku: 'ASC' } }),
      links: (
        await db.query<{ ingredientId: string }[]>(
          'SELECT "ingredientId" FROM product_ingredients WHERE "productId" = $1 ORDER BY 1',
          [id],
        )
      ).map((row) => row.ingredientId),
      changes: await db.getRepository(ProductChange).countBy({ productId: id }),
    });

    beforeEach(async () => {
      const sku = `MOD-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      product = (
        await post(
          payload({
            name: 'Assam à modifier',
            published: true,
            ingredientIds: [baseId],
            formats: [
              {
                sku: `${sku}-BAG`,
                packaging: 'bag',
                quantity: 100,
                price: 1290,
                stock: 10,
              },
              {
                sku: `${sku}-TIN`,
                packaging: 'tin',
                quantity: 150,
                price: 2490,
                stock: 10,
              },
            ],
          }),
        ).expect(201)
      ).body as AdminProductDto;
      expect(product.version).toBe(1);
      [bag, tin] = product.formats;
    });

    it('met à jour prix et composition : catalogue à jour, formats tracés stables, journal', async () => {
      const response = await patch(product.id, {
        version: 1,
        name: 'Assam Bergamote Royal',
        ingredientIds: [baseId, flavorId],
        formats: [{ id: bag.id, price: 1390 }],
      }).expect(200);
      const updated = response.body as AdminProductDto;
      expect(updated).toMatchObject({
        name: 'Assam Bergamote Royal',
        version: 2,
      });

      // Catalogue public : nouveau prix et nouvelle composition
      const detail = (
        await request(app.getHttpServer())
          .get(`/api/products/${product.id}`)
          .expect(200)
      ).body as ProductDetailDto;
      expect(detail.name).toBe('Assam Bergamote Royal');
      expect(detail.formats.find((f) => f.id === bag.id)?.price).toBe(1390);
      expect(detail.ingredients.map((i) => i.id).sort()).toEqual(
        [baseId, flavorId].sort(),
      );

      // Une commande référence un format par id et sku : tous deux inchangés,
      // aucun format supprimé (le prix figé de la commande vit dans OrderItem).
      const after = await state(product.id);
      expect(after.formats.map((f) => [f.id, f.sku]).sort()).toEqual(
        [bag, tin].map((f) => [f.id, f.sku]).sort(),
      );

      // Journal : auteur, version et différences
      const changes = (await adminGet(`${product.id}/changes`).expect(200))
        .body as ProductChangeDto[];
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({ version: 2, userId });
      expect(changes[0].changes).toEqual(
        expect.arrayContaining([
          {
            field: 'name',
            from: 'Assam à modifier',
            to: 'Assam Bergamote Royal',
          },
          {
            field: 'ingredientIds',
            from: [baseId],
            to: [baseId, flavorId].sort(),
          },
          { field: `formats.${bag.sku}.price`, from: 1290, to: 1390 },
        ]),
      );

      // Le détail back-office expose la nouvelle version
      expect(
        ((await adminGet(product.id).expect(200)).body as AdminProductDto)
          .version,
      ).toBe(2);
    });

    it('ne laisse aboutir qu’une de deux modifications concurrentes', async () => {
      const responses = await Promise.all([
        patch(product.id, {
          version: 1,
          formats: [{ id: bag.id, price: 1111 }],
        }),
        patch(product.id, {
          version: 1,
          formats: [{ id: bag.id, price: 2222 }],
        }),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      const conflict = responses.find((r) => r.status === 409)!;
      expect((conflict.body as ErrorBody).code).toBe('VERSION_CONFLICT');

      const winner = (
        responses.find((r) => r.status === 200)!.body as AdminProductDto
      ).formats.find((f) => f.id === bag.id)!.price;
      const after = await state(product.id);
      expect(after.product.version).toBe(2);
      expect(after.changes).toBe(1);
      expect(after.formats.find((f) => f.id === bag.id)!.price).toBe(winner);
    });

    it('refuse une version périmée sans rien modifier', async () => {
      await patch(product.id, { version: 1, name: 'Première' }).expect(200);
      const before = await state(product.id);
      const response = await patch(product.id, {
        version: 1,
        name: 'Seconde',
      }).expect(409);
      expect((response.body as ErrorBody).code).toBe('VERSION_CONFLICT');
      expect(await state(product.id)).toEqual(before);
    });

    it.each([
      [
        'prix invalide',
        () => ({
          version: 1,
          name: 'Partiel',
          formats: [{ id: bag.id, price: 0 }],
        }),
        400,
        'formats.0.price',
      ],
      [
        'format inconnu',
        () => ({
          version: 1,
          name: 'Partiel',
          formats: [
            { id: bag.id, price: 990 },
            { id: '00000000-0000-4000-8000-000000000999', price: 990 },
          ],
        }),
        400,
        'formats.1.id',
      ],
      [
        'référence modifiée',
        () => ({ version: 1, formats: [{ id: bag.id, sku: 'NOUVELLE-REF' }] }),
        400,
        'formats.0.sku',
      ],
      [
        'ingrédient inconnu',
        () => ({
          version: 1,
          name: 'Partiel',
          ingredientIds: ['00000000-0000-4000-8000-000000000999'],
        }),
        400,
        'ingredientIds',
      ],
      [
        'couple conditionnement + grammage répété',
        () => ({
          version: 1,
          name: 'Partiel',
          formats: [{ id: tin.id, packaging: 'bag', quantity: 100 }],
        }),
        400,
        'formats',
      ],
      ['nom nul', () => ({ version: 1, name: null }), 400, 'name'],
      [
        'référence de nouveau format déjà prise',
        () => ({
          version: 1,
          name: 'Partiel',
          formats: [
            { id: bag.id, price: 990 },
            {
              sku: 'ASB-BAG-100',
              packaging: 'bag',
              quantity: 500,
              price: 4900,
            },
          ],
        }),
        409,
        'formats.1.sku',
      ],
    ])(
      'refuse une valeur invalide sans mise à jour partielle : %s',
      async (_label, body, status, field) => {
        const before = await state(product.id);
        const response = await patch(product.id, body()).expect(status);
        const error = response.body as ErrorBody;
        expect(error.code).toBe('VALIDATION_ERROR');
        expect(error.details!.map((d) => d.field)).toContain(field);
        expect(await state(product.id)).toEqual(before);
      },
    );

    it('ajoute un format et échange deux grammages dans une même modification', async () => {
      const response = await patch(product.id, {
        version: 1,
        formats: [
          { id: bag.id, packaging: 'tin', quantity: 150 },
          { id: tin.id, packaging: 'bag', quantity: 100 },
          {
            sku: `${bag.sku}-XL`,
            packaging: 'bag',
            quantity: 500,
            price: 4900,
          },
        ],
      }).expect(200);
      const updated = response.body as AdminProductDto;
      expect(updated.version).toBe(2);
      expect(updated.formats).toHaveLength(3);
      expect(updated.formats.find((f) => f.id === bag.id)).toMatchObject({
        packaging: 'tin',
        quantity: 150,
      });
      expect(
        updated.formats.find((f) => f.sku === `${bag.sku}-XL`),
      ).toMatchObject({
        stock: 0,
      });
    });

    it('ne crée pas de version quand rien ne change', async () => {
      const response = await patch(product.id, {
        version: 1,
        name: 'Assam à modifier',
        formats: [{ id: bag.id, price: 1290 }],
      }).expect(200);
      expect((response.body as AdminProductDto).version).toBe(1);
      expect((await state(product.id)).changes).toBe(0);
    });

    it('protège la modification : session, CSRF, rôle ADMIN, produit existant', async () => {
      const before = await state(product.id);
      await patch(product.id, { version: 1, name: 'X' }, null).expect(401);
      await request(app.getHttpServer())
        .patch(`/api/admin/products/${product.id}`)
        .set('Cookie', sessionCookie)
        .send({ version: 1, name: 'X' })
        .expect(403);
      await patch(product.id, { version: 1, name: 'X' }, customerCookie).expect(
        403,
      );
      await request(app.getHttpServer())
        .get(`/api/admin/products/${product.id}/changes`)
        .set('Cookie', customerCookie)
        .expect(403);
      expect(await state(product.id)).toEqual(before);
      await patch('00000000-0000-4000-8000-000000000999', {
        version: 1,
        name: 'X',
      }).expect(404);
    });
  });
});
