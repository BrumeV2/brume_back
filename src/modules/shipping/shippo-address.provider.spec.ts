import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { ShippingConfig } from '../../config/shipping.config';
import { ShippoAddressProvider } from './shippo-address.provider';

const address = {
  firstName: 'Élodie',
  lastName: "D'Angelo",
  line1: '215 Clayton St.',
  city: 'San Francisco',
  postalCode: '94117',
  country: 'US',
  region: 'CA',
};
const valid = {
  test: true,
  is_complete: true,
  street1: address.line1,
  street2: '',
  city: address.city,
  zip: address.postalCode,
  state: 'CA',
  country: 'US',
  validation_results: { is_valid: true, messages: [] },
};
describe('Shippo address HTTP adapter (no network)', () => {
  const config = () =>
    new ShippingConfig(
      new ConfigService({
        SHIPPO_API_KEY: 'shippo_test_fake',
        SHIPPO_TIMEOUT_MS: '10',
      }),
    );
  afterEach(() => jest.restoreAllMocks());
  it('uses only the official test address endpoint and keeps the supplied address', async () => {
    const mock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(valid)));
    expect(await new ShippoAddressProvider(config()).validate(address)).toBe(
      'verified',
    );
    const [url, options] = mock.mock.calls[0];
    expect(url).toBe('https://api.goshippo.com/addresses/');
    expect(options).toMatchObject({
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: 'ShippoToken shippo_test_fake',
        'SHIPPO-API-VERSION': '2018-02-08',
      },
    });
    expect(JSON.parse(options!.body as string)).toMatchObject({
      country: 'US',
      validate: true,
    });
  });
  it('never calls Shippo for FR or another non-US country in test mode', async () => {
    const mock = jest.spyOn(globalThis, 'fetch');
    for (const country of ['FR', 'DE', 'GP'])
      expect(
        await new ShippoAddressProvider(config()).validate({
          ...address,
          country,
        }),
      ).toBe('unavailable');
    expect(mock).not.toHaveBeenCalled();
  });
  it.each([401, 403, 429, 500, 503])(
    'sanitizes HTTP %s as a technical outage',
    async (status) => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response('secret private address', { status }));
      await expect(
        new ShippoAddressProvider(config()).validate(address),
      ).rejects.toMatchObject({
        response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
      });
    },
  );
  it.each([
    new TypeError('network secret'),
    new DOMException('timeout', 'TimeoutError'),
  ])('handles network/timeout failures', async (error) => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(error);
    await expect(
      new ShippoAddressProvider(config()).validate(address),
    ).rejects.toMatchObject({
      response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
    });
  });
  it('actually aborts a stalled request using the configured deadline', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options!.signal!.addEventListener('abort', () =>
            reject(new DOMException('timeout', 'TimeoutError')),
          );
        }),
    );
    await expect(
      new ShippoAddressProvider(config()).validate(address),
    ).rejects.toMatchObject({
      response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
    });
  });
  it.each([
    'not json',
    'null',
    '{}',
    JSON.stringify({ ...valid, test: false }),
    JSON.stringify({
      ...valid,
      validation_results: { is_valid: 'true', messages: [] },
    }),
    JSON.stringify({
      ...valid,
      validation_results: { is_valid: true, messages: [null] },
    }),
    JSON.stringify({
      ...valid,
      validation_results: {
        is_valid: true,
        messages: [{ type: 'service_error' }],
      },
    }),
  ])('rejects malformed/untrusted provider response %s', async (body) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body));
    await expect(
      new ShippoAddressProvider(config()).validate(address),
    ).rejects.toMatchObject({
      response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
    });
  });
  it.each([
    { ...valid, validation_results: { is_valid: false, messages: [] } },
    {
      ...valid,
      validation_results: {
        is_valid: true,
        messages: [{ type: 'address_correction' }],
      },
    },
    { ...valid, zip: '94118' },
  ])(
    'rejects invalid addresses and corrections without silently replacing input',
    async (body) => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(JSON.stringify(body)));
      await expect(
        new ShippoAddressProvider(config()).validate(address),
      ).rejects.toMatchObject({ response: { code: 'INVALID_ADDRESS' } });
    },
  );
  it.each([
    { messages: [] },
    { messages: [{}] },
    { messages: [{ type: 'address_warning' }] },
  ])(
    'accepts valid message objects or an empty list (%j)',
    async ({ messages }) => {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            ...valid,
            validation_results: { is_valid: true, messages },
          }),
        ),
      );
      expect(await new ShippoAddressProvider(config()).validate(address)).toBe(
        'verified',
      );
    },
  );
  it.each([null, 'unexpected', 42, true, [], { type: 'service_error' }])(
    'keeps malformed/service messages as 503 (%j)',
    async (message) => {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            ...valid,
            validation_results: { is_valid: false, messages: [message] },
          }),
        ),
      );
      await expect(
        new ShippoAddressProvider(config()).validate(address),
      ).rejects.toMatchObject({
        status: 503,
        response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
      });
    },
  );
  it('fails safely for missing configuration', async () => {
    const mock = jest.spyOn(globalThis, 'fetch');
    await expect(
      new ShippoAddressProvider(
        new ShippingConfig(new ConfigService()),
      ).validate(address),
    ).rejects.toMatchObject({
      response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
    });
    expect(mock).not.toHaveBeenCalled();
  });
});
