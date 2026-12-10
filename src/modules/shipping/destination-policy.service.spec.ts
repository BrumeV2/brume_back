import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
  ])('rejects unsafe configuration %j', (env) =>
    expect(() => new ShippingConfig(new ConfigService(env))).toThrow(),
  );
});
