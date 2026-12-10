import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../../common/dto/paginated-response.dto';
import { OrderStatus } from '../enums/order.enums';

/** Ligne de l'historique (contrat `OrderSummary`) ; `id` mène au détail. */
export class OrderSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'BR-2026-000001' })
  number!: string;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status!: OrderStatus;

  @ApiProperty({ type: 'integer', example: 4660 })
  totalCents!: number;

  @ApiProperty({
    type: 'integer',
    example: 3,
    description: 'Nombre d’articles : somme des quantités des lignes.',
  })
  itemsCount!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class OrderSummaryPageDto {
  @ApiProperty({ type: [OrderSummaryDto] })
  data!: OrderSummaryDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}
