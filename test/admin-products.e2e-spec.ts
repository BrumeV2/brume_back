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
import { AddStockMovements1795910400000 } from '../src/database/migrations/1795910400000-AddStockMovements';
import { AddProductArchive1795996800000 } from '../src/database/migrations/1795996800000-AddProductArchive';
import { AuthModule } from '../src/modules/auth/auth.module';
import { CartModule } from '../src/modules/cart/cart.module';
import type { CartResponseDto } from '../src/modules/cart/dto/cart-response.dto';
import type { CartValidationResponseDto } from '../src/modules/cart/dto/cart-validation-response.dto';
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
import { StockMovement } from '../src/modules/products/entities/stock-movement.entity';
import { IngredientType } from '../src/modules/products/enums/ingredient-type.enum';
import { ProductsModule } from '../src/modules/products/products.module';
import { Profile } from '../src/modules/users/entities/profile.entity';
import { Role, User } from '../src/modules/users/entities/user.entity';
import type { ProductChangeDto } from '../src/modules/products/dto/admin-product.dto';
import type {
  StockLevelDto,
  StockMovementDto,
} from '../src/modules/products/dto/stock-adjustment.dto';
import type { ProductDetailDto } from '../src/modules/products/dto/product-detail.dto';

interface ErrorBody {
  code: string;
  details?: { field: string; constraints: string[] }[];
}

// US-080, US-081, US-005 et US-082 : création, modification, stock et archivage
// de produit en back-office (PostgreSQL + HTTP)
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
            StockMovement,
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
            AddStockMovements1795910400000,
            AddProductArchive1795996800000,
          ],
          migrationsRun: true,
          synchronize: false,
          retryAttempts: 0,
        }),
        AuthModule,
        ProductsModule,
        CartModule,
      ],
    }).compile();
    app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DataSource);

    await db.query(
      'TRUNCATE "stock_movements", "product_changes", "profile_products", "box_products", "product_ingredients", "product_formats", "boxes", "products", "ingredients", "sessions", "profils", "utilisateurs" CASCADE',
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

  describe('US-005 : ajustement du stock', () => {
    let product: AdminProductDto;
    let bag: AdminProductDto['formats'][number];
    let tin: AdminProductDto['formats'][number];

    const adjust = (
      body: object,
      formatId = bag.id,
      cookie: string | null = sessionCookie,
      productId = product.id,
    ) => {
      const call = request(app.getHttpServer())
        .post(
          `/api/admin/products/${productId}/formats/${formatId}/stock-adjustments`,
        )
        .set('Origin', origin)
        .set('X-CSRF-Protection', '1');
      return (cookie ? call.set('Cookie', cookie) : call).send(body);
    };

    const movements = async (formatId = bag.id) =>
      (
        await request(app.getHttpServer())
          .get(
            `/api/admin/products/${product.id}/formats/${formatId}/stock-movements`,
          )
          .set('Cookie', sessionCookie)
          .expect(200)
      ).body as StockMovementDto[];

    // État en base : stock du format, mouvements, version du produit
    const state = async (formatId = bag.id) => ({
      stock: (
        await db.getRepository(ProductFormat).findOneByOrFail({ id: formatId })
      ).stock,
      movements: await db.getRepository(StockMovement).countBy({ formatId }),
      version: (
        await db.getRepository(Product).findOneByOrFail({ id: product.id })
      ).version,
    });

    beforeEach(async () => {
      const sku = `STK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      product = (
        await post(
          payload({
            name: 'Assam en stock',
            published: true,
            formats: [
              {
                sku: `${sku}-BAG`,
                packaging: 'bag',
                quantity: 100,
                price: 1290,
                stock: 3,
              },
              {
                sku: `${sku}-TIN`,
                packaging: 'tin',
                quantity: 150,
                price: 2490,
              },
            ],
          }),
        ).expect(201)
      ).body as AdminProductDto;
      [bag, tin] = product.formats;
    });

    it('ajuste une référence jusqu’à la rupture puis la réapprovisionne, avec historique', async () => {
      // le stock initial ouvre l'historique ; un stock initial nul n'en crée pas
      expect(await movements()).toEqual([
        expect.objectContaining({
          type: 'INITIAL',
          delta: 3,
          stockAfter: 3,
          userId,
        }),
      ]);
      expect(await movements(tin.id)).toEqual([]);

      const first = await adjust({ delta: -1, reason: 'Casse' }).expect(201);
      expect(first.body).toMatchObject({
        productId: product.id,
        formatId: bag.id,
        sku: bag.sku,
        stock: 2,
        availability: 'LOW_STOCK',
        isOrderable: true,
        movement: {
          type: 'ADJUSTMENT',
          delta: -1,
          stockAfter: 2,
          reason: 'Casse',
          userId,
        },
      });

      const out = await adjust({
        delta: -2,
        reason: ' Inventaire du 10/12 ',
      }).expect(201);
      expect(out.body).toMatchObject({
        stock: 0,
        availability: 'OUT_OF_STOCK',
        isOrderable: false,
      });

      // disponibilité publique recalculée immédiatement
      const detail = (
        await request(app.getHttpServer())
          .get(`/api/products/${product.id}`)
          .expect(200)
      ).body as ProductDetailDto;
      expect(detail.formats.find((f) => f.id === bag.id)).toMatchObject({
        availability: 'OUT_OF_STOCK',
        isOrderable: false,
      });
      await request(app.getHttpServer())
        .get(`/api/products/${product.id}/formats/${bag.id}/availability`)
        .expect(200)
        .expect((response) =>
          expect(response.body).toMatchObject({ isOrderable: false }),
        );

      // une sortie de plus est refusée : le stock ne devient jamais négatif
      const refused = await adjust({ delta: -1, reason: 'Casse' }).expect(409);
      expect((refused.body as ErrorBody).code).toBe('OUT_OF_STOCK');
      expect(await state()).toMatchObject({ stock: 0, movements: 3 });

      // entrée de stock : de nouveau commandable
      const restock = await adjust({
        delta: 20,
        reason: 'Réception fournisseur',
      }).expect(201);
      expect(restock.body).toMatchObject({
        stock: 20,
        availability: 'IN_STOCK',
        isOrderable: true,
      });

      expect(
        (await movements()).map((m) => [
          m.type,
          m.delta,
          m.stockAfter,
          m.reason,
        ]),
      ).toEqual([
        ['ADJUSTMENT', 20, 20, 'Réception fournisseur'],
        ['ADJUSTMENT', -2, 0, 'Inventaire du 10/12'],
        ['ADJUSTMENT', -1, 2, 'Casse'],
        ['INITIAL', 3, 3, null],
      ]);
      // le stock n'est pas une modification de fiche : pas de nouvelle version
      expect(await state()).toEqual({ stock: 20, movements: 4, version: 1 });
      // l'autre format n'est pas touché
      expect(await state(tin.id)).toMatchObject({ stock: 0, movements: 0 });
    });

    it('refuse un ajustement non autorisé sans rien écrire', async () => {
      const before = await state();
      // sans session
      await adjust({ delta: -1, reason: 'Casse' }, bag.id, null).expect(401);
      // compte client
      const forbidden = await adjust(
        { delta: -1, reason: 'Casse' },
        bag.id,
        customerCookie,
      ).expect(403);
      expect((forbidden.body as ErrorBody).code).toBe('FORBIDDEN');
      // session admin sans protection CSRF
      await request(app.getHttpServer())
        .post(
          `/api/admin/products/${product.id}/formats/${bag.id}/stock-adjustments`,
        )
        .set('Cookie', sessionCookie)
        .send({ delta: -1, reason: 'Casse' })
        .expect(403);
      // historique réservé au back-office
      await request(app.getHttpServer())
        .get(
          `/api/admin/products/${product.id}/formats/${bag.id}/stock-movements`,
        )
        .set('Cookie', customerCookie)
        .expect(403);
      expect(await state()).toEqual(before);
    });

    it('applique deux ajustements concurrents l’un après l’autre, sans perte', async () => {
      const responses = await Promise.all(
        [5, 7].map((delta) => adjust({ delta, reason: 'Réception' })),
      );
      expect(responses.map((r) => r.status)).toEqual([201, 201]);
      expect(await state()).toMatchObject({ stock: 15, movements: 3 });
      // chaque mouvement part de la valeur laissée par l'autre
      const after = responses
        .map((r) => (r.body as StockLevelDto).movement.stockAfter)
        .sort((a, b) => a - b);
      expect([
        [8, 15],
        [10, 15],
      ]).toContainEqual(after);
    });

    it('ne laisse pas deux sorties concurrentes dépasser le stock', async () => {
      const responses = await Promise.all([
        adjust({ delta: -2, reason: 'Casse' }),
        adjust({ delta: -2, reason: 'Casse' }),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(
        (responses.find((r) => r.status === 409)!.body as ErrorBody).code,
      ).toBe('OUT_OF_STOCK');
      expect(await state()).toMatchObject({ stock: 1, movements: 2 });
    });

    it('refuse l’ajustement concurrent fondé sur un stock périmé (expectedStock)', async () => {
      const responses = await Promise.all([
        adjust({ delta: 4, reason: 'Inventaire', expectedStock: 3 }),
        adjust({ delta: -1, reason: 'Inventaire', expectedStock: 3 }),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(
        (responses.find((r) => r.status === 409)!.body as ErrorBody).code,
      ).toBe('STOCK_CONFLICT');
      const winner = responses.find((r) => r.status === 201)!
        .body as StockLevelDto;
      expect(await state()).toMatchObject({
        stock: winner.stock,
        movements: 2,
      });
    });

    it('valide la saisie et l’appartenance du format', async () => {
      const before = await state();
      for (const body of [
        { delta: 0, reason: 'Inventaire' },
        { delta: 2.5, reason: 'Inventaire' },
        { delta: 1 },
        { delta: 1, reason: 'ab' },
        { delta: 1, reason: 'Inventaire', stock: 50 },
      ])
        await adjust(body).expect(400);
      // format d'un autre produit, format inconnu, identifiant invalide
      const other = (
        await post(
          payload({
            name: 'Autre produit',
            formats: [
              {
                sku: `${bag.sku}-X`,
                packaging: 'bag',
                quantity: 100,
                price: 1,
              },
            ],
          }),
        ).expect(201)
      ).body as AdminProductDto;
      await adjust(
        { delta: 1, reason: 'Inventaire' },
        other.formats[0].id,
      ).expect(404);
      await adjust(
        { delta: 1, reason: 'Inventaire' },
        '00000000-0000-4000-8000-000000000999',
      ).expect(404);
      await adjust({ delta: 1, reason: 'Inventaire' }, 'pas-un-uuid').expect(
        400,
      );
      expect(await state()).toEqual(before);
    });

    it('n’accepte plus de réécrire le stock d’un format existant par la modification produit', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/api/admin/products/${product.id}`)
        .set('Origin', origin)
        .set('X-CSRF-Protection', '1')
        .set('Cookie', sessionCookie)
        .send({ version: 1, formats: [{ id: bag.id, stock: 50 }] })
        .expect(400);
      expect((response.body as ErrorBody).details).toEqual([
        { field: 'formats.0.stock', constraints: ['useStockAdjustment'] },
      ]);
      expect(await state()).toMatchObject({ stock: 3, movements: 1 });
    });
  });

  describe('US-082 : archivage', () => {
    let product: AdminProductDto;
    let bag: AdminProductDto['formats'][number];

    const archive = (
      id = product.id,
      cookie: string | null = sessionCookie,
      csrf = true,
    ) => {
      let call = request(app.getHttpServer())
        .post(`/api/admin/products/${id}/archive`)
        .set('Origin', origin);
      if (csrf) call = call.set('X-CSRF-Protection', '1');
      return cookie ? call.set('Cookie', cookie) : call;
    };

    // Panier invité isolé, identifié par l'en-tête X-Cart-Id
    const cart = (cartId: string) => ({
      add: (formatId: string, quantity = 1) =>
        request(app.getHttpServer())
          .post('/api/cart/items')
          .set('Origin', origin)
          .set('X-CSRF-Protection', '1')
          .set('X-Cart-Id', cartId)
          .send({ formatId, quantity }),
      validate: () =>
        request(app.getHttpServer())
          .post('/api/cart/validate')
          .set('Origin', origin)
          .set('X-CSRF-Protection', '1')
          .set('X-Cart-Id', cartId),
    });

    // État complet en base : ligne produit, formats, journal, historique de stock
    const state = async (id = product.id) => {
      const formats = await db
        .getRepository(ProductFormat)
        .find({ where: { product: { id } }, order: { sku: 'ASC' } });
      return {
        product: await db.getRepository(Product).findOneBy({ id }),
        formats: formats.map(({ id, sku, price, stock }) => ({
          id,
          sku,
          price,
          stock,
        })),
        changes: await db
          .getRepository(ProductChange)
          .countBy({ productId: id }),
        movements: Number(
          (
            await db.query<{ n: string }[]>(
              'SELECT count(*) AS n FROM stock_movements m JOIN product_formats f ON f.id = m."formatId" WHERE f."productId" = $1',
              [id],
            )
          )[0].n,
        ),
      };
    };

    beforeEach(async () => {
      const sku = `ARC-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      product = (
        await post(
          payload({
            name: 'Assam à archiver',
            published: true,
            formats: [
              {
                sku: `${sku}-BAG`,
                packaging: 'bag',
                quantity: 100,
                price: 1290,
                stock: 8,
              },
              {
                sku: `${sku}-TIN`,
                packaging: 'tin',
                quantity: 150,
                price: 2490,
                stock: 2,
              },
            ],
          }),
        ).expect(201)
      ).body as AdminProductDto;
      [bag] = product.formats;
      expect(product).toMatchObject({ archived: false, archivedAt: null });
    });

    it('archive un produit déjà vendu : références conservées, nouveaux achats bloqués', async () => {
      // Avant l'archivage : un client a le produit dans son panier (achat en cours)
      const cartId = `cart-${product.id}`;
      await cart(cartId).add(bag.id, 2).expect(201);
      expect((await cart(cartId).validate().expect(200)).body).toMatchObject({
        valid: true,
      });
      expect(await catalogueIds()).toContain(product.id);
      const before = await state();

      const archived = (await archive().expect(200)).body as AdminProductDto;
      expect(archived).toMatchObject({
        id: product.id,
        archived: true,
        archivedById: userId,
        published: true,
        version: 2,
      });
      expect(archived.archivedAt).not.toBeNull();

      // Rien n'est supprimé : produit, formats (id, sku, prix, stock), journal et
      // historique de stock restent lisibles pour tracer les commandes passées
      const after = await state();
      expect(after.product).not.toBeNull();
      expect(after.formats).toEqual(before.formats);
      expect(after.movements).toBe(before.movements);
      expect(after.changes).toBe(before.changes + 1);
      const adminView = (
        await request(app.getHttpServer())
          .get(`/api/admin/products/${product.id}`)
          .set('Cookie', sessionCookie)
          .expect(200)
      ).body as AdminProductDto;
      expect(adminView.formats).toEqual(product.formats);
      expect(adminView.archived).toBe(true);
      const journal = (
        await request(app.getHttpServer())
          .get(`/api/admin/products/${product.id}/changes`)
          .set('Cookie', sessionCookie)
          .expect(200)
      ).body as ProductChangeDto[];
      expect(journal[0]).toMatchObject({
        version: 2,
        userId,
        changes: [{ field: 'archived', from: false, to: true }],
      });
      await request(app.getHttpServer())
        .get(
          `/api/admin/products/${product.id}/formats/${bag.id}/stock-movements`,
        )
        .set('Cookie', sessionCookie)
        .expect(200);

      // Côté public : absent du catalogue, fiche et disponibilité en 404
      expect(await catalogueIds()).not.toContain(product.id);
      await request(app.getHttpServer())
        .get(`/api/products/${product.id}`)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/products/${product.id}/similar`)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/products/${product.id}/formats/${bag.id}/availability`)
        .expect(404);

      // Nouvel achat refusé
      const refused = await cart(`new-${cartId}`).add(bag.id).expect(409);
      expect(refused.body).toMatchObject({
        code: 'PRODUCT_UNAVAILABLE',
        details: [{ variantId: bag.id, sku: bag.sku }],
      });

      // Panier ancien : revalidé et bloqué, la ligne reste à retirer
      const revalidated = (await cart(cartId).validate().expect(200))
        .body as CartValidationResponseDto;
      expect(revalidated).toMatchObject({ valid: false, status: 'blocked' });
      expect(revalidated.warnings).toContainEqual(
        expect.objectContaining({ code: 'PRODUCT_UNAVAILABLE' }),
      );
      const current = (
        await request(app.getHttpServer())
          .get('/api/cart')
          .set('X-Cart-Id', cartId)
          .expect(200)
      ).body as CartResponseDto;
      expect(current.items).toHaveLength(1);
    });

    it('archive de façon idempotente, y compris en concurrence', async () => {
      const responses = await Promise.all([archive(), archive()]);
      expect(responses.map((r) => r.status)).toEqual([200, 200]);
      const first = await state();
      // une seule transition : une version et une entrée de journal
      expect(first.product).toMatchObject({ archived: true, version: 2 });
      expect(first.changes).toBe(1);

      // nouvel archivage : même réponse, aucune écriture
      const again = (await archive().expect(200)).body as AdminProductDto;
      expect(again).toMatchObject({
        archived: true,
        version: 2,
        archivedAt: first.product!.archivedAt!.toISOString(),
      });
      expect(await state()).toEqual(first);
    });

    it('refuse l’archivage à un client, sans session ou sans CSRF, sans rien écrire', async () => {
      const before = await state();
      await archive(product.id, null).expect(401);
      const forbidden = await archive(product.id, customerCookie).expect(403);
      expect((forbidden.body as ErrorBody).code).toBe('FORBIDDEN');
      await archive(product.id, sessionCookie, false).expect(403);
      expect(await state()).toEqual(before);
      expect(await catalogueIds()).toContain(product.id);
      // produit inconnu, identifiant invalide
      await archive('00000000-0000-4000-8000-000000000999').expect(404);
      await archive('pas-un-uuid').expect(400);
    });
  });
});
