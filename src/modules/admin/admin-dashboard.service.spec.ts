import { jest } from '@jest/globals';
import { AdminDashboardService } from './admin-dashboard.service';
import { IndicatorState } from './dto/admin-dashboard.dto';
import type {
  OrdersMetricsSource,
  StockMetricsSource,
} from './interfaces/dashboard-sources.interface';

describe('AdminDashboardService — isolation des pannes et etats distincts', () => {
  const NOW = new Date('2026-12-10T11:00:00.000Z');

  it('isole un agregat en panne en UNAVAILABLE (jamais 0) sans degrader les autres indicateurs', async () => {
    const stockSource: StockMetricsSource = {
      loadPublishedProductsStock: jest.fn<
        StockMetricsSource['loadPublishedProductsStock']
      >(() =>
        Promise.resolve({
          status: 'OK',
          measuredAt: NOW.toISOString(),
          data: [
            {
              id: 'p-1',
              name: 'Kukicha',
              origin: 'Japon',
              image: null,
              totalStock: 0,
            },
          ],
        }),
      ),
    };
    const ordersSource: OrdersMetricsSource = {
      loadOrdersForWindow: jest.fn<OrdersMetricsSource['loadOrdersForWindow']>(
        () => Promise.reject(new Error('Database connection timeout')),
      ),
    };

    const service = new AdminDashboardService(stockSource, ordersSource);
    const dashboard = await service.getDashboard(14, NOW);

    expect(dashboard.period).toEqual({
      days: 14,
      start: '2026-11-27',
      end: '2026-12-10',
      timezone: 'Europe/Paris',
    });
    expect(dashboard.refreshedAt).toBe(NOW.toISOString());

    // Stock reste AVAILABLE
    expect(dashboard.stockBas.state).toBe(IndicatorState.AVAILABLE);
    expect(dashboard.stockBas.value).toHaveLength(1);

    // Commandes en panne -> UNAVAILABLE, valeur null (jamais 0), motif present
    for (const indicator of [
      dashboard.ventes,
      dashboard.commandes,
      dashboard.ventesParJour,
      dashboard.aFaire,
      dashboard.meilleuresVentes,
    ]) {
      expect(indicator.state).toBe(IndicatorState.UNAVAILABLE);
      expect(indicator.value).toBeNull();
      expect(indicator.measuredAt).toBeNull();
      expect(typeof indicator.reason).toBe('string');
      expect(indicator.reason!.length).toBeGreaterThan(0);
    }

    // Modules non encore deployes -> UNAVAILABLE
    expect(dashboard.abonnes.state).toBe(IndicatorState.UNAVAILABLE);
    expect(dashboard.teaomatic.state).toBe(IndicatorState.UNAVAILABLE);
  });

  it('distingue une periode vide (EMPTY) d une panne d agregat (UNAVAILABLE)', async () => {
    const stockSource: StockMetricsSource = {
      loadPublishedProductsStock: jest.fn<
        StockMetricsSource['loadPublishedProductsStock']
      >(() =>
        Promise.resolve({
          status: 'UNAVAILABLE',
          reason: 'Source stock en panne',
        }),
      ),
    };
    const ordersSource: OrdersMetricsSource = {
      loadOrdersForWindow: jest.fn<OrdersMetricsSource['loadOrdersForWindow']>(
        () =>
          Promise.resolve({
            status: 'OK',
            measuredAt: NOW.toISOString(),
            data: [],
          }),
      ),
    };

    const service = new AdminDashboardService(stockSource, ordersSource);
    const dashboard = await service.getDashboard(30, NOW);

    expect(dashboard.ventes.state).toBe(IndicatorState.EMPTY);
    expect(dashboard.ventes.value).toBeNull();
    expect(dashboard.ventes.measuredAt).toBe(NOW.toISOString());

    expect(dashboard.stockBas.state).toBe(IndicatorState.UNAVAILABLE);
    expect(dashboard.stockBas.value).toBeNull();
    expect(dashboard.stockBas.reason).toBe('Source stock en panne');
  });
});
