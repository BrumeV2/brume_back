import { Module } from '@nestjs/common';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminDashboardService } from './admin-dashboard.service';
import {
  ORDERS_METRICS_SOURCE,
  STOCK_METRICS_SOURCE,
} from './interfaces/dashboard-sources.interface';
import { OrdersMetricsRepositorySource } from './orders-metrics.source';
import { StockMetricsRepositorySource } from './stock-metrics.source';

@Module({
  controllers: [AdminDashboardController],
  providers: [
    RolesGuard,
    AdminDashboardService,
    StockMetricsRepositorySource,
    OrdersMetricsRepositorySource,
    {
      provide: STOCK_METRICS_SOURCE,
      useExisting: StockMetricsRepositorySource,
    },
    {
      provide: ORDERS_METRICS_SOURCE,
      useExisting: OrdersMetricsRepositorySource,
    },
  ],
  exports: [AdminDashboardService],
})
export class AdminModule {}
