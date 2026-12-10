import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ShippingConfig } from '../../config/shipping.config';
import { Checkout } from '../cart/entities/checkout.entity';
import { DestinationPolicy } from './destination-policy.service';
import { ShippoAddressProvider } from './shippo-address.provider';
import { ShippingAddressController } from './shipping-address.controller';
import { ShippingAddressService } from './shipping-address.service';

@Module({
  imports: [TypeOrmModule.forFeature([Checkout])],
  controllers: [ShippingAddressController],
  providers: [
    ShippingConfig,
    DestinationPolicy,
    ShippoAddressProvider,
    ShippingAddressService,
  ],
})
export class ShippingModule {}
