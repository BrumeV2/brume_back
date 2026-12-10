import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../../modules/auth/session.guard';
import { AccountStatus } from '../../modules/users/entities/user.entity';
import { REQUIRED_PERMISSIONS } from '../decorators/permissions.decorator';
import { AdminPermission, hasPermissions } from '../security/admin-permissions';

/**
 * Controle fin des droits back-office apres SessionGuard.
 * Verifie que le compte est actif et possede toutes les permissions declarees
 * via @RequirePermissions(...).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = new Logger(PermissionsGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<
      AdminPermission[] | undefined
    >(REQUIRED_PERMISSIONS, [context.getHandler(), context.getClass()]);
    if (!required?.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    const isActive = !user?.status || user.status === AccountStatus.ACTIVE;

    if (user && isActive && hasPermissions(user.role, required)) {
      return true;
    }

    this.logger.warn(
      JSON.stringify({
        event: 'ADMIN_PERMISSION_DENIED',
        actorId: user?.id ?? null,
        role: user?.role ?? null,
        requiredPermissions: required,
        message: 'Acces refuse : droits administrateur insuffisants',
      }),
    );

    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'Droits administrateur insuffisants.',
    });
  }
}
