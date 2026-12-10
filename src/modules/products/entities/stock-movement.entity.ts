import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import type { Relation } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { User } from '../../users/entities/user.entity';
import { StockMovementType } from '../enums/stock-movement-type.enum';
import { ProductFormat } from './product-format.entity';

// Historique du stock d'un format (US-005, D-011) : une ligne par mouvement,
// écrite dans la même transaction que la mise à jour de product_formats.stock
@Entity('stock_movements')
@Check('CHK_stock_movements_delta', `"delta" <> 0`)
@Check('CHK_stock_movements_stock_after', `"stockAfter" >= 0`)
@Check(
  'CHK_stock_movements_reason',
  `"type" <> 'ADJUSTMENT' OR "reason" IS NOT NULL`,
)
@Index('IDX_stock_movements_format_created', ['formatId', 'createdAt'])
export class StockMovement extends BaseEntity {
  @Column({ type: 'uuid' })
  formatId: string;

  @ManyToOne(() => ProductFormat, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formatId',
    foreignKeyConstraintName: 'FK_stock_movements_format',
  })
  format?: Relation<ProductFormat>;

  @Column({ type: 'enum', enum: StockMovementType })
  type: StockMovementType;

  // Signé : positif = entrée, négatif = sortie
  @Column({ type: 'int' })
  delta: number;

  // Stock du format après le mouvement : l'historique se lit sans recalcul
  @Column({ type: 'int' })
  stockAfter: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason: string | null;

  // Auteur ; conservé à NULL si le compte est supprimé
  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_stock_movements_user',
  })
  user?: Relation<User> | null;
}
