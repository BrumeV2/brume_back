import { Module } from '@nestjs/common';
import { AdminAccessController } from './admin-access.controller';
import { AdminAccessService } from './admin-access.service';
import { AdminAuditController } from './admin-audit.controller';
import { AdminAuditService } from './admin-audit.service';

@Module({
  controllers: [AdminAccessController, AdminAuditController],
  providers: [AdminAuditService, AdminAccessService],
  exports: [AdminAuditService],
})
export class AdminSecurityModule {}
