import { SetMetadata } from '@nestjs/common';
import type { Role } from '../../modules/users/entities/user.entity';

export const ROLES = 'roles';
// Rôles autorisés sur une route ou un contrôleur ; à combiner avec RolesGuard
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
