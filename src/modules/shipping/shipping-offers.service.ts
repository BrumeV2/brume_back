import {
  ConflictException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'node:crypto';
import { In, Repository } from 'typeorm';
import { ShippingConfig } from '../../config/shipping.config';
import { CartPricingService } from '../cart/cart-pricing.service';
import { Checkout } from '../cart/entities/checkout.entity';
import { ProductFormat } from '../products/entities/product-format.entity';
import { DestinationPolicy } from './destination-policy.service';
import type {
  ShippingOffersResponseDto,
  ShippingState,
} from './dto/shipping-offers.dto';
import { assertEditable } from './shipping-address.service';
import { ShippoAddressProvider } from './shippo-address.provider';

interface Parcel {
  weightG: number;
  dimensionsCm: [number, number, number];
}

// Fixing an address a few times stays far below this; a script cannot exceed it.
const MAX_RATE_CALLS = 10;
const RATE_WINDOW_MS = 10 * 60_000;

const contextChanged = () =>
  new ConflictException({
    code: 'SHIPPING_CONTEXT_CHANGED',
    message:
      'Le panier ou l’adresse a changé. Rechargez les modes de livraison.',
  });

@Injectable()
export class ShippingOffersService implements OnModuleInit {
  constructor(
    @InjectRepository(Checkout)
    private readonly checkouts: Repository<Checkout>,
    @InjectRepository(ProductFormat)
    private readonly formats: Repository<ProductFormat>,
    private readonly shippo: ShippoAddressProvider,
    private readonly policy: DestinationPolicy,
    private readonly config: ShippingConfig,
    private readonly pricing: CartPricingService,
  ) {}

  /** A stale process or a missing variable must be visible at boot, not as a 503 later. */
  onModuleInit(): void {
    const missing = [
      !this.config.apiKey && 'SHIPPO_API_KEY',
      !this.config.sender && 'SHIPPING_FROM_*',
      !this.config.parcelDimensionsCm && 'SHIPPING_PARCEL_DIMENSIONS_CM',
    ].filter(Boolean);
    if (missing.length)
      new Logger(ShippingOffersService.name).warn(
        `SHIPPING_RATES_DISABLED missing=${missing.join(',')}`,
      );
  }

  async get(id: string, userId: string): Promise<ShippingOffersResponseDto> {
    const checkout = await this.owned(id, userId);
    // Skip the catalogue read when there is nothing to validate.
    const parcel = checkout.shipping ? await this.parcel(checkout) : null;
    return this.response(checkout, parcel);
  }

  /** Shippo is called only when no valid offers exist, within a per-checkout budget. */
  async refresh(
    id: string,
    userId: string,
  ): Promise<ShippingOffersResponseDto> {
    const before = await this.owned(id, userId);
    this.assertCheckoutReady(before);
    if (!before.address)
      throw new UnprocessableEntityException({
        code: 'SHIPPING_ADDRESS_REQUIRED',
        message: 'Renseignez une adresse de livraison.',
      });
    this.policy.assertAllowed(before.address);
    const { sender, parcelDimensionsCm } = this.config;
    if (!sender || !parcelDimensionsCm)
      throw new ServiceUnavailableException({
        code: 'SHIPPING_CONFIGURATION_INVALID',
        message: 'La configuration d’expédition est incomplète.',
      });
    const parcel = await this.parcel(before);
    if (!parcel)
      throw new UnprocessableEntityException({
        code: 'SHIPPING_PARCEL_UNAVAILABLE',
        message:
          'Le poids d’un article est inconnu : la livraison ne peut pas être calculée.',
      });
    const fingerprint = this.fingerprint(before, parcel);
    if (this.fresh(before, fingerprint)) return this.response(before, parcel);
    // Reserve the Shippo call under the row lock: parallel requests and other
    // instances share one budget. No transaction is held during the call itself.
    const fresh = await this.checkouts.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Checkout);
      const checkout = await this.locked(repo, id, userId);
      if (this.fresh(checkout, fingerprint)) return checkout;
      const now = Date.now();
      const calls = (checkout.shipping?.calls ?? []).filter(
        (at) => at > now - RATE_WINDOW_MS,
      );
      if (calls.length >= MAX_RATE_CALLS)
        throw new HttpException(
          {
            code: 'RATE_LIMITED',
            message: 'Trop de recalculs. Réessayez dans quelques minutes.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      // A stale state keeps its offers (never shown) until the new ones replace it.
      checkout.shipping = {
        fingerprint: '',
        fetchedAt: new Date(0).toISOString(),
        expiresAt: new Date(0).toISOString(),
        offers: [],
        selectedOfferId: null,
        ...checkout.shipping,
        calls: [...calls, now],
      };
      await repo.save(checkout);
      return null;
    });
    if (fresh) return this.response(fresh, parcel);

    // The fingerprint check below decides whether this answer is still usable.
    const rates = await this.shippo.rates(before.address, sender, parcel);
    const now = Date.now();
    const state: ShippingState = {
      fingerprint,
      fetchedAt: new Date(now).toISOString(),
      // Shippo exposes no rate expiry: application freshness, capped by the checkout.
      expiresAt: new Date(
        Math.min(
          now + this.config.offerTtlSeconds * 1000,
          before.snapshot.expiresAt,
        ),
      ).toISOString(),
      offers: rates
        .filter((rate) => this.config.serviceTokens.includes(rate.serviceCode))
        .map((rate) => ({ id: randomUUID(), ...rate })),
      selectedOfferId: null,
      calls: [],
    };
    return this.checkouts.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Checkout);
      const current = await this.locked(repo, id, userId);
      this.assertCheckoutReady(current);
      if (this.fingerprint(current, parcel) !== fingerprint)
        throw contextChanged();
      // A concurrent refresh already stored offers (maybe selected): keep them.
      if (this.fresh(current, fingerprint))
        return this.response(current, parcel);
      current.shipping = { ...state, calls: current.shipping?.calls ?? [] };
      return this.response(await repo.save(current), parcel);
    });
  }

  async select(
    id: string,
    userId: string,
    offerId: string,
  ): Promise<ShippingOffersResponseDto> {
    return this.checkouts.manager.transaction(async (manager) => {
      const repo = manager.getRepository(Checkout);
      const checkout = await this.locked(repo, id, userId);
      this.assertCheckoutReady(checkout);
      const state = checkout.shipping;
      if (!state?.offers.some((offer) => offer.id === offerId))
        throw new UnprocessableEntityException({
          code: 'SHIPPING_OFFER_INVALID',
          message: 'Cette offre de livraison n’existe pas pour ce checkout.',
        });
      const parcel = await this.parcel(
        checkout,
        manager.getRepository(ProductFormat),
      );
      if (!parcel || this.fingerprint(checkout, parcel) !== state.fingerprint)
        throw contextChanged();
      if (Date.now() >= Date.parse(state.expiresAt))
        throw new GoneException({
          code: 'SHIPPING_OFFER_EXPIRED',
          message: 'Cette offre a expiré. Rechargez les modes de livraison.',
        });
      checkout.shipping = { ...state, selectedOfferId: offerId };
      return this.response(await repo.save(checkout), parcel);
    });
  }

  private async owned(id: string, userId: string): Promise<Checkout> {
    const checkout = await this.checkouts.findOneBy({ id, userId });
    if (!checkout) throw new NotFoundException();
    return checkout;
  }

  private async locked(
    repo: Repository<Checkout>,
    id: string,
    userId: string,
  ): Promise<Checkout> {
    const checkout = await repo.findOne({
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!checkout) throw new NotFoundException();
    return checkout;
  }

  private assertCheckoutReady(checkout: Checkout): void {
    const status = checkout.snapshot.status;
    if (!checkout.finalizedAt && status === 'empty')
      throw new ConflictException({
        code: 'CART_EMPTY',
        message: 'Votre panier est vide.',
      });
    if (!checkout.finalizedAt && status !== 'valid')
      throw new ConflictException({
        code: 'CART_CHANGED',
        message: 'Votre panier doit être confirmé de nouveau.',
      });
    assertEditable(checkout);
  }

  /** Net catalogue grammage × quantity + one configured packaging tare. */
  private async parcel(
    checkout: Checkout,
    formatsRepo = this.formats,
  ): Promise<Parcel | null> {
    const dimensionsCm = this.config.parcelDimensionsCm;
    const items = checkout.snapshot.items;
    // shortcut: boxes and gift cards have no catalogue weight; add one before shipping them.
    if (
      !dimensionsCm ||
      !items.length ||
      items.some((item) => item.itemType !== 'format' || !item.formatId)
    )
      return null;
    const ids = [...new Set(items.map((item) => item.formatId!))];
    const formats = await formatsRepo.findBy({ id: In(ids) });
    if (formats.length !== ids.length) return null;
    const grams = new Map(formats.map((f) => [f.id, f.quantity]));
    const weightG = items.reduce(
      (sum, item) => sum + grams.get(item.formatId!)! * item.quantity,
      this.config.packagingWeightG,
    );
    return weightG > 0 ? { weightG, dimensionsCm } : null;
  }

  /** Everything a rate depends on; any change invalidates offers lazily. */
  private fingerprint(checkout: Checkout, parcel: Parcel | null): string {
    return createHash('sha256')
      .update(
        JSON.stringify([
          checkout.snapshot.id,
          checkout.snapshot.version,
          checkout.snapshot.itemsTotalCents,
          checkout.address,
          parcel,
          this.config.sender,
          this.config.serviceTokens,
          this.config.allowedCountries,
          this.config.excludedFrenchPrefixes,
        ]),
      )
      .digest('hex');
  }

  private fresh(checkout: Checkout, fingerprint: string): boolean {
    const state = checkout.shipping;
    return (
      !!state &&
      state.fingerprint === fingerprint &&
      Date.now() < Date.parse(state.expiresAt)
    );
  }

  private response(
    checkout: Checkout,
    parcel: Parcel | null,
  ): ShippingOffersResponseDto {
    const state = checkout.shipping;
    const valid =
      !!state && this.fresh(checkout, this.fingerprint(checkout, parcel));
    const offers = valid ? state.offers : [];
    const selected =
      offers.find((offer) => offer.id === state?.selectedOfferId) ?? null;
    const { itemsTotalCents } = checkout.snapshot;
    // Existing D-008 rule (free shipping threshold) turns provider cost into billed price.
    const billed = (providerAmountCents: number, code: string) =>
      this.pricing.calculateShipping(itemsTotalCents, {
        code,
        priceCents: providerAmountCents,
      }).shippingCents!;
    const shippingCents = selected
      ? billed(selected.providerAmountCents, selected.serviceCode)
      : null;
    return {
      checkoutContextId: checkout.id,
      status: !valid
        ? 'REFRESH_REQUIRED'
        : offers.length
          ? 'AVAILABLE'
          : 'NO_OFFERS',
      offers: offers.map((offer) => ({
        id: offer.id,
        carrier: offer.carrier,
        serviceCode: offer.serviceCode,
        serviceName: offer.serviceName,
        amountCents: billed(offer.providerAmountCents, offer.serviceCode),
        currency: offer.currency,
        estimatedDays: offer.estimatedDays,
        durationTerms: offer.durationTerms,
        expiresAt: state!.expiresAt,
      })),
      selectedOfferId: selected?.id ?? null,
      requiresSelection: !selected,
      expiresAt: valid ? state.expiresAt : null,
      itemsTotalCents,
      shippingCents,
      totalCents: itemsTotalCents + (shippingCents ?? 0),
    };
  }
}
