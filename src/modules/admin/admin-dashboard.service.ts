import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  buildIndicatorDefinitions,
  computeDashboardPeriod,
  computeLowStockIndicator,
  computeOrderIndicators,
  unavailableIndicator,
} from './dashboard-metrics.calculator';
import {
  AdminDashboardResponseDto,
  DailySalesPointDto,
  DashboardMetricValueDto,
  DashboardPeriodDays,
  DashboardTaskItemDto,
  DEFAULT_DASHBOARD_DAYS,
  LowStockItemDto,
  TopProductItemDto,
} from './dto/admin-dashboard.dto';
import {
  ORDERS_METRICS_SOURCE,
  STOCK_METRICS_SOURCE,
  type OrdersMetricsSource,
  type SourceReadResult,
  type StockMetricsSource,
} from './interfaces/dashboard-sources.interface';

const SUBSCRIPTIONS_UNAVAILABLE_REASON =
  'Le module abonnements TEA-BOX n est pas encore disponible.';
const TEAOMATIC_UNAVAILABLE_REASON =
  'Le module TeaOMatic n est pas encore disponible.';

@Injectable()
export class AdminDashboardService {
  private readonly logger = new Logger(AdminDashboardService.name);

  constructor(
    @Inject(STOCK_METRICS_SOURCE)
    private readonly stockSource: StockMetricsSource,
    @Inject(ORDERS_METRICS_SOURCE)
    private readonly ordersSource: OrdersMetricsSource,
  ) {}

  async getDashboard(
    days: DashboardPeriodDays = DEFAULT_DASHBOARD_DAYS,
    now: Date = new Date(),
  ): Promise<AdminDashboardResponseDto> {
    const refreshedAt = now.toISOString();
    const defs = buildIndicatorDefinitions(days);
    const { period, currentDays, previousDays, queryStartUtc, queryEndUtc } =
      computeDashboardPeriod(days, now);

    const [stockResult, ordersResult] = await Promise.all([
      this.safeRead('stock', () =>
        this.stockSource.loadPublishedProductsStock(),
      ),
      this.safeRead('orders', () =>
        this.ordersSource.loadOrdersForWindow(queryStartUtc, queryEndUtc),
      ),
    ]);

    const stockBas =
      stockResult.status === 'OK'
        ? computeLowStockIndicator(
            stockResult.data,
            days,
            stockResult.measuredAt,
          )
        : unavailableIndicator<LowStockItemDto[]>(
            defs.stockBas,
            stockResult.reason,
          );

    const orderIndicators =
      ordersResult.status === 'OK'
        ? computeOrderIndicators(
            ordersResult.data,
            days,
            currentDays,
            previousDays,
            ordersResult.measuredAt,
          )
        : {
            ventes: unavailableIndicator<DashboardMetricValueDto>(
              defs.ventes,
              ordersResult.reason,
            ),
            commandes: unavailableIndicator<DashboardMetricValueDto>(
              defs.commandes,
              ordersResult.reason,
            ),
            ventesParJour: unavailableIndicator<DailySalesPointDto[]>(
              defs.ventesParJour,
              ordersResult.reason,
            ),
            aFaire: unavailableIndicator<DashboardTaskItemDto[]>(
              defs.aFaire,
              ordersResult.reason,
            ),
            meilleuresVentes: unavailableIndicator<TopProductItemDto[]>(
              defs.meilleuresVentes,
              ordersResult.reason,
            ),
          };

    const response: AdminDashboardResponseDto = {
      period,
      refreshedAt,
      ventes: orderIndicators.ventes,
      commandes: orderIndicators.commandes,
      abonnes: unavailableIndicator(
        defs.abonnes,
        SUBSCRIPTIONS_UNAVAILABLE_REASON,
      ),
      teaomatic: unavailableIndicator(
        defs.teaomatic,
        TEAOMATIC_UNAVAILABLE_REASON,
      ),
      ventesParJour: orderIndicators.ventesParJour,
      aFaire: orderIndicators.aFaire,
      stockBas,
      meilleuresVentes: orderIndicators.meilleuresVentes,
    };

    this.logger.log(
      JSON.stringify({
        event: 'ADMIN_DASHBOARD_READ',
        days: period.days,
        stockState: response.stockBas.state,
        ordersState: response.ventes.state,
        message: `Tableau de bord administrateur consulte (${period.days} jours)`,
      }),
    );

    return response;
  }

  private async safeRead<T>(
    sourceName: string,
    loader: () => Promise<SourceReadResult<T>>,
  ): Promise<SourceReadResult<T>> {
    try {
      return await loader();
    } catch (error) {
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      this.logger.error(
        JSON.stringify({
          event: 'DASHBOARD_AGGREGATE_FAILED',
          source: sourceName,
          errorName,
          message: `Panne inattendue de l agregat ${sourceName}`,
        }),
      );
      return {
        status: 'UNAVAILABLE',
        reason: `Agrégat ${sourceName} momentanément indisponible.`,
      };
    }
  }
}
