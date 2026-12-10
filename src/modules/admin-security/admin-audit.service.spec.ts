import { jest } from '@jest/globals';
import type { Repository } from 'typeorm';
import { AdminAuditService } from './admin-audit.service';
import { AUDIT_REDACTED } from './audit-sanitizer';
import type { AdminAuditLog } from './entities/admin-audit-log.entity';

describe('AdminAuditService', () => {
  it('consigne auteur, date, objet et filtre les secrets de paiement avant sauvegarde', async () => {
    const createdAt = new Date('2026-12-10T11:30:00.000Z');
    const savedRow = {
      id: 'audit-1',
      createdAt,
      actorId: 'admin-uuid',
      actorType: 'ADMIN',
      action: 'REFUND_CREATED',
      resourceType: 'refund',
      resourceId: 'order-uuid-42',
      metadata: {
        amountCents: 2490,
        clientSecret: AUDIT_REDACTED,
        cardNumber: AUDIT_REDACTED,
      },
      requestId: 'req-123',
    } as unknown as AdminAuditLog;

    const repo = {
      create: jest.fn((data: Record<string, unknown>) => ({
        ...data,
        id: 'audit-1',
        createdAt,
      })),
      save: jest
        .fn<(row: AdminAuditLog) => Promise<AdminAuditLog>>()
        .mockResolvedValue(savedRow),
    } as unknown as Repository<AdminAuditLog>;

    const service = new AdminAuditService(repo);
    const result = await service.record({
      actorId: 'admin-uuid',
      action: 'REFUND_CREATED',
      resourceType: 'refund',
      resourceId: 'order-uuid-42',
      metadata: {
        amountCents: 2490,
        clientSecret: 'pi_123_secret_xyz',
        cardNumber: '4242 4242 4242 4242',
      },
      requestId: 'req-123',
    });

    const createPayload = (repo.create as jest.Mock).mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(createPayload).toMatchObject({
      actorId: 'admin-uuid',
      actorType: 'ADMIN',
      action: 'REFUND_CREATED',
      resourceType: 'refund',
      resourceId: 'order-uuid-42',
      requestId: 'req-123',
      metadata: {
        amountCents: 2490,
        clientSecret: AUDIT_REDACTED,
        cardNumber: AUDIT_REDACTED,
      },
    });
    expect(result.createdAt).toEqual(createdAt);
  });
});
