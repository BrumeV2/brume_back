import {
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ShippingConfig } from '../../config/shipping.config';
export type AddressValidation = 'verified' | 'unavailable';
import type { ShippingAddressDto } from './dto/shipping-address.dto';
import type { StoredShippingOffer } from './dto/shipping-offers.dto';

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
    try {
      const data = (await this.post('addresses/', {
        ...toShippo(address),
        validate: true,
      })) as {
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

  /**
   * Rates only: creates a test Shipment (no charge). Never calls /transactions,
   * which is the label purchase. Invalid rates are dropped one by one; an
   * unusable response is an outage, never "no offers".
   */
  async rates(
    to: ShippingAddressDto,
    sender: NonNullable<ShippingConfig['sender']>,
    parcel: { weightG: number; dimensionsCm: [number, number, number] },
  ): Promise<Omit<StoredShippingOffer, 'id'>[]> {
    const [length, width, height] = parcel.dimensionsCm.map(String);
    let data: {
      object_id?: unknown;
      status?: unknown;
      test?: unknown;
      rates?: unknown;
    };
    try {
      data = (await this.post('shipments/', {
        address_from: {
          name: sender.name,
          street1: sender.street1,
          street2: sender.street2,
          city: sender.city,
          zip: sender.zip,
          country: sender.country,
          phone: sender.phone,
        },
        address_to: toShippo(to),
        parcels: [
          {
            length,
            width,
            height,
            distance_unit: 'cm',
            weight: String(parcel.weightG),
            mass_unit: 'g',
          },
        ],
        async: false,
      })) as typeof data;
    } catch {
      throw providerUnavailable();
    }
    if (
      !data ||
      data.test !== true ||
      data.status !== 'SUCCESS' ||
      typeof data.object_id !== 'string' ||
      !Array.isArray(data.rates)
    )
      throw providerUnavailable();
    const shipmentId = data.object_id;
    return (data.rates as ShippoRate[]).flatMap((rate) => {
      const cents = toCents(rate?.amount);
      if (
        cents === null ||
        typeof rate.object_id !== 'string' ||
        typeof rate.currency !== 'string' ||
        typeof rate.provider !== 'string' ||
        typeof rate.servicelevel?.name !== 'string' ||
        typeof rate.servicelevel.token !== 'string' ||
        !(
          rate.estimated_days == null ||
          (Number.isInteger(rate.estimated_days) &&
            (rate.estimated_days as number) >= 0)
        )
      )
        return [];
      // shortcut: only EUR is billed (D-004); no implicit currency conversion.
      if (rate.currency !== 'EUR') return [];
      return [
        {
          rateId: rate.object_id,
          shipmentId,
          carrier: rate.provider,
          serviceCode: rate.servicelevel.token,
          serviceName: rate.servicelevel.name,
          providerAmountCents: cents,
          currency: 'EUR' as const,
          estimatedDays: (rate.estimated_days as number | null) ?? null,
          durationTerms:
            typeof rate.duration_terms === 'string' && rate.duration_terms
              ? rate.duration_terms
              : null,
        },
      ];
    });
  }

  private async post(path: string, body: object): Promise<unknown> {
    if (!this.config.apiKey) throw providerUnavailable();
    const response = await fetch(`https://api.goshippo.com/${path}`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `ShippoToken ${this.config.apiKey}`,
        'Content-Type': 'application/json',
        'SHIPPO-API-VERSION': '2018-02-08',
      },
      signal: AbortSignal.timeout(this.config.timeoutMs),
      body: JSON.stringify(body),
    });
    if (!response.ok) throw providerUnavailable();
    return response.json();
  }
}

interface ShippoRate {
  object_id?: unknown;
  amount?: unknown;
  currency?: unknown;
  provider?: unknown;
  servicelevel?: { name?: unknown; token?: unknown };
  estimated_days?: unknown;
  duration_terms?: unknown;
}

const toShippo = (address: ShippingAddressDto) => ({
  name: `${address.firstName} ${address.lastName}`,
  street1: address.line1,
  street2: address.line2 ?? '',
  city: address.city,
  state: address.region ?? '',
  zip: address.postalCode,
  country: address.country,
});

/** Shippo amounts are decimal strings ("10.05"): parse without floats. */
export function toCents(amount: unknown): number | null {
  if (typeof amount !== 'string') return null;
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(amount);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
