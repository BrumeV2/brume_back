import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ShippingOffersService } from './shipping-offers.service';
import { ShippingConfig } from '../../config/shipping.config';
import { DestinationPolicy } from './destination-policy.service';

const address = {
  firstName: 'Élodie',
  lastName: "D'Angelo",
  line1: '1 rue des Lilas',
  city: 'Lyon',
  postalCode: '69001',
  country: 'FR',
};
describe('Shipping configuration and D-003 policy', () => {
  const policy = (env = {}) =>
    new DestinationPolicy(new ShippingConfig(new ConfigService(env)));
  it('accepts continental France', () =>
    expect(() => policy().assertAllowed(address)).not.toThrow());
  it.each([
    '20000',
    '20100',
    '97100',
    '97200',
    '97400',
    '97600',
    '98700',
    '98800',
  ])('rejects excluded territory %s with a geographic error', (postalCode) => {
    expect(() => policy().assertAllowed({ ...address, postalCode })).toThrow(
      new UnprocessableEntityException({
        code: 'SHIPPING_ZONE_NOT_SERVED',
        message: 'Cette destination ne fait pas partie des zones livrées.',
      }),
    );
  });
  it.each(['', 'abc', '00000', '7500', '750001'])(
    'rejects invalid FR postal code %s',
    (postalCode) =>
      expect(() => policy().assertAllowed({ ...address, postalCode })).toThrow(
        BadRequestException,
      ),
  );
  it('separates invalid postal syntax from unsupported country', () => {
    expect(() =>
      policy().assertAllowed({
        ...address,
        country: 'US',
        postalCode: '94117',
        region: 'CA',
      }),
    ).toThrow(UnprocessableEntityException);
    expect(() =>
      policy({ SHIPPING_ALLOWED_COUNTRIES: 'US' }).assertAllowed({
        ...address,
        country: 'US',
        postalCode: 'wrong',
        region: 'CA',
      }),
    ).toThrow(BadRequestException);
  });
  it('allows changing zones in one configuration', () => {
    expect(() =>
      policy({ SHIPPING_EXCLUDED_FR_POSTAL_PREFIXES: '' }).assertAllowed({
        ...address,
        postalCode: '20000',
      }),
    ).not.toThrow();
    expect(() =>
      policy({ SHIPPING_ALLOWED_COUNTRIES: 'DE' }).assertAllowed({
        ...address,
        country: 'DE',
        postalCode: '10117',
      }),
    ).not.toThrow();
  });
  it.each([
    { SHIPPO_API_KEY: 'shippo_live_fake' },
    { SHIPPO_TIMEOUT_MS: '0' },
    { SHIPPING_ALLOWED_COUNTRIES: 'ZZ' },
    { SHIPPING_REQUIRE_PROVIDER_VALIDATION: 'yes' },
    { SHIPPING_EXCLUDED_FR_POSTAL_PREFIXES: 'abc' },
    { SHIPPING_FROM_NAME: 'Brume' },
    {
      SHIPPING_FROM_NAME: 'B',
      SHIPPING_FROM_STREET1: '1 rue',
      SHIPPING_FROM_CITY: 'Paris',
      SHIPPING_FROM_ZIP: '75001',
      SHIPPING_FROM_COUNTRY: 'ZZ',
    },
    { SHIPPING_PARCEL_DIMENSIONS_CM: '30x22' },
    { SHIPPING_PARCEL_DIMENSIONS_CM: '0x22x10' },
    { SHIPPING_PACKAGING_WEIGHT_G: '-1' },
    { SHIPPING_OFFER_TTL_SECONDS: '10' },
    { SHIPPING_SERVICE_TOKENS: ' , ' },
    { SHIPPING_SERVICE_TOKENS: 'Colissimo Home' },
  ])('rejects unsafe configuration %j', (env) =>
    expect(() => new ShippingConfig(new ConfigService(env))).toThrow(),
  );
  it('parses US-027 sender, parcel and offer settings', () => {
    const config = new ShippingConfig(
      new ConfigService({
        SHIPPING_FROM_NAME: 'Brume',
        SHIPPING_FROM_STREET1: '1 rue Fictive',
        SHIPPING_FROM_CITY: 'Paris',
        SHIPPING_FROM_ZIP: '75001',
        SHIPPING_FROM_COUNTRY: 'fr',
        SHIPPING_PARCEL_DIMENSIONS_CM: '30x22x10',
        SHIPPING_SERVICE_TOKENS: 'colissimo_home, chronopost_13',
      }),
    );
    expect(config.sender).toMatchObject({ country: 'FR', street2: '' });
    expect(config.parcelDimensionsCm).toEqual([30, 22, 10]);
    expect(config.serviceTokens).toEqual(['colissimo_home', 'chronopost_13']);
    expect(config.packagingWeightG).toBe(0);
    expect(config.offerTtlSeconds).toBe(900);
    // Unset: US-026 keeps working, rating reports SHIPPING_CONFIGURATION_INVALID.
    const empty = new ShippingConfig(new ConfigService());
    expect([empty.sender, empty.parcelDimensionsCm]).toEqual([null, null]);
    // Home delivery only: relay services need a pick-up point choice (not built).
    expect(empty.serviceTokens).toEqual([
      'colissimo_home',
      'chronopost_10',
      'chronopost_13',
      'chronopost_18',
    ]);
  });
  it('names missing rating settings once at boot, without any value', () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const service = (env: Record<string, string>) =>
      new ShippingOffersService(
        null as never,
        null as never,
        null as never,
        null as never,
        new ShippingConfig(new ConfigService(env)),
        null as never,
      );
    service({ SHIPPO_API_KEY: 'shippo_test_secret' }).onModuleInit();
    expect(warn).toHaveBeenCalledWith(
      'SHIPPING_RATES_DISABLED missing=SHIPPING_FROM_*,SHIPPING_PARCEL_DIMENSIONS_CM',
    );
    warn.mockClear();
    service({
      SHIPPO_API_KEY: 'shippo_test_secret',
      SHIPPING_FROM_NAME: 'B',
      SHIPPING_FROM_STREET1: '1 rue',
      SHIPPING_FROM_CITY: 'Paris',
      SHIPPING_FROM_ZIP: '75001',
      SHIPPING_FROM_COUNTRY: 'FR',
      SHIPPING_PARCEL_DIMENSIONS_CM: '30x22x10',
    }).onModuleInit();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
