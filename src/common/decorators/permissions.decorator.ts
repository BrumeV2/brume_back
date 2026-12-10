import { SetMetadata } from '@nestjs/common';
import type { AdminPermission } from '../security/admin-permissions';

export const REQUIRED_PERMISSIONS = 'requiredPermissions';

export const RequirePermissions = (...permissions: AdminPermission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);
