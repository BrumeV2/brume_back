import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminPermission } from '../../common/security/admin-permissions';
import { Role } from '../users/entities/user.entity';
import { AdminAccessService } from './admin-access.service';
import {
  AdminAccessChangeResponseDto,
  AdminAccountSummaryDto,
} from './dto/admin-access.dto';

const CsrfHeader = () =>
  ApiHeader({
    name: 'X-CSRF-Protection',
    required: true,
    schema: { type: 'string', enum: ['1'] },
  });

const uuidPipe = new ParseUUIDPipe({ version: '4' });

@ApiTags('admin-security')
@ApiCookieAuth('sessionCookie')
@ApiBearerAuth('accessToken')
@ApiResponse({ status: 401, type: ApiErrorDto, description: 'UNAUTHENTICATED' })
@ApiResponse({
  status: 403,
  type: ApiErrorDto,
  description:
    'FORBIDDEN : role ADMIN et permission ADMIN_ACCESS_MANAGE requis.',
})
@Roles(Role.ADMIN)
@UseGuards(RolesGuard, PermissionsGuard)
@Controller('admin/users')
export class AdminAccessController {
  constructor(private readonly adminAccess: AdminAccessService) {}

  @Get('admins')
  @RequirePermissions(AdminPermission.USERS_READ)
  @ApiOperation({
    summary: 'Lister les comptes administrateur (T-005)',
  })
  @ApiOkResponse({ type: [AdminAccountSummaryDto] })
  listAdmins(): Promise<AdminAccountSummaryDto[]> {
    return this.adminAccess.listAdmins();
  }

  @Post(':id/grant-admin')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(AdminPermission.ADMIN_ACCESS_MANAGE)
  @CsrfHeader()
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({
    summary: 'Attribuer le role administrateur a un compte actif (T-005)',
  })
  @ApiOkResponse({ type: AdminAccessChangeResponseDto })
  @ApiResponse({ status: 404, type: ApiErrorDto, description: 'NOT_FOUND' })
  @ApiResponse({
    status: 409,
    type: ApiErrorDto,
    description: 'ACCOUNT_BLOCKED',
  })
  grantAdmin(
    @Param('id', uuidPipe) targetUserId: string,
    @CurrentUser('id') actorId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdminAccessChangeResponseDto> {
    const requestId = res.getHeader('X-Request-ID');
    return this.adminAccess.grantAdminById(targetUserId, {
      actorId,
      actorType: 'ADMIN',
      requestId: typeof requestId === 'string' ? requestId : null,
    });
  }

  @Post(':id/revoke-admin')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(AdminPermission.ADMIN_ACCESS_MANAGE)
  @CsrfHeader()
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({
    summary:
      'Revoquer les droits administrateur et invalider immediatement ses sessions (T-005)',
  })
  @ApiOkResponse({ type: AdminAccessChangeResponseDto })
  @ApiResponse({ status: 404, type: ApiErrorDto, description: 'NOT_FOUND' })
  @ApiResponse({
    status: 409,
    type: ApiErrorDto,
    description: 'LAST_ADMIN_PROTECTED ou NOT_AN_ADMIN',
  })
  revokeAdmin(
    @Param('id', uuidPipe) targetUserId: string,
    @CurrentUser('id') actorId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdminAccessChangeResponseDto> {
    const requestId = res.getHeader('X-Request-ID');
    return this.adminAccess.revokeAdminById(targetUserId, {
      actorId,
      actorType: 'ADMIN',
      requestId: typeof requestId === 'string' ? requestId : null,
    });
  }
}
