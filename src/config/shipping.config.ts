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
  }
}
