import { Transform } from 'class-transformer';
import {
  IsISO31661Alpha2,
  IsString,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const cleanText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().replace(/\p{Zs}+/gu, ' ') : value;

export class ShippingAddressDto {
  @ApiProperty({ maxLength: 100, example: 'Élodie' })
  @Transform(cleanText)
  @IsString()
  @Length(1, 100)
  @Matches(/^[^\p{Cc}\p{Cf}]+$/u)
  firstName!: string;

  @ApiProperty({ maxLength: 100, example: "D'Angelo" })
  @Transform(cleanText)
  @IsString()
  @Length(1, 100)
  @Matches(/^[^\p{Cc}\p{Cf}]+$/u)
  lastName!: string;

  @ApiProperty({ maxLength: 200, example: '10 rue de la Paix' })
  @Transform(cleanText)
  @IsString()
  @Length(1, 200)
  @Matches(/^[^\p{Cc}\p{Cf}]+$/u)
  line1!: string;

  @ApiPropertyOptional({ maxLength: 200, example: 'Appartement 2' })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Transform(cleanText)
  @IsString()
  @Length(1, 200)
  @Matches(/^[^\p{Cc}\p{Cf}]+$/u)
  line2?: string;

  @ApiProperty({ maxLength: 20, example: '75002' })
  @Transform(cleanText)
  @IsString()
  @Length(1, 20)
  @Matches(/^[\p{L}\p{N} -]+$/u)
  postalCode!: string;

  @ApiProperty({ maxLength: 100, example: 'Paris' })
  @Transform(cleanText)
  @IsString()
  @Length(1, 100)
  @Matches(/^[^\p{Cc}\p{Cf}]+$/u)
  city!: string;

  @ApiProperty({ example: 'FR', minLength: 2, maxLength: 2 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @IsISO31661Alpha2()
  @Matches(/^[A-Z]{2}$/)
  country!: string;

  @ApiPropertyOptional({ maxLength: 100, example: 'Île-de-France' })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Transform(cleanText)
  @IsString()
  @Length(1, 100)
  @Matches(/^[^\p{Cc}\p{Cf}]+$/u)
  region?: string;
}

export class ShippingAddressResponseDto {
  @ApiProperty({ format: 'uuid' }) checkoutContextId!: string;
  @ApiProperty({ type: ShippingAddressDto, nullable: true })
  address!: ShippingAddressDto | null;
  @ApiProperty({
    enum: ['shippo_verified', 'local_only', null],
    nullable: true,
  })
  validationStatus!: 'shippo_verified' | 'local_only' | null;
  @ApiProperty({ enum: ['ADDRESS_VALIDATION_UNAVAILABLE'], isArray: true })
  warnings!: string[];
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  updatedAt!: string | null;
}
