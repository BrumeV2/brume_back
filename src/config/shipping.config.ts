import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isISO31661Alpha2 } from 'class-validator';

@Injectable()
export class ShippingConfig {
  readonly apiKey: string;
  readonly requireProviderValidation: boolean;
  readonly allowedCountries: string[];
  readonly excludedFrenchPrefixes: string[];
  readonly timeoutMs: number;
  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('SHIPPO_API_KEY', '').trim();
    if (this.apiKey && !/^shippo_test_[a-zA-Z0-9_]+$/.test(this.apiKey))
      throw new Error('SHIPPO_API_KEY doit être une clé de test.');
    const required = config.get<string>(
      'SHIPPING_REQUIRE_PROVIDER_VALIDATION',
      'false',
    );
    if (!['true', 'false'].includes(required))
      throw new Error('SHIPPING_REQUIRE_PROVIDER_VALIDATION invalide.');
    this.requireProviderValidation = required === 'true';
    this.allowedCountries = config
      .get<string>('SHIPPING_ALLOWED_COUNTRIES', 'FR')
      .split(',')
      .map((v) => v.trim().toUpperCase());
    if (
      !this.allowedCountries.length ||
      this.allowedCountries.some((v) => !isISO31661Alpha2(v))
    )
      throw new Error('SHIPPING_ALLOWED_COUNTRIES invalide.');
    this.excludedFrenchPrefixes = config
      .get<string>('SHIPPING_EXCLUDED_FR_POSTAL_PREFIXES', '20,97,98')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
    if (this.excludedFrenchPrefixes.some((v) => !/^\d{2,5}$/.test(v)))
      throw new Error('SHIPPING_EXCLUDED_FR_POSTAL_PREFIXES invalide.');
    this.timeoutMs = Number(config.get<string>('SHIPPO_TIMEOUT_MS', '5000'));
    if (
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 1 ||
      this.timeoutMs > 30000
    )
      throw new Error('SHIPPO_TIMEOUT_MS invalide.');

    // US-027: absent sender/parcel settings are reported per request as
    // SHIPPING_CONFIGURATION_INVALID, so US-026 keeps booting without them.
    const from = (key: string) =>
      config.get<string>(`SHIPPING_FROM_${key}`, '').trim();
    const sender = {
      name: from('NAME'),
      street1: from('STREET1'),
      street2: from('STREET2'),
      city: from('CITY'),
      zip: from('ZIP'),
      country: from('COUNTRY').toUpperCase(),
      phone: from('PHONE'),
    };
    const senderRequired = [
      sender.name,
      sender.street1,
      sender.city,
      sender.zip,
      sender.country,
    ];
    if (senderRequired.some(Boolean) && !senderRequired.every(Boolean))
      throw new Error('SHIPPING_FROM_* incomplet.');
    if (sender.country && !isISO31661Alpha2(sender.country))
      throw new Error('SHIPPING_FROM_COUNTRY invalide.');
    this.sender = sender.name ? sender : null;

    const dimensions = config
      .get<string>('SHIPPING_PARCEL_DIMENSIONS_CM', '')
      .trim();
    if (
      dimensions &&
      !/^[1-9]\d{0,2}x[1-9]\d{0,2}x[1-9]\d{0,2}$/.test(dimensions)
    )
      throw new Error('SHIPPING_PARCEL_DIMENSIONS_CM invalide (ex. 30x22x10).');
    this.parcelDimensionsCm = dimensions
      ? (dimensions.split('x').map(Number) as [number, number, number])
      : null;
    this.packagingWeightG = this.integer(
      config,
      'SHIPPING_PACKAGING_WEIGHT_G',
      '0',
      0,
      30000,
    );
    this.offerTtlSeconds = this.integer(
      config,
      'SHIPPING_OFFER_TTL_SECONDS',
      '900',
      60,
      86400,
    );
    this.serviceTokens = config
      .get<string>(
        'SHIPPING_SERVICE_TOKENS',
        'colissimo_home,chronopost_10,chronopost_13,chronopost_18',
      )
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
    if (
      !this.serviceTokens.length ||
      this.serviceTokens.some((v) => !/^[a-z0-9_]+$/.test(v))
    )
      throw new Error('SHIPPING_SERVICE_TOKENS invalide.');
  }

  readonly sender: {
    name: string;
    street1: string;
    street2: string;
    city: string;
    zip: string;
    country: string;
    phone: string;
  } | null;
  readonly parcelDimensionsCm: [number, number, number] | null;
  readonly packagingWeightG: number;
  readonly offerTtlSeconds: number;
  readonly serviceTokens: string[];

  private integer(
    config: ConfigService,
    key: string,
    fallback: string,
    min: number,
    max: number,
  ): number {
    const value = Number(config.get<string>(key, fallback));
    if (!Number.isInteger(value) || value < min || value > max)
      throw new Error(`${key} invalide (${min}–${max}).`);
    return value;
  }
}
