import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { ShippingConfig } from '../../config/shipping.config';
import { ShippoAddressProvider, toCents } from './shippo-address.provider';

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

describe('Shippo rates adapter (US-027, no network)', () => {
  const sender = {
    name: 'Brume Test',
    street1: '1 rue Fictive',
    street2: '',
    city: 'Paris',
    zip: '75001',
    country: 'FR',
    phone: '',
  };
  const to = {
    ...address,
    country: 'FR',
    postalCode: '69002',
    region: undefined,
  };
  const parcel = {
    weightG: 600,
    dimensionsCm: [30, 22, 10] as [number, number, number],
  };
  // Shape observed in a real test-mode call (FR → FR, 2026-12-10).
  const rate = {
    object_id: 'rate_1',
    amount: '10.05',
    currency: 'EUR',
    provider: 'Colissimo',
    servicelevel: { name: 'Domicile', token: 'colissimo_home' },
    estimated_days: null,
    duration_terms: '',
  };
  const shipment = (rates: unknown[], extra = {}) =>
    new Response(
      JSON.stringify({
        object_id: 'shp_1',
        status: 'SUCCESS',
        test: true,
        rates,
        ...extra,
      }),
    );
  const provider = () =>
    new ShippoAddressProvider(
      new ShippingConfig(
        new ConfigService({
          SHIPPO_API_KEY: 'shippo_test_fake',
          SHIPPO_TIMEOUT_MS: '10',
        }),
      ),
    );
  afterEach(() => jest.restoreAllMocks());

  it('rates through a test Shipment only and normalizes amounts to integer cents', async () => {
    const mock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      shipment([
        rate,
        {
          ...rate,
          object_id: 'rate_2',
          amount: '8.1',
          estimated_days: 2,
          duration_terms: '1-2 jours',
        },
      ]),
    );
    expect(await provider().rates(to, sender, parcel)).toEqual([
      {
        rateId: 'rate_1',
        shipmentId: 'shp_1',
        carrier: 'Colissimo',
        serviceCode: 'colissimo_home',
        serviceName: 'Domicile',
        providerAmountCents: 1005,
        currency: 'EUR',
        estimatedDays: null,
        durationTerms: null,
      },
      expect.objectContaining({
        providerAmountCents: 810,
        estimatedDays: 2,
        durationTerms: '1-2 jours',
      }),
    ]);
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, options] = mock.mock.calls[0];
    expect(url).toBe('https://api.goshippo.com/shipments/');
    expect(JSON.parse(options!.body as string)).toMatchObject({
      async: false,
      address_to: { zip: '69002', country: 'FR' },
      parcels: [
        {
          length: '30',
          width: '22',
          height: '10',
          distance_unit: 'cm',
          weight: '600',
          mass_unit: 'g',
        },
      ],
    });
  });

  it.each([
    { amount: 10.05 },
    { amount: '' },
    { amount: '-1.00' },
    { amount: '1.005' },
    { amount: '1e3' },
    { currency: 'USD' },
    { currency: null },
    { provider: 42 },
    { servicelevel: {} },
    { estimated_days: -1 },
    { estimated_days: '2' },
    { object_id: undefined },
  ])('drops an unusable rate but keeps valid ones (%j)', async (patch) => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(shipment([{ ...rate, ...patch }, null, rate]));
    const rates = await provider().rates(to, sender, parcel);
    expect(rates).toHaveLength(1);
    expect(rates[0].rateId).toBe('rate_1');
  });

  it('returns an empty list for a successful answer without rates', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(shipment([]));
    expect(await provider().rates(to, sender, parcel)).toEqual([]);
  });

  it.each([
    'not json',
    'null',
    '{}',
    JSON.stringify({
      object_id: 'shp_1',
      status: 'ERROR',
      test: true,
      rates: [],
    }),
    JSON.stringify({
      object_id: 'shp_1',
      status: 'SUCCESS',
      test: false,
      rates: [],
    }),
    JSON.stringify({
      object_id: 'shp_1',
      status: 'SUCCESS',
      test: true,
      rates: {},
    }),
  ])(
    'treats a malformed/non-test answer as an outage, never as no offers (%s)',
    async (body) => {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body));
      await expect(provider().rates(to, sender, parcel)).rejects.toMatchObject({
        status: 503,
        response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
      });
    },
  );

  it.each([401, 429, 500, 503])('sanitizes HTTP %s', async (status) => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('secret', { status }));
    await expect(provider().rates(to, sender, parcel)).rejects.toMatchObject({
      response: {
        code: 'SHIPPING_PROVIDER_UNAVAILABLE',
        message: 'Le fournisseur de livraison est indisponible.',
      },
    });
  });

  it.each([
    new TypeError('network secret'),
    new DOMException('timeout', 'TimeoutError'),
  ])('handles network/timeout failures', async (error) => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(error);
    await expect(provider().rates(to, sender, parcel)).rejects.toMatchObject({
      response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
    });
  });

  it('never calls Shippo without an API key', async () => {
    const mock = jest.spyOn(globalThis, 'fetch');
    await expect(
      new ShippoAddressProvider(new ShippingConfig(new ConfigService())).rates(
        to,
        sender,
        parcel,
      ),
    ).rejects.toMatchObject({
      response: { code: 'SHIPPING_PROVIDER_UNAVAILABLE' },
    });
    expect(mock).not.toHaveBeenCalled();
  });

  it.each([
    ['10.05', 1005],
    ['10.5', 1050],
    ['0', 0],
    ['0.29', 29],
    ['123456.99', 12345699],
  ])('converts %s to %d cents without float rounding', (amount, cents) =>
    expect(toCents(amount)).toBe(cents),
  );
});
