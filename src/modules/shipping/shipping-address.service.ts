import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ShippingConfig } from '../../config/shipping.config';
import { Checkout } from '../cart/entities/checkout.entity';
import { ShippoAddressProvider } from './shippo-address.provider';
import { DestinationPolicy } from './destination-policy.service';
import {
  ShippingAddressDto,
  ShippingAddressResponseDto,
} from './dto/shipping-address.dto';

@Injectable()
export class ShippingAddressService {
  constructor(
    @InjectRepository(Checkout)
    private readonly checkouts: Repository<Checkout>,
    private readonly validator: ShippoAddressProvider,
    private readonly policy: DestinationPolicy,
    private readonly config: ShippingConfig,
  ) {}

  private async owned(id: string, userId: string): Promise<Checkout> {
    const checkout = await this.checkouts.findOneBy({ id, userId });
    if (!checkout) throw new NotFoundException();
    return checkout;
  }
  private editable(checkout: Checkout): void {
    if (
      checkout.finalizedAt ||
      checkout.snapshot.status !== 'valid' ||
      checkout.snapshot.expiresAt <= Date.now()
    )
      throw new ConflictException({
        code: 'CHECKOUT_NOT_EDITABLE',
        message:
          'Ce contexte de checkout ne permet plus de modifier l’adresse.',
      });
  }
  async get(id: string, userId: string): Promise<ShippingAddressResponseDto> {
    return this.response(await this.owned(id, userId));
  }
  async put(
    id: string,
    userId: string,
    address: ShippingAddressDto,
  ): Promise<ShippingAddressResponseDto> {
    const before = await this.owned(id, userId);
    this.editable(before);
    this.policy.assertAllowed(address);
    // Missing required configuration is a technical failure, not an invalid destination.
    if (this.config.requireProviderValidation && !this.config.apiKey)
      throw new ServiceUnavailableException({
        code: 'SHIPPING_PROVIDER_UNAVAILABLE',
        message: 'La validation des adresses n’est pas configurée.',
      });
    const result = await this.validator.validate(address);
    if (result === 'unavailable' && this.config.requireProviderValidation)
      throw new ServiceUnavailableException({
        code: 'ADDRESS_VALIDATION_UNAVAILABLE',
        message:
          'La validation postale est indisponible pour ce pays en mode test.',
      });
    // Recheck under lock after the external call: expiry, finalization and context
    // revalidation must never race with a write of personal data.
    return this.checkouts.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Checkout);
      const checkout = await repo.findOne({
        where: { id, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!checkout) throw new NotFoundException();
      this.editable(checkout);
      if (checkout.snapshot.version !== before.snapshot.version)
        throw new ConflictException({
          code: 'CHECKOUT_NOT_EDITABLE',
          message: 'Le checkout a changé. Rechargez-le avant de réessayer.',
        });
      checkout.address = address;
      checkout.validationStatus =
        result === 'verified' ? 'shippo_verified' : 'local_only';
      checkout.addressUpdatedAt = new Date();
      return this.response(await repo.save(checkout));
    });
  }
  private response(checkout: Checkout): ShippingAddressResponseDto {
    return {
      checkoutContextId: checkout.id,
      address: checkout.address,
      validationStatus: checkout.validationStatus,
      warnings:
        checkout.validationStatus === 'local_only'
          ? ['ADDRESS_VALIDATION_UNAVAILABLE']
          : [],
      updatedAt: checkout.addressUpdatedAt?.toISOString() ?? null,
    };
  }
}
