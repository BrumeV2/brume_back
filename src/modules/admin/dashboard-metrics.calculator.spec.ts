import { Availability } from '../products/availability/availability';
import {
  computeDashboardPeriod,
  computeLowStockIndicator,
  computeOrderIndicators,
} from './dashboard-metrics.calculator';
import { IndicatorState } from './dto/admin-dashboard.dto';
import type {
  DashboardOrderRecord,
  DashboardStockRecord,
} from './interfaces/dashboard-sources.interface';

describe('dashboard-metrics.calculator (US-079 / SCRUM-315)', () => {
  const NOW = new Date('2026-12-10T10:00:00.000Z'); // 10 decembre 2026 11:00 Europe/Paris
  const MEASURED_AT = '2026-12-10T10:00:00.000Z';

  it('calcule exactement ventes, commandes, ventesParJour, meilleuresVentes et aFaire avec annulations et remboursements', () => {
    const { period, currentDays, previousDays } = computeDashboardPeriod(
      7,
      NOW,
    );
    expect(period).toEqual({
      days: 7,
      start: '2026-12-04',
      end: '2026-12-10',
      timezone: 'Europe/Paris',
    });

    const orders: DashboardOrderRecord[] = [
      // 1. Commande payee normale dans la periode courante (10 dec 2026, 23:30 UTC le 9 = 00:30 Paris le 10 !)
      {
        id: 'ord-1',
        number: 'BR-2026-000101',
        status: 'PAID',
        totalCents: 5000,
        refundedCents: 0,
        paidAt: new Date('2026-12-09T23:30:00.000Z'), // 10-12 en Europe/Paris
        shippingMethodName: 'Colissimo',
        items: [
          {
            productId: 'prod-matcha',
            productName: 'Matcha cérémonie',
            detail: 'Japon',
            image: null,
            quantity: 2,
          },
        ],
      },
      // 2. Commande livree avec remboursement PARTIEL : compte dans commandes (1), CA net = 4000 - 1500 = 2500
      {
        id: 'ord-2',
        number: 'BR-2026-000102',
        status: 'DELIVERED',
        totalCents: 4000,
        refundedCents: 1500,
        paidAt: new Date('2026-12-06T12:00:00.000Z'), // 06-12 Paris
        shippingMethodName: 'Point relais',
        items: [
          {
            productId: 'prod-matcha',
            productName: 'Matcha cérémonie',
            detail: 'Japon',
            image: null,
            quantity: 1,
          },
          {
            productId: 'prod-assam',
            productName: 'Assam Nature',
            detail: 'Inde',
            image: null,
            quantity: 4,
          },
        ],
      },
      // 3. Commande ANNULEE (remboursement total) : exclue de ventes, commandes, histogramme et meilleures ventes
      {
        id: 'ord-cancelled',
        number: 'BR-2026-000103',
        status: 'CANCELLED',
        totalCents: 9000,
        refundedCents: 9000,
        paidAt: new Date('2026-12-08T10:00:00.000Z'),
        shippingMethodName: 'Colissimo',
        items: [
          {
            productId: 'prod-ghost',
            productName: 'Produit annulé',
            detail: null,
            image: null,
            quantity: 99,
          },
        ],
      },
      // 4. Commande PENDING_PAYMENT : exclue de tout
      {
        id: 'ord-pending',
        number: 'BR-2026-000104',
        status: 'PENDING_PAYMENT',
        totalCents: 3000,
        refundedCents: 0,
        paidAt: null,
        shippingMethodName: 'Colissimo',
        items: [],
      },
      // 5. Commande PAID plus ancienne hors periode courante mais dans periode precedente :
      //    compte dans periode precedente (CA net = 5000) ET apparait en premier dans aFaire !
      {
        id: 'ord-prev',
        number: 'BR-2026-000090',
        status: 'PAID',
        totalCents: 6000,
        refundedCents: 1000,
        paidAt: new Date('2026-12-01T09:00:00.000Z'), // periode precedente [27-11 .. 03-12]
        shippingMethodName: 'Chronopost',
        items: [],
      },
    ];

    const result = computeOrderIndicators(
      orders,
      7,
      currentDays,
      previousDays,
      MEASURED_AT,
    );

    // CA net courant = 5000 + (4000 - 1500) = 7500 ; precedent = 5000 => +50 %
    expect(result.ventes).toMatchObject({
      state: IndicatorState.AVAILABLE,
      value: { value: 7500, format: 'euros', suffix: null },
      precision: '+50 % vs période précédente',
      measuredAt: MEASURED_AT,
      reason: null,
    });

    // Commandes payees non annulees = 2 (ord-1 et ord-2) ; panier moyen = 3750 centimes (37,50 €)
    expect(result.commandes.state).toBe(IndicatorState.AVAILABLE);
    expect(result.commandes.value).toEqual({
      value: 2,
      format: 'entier',
      suffix: null,
    });
    expect(result.commandes.precision).toContain('37,50');

    // Histogramme journalier : 7 points, 2026-12-06 = 2500 et 2026-12-10 = 5000 (grace au fuseau Paris)
    expect(result.ventesParJour.state).toBe(IndicatorState.AVAILABLE);
    expect(result.ventesParJour.value).toEqual([
      { date: '2026-12-04', amountCents: 0 },
      { date: '2026-12-05', amountCents: 0 },
      { date: '2026-12-06', amountCents: 2500 },
      { date: '2026-12-07', amountCents: 0 },
      { date: '2026-12-08', amountCents: 0 },
      { date: '2026-12-09', amountCents: 0 },
      { date: '2026-12-10', amountCents: 5000 },
    ]);

    // Meilleures ventes : Assam (4) avant Matcha (3), produit annule exclu
    expect(result.meilleuresVentes.state).toBe(IndicatorState.AVAILABLE);
    expect(result.meilleuresVentes.value).toEqual([
      {
        id: 'prod-assam',
        name: 'Assam Nature',
        detail: 'Inde',
        image: null,
        quantity: 4,
      },
      {
        id: 'prod-matcha',
        name: 'Matcha cérémonie',
        detail: 'Japon',
        image: null,
        quantity: 3,
      },
    ]);

    // A faire : les commandes PAID les plus anciennes d'abord (ord-prev puis ord-1)
    expect(result.aFaire.state).toBe(IndicatorState.AVAILABLE);
    expect(result.aFaire.value?.map((t) => t.title)).toEqual([
      'Commande #BR-2026-000090',
      'Commande #BR-2026-000101',
    ]);
  });

  it('renvoie l etat EMPTY (jamais UNAVAILABLE ni 0) lorsque la periode ne contient aucune commande payee', () => {
    const { currentDays, previousDays } = computeDashboardPeriod(14, NOW);
    const result = computeOrderIndicators(
      [
        {
          id: 'ord-cancel',
          number: 'BR-2026-000200',
          status: 'CANCELLED',
          totalCents: 2000,
          refundedCents: 2000,
          paidAt: new Date('2026-12-08T10:00:00.000Z'),
          shippingMethodName: null,
          items: [],
        },
      ],
      14,
      currentDays,
      previousDays,
      MEASURED_AT,
    );

    for (const indicator of [
      result.ventes,
      result.commandes,
      result.ventesParJour,
      result.meilleuresVentes,
      result.aFaire,
    ]) {
      expect(indicator.state).toBe(IndicatorState.EMPTY);
      expect(indicator.value).toBeNull();
      expect(indicator.reason).toBeNull();
      expect(indicator.measuredAt).toBe(MEASURED_AT);
    }
  });

  it('trie stockBas par urgence (OUT_OF_STOCK puis LOW_STOCK puis stock croissant) avec stock exact', () => {
    const products: DashboardStockRecord[] = [
      {
        id: 'p-ok',
        name: 'Sencha',
        origin: 'Japon',
        image: null,
        totalStock: 20,
      },
      {
        id: 'p-low-3',
        name: 'Da Hong Pao',
        origin: 'Chine',
        image: null,
        totalStock: 3,
      },
      {
        id: 'p-out',
        name: 'Kukicha',
        origin: 'Japon',
        image: null,
        totalStock: 0,
      },
      {
        id: 'p-low-1',
        name: 'Oolong',
        origin: 'Taïwan',
        image: null,
        totalStock: 1,
      },
    ];

    const indicator = computeLowStockIndicator(products, 14, MEASURED_AT);
    expect(indicator.state).toBe(IndicatorState.AVAILABLE);
    expect(indicator.value).toEqual([
      {
        id: 'p-out',
        name: 'Kukicha',
        detail: 'Japon',
        image: null,
        stock: 0,
        availability: Availability.OUT_OF_STOCK,
      },
      {
        id: 'p-low-1',
        name: 'Oolong',
        detail: 'Taïwan',
        image: null,
        stock: 1,
        availability: Availability.LOW_STOCK,
      },
      {
        id: 'p-low-3',
        name: 'Da Hong Pao',
        detail: 'Chine',
        image: null,
        stock: 3,
        availability: Availability.LOW_STOCK,
      },
    ]);
  });

  it('renvoie EMPTY pour stockBas lorsque tous les produits publies ont un stock superieur a 5', () => {
    const indicator = computeLowStockIndicator(
      [
        {
          id: 'p-ok',
          name: 'Sencha',
          origin: 'Japon',
          image: null,
          totalStock: 12,
        },
      ],
      14,
      MEASURED_AT,
    );
    expect(indicator.state).toBe(IndicatorState.EMPTY);
    expect(indicator.value).toBeNull();
    expect(indicator.reason).toBeNull();
  });
});
