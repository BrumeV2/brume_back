import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional } from 'class-validator';
import { Availability } from '../../products/availability/availability';

export const DASHBOARD_PERIOD_DAYS = [7, 14, 30] as const;
export type DashboardPeriodDays = (typeof DASHBOARD_PERIOD_DAYS)[number];
export const DEFAULT_DASHBOARD_DAYS: DashboardPeriodDays = 14;
export const DASHBOARD_TIMEZONE = 'Europe/Paris';

export enum IndicatorState {
  AVAILABLE = 'AVAILABLE',
  EMPTY = 'EMPTY',
  UNAVAILABLE = 'UNAVAILABLE',
}

export class AdminDashboardQueryDto {
  @ApiPropertyOptional({
    description: 'Fenêtre d analyse en jours calendaires (7, 14 ou 30).',
    enum: DASHBOARD_PERIOD_DAYS,
    default: DEFAULT_DASHBOARD_DAYS,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn(DASHBOARD_PERIOD_DAYS)
  days: DashboardPeriodDays = DEFAULT_DASHBOARD_DAYS;
}

export class DashboardPeriodDto {
  @ApiProperty({ enum: DASHBOARD_PERIOD_DAYS, example: 14 })
  days!: DashboardPeriodDays;

  @ApiProperty({
    example: '2026-11-27',
    description: 'Premier jour inclus (AAAA-MM-JJ)',
  })
  start!: string;

  @ApiProperty({
    example: '2026-12-10',
    description: 'Dernier jour inclus (AAAA-MM-JJ)',
  })
  end!: string;

  @ApiProperty({ example: DASHBOARD_TIMEZONE })
  timezone!: string;
}

export class DashboardMetricValueDto {
  @ApiProperty({
    example: 877800,
    description: 'Valeur brute (centimes TTC pour les montants, entier sinon).',
  })
  value!: number;

  @ApiProperty({ enum: ['euros', 'entier'] })
  format!: 'euros' | 'entier';

  @ApiPropertyOptional({ nullable: true, example: null })
  suffix!: string | null;
}

export class DailySalesPointDto {
  @ApiProperty({ example: '2026-12-10' })
  date!: string;

  @ApiProperty({ example: 64200, description: 'Montant net TTC en centimes' })
  amountCents!: number;
}

export type DashboardBadgeTone =
  'attente' | 'info' | 'accent' | 'alerte' | 'neutre';

export class DashboardTaskItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  detail!: string | null;

  @ApiProperty()
  badge!: string;

  @ApiProperty({ enum: ['attente', 'info', 'accent', 'alerte', 'neutre'] })
  tone!: DashboardBadgeTone;

  @ApiPropertyOptional({ nullable: true })
  link!: string | null;
}

export class LowStockItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  detail!: string | null;

  @ApiPropertyOptional({ nullable: true })
  image!: string | null;

  @ApiProperty({
    description: 'Stock exact cumule du produit (entier >= 0).',
    example: 2,
  })
  stock!: number;

  @ApiProperty({ enum: Availability })
  availability!: Availability;
}

export class TopProductItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  detail!: string | null;

  @ApiPropertyOptional({ nullable: true })
  image!: string | null;

  @ApiProperty({ example: 42 })
  quantity!: number;
}

export class DashboardIndicatorDto<T> {
  @ApiProperty()
  label!: string;

  @ApiProperty()
  definition!: string;

  @ApiPropertyOptional({ nullable: true })
  unit!: string | null;

  @ApiProperty()
  scopedToPeriod!: boolean;

  @ApiProperty({ enum: IndicatorState })
  state!: IndicatorState;

  @ApiPropertyOptional({ nullable: true })
  value!: T | null;

  @ApiPropertyOptional({ nullable: true })
  precision!: string | null;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  measuredAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  reason!: string | null;
}

export class AdminDashboardResponseDto {
  @ApiProperty({ type: DashboardPeriodDto })
  period!: DashboardPeriodDto;

  @ApiProperty({ format: 'date-time' })
  refreshedAt!: string;

  @ApiProperty({ type: DashboardIndicatorDto })
  ventes!: DashboardIndicatorDto<DashboardMetricValueDto>;

  @ApiProperty({ type: DashboardIndicatorDto })
  commandes!: DashboardIndicatorDto<DashboardMetricValueDto>;

  @ApiProperty({ type: DashboardIndicatorDto })
  abonnes!: DashboardIndicatorDto<DashboardMetricValueDto>;

  @ApiProperty({ type: DashboardIndicatorDto })
  teaomatic!: DashboardIndicatorDto<DashboardMetricValueDto>;

  @ApiProperty({ type: DashboardIndicatorDto })
  ventesParJour!: DashboardIndicatorDto<DailySalesPointDto[]>;

  @ApiProperty({ type: DashboardIndicatorDto })
  aFaire!: DashboardIndicatorDto<DashboardTaskItemDto[]>;

  @ApiProperty({ type: DashboardIndicatorDto })
  stockBas!: DashboardIndicatorDto<LowStockItemDto[]>;

  @ApiProperty({ type: DashboardIndicatorDto })
  meilleuresVentes!: DashboardIndicatorDto<TopProductItemDto[]>;
}
