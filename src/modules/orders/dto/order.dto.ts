import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CancellationReason,
  OrderProductType,
  OrderStatus,
} from '../enums/order.enums';

export class OrderBoxComponentDto {
  @ApiProperty() sku!: string;
  @ApiProperty() productName!: string;
  @ApiProperty() variantLabel!: string;
  @ApiProperty({ type: 'integer' }) quantity!: number;
  @ApiPropertyOptional({ type: 'integer', nullable: true })
  position?: number | null;
}

export class OrderItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() sku!: string;
  @ApiProperty() productName!: string;
  @ApiProperty() variantLabel!: string;
  @ApiProperty({ enum: OrderProductType, enumName: 'ProductType' })
  productType!: OrderProductType;
  @ApiProperty({ type: 'integer' }) unitPriceCents!: number;
  @ApiProperty({ type: 'integer' }) vatRateBps!: number;
  @ApiProperty({ type: 'integer' }) quantity!: number;
  @ApiProperty({ type: 'integer' }) lineTotalCents!: number;
  @ApiProperty({ type: 'string', nullable: true }) imageUrl!: string | null;
  @ApiProperty({ type: [OrderBoxComponentDto], nullable: true })
  components!: OrderBoxComponentDto[] | null;
}

export class OrderVatLineDto {
  @ApiProperty({ type: 'integer' }) rateBps!: number;
  @ApiProperty({ type: 'integer' }) baseCents!: number;
  @ApiProperty({ type: 'integer' }) vatCents!: number;
  @ApiProperty({ type: 'integer' }) totalCents!: number;
}

export class OrderShippingAddressDto {
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty() line1!: string;
  @ApiProperty({ type: 'string', nullable: true }) line2!: string | null;
  @ApiProperty() postalCode!: string;
  @ApiProperty() city!: string;
  @ApiProperty({ enum: ['FR'] }) country!: string;
  @ApiProperty() phone!: string;
}

export class OrderShippingMethodDto {
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
}

/** Détail d'une commande (contrat `Order`), construit uniquement depuis les données gelées. */
export class OrderDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'BR-2026-000001' }) number!: string;
  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status!: OrderStatus;
  @ApiProperty({ enum: ['EUR'] }) currency!: 'EUR';
  @ApiProperty({ type: [OrderItemDto] }) items!: OrderItemDto[];
  @ApiProperty({ type: 'integer' }) itemsTotalCents!: number;
  @ApiProperty({ type: 'integer' }) discountCents!: number;
  @ApiProperty({ type: 'integer' }) shippingCents!: number;
  @ApiProperty({ type: 'integer' }) totalCents!: number;
  @ApiProperty({ type: [OrderVatLineDto] }) vatBreakdown!: OrderVatLineDto[];
  @ApiProperty({ type: OrderShippingAddressDto })
  shippingAddress!: OrderShippingAddressDto;
  @ApiProperty({ type: OrderShippingMethodDto })
  shippingMethod!: OrderShippingMethodDto;
  @ApiProperty({
    type: 'string',
    format: 'date-time',
    nullable: true,
    description: 'Renseigné tant que `PENDING_PAYMENT`',
  })
  reservationExpiresAt!: string | null;
  @ApiProperty({ type: 'string', format: 'date-time', nullable: true })
  paidAt!: string | null;
  @ApiProperty({ type: 'string', format: 'date-time', nullable: true })
  cancelledAt!: string | null;
  @ApiProperty({
    enum: CancellationReason,
    enumName: 'CancellationReason',
    nullable: true,
  })
  cancellationReason!: CancellationReason | null;
  @ApiProperty({ type: 'integer' }) refundedCents!: number;
  @ApiProperty({
    type: Object,
    nullable: true,
    description:
      'Expédition (US-053) : toujours null tant qu’elle n’existe pas.',
  })
  shipment!: null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}
