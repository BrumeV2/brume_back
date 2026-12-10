import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { Session } from '../auth/entities/session.entity';
import { AccountStatus, Role, User } from '../users/entities/user.entity';
import { AdminAuditService } from './admin-audit.service';
import type {
  AdminAccessChangeResponseDto,
  AdminAccountSummaryDto,
} from './dto/admin-access.dto';

type Target = { id: string } | { email: string };

export interface AdminActor {
  // null : commande lancée sur le serveur
  actorId: string | null;
  requestId?: string;
}

@Injectable()
export class AdminAccessService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AdminAuditService,
  ) {}

  listAdmins(): Promise<AdminAccountSummaryDto[]> {
    return this.dataSource.manager.find(User, {
      select: { id: true, role: true, status: true, createdAt: true },
      where: { role: Role.ADMIN },
      order: { createdAt: 'ASC' },
    });
  }

  grant(
    where: Target,
    actor: AdminActor,
  ): Promise<AdminAccessChangeResponseDto> {
    return this.dataSource.transaction(async (manager) => {
      const { id, role: previousRole, status } = await lockUser(manager, where);
      if (status !== AccountStatus.ACTIVE)
        throw new ConflictException({
          code: 'ACCOUNT_BLOCKED',
          message: 'Impossible de promouvoir un compte bloqué.',
        });
      if (previousRole !== Role.ADMIN) {
        await manager.update(User, { id }, { role: Role.ADMIN });
        await this.audit.record(
          {
            ...actor,
            action: 'ADMIN_ROLE_GRANTED',
            resourceType: 'admin_access',
            resourceId: id,
            metadata: { previousRole, newRole: Role.ADMIN },
          },
          manager,
        );
      }
      return {
        userId: id,
        previousRole,
        role: Role.ADMIN,
        revokedSessionsCount: 0,
      };
    });
  }

  revoke(
    where: Target,
    actor: AdminActor,
  ): Promise<AdminAccessChangeResponseDto> {
    return this.dataSource.transaction(async (manager) => {
      // Verrouille les admins avant de compter : deux révocations simultanées
      // ne doivent pas laisser le back-office sans administrateur.
      const activeAdmins = await manager.find(User, {
        where: { role: Role.ADMIN, status: AccountStatus.ACTIVE },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      const { id, role: previousRole } = await lockUser(manager, where);
      if (previousRole !== Role.ADMIN)
        throw new ConflictException({
          code: 'NOT_AN_ADMIN',
          message: 'Ce compte ne dispose pas des droits administrateur.',
        });
      if (!activeAdmins.some((admin) => admin.id !== id))
        throw new ConflictException({
          code: 'LAST_ADMIN_PROTECTED',
          message: 'Impossible de révoquer le dernier administrateur actif.',
        });

      await manager.update(User, { id }, { role: Role.CUSTOMER });
      const { affected } = await manager.update(
        Session,
        { userId: id, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
      const revokedSessionsCount = affected ?? 0;
      await this.audit.record(
        {
          ...actor,
          action: 'ADMIN_ROLE_REVOKED',
          resourceType: 'admin_access',
          resourceId: id,
          metadata: {
            previousRole,
            newRole: Role.CUSTOMER,
            revokedSessionsCount,
          },
        },
        manager,
      );
      return {
        userId: id,
        previousRole,
        role: Role.CUSTOMER,
        revokedSessionsCount,
      };
    });
  }
}

async function lockUser(manager: EntityManager, where: Target): Promise<User> {
  const user = await manager.findOne(User, {
    where,
    lock: { mode: 'pessimistic_write' },
  });
  if (!user)
    throw new NotFoundException({
      code: 'NOT_FOUND',
      message: 'Utilisateur introuvable.',
    });
  return user;
}
