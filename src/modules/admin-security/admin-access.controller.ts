import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestId } from '../../common/decorators/request-id.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { RolesGuard } from '../../common/guards/roles.guard';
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
@ApiResponse({ status: 403, type: ApiErrorDto, description: 'FORBIDDEN' })
@Roles(Role.ADMIN)
@UseGuards(RolesGuard)
@Controller('admin/users')
export class AdminAccessController {
  constructor(private readonly adminAccess: AdminAccessService) {}

  @Get('admins')
  @ApiOperation({
    summary: 'Lister les comptes administrateur (T-005)',
  })
  @ApiOkResponse({ type: [AdminAccountSummaryDto] })
  listAdmins(): Promise<AdminAccountSummaryDto[]> {
    return this.adminAccess.listAdmins();
  }

  @Post(':id/grant-admin')
  @HttpCode(HttpStatus.OK)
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
    @Param('id', uuidPipe) id: string,
    @CurrentUser('id') actorId: string,
    @RequestId() requestId: string,
  ): Promise<AdminAccessChangeResponseDto> {
    return this.adminAccess.grant({ id }, { actorId, requestId });
  }

  @Post(':id/revoke-admin')
  @HttpCode(HttpStatus.OK)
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
    @Param('id', uuidPipe) id: string,
    @CurrentUser('id') actorId: string,
    @RequestId() requestId: string,
  ): Promise<AdminAccessChangeResponseDto> {
    return this.adminAccess.revoke({ id }, { actorId, requestId });
  }
}
