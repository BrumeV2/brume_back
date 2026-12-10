import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** Server-side offer: provider ids and cost never leave the backend. */
export interface StoredShippingOffer {
  id: string;
  rateId: string;
  shipmentId: string;
  carrier: string;
  serviceCode: string;
  serviceName: string;
  providerAmountCents: number;
  currency: 'EUR';
  estimatedDays: number | null;
  durationTerms: string | null;
}

/** Persisted in contextes_checkout.livraison; no personal address inside. */
export interface ShippingState {
  fingerprint: string;
  fetchedAt: string;
  expiresAt: string;
  offers: StoredShippingOffer[];
  selectedOfferId: string | null;
  /** Epoch ms of recent Shippo calls for this checkout (anti-abuse budget). */
  calls: number[];
}

export class SelectShippingOfferDto {
  @ApiProperty({ format: 'uuid', description: 'Identifiant opaque d’offre.' })
  @IsUUID('4')
  offerId!: string;
}

export class ShippingOfferDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Colissimo' }) carrier!: string;
  @ApiProperty({ example: 'colissimo_home' }) serviceCode!: string;
  @ApiProperty({ example: 'Domicile' }) serviceName!: string;
  @ApiProperty({
    example: 1005,
    description:
      'Montant facturé en centimes (tarif fournisseur, 0 si livraison offerte D-008).',
  })
  amountCents!: number;
  @ApiProperty({ enum: ['EUR'] }) currency!: 'EUR';
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Fourni par le transporteur ; null si inconnu.',
  })
  estimatedDays!: number | null;
  @ApiProperty({ type: String, nullable: true }) durationTerms!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: string;
}

export class ShippingOffersResponseDto {
  @ApiProperty({ format: 'uuid' }) checkoutContextId!: string;
  @ApiProperty({
    enum: ['REFRESH_REQUIRED', 'AVAILABLE', 'NO_OFFERS'],
    description:
      'REFRESH_REQUIRED : aucune offre, offres expirées ou panier/adresse modifiés ; appeler POST shipping-offers.',
  })
  status!: 'REFRESH_REQUIRED' | 'AVAILABLE' | 'NO_OFFERS';
  @ApiProperty({ type: ShippingOfferDto, isArray: true })
  offers!: ShippingOfferDto[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  selectedOfferId!: string | null;
  @ApiProperty() requiresSelection!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  expiresAt!: string | null;
  @ApiProperty({ example: 2580 }) itemsTotalCents!: number;
  @ApiProperty({ type: Number, nullable: true, example: 1005 })
  shippingCents!: number | null;
  @ApiProperty({ example: 3585 }) totalCents!: number;
}
