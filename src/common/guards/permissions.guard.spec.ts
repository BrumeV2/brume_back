import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RequirePermissions } from '../decorators/permissions.decorator';
import {
  ALL_ADMIN_PERMISSIONS,
  AdminPermission,
  getPermissionsForRole,
} from '../security/admin-permissions';
import { AccountStatus, Role } from '../../modules/users/entities/user.entity';
import { PermissionsGuard } from './permissions.guard';

@RequirePermissions(AdminPermission.CATALOG_WRITE, AdminPermission.STOCK_ADJUST)
class ProtectedAdminRoute {
  handler() {}
}

class UnrestrictedRoute {
  handler() {}
}

function buildContext(
  target: new () => { handler: () => void },
  user?: { id?: string; role: Role; status?: AccountStatus },
): ExecutionContext {
  return {
    getClass: () => target,
    getHandler: () => (target.prototype as { handler: () => void }).handler,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard et matrice des droits (T-005)', () => {
  const guard = new PermissionsGuard(new Reflector());

  it('couvre les 6 domaines back-office pour ADMIN et n accorde rien a CUSTOMER', () => {
    expect(getPermissionsForRole(Role.CUSTOMER)).toEqual([]);
    const adminPermissions = getPermissionsForRole(Role.ADMIN);
    expect(adminPermissions).toEqual(ALL_ADMIN_PERMISSIONS);
    expect(adminPermissions).toEqual(
      expect.arrayContaining([
        AdminPermission.CATALOG_WRITE,
        AdminPermission.STOCK_ADJUST,
        AdminPermission.ORDERS_MANAGE,
        AdminPermission.REFUNDS_CREATE,
        AdminPermission.USERS_MANAGE,
        AdminPermission.ADMIN_ACCESS_MANAGE,
        AdminPermission.CONTENT_WRITE,
        AdminPermission.AUDIT_READ,
      ]),
    );
  });

  it('laisse passer une route sans permission declaree', () => {
    expect(
      guard.canActivate(
        buildContext(UnrestrictedRoute, {
          id: 'u-1',
          role: Role.CUSTOMER,
          status: AccountStatus.ACTIVE,
        }),
      ),
    ).toBe(true);
  });

  it('autorise un administrateur actif disposant des permissions requises', () => {
    expect(
      guard.canActivate(
        buildContext(ProtectedAdminRoute, {
          id: 'admin-1',
          role: Role.ADMIN,
          status: AccountStatus.ACTIVE,
        }),
      ),
    ).toBe(true);
  });

  it.each([
    [
      'un compte client CUSTOMER',
      { id: 'cust-1', role: Role.CUSTOMER, status: AccountStatus.ACTIVE },
    ],
    [
      'un administrateur bloque',
      { id: 'admin-blocked', role: Role.ADMIN, status: AccountStatus.BLOCKED },
    ],
    ['une requete sans utilisateur', undefined],
  ])('refuse %s avec 403 FORBIDDEN', (_label, user) => {
    expect(() =>
      guard.canActivate(buildContext(ProtectedAdminRoute, user)),
    ).toThrow(ForbiddenException);
  });
});
