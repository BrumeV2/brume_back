import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ShippingConfig } from '../../config/shipping.config';
import { CartPricingService } from '../cart/cart-pricing.service';
import { Checkout } from '../cart/entities/checkout.entity';
import { ProductFormat } from '../products/entities/product-format.entity';
import { DestinationPolicy } from './destination-policy.service';
import { ShippoAddressProvider } from './shippo-address.provider';
import { ShippingAddressController } from './shipping-address.controller';
import { ShippingAddressService } from './shipping-address.service';
import { ShippingOffersController } from './shipping-offers.controller';
import { ShippingOffersService } from './shipping-offers.service';

@Module({
  imports: [TypeOrmModule.forFeature([Checkout, ProductFormat])],
  controllers: [ShippingAddressController, ShippingOffersController],
  providers: [
    ShippingConfig,
    DestinationPolicy,
    ShippoAddressProvider,
    ShippingAddressService,
    ShippingOffersService,
    // Stateless pure pricing rules; avoids importing the whole cart module.
    CartPricingService,
  ],
})
export class ShippingModule {}
