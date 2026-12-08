import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles } from '../decorators/roles.decorator';
import { Role } from '../../modules/users/entities/user.entity';
import { RolesGuard } from './roles.guard';

@Roles(Role.ADMIN)
class AdminOnly {
  handler() {}
}

class Open {
  handler() {}
}

function context(
  target: new () => { handler: () => void },
  user?: { role: Role },
) {
  return {
    getClass: () => target,
    getHandler: () => (target.prototype as { handler: () => void }).handler,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('laisse passer une route sans rôle exigé', () => {
    expect(guard.canActivate(context(Open, { role: Role.CUSTOMER }))).toBe(
      true,
    );
  });

  it('laisse passer un administrateur', () => {
    expect(guard.canActivate(context(AdminOnly, { role: Role.ADMIN }))).toBe(
      true,
    );
  });

  it.each([
    ['un client', { role: Role.CUSTOMER }],
    ['une requête sans utilisateur', undefined],
  ])('refuse %s', (_label, user) => {
    expect(() => guard.canActivate(context(AdminOnly, user))).toThrow(
      ForbiddenException,
    );
  });
});
