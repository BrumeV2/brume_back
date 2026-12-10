export type DashboardOrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'PREPARING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface DashboardOrderLineRecord {
  productId: string;
  productName: string;
  detail: string | null;
  image: string | null;
  quantity: number;
}

export interface DashboardOrderRecord {
  id: string;
  number: string;
  status: DashboardOrderStatus;
  totalCents: number;
  refundedCents: number;
  paidAt: Date | null;
  shippingMethodName: string | null;
  items: DashboardOrderLineRecord[];
}

export interface DashboardStockRecord {
  id: string;
  name: string;
  origin: string | null;
  image: string | null;
  totalStock: number;
}

export type SourceReadResult<T> =
  | { status: 'OK'; data: T; measuredAt: string }
  | { status: 'UNAVAILABLE'; reason: string };

export const ORDERS_METRICS_SOURCE = Symbol('ORDERS_METRICS_SOURCE');
export const STOCK_METRICS_SOURCE = Symbol('STOCK_METRICS_SOURCE');

export interface OrdersMetricsSource {
  loadOrdersForWindow(
    windowStartUtc: Date,
    windowEndUtc: Date,
  ): Promise<SourceReadResult<DashboardOrderRecord[]>>;
}

export interface StockMetricsSource {
  loadPublishedProductsStock(): Promise<
    SourceReadResult<DashboardStockRecord[]>
  >;
}
