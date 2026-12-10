import { Availability } from '../products/availability/availability';
import {
  DASHBOARD_TIMEZONE,
  DailySalesPointDto,
  DashboardIndicatorDto,
  DashboardMetricValueDto,
  DashboardPeriodDays,
  DashboardPeriodDto,
  DashboardTaskItemDto,
  IndicatorState,
  LowStockItemDto,
  TopProductItemDto,
} from './dto/admin-dashboard.dto';
import type {
  DashboardOrderRecord,
  DashboardOrderStatus,
  DashboardStockRecord,
} from './interfaces/dashboard-sources.interface';

const PAID_ORDER_STATUSES = new Set<DashboardOrderStatus>([
  'PAID',
  'PREPARING',
  'SHIPPED',
  'DELIVERED',
]);

const LOW_STOCK_THRESHOLD = 5;
const TOP_PRODUCTS_LIMIT = 5;
const PENDING_TASKS_LIMIT = 10;

const EUROS_FORMATTER = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
});

const PARIS_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: DASHBOARD_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const PARIS_SHORT_DATETIME_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  timeZone: DASHBOARD_TIMEZONE,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export interface IndicatorDefinition {
  readonly label: string;
  readonly definition: string;
  readonly unit: string | null;
  readonly scopedToPeriod: boolean;
}

export function buildIndicatorDefinitions(days: DashboardPeriodDays) {
  return {
    ventes: {
      label: 'Ventes',
      definition: `Somme TTC des commandes payées sur les ${days} derniers jours (${DASHBOARD_TIMEZONE}). Les commandes annulées et les montants remboursés en sont retirés.`,
      unit: 'euros TTC',
      scopedToPeriod: true,
    },
    commandes: {
      label: 'Commandes',
      definition: `Commandes payées sur les ${days} derniers jours (${DASHBOARD_TIMEZONE}), annulations exclues. Un remboursement partiel n en retire pas la commande.`,
      unit: 'commandes',
      scopedToPeriod: true,
    },
    abonnes: {
      label: 'Abonnés TEA-BOX',
      definition:
        'Abonnements TEA-BOX actifs au dernier jour de la période. C est un état à une date, pas un cumul.',
      unit: 'abonnés',
      scopedToPeriod: false,
    },
    teaomatic: {
      label: 'Mélanges TeaOMatic',
      definition:
        'Mélanges TeaOMatic commandés et pas encore préparés, quelle que soit leur date de commande.',
      unit: 'mélanges',
      scopedToPeriod: false,
    },
    ventesParJour: {
      label: 'Ventes par jour',
      definition: `Montant TTC net encaissé chaque jour de la période (${DASHBOARD_TIMEZONE}), selon la même règle que la tuile Ventes.`,
      unit: 'euros TTC',
      scopedToPeriod: true,
    },
    aFaire: {
      label: 'À faire',
      definition:
        'Commandes payées en attente de préparation par l équipe, les plus anciennes d abord.',
      unit: null,
      scopedToPeriod: false,
    },
    stockBas: {
      label: 'Stock bas',
      definition:
        'Produits publiés en rupture (0) ou à cinq unités ou moins (1 à 5), triés du plus urgent au moins urgent avec le stock exact.',
      unit: 'produits',
      scopedToPeriod: false,
    },
    meilleuresVentes: {
      label: 'Meilleures ventes',
      definition: `Produits les plus vendus sur les ${days} derniers jours, en unités commandées hors annulations.`,
      unit: 'unités',
      scopedToPeriod: true,
    },
  } satisfies Record<string, IndicatorDefinition>;
}

export function unavailableIndicator<T>(
  def: IndicatorDefinition,
  reason: string,
): DashboardIndicatorDto<T> {
  return {
    ...def,
    state: IndicatorState.UNAVAILABLE,
    value: null,
    precision: null,
    measuredAt: null,
    reason,
  };
}

export function measuredIndicator<T>(
  def: IndicatorDefinition,
  value: T,
  options: {
    empty: boolean;
    measuredAt: string;
    precision?: string | null;
  },
): DashboardIndicatorDto<T> {
  return {
    ...def,
    state: options.empty ? IndicatorState.EMPTY : IndicatorState.AVAILABLE,
    value: options.empty ? null : value,
    precision: options.empty ? null : (options.precision ?? null),
    measuredAt: options.measuredAt,
    reason: null,
  };
}

export function formatParisDay(date: Date): string {
  return PARIS_DATE_FORMATTER.format(date);
}

function addCalendarDays(isoDay: string, delta: number): string {
  const [year, month, day] = isoDay.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + delta));
  return utc.toISOString().slice(0, 10);
}

export function computeDashboardPeriod(
  days: DashboardPeriodDays,
  now: Date = new Date(),
): {
  period: DashboardPeriodDto;
  currentDays: string[];
  previousDays: string[];
  queryStartUtc: Date;
  queryEndUtc: Date;
} {
  const end = formatParisDay(now);
  const start = addCalendarDays(end, -(days - 1));
  const previousStart = addCalendarDays(start, -days);

  const currentDays = Array.from({ length: days }, (_, index) =>
    addCalendarDays(start, index),
  );
  const previousDays = Array.from({ length: days }, (_, index) =>
    addCalendarDays(previousStart, index),
  );

  // Marge de +/- 1 jour en UTC pour couvrir largement Europe/Paris (UTC+1/+2)
  const queryStartUtc = new Date(
    `${addCalendarDays(previousStart, -1)}T00:00:00.000Z`,
  );
  const queryEndUtc = new Date(`${addCalendarDays(end, 1)}T23:59:59.999Z`);

  return {
    period: {
      days,
      start,
      end,
      timezone: DASHBOARD_TIMEZONE,
    },
    currentDays,
    previousDays,
    queryStartUtc,
    queryEndUtc,
  };
}

function formatEvolutionPrecision(
  currentCents: number,
  previousCents: number,
): string {
  if (previousCents === 0) {
    return 'période précédente vide';
  }
  const percentage = Math.round(
    ((currentCents - previousCents) / previousCents) * 100,
  );
  const sign = percentage >= 0 ? '+' : '−';
  return `${sign}${Math.abs(percentage)} % vs période précédente`;
}

function formatAverageOrderPrecision(
  netSalesCents: number,
  ordersCount: number,
): string {
  const averageCents = Math.round(netSalesCents / ordersCount);
  return `Panier moyen ${EUROS_FORMATTER.format(averageCents / 100)}`;
}

function isCountedPaidOrder(order: DashboardOrderRecord): boolean {
  return PAID_ORDER_STATUSES.has(order.status) && order.paidAt !== null;
}

function netOrderAmountCents(order: DashboardOrderRecord): number {
  const refunded = Math.max(0, order.refundedCents);
  return Math.max(0, order.totalCents - refunded);
}

export function computeOrderIndicators(
  orders: readonly DashboardOrderRecord[],
  days: DashboardPeriodDays,
  currentDays: readonly string[],
  previousDays: readonly string[],
  measuredAt: string,
): {
  ventes: DashboardIndicatorDto<DashboardMetricValueDto>;
  commandes: DashboardIndicatorDto<DashboardMetricValueDto>;
  ventesParJour: DashboardIndicatorDto<DailySalesPointDto[]>;
  aFaire: DashboardIndicatorDto<DashboardTaskItemDto[]>;
  meilleuresVentes: DashboardIndicatorDto<TopProductItemDto[]>;
} {
  const defs = buildIndicatorDefinitions(days);
  const currentSet = new Set(currentDays);
  const previousSet = new Set(previousDays);

  const dailyTotals = new Map<string, number>(
    currentDays.map((day) => [day, 0]),
  );
  const productSales = new Map<string, TopProductItemDto>();

  let currentSalesCents = 0;
  let previousSalesCents = 0;
  let currentOrdersCount = 0;
  const ordersToPrepare: DashboardOrderRecord[] = [];

  for (const order of orders) {
    if (order.status === 'PAID') {
      ordersToPrepare.push(order);
    }

    if (!isCountedPaidOrder(order) || !order.paidAt) {
      continue;
    }

    const paidDay = formatParisDay(order.paidAt);
    const netAmount = netOrderAmountCents(order);

    if (currentSet.has(paidDay)) {
      currentSalesCents += netAmount;
      currentOrdersCount += 1;
      dailyTotals.set(paidDay, (dailyTotals.get(paidDay) ?? 0) + netAmount);

      for (const item of order.items) {
        if (item.quantity <= 0) continue;
        const existing = productSales.get(item.productId);
        if (existing) {
          existing.quantity += item.quantity;
        } else {
          productSales.set(item.productId, {
            id: item.productId,
            name: item.productName,
            detail: item.detail,
            image: item.image,
            quantity: item.quantity,
          });
        }
      }
    } else if (previousSet.has(paidDay)) {
      previousSalesCents += netAmount;
    }
  }

  const isPeriodEmpty = currentOrdersCount === 0;

  const ventes = measuredIndicator<DashboardMetricValueDto>(
    defs.ventes,
    { value: currentSalesCents, format: 'euros', suffix: null },
    {
      empty: isPeriodEmpty,
      measuredAt,
      precision: isPeriodEmpty
        ? null
        : formatEvolutionPrecision(currentSalesCents, previousSalesCents),
    },
  );

  const commandes = measuredIndicator<DashboardMetricValueDto>(
    defs.commandes,
    { value: currentOrdersCount, format: 'entier', suffix: null },
    {
      empty: isPeriodEmpty,
      measuredAt,
      precision: isPeriodEmpty
        ? null
        : formatAverageOrderPrecision(currentSalesCents, currentOrdersCount),
    },
  );

  const dailyPoints: DailySalesPointDto[] = currentDays.map((date) => ({
    date,
    amountCents: dailyTotals.get(date) ?? 0,
  }));
  const ventesParJour = measuredIndicator<DailySalesPointDto[]>(
    defs.ventesParJour,
    dailyPoints,
    {
      empty: isPeriodEmpty,
      measuredAt,
    },
  );

  const topProducts = [...productSales.values()]
    .sort(
      (a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, 'fr'),
    )
    .slice(0, TOP_PRODUCTS_LIMIT);
  const meilleuresVentes = measuredIndicator<TopProductItemDto[]>(
    defs.meilleuresVentes,
    topProducts,
    {
      empty: topProducts.length === 0,
      measuredAt,
    },
  );

  const tasks: DashboardTaskItemDto[] = ordersToPrepare
    .sort((a, b) => {
      const timeA = a.paidAt?.getTime() ?? 0;
      const timeB = b.paidAt?.getTime() ?? 0;
      return timeA - timeB;
    })
    .slice(0, PENDING_TASKS_LIMIT)
    .map((order) => {
      const dateLabel = order.paidAt
        ? PARIS_SHORT_DATETIME_FORMATTER.format(order.paidAt)
        : null;
      const detailParts = [dateLabel, order.shippingMethodName].filter(Boolean);
      return {
        id: `order-${order.id}`,
        title: `Commande #${order.number}`,
        detail: detailParts.length ? detailParts.join(' · ') : null,
        badge: 'À préparer',
        tone: 'attente',
        link: null,
      };
    });

  const aFaire = measuredIndicator<DashboardTaskItemDto[]>(defs.aFaire, tasks, {
    empty: tasks.length === 0,
    measuredAt,
  });

  return {
    ventes,
    commandes,
    ventesParJour,
    aFaire,
    meilleuresVentes,
  };
}

export function computeLowStockIndicator(
  products: readonly DashboardStockRecord[],
  days: DashboardPeriodDays,
  measuredAt: string,
): DashboardIndicatorDto<LowStockItemDto[]> {
  const defs = buildIndicatorDefinitions(days);
  const rows: LowStockItemDto[] = products
    .filter((product) => product.totalStock <= LOW_STOCK_THRESHOLD)
    .map((product) => {
      const availability =
        product.totalStock <= 0
          ? Availability.OUT_OF_STOCK
          : Availability.LOW_STOCK;
      return {
        id: product.id,
        name: product.name,
        detail: product.origin,
        image: product.image,
        stock: Math.max(0, product.totalStock),
        availability,
      };
    })
    .sort((a, b) => {
      const urgencyA = a.availability === Availability.OUT_OF_STOCK ? 0 : 1;
      const urgencyB = b.availability === Availability.OUT_OF_STOCK ? 0 : 1;
      return (
        urgencyA - urgencyB ||
        a.stock - b.stock ||
        a.name.localeCompare(b.name, 'fr')
      );
    });

  return measuredIndicator(defs.stockBas, rows, {
    empty: rows.length === 0,
    measuredAt,
  });
}
