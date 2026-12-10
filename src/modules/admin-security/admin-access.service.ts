import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, IsNull, Not } from 'typeorm';
import { Session } from '../auth/entities/session.entity';
import { AccountStatus, Role, User } from '../users/entities/user.entity';
import { AdminAuditService } from './admin-audit.service';
import type {
  AdminAccessChangeResponseDto,
  AdminAccountSummaryDto,
} from './dto/admin-access.dto';
import type { AuditActorType } from './entities/admin-audit-log.entity';

export interface AdminActorContext {
  actorId: string | null;
  actorType: AuditActorType;
  requestId?: string | null;
}

@Injectable()
export class AdminAccessService {
  private readonly logger = new Logger(AdminAccessService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AdminAuditService,
  ) {}

  async listAdmins(): Promise<AdminAccountSummaryDto[]> {
    const admins = await this.dataSource.manager.find(User, {
      where: { role: Role.ADMIN },
      order: { createdAt: 'ASC' },
    });
    return admins.map((user) => ({
      id: user.id,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt.toISOString(),
    }));
  }

  async grantAdminById(
    targetUserId: string,
    actor: AdminActorContext,
  ): Promise<AdminAccessChangeResponseDto> {
    return this.dataSource.transaction(async (manager) => {
      const target = await manager.findOne(User, {
        where: { id: targetUserId },
        lock: { mode: 'pessimistic_write' },
      });
      return this.applyGrant(manager, target, actor);
    });
  }

  async grantAdminByEmail(
    email: string,
    actor: AdminActorContext = { actorId: null, actorType: 'CLI_SYSTEM' },
  ): Promise<AdminAccessChangeResponseDto> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Adresse email obligatoire.',
      });
    }

    return this.dataSource.transaction(async (manager) => {
      const target = await manager
        .getRepository(User)
        .createQueryBuilder('u')
        .where('lower(u.email) = :email', { email: normalizedEmail })
        .setLock('pessimistic_write')
        .getOne();
      return this.applyGrant(manager, target, actor);
    });
  }

  async revokeAdminById(
    targetUserId: string,
    actor: AdminActorContext,
  ): Promise<AdminAccessChangeResponseDto> {
    return this.dataSource.transaction(async (manager) => {
      const target = await manager.findOne(User, {
        where: { id: targetUserId },
        lock: { mode: 'pessimistic_write' },
      });
      return this.applyRevoke(manager, target, actor);
    });
  }

  async revokeAdminByEmail(
    email: string,
    actor: AdminActorContext = { actorId: null, actorType: 'CLI_SYSTEM' },
  ): Promise<AdminAccessChangeResponseDto> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Adresse email obligatoire.',
      });
    }

    return this.dataSource.transaction(async (manager) => {
      const target = await manager
        .getRepository(User)
        .createQueryBuilder('u')
        .where('lower(u.email) = :email', { email: normalizedEmail })
        .setLock('pessimistic_write')
        .getOne();
      return this.applyRevoke(manager, target, actor);
    });
  }

  private async applyGrant(
    manager: EntityManager,
    target: User | null,
    actor: AdminActorContext,
  ): Promise<AdminAccessChangeResponseDto> {
    if (!target) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Utilisateur introuvable.',
      });
    }
    if (target.status !== AccountStatus.ACTIVE) {
      throw new ConflictException({
        code: 'ACCOUNT_BLOCKED',
        message:
          'Impossible d attribuer les droits administrateur a un compte bloque.',
      });
    }

    const previousRole = target.role;
    if (previousRole !== Role.ADMIN) {
      await manager.update(User, { id: target.id }, { role: Role.ADMIN });
      await this.audit.record(
        {
          actorId: actor.actorId,
          actorType: actor.actorType,
          action: 'ADMIN_ROLE_GRANTED',
          resourceType: 'admin_access',
          resourceId: target.id,
          metadata: {
            previousRole,
            newRole: Role.ADMIN,
          },
          requestId: actor.requestId ?? null,
        },
        manager,
      );
      this.logger.log(
        JSON.stringify({
          event: 'ADMIN_ROLE_GRANTED',
          actorId: actor.actorId,
          actorType: actor.actorType,
          targetUserId: target.id,
          message: 'Droits administrateur attribues',
        }),
      );
    }

    return {
      userId: target.id,
      previousRole,
      role: Role.ADMIN,
      revokedSessionsCount: 0,
    };
  }

  private async applyRevoke(
    manager: EntityManager,
    target: User | null,
    actor: AdminActorContext,
  ): Promise<AdminAccessChangeResponseDto> {
    if (!target) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Utilisateur introuvable.',
      });
    }
    if (target.role !== Role.ADMIN) {
      throw new ConflictException({
        code: 'NOT_AN_ADMIN',
        message: 'Ce compte ne dispose pas des droits administrateur.',
      });
    }

    const remainingActiveAdmins = await manager.count(User, {
      where: {
        role: Role.ADMIN,
        status: AccountStatus.ACTIVE,
        id: Not(target.id),
      },
    });
    if (remainingActiveAdmins < 1) {
      this.logger.warn(
        JSON.stringify({
          event: 'ADMIN_ROLE_REVOKE_REJECTED',
          reason: 'LAST_ADMIN_PROTECTED',
          actorId: actor.actorId,
          targetUserId: target.id,
          message: 'Refus de revocation : dernier administrateur actif protege',
        }),
      );
      throw new ConflictException({
        code: 'LAST_ADMIN_PROTECTED',
        message:
          'Impossible de revoquer le dernier administrateur actif du back-office.',
      });
    }

    await manager.update(User, { id: target.id }, { role: Role.CUSTOMER });
    const revokeResult = await manager.update(
      Session,
      { userId: target.id, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    const revokedSessionsCount = revokeResult.affected ?? 0;

    await this.audit.record(
      {
        actorId: actor.actorId,
        actorType: actor.actorType,
        action: 'ADMIN_ROLE_REVOKED',
        resourceType: 'admin_access',
        resourceId: target.id,
        metadata: {
          previousRole: Role.ADMIN,
          newRole: Role.CUSTOMER,
          revokedSessionsCount,
        },
        requestId: actor.requestId ?? null,
      },
      manager,
    );

    this.logger.warn(
      JSON.stringify({
        event: 'ADMIN_ROLE_REVOKED',
        actorId: actor.actorId,
        actorType: actor.actorType,
        targetUserId: target.id,
        revokedSessionsCount,
        message: 'Droits administrateur revoques et sessions invalidees',
      }),
    );

    return {
      userId: target.id,
      previousRole: Role.ADMIN,
      role: Role.CUSTOMER,
      revokedSessionsCount,
    };
  }
}
