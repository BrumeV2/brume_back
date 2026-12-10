import { jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { Session } from '../auth/entities/session.entity';
import { AccountStatus, Role, User } from '../users/entities/user.entity';
import { AdminAccessService } from './admin-access.service';
import type { AdminAuditService } from './admin-audit.service';

describe('AdminAccessService (T-005 — acces initial et revocation)', () => {
  const TARGET_ID = '00000000-0000-4000-8000-000000000022';
  const ACTOR_ID = '00000000-0000-4000-8000-000000000011';

  function buildFixture() {
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn<() => Promise<User | null>>(),
    };
    const manager = {
      findOne: jest.fn<() => Promise<User | null>>(),
      count: jest.fn<() => Promise<number>>(),
      update: jest
        .fn<() => Promise<{ affected: number }>>()
        .mockResolvedValue({ affected: 2 }),
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      }),
    };
    const dataSource = {
      transaction: jest.fn(
        async (callback: (em: EntityManager) => Promise<unknown>) =>
          callback(manager as unknown as EntityManager),
      ),
    } as unknown as DataSource;
    const recordSpy = jest
      .fn<() => Promise<unknown>>()
      .mockResolvedValue({ id: 'audit-1' });
    const audit = {
      record: recordSpy,
    } as unknown as AdminAuditService;

    return {
      service: new AdminAccessService(dataSource, audit),
      manager,
      queryBuilder,
      recordSpy,
    };
  }

  it('attribue le role ADMIN par email (bootstrap CLI) et consigne dans le journal d audit', async () => {
    const { service, queryBuilder, manager, recordSpy } = buildFixture();
    queryBuilder.getOne.mockResolvedValue({
      id: TARGET_ID,
      role: Role.CUSTOMER,
      status: AccountStatus.ACTIVE,
    } as User);

    const result = await service.grantAdminByEmail('Admin@Brume.FR');

    expect(result).toEqual({
      userId: TARGET_ID,
      previousRole: Role.CUSTOMER,
      role: Role.ADMIN,
      revokedSessionsCount: 0,
    });
    expect(manager.update).toHaveBeenCalledWith(
      User,
      { id: TARGET_ID },
      { role: Role.ADMIN },
    );
    expect(recordSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: null,
        actorType: 'CLI_SYSTEM',
        action: 'ADMIN_ROLE_GRANTED',
        resourceType: 'admin_access',
        resourceId: TARGET_ID,
      }),
      manager,
    );
  });

  it('refuse d attribuer le role ADMIN a un compte bloque', async () => {
    const { service, manager } = buildFixture();
    manager.findOne.mockResolvedValue({
      id: TARGET_ID,
      role: Role.CUSTOMER,
      status: AccountStatus.BLOCKED,
    } as User);

    await expect(
      service.grantAdminById(TARGET_ID, {
        actorId: ACTOR_ID,
        actorType: 'ADMIN',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('revoque un administrateur, invalide immediatement toutes ses sessions et consigne l audit', async () => {
    const { service, manager, recordSpy } = buildFixture();
    manager.findOne.mockResolvedValue({
      id: TARGET_ID,
      role: Role.ADMIN,
      status: AccountStatus.ACTIVE,
    } as User);
    manager.count.mockResolvedValue(1); // un autre admin actif existe

    const result = await service.revokeAdminById(TARGET_ID, {
      actorId: ACTOR_ID,
      actorType: 'ADMIN',
      requestId: 'req-revoke-1',
    });

    expect(result).toEqual({
      userId: TARGET_ID,
      previousRole: Role.ADMIN,
      role: Role.CUSTOMER,
      revokedSessionsCount: 2,
    });
    expect(manager.update).toHaveBeenNthCalledWith(
      1,
      User,
      { id: TARGET_ID },
      { role: Role.CUSTOMER },
    );
    const sessionUpdateCall = manager.update.mock.calls[1] as unknown[];
    expect(sessionUpdateCall[0]).toBe(Session);
    expect(sessionUpdateCall[1]).toEqual(
      expect.objectContaining({ userId: TARGET_ID }),
    );
    expect(
      (sessionUpdateCall[2] as { revokedAt?: unknown }).revokedAt,
    ).toBeInstanceOf(Date);
    expect(recordSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: ACTOR_ID,
        action: 'ADMIN_ROLE_REVOKED',
        resourceType: 'admin_access',
        resourceId: TARGET_ID,
        metadata: {
          previousRole: Role.ADMIN,
          newRole: Role.CUSTOMER,
          revokedSessionsCount: 2,
        },
      }),
      manager,
    );
  });

  it('protege le dernier administrateur actif contre toute revocation', async () => {
    const { service, manager, recordSpy } = buildFixture();
    manager.findOne.mockResolvedValue({
      id: TARGET_ID,
      role: Role.ADMIN,
      status: AccountStatus.ACTIVE,
    } as User);
    manager.count.mockResolvedValue(0);

    await expect(
      service.revokeAdminById(TARGET_ID, {
        actorId: ACTOR_ID,
        actorType: 'ADMIN',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(manager.update).not.toHaveBeenCalled();
    expect(recordSpy).not.toHaveBeenCalled();
  });

  it('renvoie 404 si l utilisateur cible n existe pas', async () => {
    const { service, manager } = buildFixture();
    manager.findOne.mockResolvedValue(null);

    await expect(
      service.revokeAdminById(TARGET_ID, {
        actorId: ACTOR_ID,
        actorType: 'ADMIN',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
