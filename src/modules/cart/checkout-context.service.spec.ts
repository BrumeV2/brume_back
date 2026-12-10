import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { CheckoutContextService } from './checkout-context.service';
import type { Checkout } from './entities/checkout.entity';

describe('Checkout cleanup lifecycle', () => {
  const query = jest.fn<() => Promise<{ id: string }[]>>();
  const repository = { query } as unknown as Repository<Checkout>;
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    query.mockReset();
  });
  it('runs on startup and periodically, shares in-flight work and stops on shutdown', async () => {
    jest.useFakeTimers();
    query.mockResolvedValue([]);
    const service = new CheckoutContextService(repository, new ConfigService());
    await service.onModuleInit();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]).toEqual([expect.any(String), [86400]]);
    await jest.advanceTimersByTimeAsync(600000);
    expect(query).toHaveBeenCalledTimes(2);
    let release!: (value: { id: string }[]) => void;
    query.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const first = service.purgeExpired();
    expect(service.purgeExpired()).toBe(first);
    let stopped = false;
    const stopping = service.onModuleDestroy().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    release([]);
    await stopping;
    await jest.advanceTimersByTimeAsync(600000);
    expect(query).toHaveBeenCalledTimes(3);
  });
  it('logs only a safe code and retries a failed background purge', async () => {
    jest.useFakeTimers();
    query
      .mockRejectedValueOnce(new Error('private address and secret'))
      .mockResolvedValue([]);
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const service = new CheckoutContextService(repository, new ConfigService());
    await service.onModuleInit();
    expect(log).toHaveBeenCalledWith('CHECKOUT_CLEANUP_DATABASE_ERROR');
    await jest.advanceTimersByTimeAsync(600000);
    expect(query).toHaveBeenCalledTimes(2);
    await service.onModuleDestroy();
  });
  it.each([
    { CHECKOUT_RETENTION_SECONDS: '' },
    { CHECKOUT_RETENTION_SECONDS: '-1' },
    { CHECKOUT_RETENTION_SECONDS: 'NaN' },
    { CHECKOUT_RETENTION_SECONDS: '31536001' },
    { CHECKOUT_CLEANUP_INTERVAL_SECONDS: '0' },
    { CHECKOUT_CLEANUP_INTERVAL_SECONDS: '86401' },
  ])('rejects invalid cleanup policy (%j)', (env) => {
    expect(
      () => new CheckoutContextService(repository, new ConfigService(env)),
    ).toThrow();
  });
});

describe('Checkout context versioning (US-027 shipping invalidation)', () => {
  const line = (formatId: string, quantity = 1) =>
    ({
      id: 'line-1',
      itemType: 'format',
      formatId,
      sku: 'SKU',
      productName: 'Thé',
      productSlug: 'the',
      variantLabel: '100 g',
      unitPriceCents: 1000,
      quantity,
      lineTotalCents: 1000 * quantity,
      availability: 'IN_STOCK',
      ageRestricted: false,
    }) as const;
  const params = (items: ReturnType<typeof line>[]) => ({
    cartId: 'user:u',
    status: 'valid' as const,
    itemsCount: items.reduce((n, i) => n + i.quantity, 0),
    itemsTotalCents: items.reduce((n, i) => n + i.lineTotalCents, 0),
    items: [...items],
    warnings: [],
    discrepancies: [],
  });
  const service = () =>
    new CheckoutContextService(
      {} as unknown as Repository<Checkout>,
      new ConfigService(),
    );
  it('keeps the version for an identical cart', () => {
    const s = service();
    const first = s.createOrUpdateContext(params([line('a')]));
    expect(s.createOrUpdateContext(params([line('a')])).version).toBe(
      first.version,
    );
  });
  it('bumps the version when a variant is swapped at the same price and count', () => {
    const s = service();
    const first = s.createOrUpdateContext(params([line('a')]));
    const next = s.createOrUpdateContext(params([line('b')]));
    expect(next.version).toBe(first.version + 1);
    expect(next.items[0].formatId).toBe('b');
  });
});
