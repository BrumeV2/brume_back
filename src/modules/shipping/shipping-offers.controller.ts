import {
  applyDecorators,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorDto } from '../../common/dto/api-error.dto';
import { User } from '../users/entities/user.entity';
import {
  SelectShippingOfferDto,
  ShippingOffersResponseDto,
} from './dto/shipping-offers.dto';
import { ShippingOffersService } from './shipping-offers.service';

const CsrfHeaders = () =>
  applyDecorators(
    ApiHeader({ name: 'Origin', required: true }),
    ApiHeader({
      name: 'X-CSRF-Protection',
      required: true,
      schema: { type: 'string', enum: ['1'] },
    }),
  );

@ApiTags('checkout')
@ApiCookieAuth('sessionCookie')
@ApiBearerAuth('accessToken')
@ApiResponse({
  status: 400,
  type: ApiErrorDto,
  description: 'VALIDATION_ERROR',
})
@ApiResponse({ status: 401, type: ApiErrorDto, description: 'UNAUTHENTICATED' })
@ApiResponse({ status: 403, type: ApiErrorDto, description: 'CSRF_INVALID' })
@ApiResponse({
  status: 404,
  type: ApiErrorDto,
  description:
    'NOT_FOUND : checkout absent ou appartenant à un autre utilisateur.',
})
@Controller('checkout/:contextId')
export class ShippingOffersController {
  constructor(private readonly offers: ShippingOffersService) {}

  @Get('shipping-offers')
  @ApiOperation({
    summary: 'Offres et sélection courantes, sans appel transporteur',
    description:
      'Une offre expirée ou calculée pour un autre panier/adresse n’est jamais renvoyée (status REFRESH_REQUIRED) ni comptée dans le total.',
  })
  @ApiOkResponse({ type: ShippingOffersResponseDto })
  get(
    @Param('contextId', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: User,
  ) {
    return this.offers.get(id, user.id);
  }

  @Post('shipping-offers')
  @HttpCode(200)
  @CsrfHeaders()
  @ApiOperation({
    summary:
      'Calcule les offres (Shippo, mode test) si elles ne sont plus valides',
    description:
      'Idempotent : renvoie les offres existantes tant qu’elles sont valides. NO_OFFERS (200) = aucune offre réelle ; une panne fournisseur est un 503.',
  })
  @ApiOkResponse({ type: ShippingOffersResponseDto })
  @ApiResponse({
    status: 409,
    type: ApiErrorDto,
    description:
      'CART_EMPTY | CART_CHANGED | CHECKOUT_NOT_EDITABLE | SHIPPING_CONTEXT_CHANGED',
  })
  @ApiResponse({
    status: 422,
    type: ApiErrorDto,
    description:
      'SHIPPING_ADDRESS_REQUIRED | SHIPPING_ZONE_NOT_SERVED | SHIPPING_PARCEL_UNAVAILABLE',
  })
  @ApiResponse({
    status: 503,
    type: ApiErrorDto,
    description:
      'SHIPPING_PROVIDER_UNAVAILABLE | SHIPPING_CONFIGURATION_INVALID',
  })
  @ApiResponse({
    status: 429,
    type: ApiErrorDto,
    description:
      'RATE_LIMITED : plus de 10 calculs Shippo en 10 minutes pour ce checkout.',
  })
  refresh(
    @Param('contextId', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: User,
  ) {
    return this.offers.refresh(id, user.id);
  }

  @Put('shipping-method')
  @CsrfHeaders()
  @ApiOperation({
    summary:
      'Sélectionne une offre par son identifiant ; le prix vient du serveur',
  })
  @ApiOkResponse({ type: ShippingOffersResponseDto })
  @ApiResponse({
    status: 409,
    type: ApiErrorDto,
    description:
      'CART_EMPTY | CART_CHANGED | CHECKOUT_NOT_EDITABLE | SHIPPING_CONTEXT_CHANGED',
  })
  @ApiResponse({
    status: 410,
    type: ApiErrorDto,
    description: 'SHIPPING_OFFER_EXPIRED',
  })
  @ApiResponse({
    status: 422,
    type: ApiErrorDto,
    description: 'SHIPPING_OFFER_INVALID',
  })
  select(
    @Param('contextId', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: User,
    @Body() dto: SelectShippingOfferDto,
  ) {
    return this.offers.select(id, user.id, dto.offerId);
  }
}
