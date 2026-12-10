import { Role } from '../../modules/users/entities/user.entity';

/**
 * Matrice des droits back-office (T-005 / SCRUM-147) couvrant les six domaines :
 * catalogue, stock, commandes, remboursements, utilisateurs et contenu (+ audit).
 */
export enum AdminPermission {
  CATALOG_READ = 'CATALOG_READ',
  CATALOG_WRITE = 'CATALOG_WRITE',
  STOCK_READ = 'STOCK_READ',
  STOCK_ADJUST = 'STOCK_ADJUST',
  ORDERS_READ = 'ORDERS_READ',
  ORDERS_MANAGE = 'ORDERS_MANAGE',
  REFUNDS_CREATE = 'REFUNDS_CREATE',
  USERS_READ = 'USERS_READ',
  USERS_MANAGE = 'USERS_MANAGE',
  ADMIN_ACCESS_MANAGE = 'ADMIN_ACCESS_MANAGE',
  CONTENT_READ = 'CONTENT_READ',
  CONTENT_WRITE = 'CONTENT_WRITE',
  AUDIT_READ = 'AUDIT_READ',
}

export const ALL_ADMIN_PERMISSIONS: readonly AdminPermission[] = Object.freeze(
  Object.values(AdminPermission),
);

export const ROLE_PERMISSIONS: Readonly<
  Record<Role, readonly AdminPermission[]>
> = Object.freeze({
  [Role.CUSTOMER]: [],
  [Role.ADMIN]: ALL_ADMIN_PERMISSIONS,
});

export function getPermissionsForRole(role: Role): readonly AdminPermission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function hasPermissions(
  role: Role | undefined,
  required: readonly AdminPermission[],
): boolean {
  if (!required.length) {
    return true;
  }
  if (!role) {
    return false;
  }
  const granted = getPermissionsForRole(role);
  return required.every((permission) => granted.includes(permission));
}
