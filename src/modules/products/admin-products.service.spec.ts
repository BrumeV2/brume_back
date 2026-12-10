import { jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import type { AdminAuditService } from '../admin-security/admin-audit.service';
import { AdminProductsService } from './admin-products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { Ingredient } from './entities/ingredient.entity';
import { Product } from './entities/product.entity';
import { StockMovementType } from './enums/stock-movement-type.enum';
import { CaffeineLevel } from './enums/caffeine-level.enum';
import { ConsumptionMoment } from './enums/consumption-moment.enum';
import { IngredientType } from './enums/ingredient-type.enum';
import { Packaging } from './enums/packaging.enum';

const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const BASE_ID = '00000000-0000-4000-8000-000000000001';
const FLAVOR_ID = '00000000-0000-4000-8000-000000000002';

const ingredient = (id: string, name: string, type: IngredientType) =>
  ({ id, name, type }) as Ingredient;

function dto(overrides: Partial<CreateProductDto> = {}): CreateProductDto {
  return {
    name: 'Assam Bergamote',
    description: null,
    origin: 'Inde',
    typeTea: 'noir',
    image: null,
    howMuchCaffeine: CaffeineLevel.HIGH,
    moment: ConsumptionMoment.MORNING,
    published: false,
    ingredientIds: [FLAVOR_ID, BASE_ID],
    formats: [
      {
        sku: 'ASSAM-TIN-150',
        packaging: Packaging.TIN,
        quantity: 150,
        price: 2490,
        stock: 4,
      },
      {
        sku: 'ASSAM-BAG-50',
        packaging: Packaging.BAG,
        quantity: 50,
        price: 590,
        stock: 0,
      },
    ],
    ...overrides,
  };
}

const audit = { record: jest.fn() } as unknown as AdminAuditService;

describe('AdminProductsService.create', () => {
  const manager = {
    findBy: jest.fn<(entity: unknown, where: unknown) => Promise<unknown[]>>(),
    find: jest.fn<(entity: unknown, options: unknown) => Promise<unknown[]>>(),
    create: jest.fn((_entity: unknown, data: object) => ({ ...data })),
    save: jest.fn<(entity: Product | unknown[]) => Promise<unknown>>(),
  };
  const dataSource = {
    transaction: jest.fn((work: (manager: EntityManager) => Promise<unknown>) =>
      work(manager as unknown as EntityManager),
    ),
  };
  const service = new AdminProductsService(
    dataSource as unknown as DataSource,
    audit,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    manager.findBy.mockResolvedValue([
      ingredient(FLAVOR_ID, 'Bergamote', IngredientType.ESSENTIAL_OIL),
      ingredient(BASE_ID, 'Thé noir Assam', IngredientType.BASE),
    ]);
    manager.find.mockResolvedValue([]);
    manager.save.mockImplementation((entity) => {
      // Mouvements de stock initiaux (US-005)
      if (Array.isArray(entity)) return Promise.resolve(entity);
      const product = entity;
      return Promise.resolve({
        ...product,
        id: 'new-product',
        createdAt: new Date('2026-11-19T10:00:00Z'),
        updatedAt: new Date('2026-11-19T10:00:00Z'),
        formats: product.formats.map((format, index) => ({
          ...format,
          id: `format-${index}`,
        })),
      });
    });
  });

  it('crée un brouillon complet dans une transaction et trace son auteur', async () => {
    const result = await service.create(dto(), USER_ID);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    // produit, puis stock initial des formats non vides (US-005)
    expect(manager.save).toHaveBeenCalledTimes(2);
    const saved = manager.save.mock.calls[0][0] as Product;
    expect(saved).toMatchObject({
      name: 'Assam Bergamote',
      published: false,
      createdById: USER_ID,
    });
    expect(saved.formats).toHaveLength(2);
    expect(saved.ingredients).toHaveLength(2);
    expect(manager.save.mock.calls[1][0]).toEqual([
      {
        formatId: 'format-0',
        type: StockMovementType.INITIAL,
        delta: 4,
        stockAfter: 4,
        reason: null,
        userId: USER_ID,
      },
    ]);

    expect(result).toMatchObject({
      id: 'new-product',
      published: false,
      createdById: USER_ID,
    });
    // base d'abord, formats du moins cher au plus cher
    expect(result.ingredients.map((item) => item.name)).toEqual([
      'Thé noir Assam',
      'Bergamote',
    ]);
    expect(result.formats.map((format) => format.sku)).toEqual([
      'ASSAM-BAG-50',
      'ASSAM-TIN-150',
    ]);
  });

  it('conserve l’état publié demandé', async () => {
    const result = await service.create(dto({ published: true }), USER_ID);
    expect(result.published).toBe(true);
  });

  it('refuse un ingrédient introuvable sans rien enregistrer', async () => {
    manager.findBy.mockResolvedValue([
      ingredient(BASE_ID, 'Thé noir Assam', IngredientType.BASE),
    ]);
    await expect(service.create(dto(), USER_ID)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('refuse une référence déjà utilisée en désignant le format', async () => {
    manager.find.mockResolvedValue([{ id: 'other', sku: 'ASSAM-BAG-50' }]);
    const error: unknown = await service
      .create(dto(), USER_ID)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'formats.1.sku', constraints: ['unique'] }],
    });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('convertit une violation concurrente de l’unicité en 409', async () => {
    const violation = new QueryFailedError('INSERT', [], {
      code: '23505',
      constraint: 'UQ_product_formats_sku',
    } as unknown as Error);
    manager.save.mockRejectedValue(violation);
    await expect(service.create(dto(), USER_ID)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('laisse remonter les autres erreurs de base', async () => {
    const failure = new QueryFailedError('INSERT', [], {
      code: '23503',
    } as unknown as Error);
    manager.save.mockRejectedValue(failure);
    await expect(service.create(dto(), USER_ID)).rejects.toBe(failure);
  });
});

describe('AdminProductsService.update', () => {
  const PRODUCT_ID = '00000000-0000-4000-8000-0000000000b1';
  const FORMAT_ID = '00000000-0000-4000-8000-0000000000f1';

  const stored = (): Product =>
    ({
      id: PRODUCT_ID,
      name: 'Assam',
      description: null,
      origin: 'Inde',
      typeTea: 'noir',
      image: null,
      howMuchCaffeine: CaffeineLevel.HIGH,
      moment: ConsumptionMoment.MORNING,
      published: true,
      version: 3,
      createdById: USER_ID,
      ingredients: [ingredient(BASE_ID, 'Thé noir Assam', IngredientType.BASE)],
      formats: [
        {
          id: FORMAT_ID,
          sku: 'ASSAM-BAG-50',
          packaging: Packaging.BAG,
          quantity: 50,
          price: 590,
          stock: 4,
        },
      ],
      createdAt: new Date('2026-11-01T10:00:00Z'),
      updatedAt: new Date('2026-11-01T10:00:00Z'),
    }) as unknown as Product;

  const manager = {
    findOne: jest.fn<(entity: unknown, options: unknown) => Promise<unknown>>(),
    findOneOrFail:
      jest.fn<(entity: unknown, options: unknown) => Promise<unknown>>(),
    findBy: jest.fn<(entity: unknown, where: unknown) => Promise<unknown[]>>(),
    find: jest.fn<(entity: unknown, options: unknown) => Promise<unknown[]>>(),
    create: jest.fn((_entity: unknown, data: object) => ({ ...data })),
    save: jest.fn<(entity: { version?: number }) => Promise<unknown>>(),
  };
  const dataSource = {
    transaction: jest.fn((work: (manager: EntityManager) => Promise<unknown>) =>
      work(manager as unknown as EntityManager),
    ),
  };
  const service = new AdminProductsService(
    dataSource as unknown as DataSource,
    audit,
  );
  const update = (body: object) =>
    service.update(PRODUCT_ID, { version: 3, ...body }, USER_ID);

  beforeEach(() => {
    jest.clearAllMocks();
    manager.findOne.mockResolvedValue({ id: PRODUCT_ID, version: 3 });
    manager.findOneOrFail.mockResolvedValue(stored());
    manager.findBy.mockResolvedValue([]);
    manager.find.mockResolvedValue([]);
    manager.save.mockImplementation((entity) => Promise.resolve(entity));
  });

  it('verrouille, modifie le prix, incrémente la version et journalise', async () => {
    const result = await update({
      name: 'Assam Royal',
      formats: [{ id: FORMAT_ID, price: 690 }],
    });

    expect(manager.findOne).toHaveBeenCalledWith(
      Product,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    expect(result).toMatchObject({ name: 'Assam Royal', version: 4 });
    expect(result.formats[0]).toMatchObject({
      sku: 'ASSAM-BAG-50',
      price: 690,
    });
    // produit puis journal, dans la même transaction
    expect(manager.save).toHaveBeenCalledTimes(2);
    expect(manager.save.mock.calls[1][0]).toEqual({
      productId: PRODUCT_ID,
      userId: USER_ID,
      version: 4,
      changes: [
        { field: 'name', from: 'Assam', to: 'Assam Royal' },
        { field: 'formats.ASSAM-BAG-50.price', from: 590, to: 690 },
      ],
    });
  });

  it('ne crée ni version ni journal quand rien ne change', async () => {
    const result = await update({ name: 'Assam' });
    expect(result.version).toBe(3);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('refuse une version périmée sans rien enregistrer', async () => {
    manager.findOne.mockResolvedValue({ id: PRODUCT_ID, version: 4 });
    const error: unknown = await update({ name: 'X' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('renvoie 404 pour un produit inconnu', async () => {
    manager.findOne.mockResolvedValue(null);
    await expect(update({ name: 'X' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each([
    [
      'référence modifiée',
      { formats: [{ id: FORMAT_ID, sku: 'OTHER-SKU' }] },
      'formats.0.sku',
    ],
    [
      'format d’un autre produit',
      { formats: [{ id: '00000000-0000-4000-8000-0000000000f9', price: 1 }] },
      'formats.0.id',
    ],
    [
      'couple conditionnement + grammage répété',
      {
        formats: [
          {
            sku: 'NEW-BAG-50',
            packaging: Packaging.BAG,
            quantity: 50,
            price: 1,
          },
        ],
      },
      'formats',
    ],
  ])('refuse : %s', async (_label, body, field) => {
    const error: unknown = await update(body).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      details: [{ field }],
    });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('refuse une référence de nouveau format déjà utilisée', async () => {
    manager.find.mockResolvedValue([{ id: 'x', sku: 'NEW-TIN-100' }]);
    const error: unknown = await update({
      formats: [
        { id: FORMAT_ID, price: 690 },
        {
          sku: 'NEW-TIN-100',
          packaging: Packaging.TIN,
          quantity: 100,
          price: 1,
        },
      ],
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      details: [{ field: 'formats.1.sku', constraints: ['unique'] }],
    });
  });

  it('refuse de réécrire le stock d’un format existant (US-005)', async () => {
    const error: unknown = await update({
      formats: [{ id: FORMAT_ID, price: 690, stock: 99 }],
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      details: [
        { field: 'formats.0.stock', constraints: ['useStockAdjustment'] },
      ],
    });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('accepte le stock actuel renvoyé tel quel avec le reste du format', async () => {
    const result = await update({
      formats: [{ id: FORMAT_ID, price: 690, stock: 4 }],
    });
    expect(result.formats[0]).toMatchObject({ price: 690, stock: 4 });
  });

  it('ouvre l’historique de stock d’un format ajouté', async () => {
    manager.save.mockImplementation((entity) => {
      const product = entity as Product;
      if (product.formats)
        product.formats.forEach((format) => (format.id ??= 'new-format'));
      return Promise.resolve(entity);
    });
    await update({
      formats: [
        {
          sku: 'NEW-TIN-100',
          packaging: Packaging.TIN,
          quantity: 100,
          price: 1290,
          stock: 7,
        },
      ],
    });
    // produit, journal, puis stock initial du seul nouveau format
    expect(manager.save).toHaveBeenCalledTimes(3);
    expect(manager.save.mock.calls[2][0]).toEqual([
      expect.objectContaining({
        formatId: 'new-format',
        type: StockMovementType.INITIAL,
        delta: 7,
        stockAfter: 7,
      }),
    ]);
  });

  it('refuse un ingrédient inconnu', async () => {
    await expect(update({ ingredientIds: [FLAVOR_ID] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(manager.save).not.toHaveBeenCalled();
  });
});

describe('AdminProductsService.archive (US-082)', () => {
  const PRODUCT_ID = '00000000-0000-4000-8000-0000000000c1';
  const FORMAT_ID = '00000000-0000-4000-8000-0000000000f2';
  const ARCHIVED_AT = new Date('2026-12-10T12:00:00Z');

  const stored = (archived: boolean, version: number): Product =>
    ({
      id: PRODUCT_ID,
      name: 'Assam',
      description: null,
      origin: 'Inde',
      typeTea: 'noir',
      image: null,
      howMuchCaffeine: CaffeineLevel.HIGH,
      moment: ConsumptionMoment.MORNING,
      published: true,
      archived,
      archivedAt: archived ? ARCHIVED_AT : null,
      archivedById: archived ? USER_ID : null,
      version,
      createdById: USER_ID,
      ingredients: [ingredient(BASE_ID, 'Thé noir Assam', IngredientType.BASE)],
      formats: [
        {
          id: FORMAT_ID,
          sku: 'ASSAM-BAG-50',
          packaging: Packaging.BAG,
          quantity: 50,
          price: 590,
          stock: 4,
        },
      ],
      createdAt: new Date('2026-11-01T10:00:00Z'),
      updatedAt: new Date('2026-11-01T10:00:00Z'),
    }) as unknown as Product;

  const manager = {
    findOne: jest.fn<(entity: unknown, options: unknown) => Promise<unknown>>(),
    findOneOrFail:
      jest.fn<(entity: unknown, options: unknown) => Promise<unknown>>(),
    update:
      jest.fn<
        (entity: unknown, where: unknown, values: unknown) => Promise<unknown>
      >(),
    create: jest.fn((_entity: unknown, data: object) => ({ ...data })),
    save: jest.fn((entity: unknown) => Promise.resolve(entity)),
    delete: jest.fn(),
    remove: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn((work: (manager: EntityManager) => Promise<unknown>) =>
      work(manager as unknown as EntityManager),
    ),
  };
  const service = new AdminProductsService(dataSource as unknown as DataSource);

  beforeEach(() => {
    jest.clearAllMocks();
    manager.update.mockResolvedValue({ affected: 1 });
  });

  it('verrouille, archive, incrémente la version et journalise la transition', async () => {
    manager.findOne.mockResolvedValue({
      id: PRODUCT_ID,
      version: 3,
      archived: false,
    });
    manager.findOneOrFail.mockResolvedValue(stored(true, 4));

    const result = await service.archive(PRODUCT_ID, USER_ID);

    expect(manager.findOne).toHaveBeenCalledWith(
      Product,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    const [entity, where, values] = manager.update.mock.calls[0];
    expect(entity).toBe(Product);
    expect(where).toEqual({ id: PRODUCT_ID });
    expect(values).toMatchObject({
      archived: true,
      archivedById: USER_ID,
      version: 4,
    });
    expect((values as { archivedAt: unknown }).archivedAt).toBeInstanceOf(Date);
    expect(manager.save).toHaveBeenCalledWith({
      productId: PRODUCT_ID,
      userId: USER_ID,
      version: 4,
      changes: [{ field: 'archived', from: false, to: true }],
    });
    // rien n'est supprimé : formats et références restent en place
    expect(manager.delete).not.toHaveBeenCalled();
    expect(manager.remove).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      archived: true,
      archivedAt: ARCHIVED_AT,
      archivedById: USER_ID,
      version: 4,
      formats: [{ id: FORMAT_ID, sku: 'ASSAM-BAG-50' }],
    });
  });

  it('est idempotent : un produit déjà archivé ne change pas', async () => {
    manager.findOne.mockResolvedValue({
      id: PRODUCT_ID,
      version: 4,
      archived: true,
    });
    manager.findOneOrFail.mockResolvedValue(stored(true, 4));

    const result = await service.archive(PRODUCT_ID, USER_ID);

    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
    expect(result).toMatchObject({ archived: true, version: 4 });
  });

  it('renvoie 404 pour un produit inconnu sans rien écrire', async () => {
    manager.findOne.mockResolvedValue(null);
    await expect(service.archive(PRODUCT_ID, USER_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });
});
