import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../users/entities/user.entity';
import { AdminDashboardService } from './admin-dashboard.service';
import {
  AdminDashboardQueryDto,
  AdminDashboardResponseDto,
} from './dto/admin-dashboard.dto';

@ApiTags('admin-dashboard')
@ApiCookieAuth('sessionCookie')
@ApiBearerAuth('accessToken')
@ApiResponse({ status: 401, type: ApiErrorDto, description: 'UNAUTHENTICATED' })
@ApiResponse({
  status: 403,
  type: ApiErrorDto,
  description: 'FORBIDDEN : rôle ADMIN requis.',
})
@Roles(Role.ADMIN)
@UseGuards(RolesGuard)
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboard: AdminDashboardService) {}

  @Get()
  @ApiOperation({
    summary: 'Consulter les indicateurs métier administrateur (US-079)',
    description:
      'Retourne les indicateurs du tableau de bord back-office sur 7, 14 ou 30 jours (fuseau Europe/Paris), avec distinction stricte entre AVAILABLE, EMPTY et UNAVAILABLE.',
  })
  @ApiOkResponse({ type: AdminDashboardResponseDto })
  @ApiResponse({
    status: 400,
    type: ApiErrorDto,
    description: 'VALIDATION_ERROR : paramètre days hors {7, 14, 30}.',
  })
  getDashboard(
    @Query() query: AdminDashboardQueryDto,
  ): Promise<AdminDashboardResponseDto> {
    return this.dashboard.getDashboard(query.days);
  }
}
