import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type {
  DashboardOrderLineRecord,
  DashboardOrderRecord,
  DashboardOrderStatus,
  OrdersMetricsSource,
  SourceReadResult,
} from './interfaces/dashboard-sources.interface';

interface RawOrderRow {
  id: string;
  number: string;
  status: DashboardOrderStatus;
  total_cents: string | number;
  refunded_cents: string | number | null;
  paid_at: Date | string | null;
  shipping_method_name: string | null;
}

interface RawOrderItemRow {
  order_id: string;
  product_id: string;
  product_name: string;
  detail: string | null;
  image: string | null;
  quantity: string | number;
}

@Injectable()
export class OrdersMetricsRepositorySource implements OrdersMetricsSource {
  private readonly logger = new Logger(OrdersMetricsRepositorySource.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async loadOrdersForWindow(
    windowStartUtc: Date,
    windowEndUtc: Date,
  ): Promise<SourceReadResult<DashboardOrderRecord[]>> {
    try {
      const [{ orders_table: ordersTable, items_table: itemsTable }] =
        await this.dataSource.query<
          { orders_table: string | null; items_table: string | null }[]
        >(`
          SELECT
            to_regclass('public.orders') AS orders_table,
            to_regclass('public.order_items') AS items_table
        `);

      if (!ordersTable) {
        return {
          status: 'UNAVAILABLE',
          reason:
            'Le module commandes n est pas encore déployé sur cette base.',
        };
      }

      const rawOrders = await this.dataSource.query<RawOrderRow[]>(
        `
          SELECT
            o.id,
            o.number,
            o.status,
            o.total_cents,
            COALESCE(o.refunded_cents, 0) AS refunded_cents,
            o.paid_at,
            o.shipping_method_name
          FROM orders o
          WHERE
            o.status = 'PAID'
            OR (o.paid_at IS NOT NULL AND o.paid_at BETWEEN $1 AND $2)
        `,
        [windowStartUtc, windowEndUtc],
      );

      const itemsByOrder = new Map<string, DashboardOrderLineRecord[]>();
      if (itemsTable && rawOrders.length > 0) {
        const orderIds = rawOrders.map((row) => row.id);
        const rawItems = await this.dataSource.query<RawOrderItemRow[]>(
          `
            SELECT
              oi.order_id,
              oi.product_id,
              oi.product_name,
              oi.variant_label AS detail,
              NULL::text AS image,
              oi.quantity
            FROM order_items oi
            WHERE oi.order_id = ANY($1::uuid[])
          `,
          [orderIds],
        );
        for (const item of rawItems) {
          const list = itemsByOrder.get(item.order_id) ?? [];
          list.push({
            productId: item.product_id,
            productName: item.product_name,
            detail: item.detail,
            image: item.image,
            quantity: Number(item.quantity),
          });
          itemsByOrder.set(item.order_id, list);
        }
      }

      const data: DashboardOrderRecord[] = rawOrders.map((row) => ({
        id: row.id,
        number: row.number,
        status: row.status,
        totalCents: Number(row.total_cents),
        refundedCents: Number(row.refunded_cents ?? 0),
        paidAt: row.paid_at ? new Date(row.paid_at) : null,
        shippingMethodName: row.shipping_method_name,
        items: itemsByOrder.get(row.id) ?? [],
      }));

      return {
        status: 'OK',
        data,
        measuredAt: new Date().toISOString(),
      };
    } catch (error) {
      const errorName = error instanceof Error ? error.name : 'UnknownError';
      this.logger.error(
        JSON.stringify({
          event: 'DASHBOARD_AGGREGATE_FAILED',
          source: 'orders',
          errorName,
          message: 'Echec de lecture des commandes pour le tableau de bord',
        }),
      );
      return {
        status: 'UNAVAILABLE',
        reason: 'Source commandes indisponible : échec de calcul de l agrégat.',
      };
    }
  }
}
