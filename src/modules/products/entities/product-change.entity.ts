import { Column, Entity, JoinColumn, ManyToOne, Unique } from 'typeorm';
import type { Relation } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { User } from '../../users/entities/user.entity';
import type { ProductChangeEntry } from '../product-changes';
import { Product } from './product.entity';

// Journal des modifications d'un produit (US-081) : une ligne par version produite
@Entity('product_changes')
@Unique('UQ_product_changes_version', ['product', 'version'])
export class ProductChange extends BaseEntity {
  @Column({ type: 'uuid' })
  productId: string;

  @ManyToOne(() => Product, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'productId',
    foreignKeyConstraintName: 'FK_product_changes_product',
  })
  product?: Relation<Product>;

  // Auteur ; conservé à NULL si le compte est supprimé
  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_product_changes_user',
  })
  user?: Relation<User> | null;

  // Version du produit après la modification
  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'jsonb' })
  changes: ProductChangeEntry[];
}
