import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaginatedResponseDto } from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { OrderDto } from './dto/order.dto';
import { OrderSummaryDto, OrderSummaryPageDto } from './dto/order-summary.dto';
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { OrderStatus } from './enums/order.enums';

interface OrderSummaryRow {
  id: string;
  number: string;
  status: OrderStatus;
  totalCents: number;
  itemsCount: number;
  createdAt: Date;
}

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order) private readonly orders: Repository<Order>,
  ) {}

  /**
   * Historique du client (US-050) : uniquement ses commandes, les plus récentes
   * d'abord. L'id départage deux commandes créées au même instant, pour qu'une
   * commande n'apparaisse jamais sur deux pages ni ne disparaisse entre elles.
   */
  async list(
    userId: string,
    { page, limit }: PaginationQueryDto,
  ): Promise<OrderSummaryPageDto> {
    const owned = this.orders
      .createQueryBuilder('o')
      .where('o.userId = :userId', { userId });
    const [rows, total] = await Promise.all([
      owned
        .clone()
        .select('o.id', 'id')
        .addSelect('o.number', 'number')
        .addSelect('o.status', 'status')
        .addSelect('o.totalCents', 'totalCents')
        .addSelect('o.createdAt', 'createdAt')
        .addSelect(
          (items) =>
            items
              .select('COALESCE(SUM(i.quantity), 0)::int')
              .from(OrderItem, 'i')
              .where('i.order_id = o.id'),
          'itemsCount',
        )
        .orderBy('o.createdAt', 'DESC')
        .addOrderBy('o.id', 'DESC')
        .offset((page - 1) * limit)
        .limit(limit)
        .getRawMany<OrderSummaryRow>(),
      owned.getCount(),
    ]);
    return new PaginatedResponseDto(rows.map(toSummary), total, {
      page,
      limit,
    });
  }

  /** Détail lié à l'historique. Une commande d'un autre client est introuvable (404). */
  async get(id: string, userId: string): Promise<OrderDto> {
    const order = await this.orders.findOne({
      where: { id, userId },
      relations: { items: true },
      order: { items: { lineNumber: 'ASC' } },
    });
    if (!order) throw new NotFoundException();
    return toOrder(order);
  }
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

export function toSummary(row: OrderSummaryRow): OrderSummaryDto {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    totalCents: Number(row.totalCents),
    itemsCount: Number(row.itemsCount),
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export function toOrder(order: Order): OrderDto {
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    currency: order.currency,
    items: (order.items ?? []).map((item) => ({
      id: item.id,
      sku: item.sku,
      productName: item.productName,
      variantLabel: item.variantLabel,
      productType: item.productType,
      unitPriceCents: item.unitPriceCents,
      vatRateBps: item.vatRateBps,
      quantity: item.quantity,
      lineTotalCents: item.lineTotalCents,
      imageUrl: item.imageUrl,
      components: item.components,
    })),
    itemsTotalCents: order.itemsTotalCents,
    discountCents: order.discountCents,
    shippingCents: order.shippingCents,
    totalCents: order.totalCents,
    vatBreakdown: order.vatBreakdown,
    shippingAddress: order.shippingAddress,
    shippingMethod: {
      code: order.shippingMethodCode,
      name: order.shippingMethodName,
    },
    reservationExpiresAt:
      order.status === OrderStatus.PENDING_PAYMENT
        ? iso(order.reservationExpiresAt)
        : null,
    paidAt: iso(order.paidAt),
    cancelledAt: iso(order.cancelledAt),
    cancellationReason: order.cancellationReason,
    refundedCents: order.refundedCents,
    shipment: null,
    createdAt: order.createdAt.toISOString(),
  };
}
