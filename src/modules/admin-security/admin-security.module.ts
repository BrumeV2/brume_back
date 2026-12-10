import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Session } from '../auth/entities/session.entity';
import { User } from '../users/entities/user.entity';
import { AdminAccessController } from './admin-access.controller';
import { AdminAccessService } from './admin-access.service';
import { AdminAuditController } from './admin-audit.controller';
import { AdminAuditService } from './admin-audit.service';
import { AdminAuditLog } from './entities/admin-audit-log.entity';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([AdminAuditLog, User, Session])],
  controllers: [AdminAccessController, AdminAuditController],
  providers: [
    AdminAuditService,
    AdminAccessService,
    RolesGuard,
    PermissionsGuard,
  ],
  exports: [
    AdminAuditService,
    AdminAccessService,
    RolesGuard,
    PermissionsGuard,
  ],
})
export class AdminSecurityModule {}
