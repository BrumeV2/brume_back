import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidatorConstraint,
} from 'class-validator';
import type { ValidatorConstraintInterface } from 'class-validator';
import { SKU_PATTERN } from '../entities/product-format.entity';
import { CaffeineLevel } from '../enums/caffeine-level.enum';
import { ConsumptionMoment } from '../enums/consumption-moment.enum';
import { Packaging } from '../enums/packaging.enum';
import {
  MAX_FORMATS,
  MAX_INGREDIENTS,
  MAX_INT,
  OptionalText,
  Trimmed,
} from './create-product.dto';

// Champ facultatif mais non nul : absent = inchangé, null = refusé.
// (IsOptional laisserait passer null vers une colonne NOT NULL.)
const IfPresent = () =>
  ValidateIf((_object: object, value: unknown) => value !== undefined);

// Format créé (sans id) : sku, conditionnement, grammage et prix obligatoires
const IfNewOrPresent = () =>
  ValidateIf(
    (format: UpdateProductFormatDto, value: unknown) =>
      format.id === undefined || value !== undefined,
  );

const distinct = (values: unknown[]) => new Set(values).size === values.length;

@ValidatorConstraint({ name: 'uniqueFormatId', async: false })
class UniqueFormatIds implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return (
      !Array.isArray(value) ||
      distinct(
        (value as UpdateProductFormatDto[])
          .map((format) => format?.id)
          .filter(Boolean),
      )
    );
  }
  defaultMessage() {
    return 'Un même format ne peut être modifié qu’une fois par requête.';
  }
}

@ValidatorConstraint({ name: 'uniqueSku', async: false })
class UniqueNewSkus implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return (
      !Array.isArray(value) ||
      distinct(
        (value as UpdateProductFormatDto[])
          .filter((format) => format && !format.id)
          .map((format) => format.sku),
      )
    );
  }
  defaultMessage() {
    return 'Chaque nouveau format doit avoir une référence distincte.';
  }
}

// Avec id : modifie ce format (champs absents inchangés, référence non modifiable).
// Sans id : ajoute un format. Un format absent de la liste reste inchangé ;
// aucun format n'est supprimé (le retrait de la vente relève de l'archivage, US-082).
export class UpdateProductFormatDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Format existant à modifier. Absent : nouveau format.',
  })
  @IsOptional()
  @IsUUID('4')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toLowerCase() : value,
  )
  id?: string;

  @ApiPropertyOptional({
    pattern: SKU_PATTERN.source,
    example: 'ASSAM-BAG-100',
    description:
      'Obligatoire pour un nouveau format. Non modifiable : pour un format existant, seule sa référence actuelle est acceptée.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IfNewOrPresent()
  @IsString()
  @Matches(SKU_PATTERN)
  sku?: string;

  @ApiPropertyOptional({ enum: Packaging })
  @IfNewOrPresent()
  @IsEnum(Packaging)
  packaging?: Packaging;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 100000,
    description: 'Grammage, en grammes.',
  })
  @IfNewOrPresent()
  @IsInt()
  @Min(1)
  @Max(100000)
  quantity?: number;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: MAX_INT,
    description: 'Prix TTC, en centimes. Sans effet sur les commandes passées.',
  })
  @IfNewOrPresent()
  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  price?: number;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    maximum: MAX_INT,
    description:
      'Stock initial d’un nouveau format (0 par défaut). Pour un format existant, seule sa valeur actuelle est acceptée : le stock se modifie par POST …/formats/{formatId}/stock-adjustments (US-005).',
  })
  @IfPresent()
  @IsInt()
  @Min(0)
  @Max(MAX_INT)
  stock?: number;
}

// PATCH : seuls les champs présents sont modifiés. Pas de valeur par défaut ici,
// contrairement à la création : un champ absent ne doit jamais être réécrit.
export class UpdateProductDto {
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description:
      'Version du produit sur laquelle se fonde la modification (lue via GET). Périmée : 409 VERSION_CONFLICT.',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_INT)
  version!: number;

  @ApiPropertyOptional({ maxLength: 150 })
  @Trimmed()
  @IfPresent()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @OptionalText()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 100 })
  @OptionalText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  origin?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 50 })
  @OptionalText()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  typeTea?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Image encodée en base64 (data URI). null : retirée.',
  })
  @OptionalText()
  @IsOptional()
  @IsString()
  image?: string | null;

  @ApiPropertyOptional({ enum: CaffeineLevel })
  @IfPresent()
  @IsEnum(CaffeineLevel)
  howMuchCaffeine?: CaffeineLevel;

  @ApiPropertyOptional({ enum: ConsumptionMoment })
  @IfPresent()
  @IsEnum(ConsumptionMoment)
  moment?: ConsumptionMoment;

  @ApiPropertyOptional({ description: 'false : retiré des routes publiques.' })
  @IfPresent()
  @IsBoolean()
  published?: boolean;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: MAX_INGREDIENTS,
    description:
      'Composition complète (remplace la précédente) : UUID d’ingrédients existants, sans doublon.',
  })
  @IfPresent()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_INGREDIENTS)
  @IsUUID('4', { each: true })
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value.map((id: unknown) =>
          typeof id === 'string' ? id.toLowerCase() : id,
        )
      : value,
  )
  @ArrayUnique()
  ingredientIds?: string[];

  @ApiPropertyOptional({
    type: [UpdateProductFormatDto],
    minItems: 1,
    maxItems: MAX_FORMATS,
    description:
      'Formats modifiés (avec id) ou ajoutés (sans id). Les formats non cités restent inchangés.',
  })
  @IfPresent()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_FORMATS)
  @ValidateNested({ each: true })
  @Type(() => UpdateProductFormatDto)
  @Validate(UniqueFormatIds)
  @Validate(UniqueNewSkus)
  formats?: UpdateProductFormatDto[];
}
