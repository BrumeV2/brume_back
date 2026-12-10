import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { User } from '../users/entities/user.entity';
import {
  ShippingAddressDto,
  ShippingAddressResponseDto,
} from './dto/shipping-address.dto';
import { ShippingAddressService } from './shipping-address.service';

@ApiTags('checkout')
@ApiResponse({
  status: 400,
  type: ApiErrorDto,
  description: 'VALIDATION_ERROR',
})
@ApiResponse({
  status: 503,
  type: ApiErrorDto,
  description: 'SERVICE_UNAVAILABLE | AUTH_UNAVAILABLE',
})
@ApiCookieAuth('sessionCookie')
@ApiBearerAuth('accessToken')
@ApiResponse({ status: 401, type: ApiErrorDto, description: 'UNAUTHENTICATED' })
@ApiResponse({ status: 403, type: ApiErrorDto, description: 'CSRF_INVALID' })
@ApiResponse({
  status: 404,
  type: ApiErrorDto,
  description:
    'NOT_FOUND : checkout absent ou appartenant à un autre utilisateur.',
})
@Controller('checkout/:contextId/shipping-address')
export class ShippingAddressController {
  constructor(private readonly addresses: ShippingAddressService) {}
  @Get()
  @ApiOkResponse({ type: ShippingAddressResponseDto })
  get(
    @Param('contextId', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: User,
  ) {
    return this.addresses.get(id, user.id);
  }

  @Put()
  @ApiHeader({ name: 'Origin', required: true })
  @ApiHeader({
    name: 'X-CSRF-Protection',
    required: true,
    schema: { type: 'string', enum: ['1'] },
  })
  @ApiOkResponse({ type: ShippingAddressResponseDto })
  @ApiResponse({
    status: 400,
    type: ApiErrorDto,
    description: 'VALIDATION_ERROR',
  })
  @ApiResponse({
    status: 409,
    type: ApiErrorDto,
    description: 'CHECKOUT_NOT_EDITABLE',
  })
  @ApiResponse({
    status: 422,
    type: ApiErrorDto,
    description:
      'INVALID_ADDRESS | SHIPPING_ZONE_NOT_SERVED (UNSUPPORTED_DESTINATION)',
  })
  @ApiResponse({
    status: 503,
    type: ApiErrorDto,
    description:
      'ADDRESS_VALIDATION_UNAVAILABLE | SHIPPING_PROVIDER_UNAVAILABLE',
  })
  put(
    @Param('contextId', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: User,
    @Body() dto: ShippingAddressDto,
  ) {
    return this.addresses.put(id, user.id, dto);
  }
}
