import {
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ShippingConfig } from '../../config/shipping.config';
export type AddressValidation = 'verified' | 'unavailable';
import type { ShippingAddressDto } from './dto/shipping-address.dto';

export function providerUnavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: 'SHIPPING_PROVIDER_UNAVAILABLE',
    message: 'Le fournisseur de livraison est indisponible.',
  });
}

@Injectable()
export class ShippoAddressProvider {
  constructor(private readonly config: ShippingConfig) {}

  async validate(address: ShippingAddressDto): Promise<AddressValidation> {
    // Legacy address API explicitly does not validate non-US addresses in test mode.
    if (address.country !== 'US') return 'unavailable';
    if (!this.config.apiKey) throw providerUnavailable();
    try {
      const response = await fetch('https://api.goshippo.com/addresses/', {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `ShippoToken ${this.config.apiKey}`,
          'Content-Type': 'application/json',
          'SHIPPO-API-VERSION': '2018-02-08',
        },
        signal: AbortSignal.timeout(this.config.timeoutMs),
        body: JSON.stringify({
          name: `${address.firstName} ${address.lastName}`,
          street1: address.line1,
          street2: address.line2 ?? '',
          city: address.city,
          state: address.region ?? '',
          zip: address.postalCode,
          country: address.country,
          validate: true,
        }),
      });
      if (!response.ok) throw providerUnavailable();
      const data = (await response.json()) as {
        test?: unknown;
        is_complete?: unknown;
        street1?: unknown;
        street2?: unknown;
        city?: unknown;
        state?: unknown;
        zip?: unknown;
        country?: unknown;
        validation_results?: {
          is_valid?: unknown;
          messages?: { type?: unknown }[];
        };
      };
      if (
        !data ||
        data.test !== true ||
        typeof data.validation_results?.is_valid !== 'boolean' ||
        !Array.isArray(data.validation_results.messages)
      )
        throw providerUnavailable();
      if (
        data.validation_results.messages.some(
          (m) =>
            !m ||
            typeof m !== 'object' ||
            Array.isArray(m) ||
            m.type === 'service_error',
        )
      )
        throw providerUnavailable();
      if (
        !data.validation_results.is_valid ||
        data.validation_results.messages.some(
          (m) => m.type === 'address_correction',
        )
      )
        throw new UnprocessableEntityException({
          code: 'INVALID_ADDRESS',
          message:
            'Adresse invalide ou nécessitant une correction. Vérifiez votre saisie.',
        });
      const expected = {
        street1: address.line1,
        street2: address.line2 ?? '',
        city: address.city,
        state: address.region ?? '',
        zip: address.postalCode,
        country: address.country,
      };
      if (
        data.is_complete !== true ||
        Object.keys(expected).some(
          (key) => typeof data[key as keyof typeof expected] !== 'string',
        )
      )
        throw providerUnavailable();
      const comparable = (value: string) =>
        value.trim().replace(/ +/g, ' ').toUpperCase();
      if (
        Object.entries(expected).some(
          ([key, value]) =>
            comparable(data[key as keyof typeof expected] as string) !==
            comparable(value),
        )
      )
        throw new UnprocessableEntityException({
          code: 'INVALID_ADDRESS',
          message:
            'La validation propose une adresse différente. Vérifiez votre saisie.',
        });
      // Always persist the supplied address; never silently accept provider corrections.
      return 'verified';
    } catch (error) {
      if (error instanceof UnprocessableEntityException) throw error;
      // Do not expose/log request bodies, tokens, response bodies or network errors.
      throw providerUnavailable();
    }
  }
}
