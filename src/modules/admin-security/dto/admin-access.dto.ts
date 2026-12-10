import { ApiProperty } from '@nestjs/swagger';
import { AccountStatus, Role } from '../../users/entities/user.entity';

export class AdminAccountSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Role })
  role!: Role;

  @ApiProperty({ enum: AccountStatus })
  status!: AccountStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class AdminAccessChangeResponseDto {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ enum: Role })
  previousRole!: Role;

  @ApiProperty({ enum: Role })
  role!: Role;

  @ApiProperty({
    description:
      'Nombre de sessions actives revoquees lors d une revocation administrateur.',
    example: 2,
  })
  revokedSessionsCount!: number;
}
