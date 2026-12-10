import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isPostalCode } from 'class-validator';
import { ShippingConfig } from '../../config/shipping.config';
import type { ShippingAddressDto } from './dto/shipping-address.dto';

@Injectable()
export class DestinationPolicy {
  constructor(private readonly config: ShippingConfig) {}
  assertAllowed(address: ShippingAddressDto): void {
    const country = address.country;
    // validator.js rejects unknown locales. For countries it does not cover,
    // only the DTO syntax is checked; this never implies postal verification.
    let postalValid = true;
    if (country === 'FR') {
      // Includes overseas syntax: geographic exclusion is a separate 422 decision.
      postalValid = /^(?:0[1-9]|[1-8]\d|9[0-5]|97|98)\d{3}$/.test(
        address.postalCode,
      );
    } else {
      try {
        postalValid = isPostalCode(
          address.postalCode,
          country as Parameters<typeof isPostalCode>[1],
        );
      } catch {
        // Unsupported postal-code locale: remain explicitly local_only.
      }
    }
    if (!postalValid)
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Code postal invalide pour ce pays.',
      });
    if (['US', 'CA', 'AU'].includes(country) && !address.region)
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'La région est obligatoire pour ce pays.',
      });
    if (
      !this.config.allowedCountries.includes(country) ||
      (country === 'FR' &&
        this.config.excludedFrenchPrefixes.some((prefix) =>
          address.postalCode.startsWith(prefix),
        ))
    )
      throw new UnprocessableEntityException({
        code: 'SHIPPING_ZONE_NOT_SERVED',
        message: 'Cette destination ne fait pas partie des zones livrées.',
      });
  }
}
