import {
  Check,
  Column,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { User } from '../../users/entities/user.entity';
import { CaffeineLevel } from '../enums/caffeine-level.enum';
import { ConsumptionMoment } from '../enums/consumption-moment.enum';
import { Box } from './box.entity';
import { Ingredient } from './ingredient.entity';
import { ProductFormat } from './product-format.entity';
import { ProfileProduct } from './profile-product.entity';

@Entity('products')
@Check('CHK_products_version', `"version" >= 1`)
@Check('CHK_products_archived_at', `"archived" = ("archivedAt" IS NOT NULL)`)
export class Product extends BaseEntity {
  @Column({ type: 'varchar' })
  name: string;

  @Column({ type: 'varchar', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', nullable: true })
  origin: string | null;

  @Column({ type: 'varchar', nullable: true })
  typeTea: string | null;

  // image encodée en base64
  @Column({ type: 'text', nullable: true })
  image: string | null;

  @Column({ type: 'enum', enum: CaffeineLevel })
  howMuchCaffeine: CaffeineLevel;

  @Column({ type: 'enum', enum: ConsumptionMoment })
  moment: ConsumptionMoment;

  // un produit non publié n'apparaît sur aucune route publique (catalogue, fiche, similaires, choix de filtres)
  // Défaut base à true pour les données antérieures ; l'API de création démarre en brouillon (false)
  @Column({ type: 'boolean', default: true })
  published: boolean;

  // US-082 : retiré de la vente sans suppression. L'emporte sur `published` :
  // un produit archivé n'est ni visible publiquement ni achetable. Formats, journal
  // et historique de stock sont conservés (références des commandes passées).
  @Column({ type: 'boolean', default: false })
  archived: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt: Date | null;

  // Audit : compte à l'origine de l'archivage
  @Column({ type: 'uuid', nullable: true })
  archivedById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'archivedById',
    foreignKeyConstraintName: 'FK_products_archived_by',
  })
  archivedBy?: Relation<User> | null;

  // Concurrence optimiste (US-081) : incrémentée à chaque modification effective.
  // Une modification fondée sur une version périmée est refusée (409).
  @Column({ type: 'int', default: 1 })
  version: number;

  // Audit : compte à l'origine de la création, null pour les données antérieures
  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'createdById',
    foreignKeyConstraintName: 'FK_products_created_by',
  })
  createdBy?: Relation<User> | null;

  // au moins 1 format : vérifié dans le service
  @OneToMany(() => ProductFormat, (format) => format.product, {
    cascade: true,
  })
  formats: ProductFormat[];

  // au moins 1 ingrédient : vérifié dans le service
  @ManyToMany(() => Ingredient, (ingredient) => ingredient.products)
  @JoinTable({
    name: 'product_ingredients',
    joinColumn: { name: 'productId' },
    inverseJoinColumn: { name: 'ingredientId' },
  })
  ingredients: Ingredient[];

  @ManyToMany(() => Box, (box) => box.products)
  boxes: Box[];

  // favoris, créations et avis des clients
  @OneToMany(() => ProfileProduct, (link) => link.product)
  profileProducts: ProfileProduct[];
}

// Règle unique de mise en vente (US-082) : publié et non archivé.
// Tolère un produit partiellement chargé : seul un refus explicite le retire.
export function isOnSale(
  product: Partial<Pick<Product, 'published' | 'archived'>>,
): boolean {
  return product.published !== false && product.archived !== true;
}
