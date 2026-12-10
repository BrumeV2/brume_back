import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { ProductFormat } from '../../products/entities/product-format.entity';
import { OrderProductType } from '../enums/order.enums';
import { Order } from './order.entity';

export interface OrderBoxComponent {
  sku: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  position?: number | null;
}

/** Ligne gelée : copie du prix et de la composition au moment de la commande. */
@Entity('order_items')
@Unique('UQ_order_items_line', ['orderId', 'lineNumber'])
@Index('IDX_order_items_format', ['formatId'])
@Check('CHK_order_items_quantity', `"quantity" > 0`)
@Check(
  'CHK_order_items_amounts',
  `"unit_price_cents" >= 0 AND "vat_rate_bps" >= 0`,
)
@Check(
  'CHK_order_items_line_total',
  `"line_total_cents" = "unit_price_cents" * "quantity"`,
)
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @ManyToOne(() => Order, (order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'FK_order_items_order',
  })
  order?: Relation<Order>;

  // Ordre d'affichage des lignes, fixé à la création.
  @Column({ name: 'line_number', type: 'int' })
  lineNumber!: number;

  // Traçabilité uniquement : jamais lu pour afficher une commande.
  @Column({ name: 'format_id', type: 'uuid', nullable: true })
  formatId!: string | null;

  @ManyToOne(() => ProductFormat, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'format_id',
    foreignKeyConstraintName: 'FK_order_items_format',
  })
  format?: Relation<ProductFormat> | null;

  @Column({ name: 'product_name', type: 'varchar', length: 200 })
  productName!: string;

  @Column({ name: 'variant_label', type: 'varchar', length: 100 })
  variantLabel!: string;

  @Column({ type: 'varchar', length: 40 })
  sku!: string;

  @Column({
    name: 'product_type',
    type: 'enum',
    enum: OrderProductType,
    enumName: 'order_product_type',
  })
  productType!: OrderProductType;

  @Column({ name: 'unit_price_cents', type: 'int' })
  unitPriceCents!: number;

  @Column({ name: 'vat_rate_bps', type: 'int' })
  vatRateBps!: number;

  @Column({ type: 'int' })
  quantity!: number;

  @Column({ name: 'line_total_cents', type: 'int' })
  lineTotalCents!: number;

  @Column({ name: 'age_restricted', type: 'boolean', default: false })
  ageRestricted!: boolean;

  @Column({ type: 'jsonb', nullable: true })
  components!: OrderBoxComponent[] | null;

  @Column({ name: 'image_url', type: 'text', nullable: true })
  imageUrl!: string | null;
}
