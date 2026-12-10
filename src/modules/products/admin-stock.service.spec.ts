import { jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { AdminStockService } from './admin-stock.service';
import { Availability } from './availability/availability';
import { ProductFormat } from './entities/product-format.entity';
import { StockMovementType } from './enums/stock-movement-type.enum';

const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const PRODUCT_ID = '00000000-0000-4000-8000-0000000000b1';
const FORMAT_ID = '00000000-0000-4000-8000-0000000000f1';

describe('AdminStockService.adjust', () => {
  const query = {
    select: jest.fn(() => query),
    where: jest.fn(() => query),
    andWhere: jest.fn(() => query),
    setLock: jest.fn(() => query),
    getOne: jest.fn<() => Promise<unknown>>(),
  };
  const manager = {
    createQueryBuilder: jest.fn(() => query),
    update: jest.fn<() => Promise<unknown>>(),
    create: jest.fn((_entity: unknown, data: object) => ({ ...data })),
    save: jest.fn((entity: object) =>
      Promise.resolve({
        ...entity,
        id: 'movement-1',
        createdAt: new Date('2026-12-10T09:00:00Z'),
      }),
    ),
  };
  const dataSource = {
    transaction: jest.fn((work: (manager: EntityManager) => Promise<unknown>) =>
      work(manager as unknown as EntityManager),
    ),
  };
  const service = new AdminStockService(dataSource as unknown as DataSource);
  const adjust = (delta: number, extra: object = {}) =>
    service.adjust(
      PRODUCT_ID,
      FORMAT_ID,
      { delta, reason: 'Inventaire', ...extra },
      USER_ID,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    query.getOne.mockResolvedValue({ id: FORMAT_ID, sku: 'ASB-BAG', stock: 3 });
  });

  it('verrouille le format du produit, écrit le stock et journalise le mouvement', async () => {
    const result = await adjust(-1);

    expect(manager.createQueryBuilder).toHaveBeenCalledWith(
      ProductFormat,
      'format',
    );
    expect(query.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(query.andWhere).toHaveBeenCalledWith(expect.any(String), {
      productId: PRODUCT_ID,
    });
    expect(manager.update).toHaveBeenCalledWith(
      ProductFormat,
      { id: FORMAT_ID },
      { stock: 2 },
    );
    expect(manager.save).toHaveBeenCalledWith({
      formatId: FORMAT_ID,
      type: StockMovementType.ADJUSTMENT,
      delta: -1,
      stockAfter: 2,
      reason: 'Inventaire',
      userId: USER_ID,
    });
    expect(result).toMatchObject({
      productId: PRODUCT_ID,
      formatId: FORMAT_ID,
      sku: 'ASB-BAG',
      stock: 2,
      availability: Availability.LOW_STOCK,
      isOrderable: true,
      movement: { id: 'movement-1', delta: -1, stockAfter: 2 },
    });
  });

  it('accepte une sortie qui amène exactement à la rupture', async () => {
    const result = await adjust(-3);
    expect(result).toMatchObject({
      stock: 0,
      availability: Availability.OUT_OF_STOCK,
      isOrderable: false,
    });
  });

  it('accepte une entrée de stock et recalcule la disponibilité', async () => {
    query.getOne.mockResolvedValue({ id: FORMAT_ID, sku: 'ASB-BAG', stock: 0 });
    const result = await adjust(20);
    expect(result).toMatchObject({
      stock: 20,
      availability: Availability.IN_STOCK,
      isOrderable: true,
    });
  });

  it('refuse une sortie supérieure au stock sans rien écrire', async () => {
    const error: unknown = await adjust(-4).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'OUT_OF_STOCK',
    });
    expect(manager.update).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('refuse un stock résultant au-delà du maximum', async () => {
    query.getOne.mockResolvedValue({
      id: FORMAT_ID,
      sku: 'ASB-BAG',
      stock: 999_999,
    });
    await expect(adjust(2)).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('refuse si le stock attendu a changé entre-temps', async () => {
    const error: unknown = await adjust(5, { expectedStock: 10 }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'STOCK_CONFLICT',
    });
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('applique l’ajustement quand le stock attendu est à jour', async () => {
    const result = await adjust(5, { expectedStock: 3 });
    expect(result.stock).toBe(8);
  });

  it('renvoie 404 pour un format absent ou d’un autre produit', async () => {
    query.getOne.mockResolvedValue(null);
    await expect(adjust(1)).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.update).not.toHaveBeenCalled();
  });
});

describe('AdminStockService.findMovements', () => {
  const manager = {
    existsBy: jest.fn<() => Promise<boolean>>(),
    find: jest.fn<() => Promise<unknown[]>>(),
  };
  const service = new AdminStockService({
    manager,
  } as unknown as DataSource);

  beforeEach(() => jest.clearAllMocks());

  it('lit les mouvements du format, les plus récents d’abord', async () => {
    manager.existsBy.mockResolvedValue(true);
    manager.find.mockResolvedValue([]);
    await service.findMovements(PRODUCT_ID, FORMAT_ID);
    expect(manager.existsBy).toHaveBeenCalledWith(ProductFormat, {
      id: FORMAT_ID,
      product: { id: PRODUCT_ID },
    });
    expect(manager.find).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        where: { formatId: FORMAT_ID },
        order: { createdAt: 'DESC', id: 'DESC' },
        take: 100,
      }),
    );
  });

  it('renvoie 404 pour un format d’un autre produit', async () => {
    manager.existsBy.mockResolvedValue(false);
    await expect(
      service.findMovements(PRODUCT_ID, FORMAT_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(manager.find).not.toHaveBeenCalled();
  });
});
