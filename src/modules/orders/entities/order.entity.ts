import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { User } from '../../users/entities/user.entity';
import { CancellationReason, OrderStatus } from '../enums/order.enums';
import { OrderItem } from './order-item.entity';

export interface OrderShippingAddress {
  firstName: string;
  lastName: string;
  line1: string;
  line2: string | null;
  postalCode: string;
  city: string;
  country: string;
  phone: string;
}

export interface OrderVatLine {
  rateBps: number;
  baseCents: number;
  vatCents: number;
  totalCents: number;
}

/**
 * Commande figée au moment de l'achat (DATA-MODEL.md). Toute lecture client
 * passe par cette table et `order_items`, jamais par le catalogue.
 */
@Entity('orders')
@Unique('UQ_orders_number', ['number'])
// Historique client (US-050) : filtre propriétaire + tri stable plus récent d'abord.
@Index('IDX_orders_utilisateur_created', { synchronize: false })
@Check('CHK_orders_currency', `"currency" = 'EUR'`)
@Check(
  'CHK_orders_amounts',
  `"items_total_cents" >= 0 AND "discount_cents" >= 0 AND "shipping_cents" >= 0`,
)
@Check(
  'CHK_orders_total',
  `"total_cents" = "items_total_cents" - "discount_cents" + "shipping_cents"`,
)
@Check(
  'CHK_orders_refunded',
  `"refunded_cents" >= 0 AND "refunded_cents" <= "total_cents"`,
)
export class Order extends BaseEntity {
  @Column({ type: 'varchar', length: 20 })
  number!: string;

  @Column({ name: 'utilisateur_id', type: 'uuid' })
  userId!: string;

  // Conservation légale : un compte avec des commandes ne peut pas être supprimé.
  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'utilisateur_id',
    foreignKeyConstraintName: 'FK_orders_utilisateur',
  })
  user?: Relation<User>;

  @Column({ type: 'enum', enum: OrderStatus, enumName: 'order_status' })
  status!: OrderStatus;

  @Column({ type: 'char', length: 3, default: 'EUR' })
  currency!: 'EUR';

  @Column({ name: 'items_total_cents', type: 'int' })
  itemsTotalCents!: number;

  @Column({ name: 'discount_cents', type: 'int', default: 0 })
  discountCents!: number;

  @Column({ name: 'shipping_cents', type: 'int' })
  shippingCents!: number;

  @Column({ name: 'total_cents', type: 'int' })
  totalCents!: number;

  @Column({ name: 'vat_breakdown', type: 'jsonb' })
  vatBreakdown!: OrderVatLine[];

  @Column({ name: 'shipping_address', type: 'jsonb' })
  shippingAddress!: OrderShippingAddress;

  @Column({ name: 'shipping_method_code', type: 'varchar', length: 30 })
  shippingMethodCode!: string;

  @Column({ name: 'shipping_method_name', type: 'varchar', length: 100 })
  shippingMethodName!: string;

  @Column({ name: 'age_declared_at', type: 'timestamptz', nullable: true })
  ageDeclaredAt!: Date | null;

  @Column({ name: 'reservation_expires_at', type: 'timestamptz' })
  reservationExpiresAt!: Date;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({
    name: 'cancellation_reason',
    type: 'enum',
    enum: CancellationReason,
    enumName: 'order_cancellation_reason',
    nullable: true,
  })
  cancellationReason!: CancellationReason | null;

  @Column({ name: 'refunded_cents', type: 'int', default: 0 })
  refundedCents!: number;

  @OneToMany(() => OrderItem, (item) => item.order)
  items?: Relation<OrderItem>[];
}
