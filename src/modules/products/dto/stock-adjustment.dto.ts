import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  NotEquals,
} from 'class-validator';
import { Availability } from '../availability/availability';
import { StockMovementType } from '../enums/stock-movement-type.enum';
import { Trimmed } from './create-product.dto';

// Borne du stock d'un format et de l'amplitude d'un mouvement : protège la colonne
// int4 et repère une saisie aberrante (unités ajoutées par erreur en grammes, etc.)
export const MAX_STOCK = 1_000_000;

export class StockAdjustmentDto {
  @ApiProperty({
    type: 'integer',
    minimum: -MAX_STOCK,
    maximum: MAX_STOCK,
    example: 20,
    description:
      'Nombre d’unités, non nul. Positif = entrée (réception), négatif = sortie (casse, inventaire). Le stock ne peut pas devenir négatif : 409 OUT_OF_STOCK.',
  })
  @IsInt()
  @NotEquals(0)
  @Min(-MAX_STOCK)
  @Max(MAX_STOCK)
  delta!: number;

  @ApiProperty({
    minLength: 3,
    maxLength: 200,
    example: 'Réception fournisseur du 09/10',
  })
  @Trimmed()
  @IsString()
  @Length(3, 200)
  reason!: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    description:
      'Stock lu avant la saisie. S’il a changé entre-temps, l’ajustement est refusé (409 STOCK_CONFLICT) au lieu d’être appliqué sur une valeur que l’opérateur n’a pas vue.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_STOCK)
  expectedStock?: number;
}

export class StockMovementDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: StockMovementType }) type!: StockMovementType;
  @ApiProperty({ type: 'integer', description: 'Signé.' }) delta!: number;
  @ApiProperty({ type: 'integer', description: 'Stock après le mouvement.' })
  stockAfter!: number;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  userId!: string | null;
  @ApiProperty() createdAt!: Date;
}

// Réponse d'un ajustement : stock exact et disponibilité recalculée
export class StockLevelDto {
  @ApiProperty({ format: 'uuid' }) productId!: string;
  @ApiProperty({ format: 'uuid' }) formatId!: string;
  @ApiProperty({ example: 'ASSAM-BAG-100' }) sku!: string;
  @ApiProperty({ type: 'integer' }) stock!: number;
  @ApiProperty({
    enum: Availability,
    description: 'Disponibilité publique recalculée à partir du nouveau stock.',
  })
  availability!: Availability;
  @ApiProperty({ description: 'Commandable pour une unité.' })
  isOrderable!: boolean;
  @ApiProperty({ type: StockMovementDto }) movement!: StockMovementDto;
}
