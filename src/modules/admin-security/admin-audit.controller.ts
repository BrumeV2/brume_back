import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminPermission } from '../../common/security/admin-permissions';
import { Role } from '../users/entities/user.entity';
import { AdminAuditService } from './admin-audit.service';
import {
  AdminAuditLogPageDto,
  AdminAuditLogQueryDto,
} from './dto/admin-audit-log.dto';

@ApiTags('admin-security')
@ApiCookieAuth('sessionCookie')
@ApiBearerAuth('accessToken')
@ApiResponse({ status: 401, type: ApiErrorDto, description: 'UNAUTHENTICATED' })
@ApiResponse({
  status: 403,
  type: ApiErrorDto,
  description: 'FORBIDDEN : role ADMIN et permission AUDIT_READ requis.',
})
@Roles(Role.ADMIN)
@UseGuards(RolesGuard, PermissionsGuard)
@Controller('admin/audit-logs')
export class AdminAuditController {
  constructor(private readonly audit: AdminAuditService) {}

  @Get()
  @RequirePermissions(AdminPermission.AUDIT_READ)
  @ApiOperation({
    summary:
      'Consulter le journal d audit des operations administrateur sensibles (T-005)',
  })
  @ApiOkResponse({ type: AdminAuditLogPageDto })
  list(@Query() query: AdminAuditLogQueryDto): Promise<AdminAuditLogPageDto> {
    return this.audit.list(query);
  }
}
