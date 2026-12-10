import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import type { CheckoutContext } from '../interfaces/checkout-context.interface';
import type { ShippingAddressDto } from '../../shipping/dto/shipping-address.dto';
import type { ShippingState } from '../../shipping/dto/shipping-offers.dto';

/** Durable snapshot of an authenticated US-025 checkout, independent of profile edits. */
@Entity('contextes_checkout')
@Index('IDX_checkout_utilisateur', ['userId'])
@Index('IDX_checkout_expiration', { synchronize: false })
@Check(
  'CHK_checkout_validation',
  `"validation_adresse" IN ('local_only', 'shippo_verified')`,
)
export class Checkout {
  @PrimaryColumn('uuid') id!: string;
  @Column({ name: 'utilisateur_id', type: 'uuid' }) userId!: string;
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'utilisateur_id',
    foreignKeyConstraintName: 'FK_checkout_utilisateur',
  })
  user!: User;
  @Column({ type: 'jsonb' }) snapshot!: CheckoutContext;
  @Column({ name: 'adresse_livraison', type: 'jsonb', nullable: true })
  address!: ShippingAddressDto | null;
  @Column({
    name: 'validation_adresse',
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  validationStatus!: 'shippo_verified' | 'local_only' | null;
  @Column({ name: 'adresse_updated_at', type: 'timestamptz', nullable: true })
  addressUpdatedAt!: Date | null;
  // US-027: offers of the last rating call; valid only while their fingerprint matches.
  @Column({ name: 'livraison', type: 'jsonb', nullable: true })
  shipping!: ShippingState | null;
  // Reserved for the future order transition; no public endpoint can set/unset this.
  @Column({ name: 'finalized_at', type: 'timestamptz', nullable: true })
  finalizedAt!: Date | null;
}
