import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import {
  CancellationReason,
  OrderProductType,
  OrderStatus,
} from './enums/order.enums';
import { OrdersService, toOrder, toSummary } from './orders.service';

const ALICE = '11111111-1111-4111-8111-111111111111';
const ORDER_ID = 'd0000000-0000-4000-8000-000000000001';

/** Query builder fluide : enregistre chaque appel et résout les lectures fournies. */
function fakeBuilder(rows: unknown[], total: number) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of [
    'where',
    'select',
    'addSelect',
    'orderBy',
    'addOrderBy',
    'offset',
    'limit',
    'from',
  ])
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      // Sous-requête itemsCount : exécuter le callback sur le même builder.
      if (method === 'addSelect' && typeof args[0] === 'function')
        (args[0] as (b: unknown) => unknown)(builder);
      return builder;
    };
  builder.clone = () => builder;
  builder.getRawMany = jest.fn(() => Promise.resolve(rows));
  builder.getCount = jest.fn(() => Promise.resolve(total));
  return { builder, calls };
}

function serviceWith(repository: Partial<Repository<Order>>) {
  return new OrdersService(repository as Repository<Order>);
}

function frozenOrder(overrides: Partial<Order> = {}): Order {
  const item: OrderItem = {
    id: 'd1000000-0000-4000-8000-000000000001',
    orderId: ORDER_ID,
    lineNumber: 1,
    formatId: null,
    productName: 'Earl Grey Impérial',
    variantLabel: '100 g',
    sku: 'EG-100G',
    productType: OrderProductType.TEA,
    unitPriceCents: 1290,
    vatRateBps: 550,
    quantity: 2,
    lineTotalCents: 2580,
    ageRestricted: false,
    components: null,
    imageUrl: null,
  };
  return Object.assign(new Order(), {
    id: ORDER_ID,
    number: 'BR-2026-000001',
    userId: ALICE,
    status: OrderStatus.PAID,
    currency: 'EUR',
    itemsTotalCents: 2580,
    discountCents: 0,
    shippingCents: 590,
    totalCents: 3170,
    vatBreakdown: [
      { rateBps: 550, baseCents: 3005, vatCents: 165, totalCents: 3170 },
    ],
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
    ageDeclaredAt: null,
    reservationExpiresAt: new Date('2026-10-09T15:00:00.000Z'),
    paidAt: new Date('2026-10-09T14:32:10.000Z'),
    cancelledAt: null,
    cancellationReason: null,
    refundedCents: 0,
    createdAt: new Date('2026-10-09T14:30:00.000Z'),
    updatedAt: new Date('2026-10-09T14:32:10.000Z'),
    items: [item],
    ...overrides,
  });
}

describe('OrdersService.list (US-050)', () => {
  it('filters by the session owner, sorts newest first with an id tiebreak and paginates', async () => {
    const { builder, calls } = fakeBuilder(
      [
        {
          id: ORDER_ID,
          number: 'BR-2026-000002',
          status: OrderStatus.SHIPPED,
          totalCents: 4660,
          itemsCount: 3,
          createdAt: new Date('2026-11-02T10:00:00.000Z'),
        },
      ],
      21,
    );
    const createQueryBuilder = jest.fn(() => builder);
    const page = await serviceWith({
      createQueryBuilder: createQueryBuilder as never,
    }).list(ALICE, { page: 2, limit: 10 });

    expect(calls).toContainEqual({
      method: 'where',
      args: ['o.userId = :userId', { userId: ALICE }],
    });
    const order = calls.filter((c) => c.method.endsWith('rderBy'));
    expect(order.map((c) => c.args)).toEqual([
      ['o.createdAt', 'DESC'],
      ['o.id', 'DESC'],
    ]);
    expect(calls).toContainEqual({ method: 'offset', args: [10] });
    expect(calls).toContainEqual({ method: 'limit', args: [10] });
    expect(page).toEqual({
      data: [
        {
          id: ORDER_ID,
          number: 'BR-2026-000002',
          status: 'SHIPPED',
          totalCents: 4660,
          itemsCount: 3,
          createdAt: '2026-11-02T10:00:00.000Z',
        },
      ],
      meta: { page: 2, limit: 10, total: 21, totalPages: 3 },
    });
  });

  it('returns an explicit empty page (not an error) when the customer has no order', async () => {
    const { builder } = fakeBuilder([], 0);
    const page = await serviceWith({
      createQueryBuilder: (() => builder) as never,
    }).list(ALICE, { page: 1, limit: 20 });
    expect(page).toEqual({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('propagates a database failure instead of answering with an empty history', async () => {
    const { builder } = fakeBuilder([], 0);
    builder.getRawMany = () => Promise.reject(new Error('connection refused'));
    await expect(
      serviceWith({ createQueryBuilder: (() => builder) as never }).list(
        ALICE,
        { page: 1, limit: 20 },
      ),
    ).rejects.toThrow('connection refused');
  });
});

describe('OrdersService.get', () => {
  it('looks the order up by id AND owner, with items in line order', async () => {
    const findOne = jest.fn(() => Promise.resolve(frozenOrder()));
    const order = await serviceWith({ findOne }).get(ORDER_ID, ALICE);
    expect(findOne).toHaveBeenCalledWith({
      where: { id: ORDER_ID, userId: ALICE },
      relations: { items: true },
      order: { items: { lineNumber: 'ASC' } },
    });
    expect(order.id).toBe(ORDER_ID);
  });

  it('answers 404 for an order of another customer or an unknown id', async () => {
    const findOne = jest.fn(() => Promise.resolve(null));
    await expect(
      serviceWith({ findOne }).get(ORDER_ID, ALICE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('order mapping', () => {
  it('converts raw summary rows (pg strings/dates) to contract types', () => {
    expect(
      toSummary({
        id: ORDER_ID,
        number: 'BR-2026-000001',
        status: OrderStatus.PAID,
        totalCents: '4660' as unknown as number,
        itemsCount: '3' as unknown as number,
        createdAt: '2026-10-09T14:30:00.000Z' as unknown as Date,
      }),
    ).toEqual({
      id: ORDER_ID,
      number: 'BR-2026-000001',
      status: 'PAID',
      totalCents: 4660,
      itemsCount: 3,
      createdAt: '2026-10-09T14:30:00.000Z',
    });
  });

  it('exposes only frozen data and hides the reservation once paid', () => {
    const dto = toOrder(frozenOrder());
    expect(dto).toMatchObject({
      currency: 'EUR',
      shippingMethod: { code: 'HOME', name: 'Livraison à domicile' },
      reservationExpiresAt: null,
      paidAt: '2026-10-09T14:32:10.000Z',
      shipment: null,
      createdAt: '2026-10-09T14:30:00.000Z',
    });
    expect(dto.items[0]).toEqual({
      id: 'd1000000-0000-4000-8000-000000000001',
      sku: 'EG-100G',
      productName: 'Earl Grey Impérial',
      variantLabel: '100 g',
      productType: 'TEA',
      unitPriceCents: 1290,
      vatRateBps: 550,
      quantity: 2,
      lineTotalCents: 2580,
      imageUrl: null,
      components: null,
    });
    expect(dto).not.toHaveProperty('userId');
    expect(dto.items[0]).not.toHaveProperty('formatId');
  });

  it('shows the reservation deadline while awaiting payment and the cancellation reason', () => {
    expect(
      toOrder(
        frozenOrder({ status: OrderStatus.PENDING_PAYMENT, paidAt: null }),
      ).reservationExpiresAt,
    ).toBe('2026-10-09T15:00:00.000Z');
    const cancelled = toOrder(
      frozenOrder({
        status: OrderStatus.CANCELLED,
        paidAt: null,
        cancelledAt: new Date('2026-10-09T15:00:01.000Z'),
        cancellationReason: CancellationReason.PAYMENT_EXPIRED,
      }),
    );
    expect(cancelled).toMatchObject({
      cancelledAt: '2026-10-09T15:00:01.000Z',
      cancellationReason: 'PAYMENT_EXPIRED',
      reservationExpiresAt: null,
    });
  });
});
