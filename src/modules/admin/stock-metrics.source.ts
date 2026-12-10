import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type {
  DashboardStockRecord,
  SourceReadResult,
  StockMetricsSource,
} from './interfaces/dashboard-sources.interface';

interface RawStockRow {
  id: string;
  name: string;
  origin: string | null;
  image: string | null;
  total_stock: string;
}

@Injectable()
export class StockMetricsRepositorySource implements StockMetricsSource {
  private readonly logger = new Logger(StockMetricsRepositorySource.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async loadPublishedProductsStock(): Promise<
    SourceReadResult<DashboardStockRecord[]>
  > {
    try {
      const rows = await this.dataSource.query<RawStockRow[]>(`
        SELECT
          p.id,
          p.name,
          p.origin,
          p.image,
          COALESCE(SUM(pf.stock), 0) AS total_stock
        FROM products p
        LEFT JOIN product_formats pf ON pf."productId" = p.id
        WHERE p.published = true
        GROUP BY p.id, p.name, p.origin, p.image
      `);

      const data: DashboardStockRecord[] = rows.map((row) => ({
        id: row.id,
        name: row.name,
        origin: row.origin,
        image: row.image,
        totalStock: Number(row.total_stock),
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
          source: 'stock',
          errorName,
          message: 'Echec de lecture des stocks pour le tableau de bord',
        }),
      );
      return {
        status: 'UNAVAILABLE',
        reason:
          'Source catalogue indisponible : impossible de lire les stocks.',
      };
    }
  }
}
