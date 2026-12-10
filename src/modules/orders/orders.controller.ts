import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { User } from '../users/entities/user.entity';
import { OrderDto } from './dto/order.dto';
import { OrderSummaryPageDto } from './dto/order-summary.dto';
import { OrdersService } from './orders.service';

// Le propriétaire vient toujours de la session : aucune route n'accepte de userId.
@ApiTags('orders')
@ApiCookieAuth('sessionCookie')
@ApiBearerAuth('accessToken')
@ApiResponse({
  status: 400,
  type: ApiErrorDto,
  description: 'VALIDATION_ERROR',
})
@ApiResponse({ status: 401, type: ApiErrorDto, description: 'UNAUTHENTICATED' })
@ApiResponse({
  status: 503,
  type: ApiErrorDto,
  description: 'SERVICE_UNAVAILABLE | AUTH_UNAVAILABLE',
})
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'Historique de mes commandes (US-050)' })
  @ApiOkResponse({
    type: OrderSummaryPageDto,
    description: 'Page de commandes, les plus récentes d’abord',
  })
  list(@CurrentUser() user: User, @Query() query: PaginationQueryDto) {
    return this.orders.list(user.id, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d’une de mes commandes' })
  @ApiOkResponse({ type: OrderDto })
  @ApiResponse({
    status: 404,
    type: ApiErrorDto,
    description:
      'NOT_FOUND : commande absente ou appartenant à un autre client.',
  })
  get(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: User,
  ) {
    return this.orders.get(id, user.id);
  }
}
