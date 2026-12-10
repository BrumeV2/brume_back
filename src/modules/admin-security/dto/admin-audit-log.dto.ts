import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import type {
  AuditActorType,
  AuditResourceType,
} from '../entities/admin-audit-log.entity';

const RESOURCE_TYPES: readonly AuditResourceType[] = [
  'product',
  'stock',
  'order',
  'refund',
  'user',
  'content',
  'mail',
  'admin_access',
];

export class AdminAuditLogQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: RESOURCE_TYPES,
    description: 'Filtrer par type d objet metier',
  })
  @IsOptional()
  @IsIn(RESOURCE_TYPES)
  resourceType?: AuditResourceType;

  @ApiPropertyOptional({
    example: 'ADMIN_ROLE_REVOKED',
    description: 'Filtrer par code d action',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  action?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filtrer par identifiant UUID de l auteur',
  })
  @IsOptional()
  @IsUUID('4')
  actorId?: string;
}

export class AdminAuditLogItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  actorId!: string | null;

  @ApiProperty({ enum: ['ADMIN', 'CLI_SYSTEM'] })
  actorType!: AuditActorType;

  @ApiProperty({ example: 'PRODUCT_UPDATED' })
  action!: string;

  @ApiProperty({ enum: RESOURCE_TYPES })
  resourceType!: AuditResourceType;

  @ApiProperty({ example: '8ac06346-f11b-4118-afa9-0a494c17dfdd' })
  resourceId!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'Contexte metier filtre sans secret de paiement ni PII.',
  })
  metadata!: Record<string, unknown>;

  @ApiPropertyOptional({ nullable: true })
  requestId!: string | null;
}

export class AdminAuditLogPageMetaDto {
  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class AdminAuditLogPageDto {
  @ApiProperty({ type: [AdminAuditLogItemDto] })
  data!: AdminAuditLogItemDto[];

  @ApiProperty({ type: AdminAuditLogPageMetaDto })
  meta!: AdminAuditLogPageMetaDto;
}
