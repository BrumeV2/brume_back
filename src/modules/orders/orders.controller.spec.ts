import { jest } from '@jest/globals';
import type { User } from '../users/entities/user.entity';
import { OrdersController } from './orders.controller';
import type { OrdersService } from './orders.service';

describe('OrdersController', () => {
  const user = { id: '11111111-1111-4111-8111-111111111111' } as User;
  const service = {
    list: jest.fn(() => Promise.resolve({ data: [], meta: {} })),
    get: jest.fn(() => Promise.resolve({})),
  };
  const controller = new OrdersController(service as unknown as OrdersService);

  it('lists the orders of the session user only', async () => {
    await controller.list(user, { page: 2, limit: 5 });
    expect(service.list).toHaveBeenCalledWith(user.id, { page: 2, limit: 5 });
  });

  it('reads a detail scoped to the session user', async () => {
    await controller.get('d0000000-0000-4000-8000-000000000001', user);
    expect(service.get).toHaveBeenCalledWith(
      'd0000000-0000-4000-8000-000000000001',
      user.id,
    );
  });
});
