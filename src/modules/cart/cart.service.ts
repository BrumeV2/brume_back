import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Box } from '../products/entities/box.entity';
import { ProductFormat } from '../products/entities/product-format.entity';
import { isOnSale } from '../products/entities/product.entity';
import { Packaging } from '../products/enums/packaging.enum';
import { CartCacheService } from './cart-cache.service';
import { CartPricingService } from './cart-pricing.service';
import { CheckoutContextService } from './checkout-context.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';
import { CartItemResponseDto } from './dto/cart-item-response.dto';
import { CartResponseDto, CartWarningDto } from './dto/cart-response.dto';
import {
  CartDiscrepancyDto,
  CartValidationResponseDto,
} from './dto/cart-validation-response.dto';
import { UpdateCartItemDto } from './dto/update-cart-item.dto';
import type {
  CartCache,
  CartLineCache,
} from './interfaces/cart-cache.interface';
import { CheckoutContext } from './interfaces/checkout-context.interface';

const DEFAULT_CART_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
}

// Une référence n'est vendable que si son produit est publié et non archivé (US-082)
function isFormatOnSale(format: ProductFormat): boolean {
  return !format.product || isOnSale(format.product);
}

// 409 du contrat (API.md) : référence retirée de la vente, aucun achat possible
function productUnavailable(format: ProductFormat) {
  return new ConflictException({
    code: 'PRODUCT_UNAVAILABLE',
    message: 'Ce produit n est plus disponible à la vente.',
    details: [{ variantId: format.id, sku: format.sku }],
  });
}

function formatPriceEuros(cents: number): string {
  const euros = (cents / 100).toFixed(2).replace('.', ',');
  return `${euros.endsWith(',00') ? Math.round(cents / 100) : euros} €`;
}

@Injectable()
export class CartService {
  private readonly logger = new Logger(CartService.name);

  constructor(
    @InjectRepository(ProductFormat)
    private readonly formatRepo: Repository<ProductFormat>,
    @InjectRepository(Box)
    private readonly boxRepo: Repository<Box>,
    private readonly cartCache: CartCacheService,
    private readonly pricingService: CartPricingService,
    private readonly checkoutContextService: CheckoutContextService,
  ) {}

  getOrCreateCart(cartId: string): CartCache {
    const existing = this.cartCache.get(cartId);
    if (existing) {
      return existing;
    }

    const now = new Date().toISOString();
    const newCart: CartCache = {
      id: cartId,
      items: [],
      createdAt: now,
      updatedAt: now,
      expiresAt: Date.now() + DEFAULT_CART_TTL_MS,
    };
    this.cartCache.set(newCart);
    return newCart;
  }

  async addItem(cartId: string, dto: AddCartItemDto): Promise<CartResponseDto> {
    const formatTargetId = dto.formatId ?? dto.variantId;
    const effectiveUnitPrice = dto.unitPrice ?? dto.unitPriceCents;
    const targetsCount = [
      Boolean(formatTargetId),
      Boolean(dto.boxId),
      Boolean(dto.giftCard),
    ].filter(Boolean).length;

    if (targetsCount === 0) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'VALIDATION_ERROR',
          message: 'Refus d ajout au panier : aucune reference specifiee',
        }),
      );
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message:
          'Vous devez spécifier une variante, un coffret ou une carte cadeau.',
      });
    }

    if (targetsCount > 1) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'VALIDATION_ERROR',
          message:
            'Refus d ajout au panier : plusieurs types d articles fournis',
        }),
      );
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message:
          'Spécifiez un seul type d article par ajout (variante, box ou carte cadeau).',
      });
    }

    if (formatTargetId) {
      return this.addFormatItem(
        cartId,
        formatTargetId,
        dto.quantity,
        effectiveUnitPrice,
      );
    }

    if (dto.boxId) {
      return this.addBoxItem(
        cartId,
        dto.boxId,
        dto.quantity,
        effectiveUnitPrice,
      );
    }

    return this.addGiftCardItem(
      cartId,
      dto.giftCard!,
      dto.quantity,
      effectiveUnitPrice,
    );
  }

  async getCart(cartId: string): Promise<CartResponseDto> {
    const cart = this.getOrCreateCart(cartId);
    const response = await this.buildCartResponse(cart);
    this.logger.debug(
      `Consultation panier ${cartId} : ${response.itemsCount} article(s), total ${response.itemsTotalCents} centimes`,
    );
    return response;
  }

  async validateCart(cartId: string): Promise<CartValidationResponseDto> {
    const cart = this.getOrCreateCart(cartId);
    this.logger.debug(`Demande de revalidation du panier ${cartId} (US-025)`);

    // 1. Panier vide
    if (cart.items.length === 0) {
      const response = await this.buildCartResponse(cart);
      const context = this.checkoutContextService.createOrUpdateContext({
        cartId,
        status: 'empty',
        itemsCount: 0,
        itemsTotalCents: 0,
        items: [],
        warnings: [],
        discrepancies: [],
      });

      await this.checkoutContextService.persist(context);
      this.logger.warn(`Revalidation refusee : le panier ${cartId} est vide`);
      return {
        valid: false,
        status: 'empty',
        checkoutContextId: context.id,
        version: context.version,
        cart: response,
        discrepancies: [],
        warnings: [],
      };
    }

    const discrepancies: CartDiscrepancyDto[] = [];
    const warnings: CartWarningDto[] = [];
    let cartModified = false;

    // 2. Contrôle des références, tarifs, quantités et disponibilité en direct
    for (const item of cart.items) {
      if (item.itemType === 'format' && item.formatId) {
        const format = await this.formatRepo.findOne({
          where: { id: item.formatId },
          relations: { product: true },
        });

        // Produit dépublié ou archivé (US-082) : la ligne bloque la commande
        if (!format || !isFormatOnSale(format)) {
          const sku = format
            ? `PF-${format.packaging.toUpperCase()}-${format.quantity}G`
            : item.formatId;
          const message = `Un produit de ton panier n est plus disponible.`;
          discrepancies.push({ kind: 'removed', message, sku });
          warnings.push({ code: 'PRODUCT_UNAVAILABLE', sku, message });
          continue;
        }

        const sku =
          format.product?.typeTea && format.quantity
            ? `${format.product.typeTea.substring(0, 3).toUpperCase()}-${format.quantity}G`
            : `PF-${format.packaging.toUpperCase()}-${format.quantity}G`;

        // Contrôle du tarif
        if (item.unitPrice !== format.price) {
          const prevEuros = formatPriceEuros(item.unitPrice);
          const newEuros = formatPriceEuros(format.price);
          const productName = format.product?.name ?? 'Le produit';
          const message = `Le prix de ${productName} est passé de ${prevEuros} à ${newEuros}.`;

          discrepancies.push({
            kind: 'price',
            message,
            previousPriceCents: item.unitPrice,
            newPriceCents: format.price,
            sku,
          });

          // Mise à jour du prix sur le panier
          item.unitPrice = format.price;
          cartModified = true;
        }

        // Contrôle de la disponibilité et du stock
        if (item.quantity > format.stock) {
          const message =
            format.stock > 0
              ? `Il ne reste que ${format.stock} exemplaires de ce format.`
              : `Le produit ${format.product?.name ?? ''} est en rupture de stock.`;

          discrepancies.push({
            kind: 'warning',
            message,
            sku,
          });
          warnings.push({
            code: format.stock > 0 ? 'QUANTITY_REDUCED' : 'OUT_OF_STOCK',
            sku,
            message,
          });
        }
      } else if (item.itemType === 'box' && item.boxId) {
        const box = await this.boxRepo.findOne({
          where: { id: item.boxId },
        });

        if (!box) {
          const sku = item.boxId;
          const message = `Le coffret n est plus disponible.`;
          discrepancies.push({ kind: 'removed', message, sku });
          warnings.push({ code: 'PRODUCT_UNAVAILABLE', sku, message });
          continue;
        }

        const sku = `BOX-${slugify(box.name).toUpperCase()}`;

        if (item.unitPrice !== box.price) {
          const prevEuros = formatPriceEuros(item.unitPrice);
          const newEuros = formatPriceEuros(box.price);
          const message = `Le prix de ${box.name} est passé de ${prevEuros} à ${newEuros}.`;

          discrepancies.push({
            kind: 'price',
            message,
            previousPriceCents: item.unitPrice,
            newPriceCents: box.price,
            sku,
          });

          item.unitPrice = box.price;
          cartModified = true;
        }
      }
    }

    if (cartModified) {
      cart.updatedAt = new Date().toISOString();
      this.cartCache.set(cart);
    }

    const cartResponse = await this.buildCartResponse(cart, warnings);

    // 3. Détermination du statut
    let status: 'valid' | 'changed' | 'blocked' = 'valid';
    let valid = true;

    const hasBlockingIssue =
      warnings.length > 0 ||
      discrepancies.some((d) => d.kind === 'warning' || d.kind === 'removed');

    if (hasBlockingIssue) {
      status = 'blocked';
      valid = false;
    } else if (discrepancies.some((d) => d.kind === 'price')) {
      status = 'changed';
      valid = false;
    }

    // 4. Création ou reprise idempotente du contexte de checkout versionné
    const context = this.checkoutContextService.createOrUpdateContext({
      cartId,
      status,
      itemsCount: cartResponse.itemsCount,
      itemsTotalCents: cartResponse.itemsTotalCents,
      items: cartResponse.items,
      warnings,
      discrepancies,
    });

    this.logger.log(
      `Revalidation panier ${cartId} : statut=${status}, valid=${valid}, version=${context.version}, contexte=${context.id}`,
    );

    await this.checkoutContextService.persist(context);
    return {
      valid,
      status,
      checkoutContextId: context.id,
      version: context.version,
      cart: cartResponse,
      discrepancies,
      warnings,
    };
  }

  getCheckoutContext(cartId: string): CheckoutContext | null {
    return this.checkoutContextService.getByCartId(cartId);
  }

  async updateItem(
    cartId: string,
    itemId: string,
    dto: UpdateCartItemDto,
  ): Promise<CartResponseDto> {
    const cart = this.getOrCreateCart(cartId);
    const item = cart.items.find((line) => line.id === itemId);

    if (!item) {
      this.logger.warn(
        `Ligne introuvable ou non autorisee sur le panier ${cartId} : ${itemId}`,
      );
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Ligne de panier introuvable.',
      });
    }

    if (item.itemType === 'format') {
      const format = await this.formatRepo.findOne({
        where: { id: item.formatId },
        relations: { product: true },
      });

      if (!format) {
        throw new NotFoundException({
          code: 'PRODUCT_FORMAT_NOT_FOUND',
          message: 'Variante de produit introuvable.',
        });
      }

      // Ligne d'un produit retiré de la vente : seule la suppression reste possible
      if (!isFormatOnSale(format)) {
        this.logger.warn(
          `Modification refusee sur le panier ${cartId} : format ${format.id} hors vente`,
        );
        throw productUnavailable(format);
      }

      if (dto.quantity > format.stock) {
        const sku =
          format.product?.typeTea && format.quantity
            ? `${format.product.typeTea.substring(0, 3).toUpperCase()}-${format.quantity}G`
            : format.id;

        this.logger.warn(
          `Stock insuffisant lors de la modification de la ligne ${itemId} sur le panier ${cartId} : demande=${dto.quantity}, disponible=${format.stock}`,
        );
        throw new ConflictException({
          code: 'OUT_OF_STOCK',
          message: 'Stock insuffisant pour 1 article.',
          details: [
            {
              variantId: format.id,
              sku,
              requested: dto.quantity,
              available: format.stock,
            },
          ],
        });
      }

      item.unitPrice = format.price;
    } else if (item.itemType === 'box') {
      const box = await this.boxRepo.findOne({
        where: { id: item.boxId },
      });

      if (!box) {
        throw new NotFoundException({
          code: 'BOX_NOT_FOUND',
          message: 'Coffret introuvable.',
        });
      }

      item.unitPrice = box.price;
    }

    const now = new Date().toISOString();
    item.quantity = dto.quantity;
    item.updatedAt = now;
    cart.updatedAt = now;
    this.cartCache.set(cart);

    this.logger.log(
      `Quantite mise a jour pour la ligne ${itemId} sur le panier ${cartId} : ${dto.quantity}`,
    );

    return this.buildCartResponse(cart);
  }

  async removeItem(cartId: string, itemId: string): Promise<CartResponseDto> {
    const cart = this.getOrCreateCart(cartId);
    const itemIndex = cart.items.findIndex((line) => line.id === itemId);

    if (itemIndex === -1) {
      this.logger.warn(
        `Ligne introuvable ou non autorisee sur le panier ${cartId} : ${itemId}`,
      );
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Ligne de panier introuvable.',
      });
    }

    cart.items.splice(itemIndex, 1);
    const now = new Date().toISOString();
    cart.updatedAt = now;
    this.cartCache.set(cart);

    this.logger.log(
      `Ligne ${itemId} retiree du panier ${cartId} (${cart.items.length} article(s) restant(s))`,
    );

    return this.buildCartResponse(cart);
  }

  async merge(
    cartId: string,
    itemsToMerge: AddCartItemDto[],
  ): Promise<CartResponseDto> {
    const cart = this.getOrCreateCart(cartId);
    const warnings: CartWarningDto[] = [];

    for (const item of itemsToMerge) {
      const formatId = item.formatId ?? item.variantId;
      if (!formatId) {
        continue;
      }

      const format = await this.formatRepo.findOne({
        where: { id: formatId },
        relations: { product: true },
      });

      if (!format || !isFormatOnSale(format)) {
        warnings.push({
          code: 'PRODUCT_UNAVAILABLE',
          sku: format?.sku ?? formatId,
          message: 'Produit retiré du catalogue.',
        });
        continue;
      }

      const sku =
        format.product?.typeTea && format.quantity
          ? `${format.product.typeTea.substring(0, 3).toUpperCase()}-${format.quantity}G`
          : format.id;

      if (format.stock <= 0) {
        warnings.push({
          code: 'OUT_OF_STOCK',
          sku,
          message: 'Variante épuisée.',
        });
        continue;
      }

      const existingItem = cart.items.find(
        (line) => line.itemType === 'format' && line.formatId === format.id,
      );
      const currentQty = existingItem ? existingItem.quantity : 0;
      let targetQty = currentQty + item.quantity;

      if (targetQty > format.stock) {
        targetQty = format.stock;
        warnings.push({
          code: 'QUANTITY_REDUCED',
          sku,
          message: `Quantité plafonnée au stock disponible (${format.stock}).`,
        });
      }

      const now = new Date().toISOString();
      if (existingItem) {
        existingItem.quantity = targetQty;
        existingItem.unitPrice = format.price;
        existingItem.updatedAt = now;
      } else {
        cart.items.push({
          id: randomUUID(),
          itemType: 'format',
          formatId: format.id,
          quantity: targetQty,
          unitPrice: format.price,
          addedAt: now,
          updatedAt: now,
        });
      }
    }

    cart.updatedAt = new Date().toISOString();
    this.cartCache.set(cart);
    return this.buildCartResponse(cart, warnings);
  }

  private async addFormatItem(
    cartId: string,
    formatId: string,
    quantity: number,
    expectedPrice?: number,
  ): Promise<CartResponseDto> {
    const format = await this.formatRepo.findOne({
      where: { id: formatId },
      relations: { product: true },
    });

    if (!format) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'PRODUCT_FORMAT_NOT_FOUND',
          itemType: 'format',
          targetId: formatId,
          requestedQuantity: quantity,
          message: 'Refus d ajout au panier : format introuvable',
        }),
      );
      throw new NotFoundException({
        code: 'PRODUCT_FORMAT_NOT_FOUND',
        message: 'Variante de produit introuvable.',
      });
    }

    // US-082 : aucun nouvel achat d'un produit archivé (ou non publié)
    if (!isFormatOnSale(format)) {
      this.logger.warn(
        `Ajout refuse sur le panier ${cartId} : format ${format.id} hors vente`,
      );
      throw productUnavailable(format);
    }

    // Contrôle serveur anti-falsification du prix
    if (expectedPrice !== undefined && expectedPrice !== format.price) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'INVALID_PRICE',
          itemType: 'format',
          targetId: format.id,
          expectedPriceCents: format.price,
          receivedPriceCents: expectedPrice,
          message: 'Refus d ajout au panier : prix unitaire incoherent',
        }),
      );
      throw new BadRequestException({
        code: 'INVALID_PRICE',
        message: 'Le prix unitaire ne correspond pas à la référence.',
      });
    }

    const cart = this.getOrCreateCart(cartId);
    const existingItem = cart.items.find(
      (item) => item.itemType === 'format' && item.formatId === format.id,
    );
    const currentQty = existingItem ? existingItem.quantity : 0;
    const targetQty = currentQty + quantity;

    if (targetQty > format.stock) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'OUT_OF_STOCK',
          itemType: 'format',
          targetId: format.id,
          requestedQuantity: targetQty,
          availableStock: format.stock,
          message: 'Refus d ajout au panier : stock insuffisant',
        }),
      );
      throw new ConflictException({
        code: 'OUT_OF_STOCK',
        message: `Stock insuffisant : ${format.stock} disponible(s), ${targetQty} demandé(s).`,
      });
    }

    const now = new Date().toISOString();

    if (existingItem) {
      existingItem.quantity = targetQty;
      existingItem.unitPrice = format.price;
      existingItem.updatedAt = now;
    } else {
      const newLine: CartLineCache = {
        id: randomUUID(),
        itemType: 'format',
        formatId: format.id,
        quantity: targetQty,
        unitPrice: format.price,
        addedAt: now,
        updatedAt: now,
      };
      cart.items.push(newLine);
    }

    cart.updatedAt = now;
    this.cartCache.set(cart);
    this.logger.log(
      JSON.stringify({
        event: 'CART_ITEM_ADDED',
        itemType: 'format',
        targetId: format.id,
        quantity: targetQty,
        unitPriceCents: format.price,
        message: 'Article format ajoute au panier',
      }),
    );

    return this.buildCartResponse(cart);
  }

  private async addBoxItem(
    cartId: string,
    boxId: string,
    quantity: number,
    expectedPrice?: number,
  ): Promise<CartResponseDto> {
    const box = await this.boxRepo.findOne({
      where: { id: boxId },
    });

    if (!box) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'BOX_NOT_FOUND',
          itemType: 'box',
          targetId: boxId,
          requestedQuantity: quantity,
          message: 'Refus d ajout au panier : coffret introuvable',
        }),
      );
      throw new NotFoundException({
        code: 'BOX_NOT_FOUND',
        message: 'Coffret introuvable.',
      });
    }

    // Contrôle serveur anti-falsification du prix du coffret
    if (expectedPrice !== undefined && expectedPrice !== box.price) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'INVALID_PRICE',
          itemType: 'box',
          targetId: box.id,
          expectedPriceCents: box.price,
          receivedPriceCents: expectedPrice,
          message: 'Refus d ajout au panier : prix du coffret incoherent',
        }),
      );
      throw new BadRequestException({
        code: 'INVALID_PRICE',
        message: 'Le prix unitaire ne correspond pas au tarif du coffret.',
      });
    }

    const cart = this.getOrCreateCart(cartId);
    const existingItem = cart.items.find(
      (item) => item.itemType === 'box' && item.boxId === box.id,
    );
    const currentQty = existingItem ? existingItem.quantity : 0;
    const targetQty = currentQty + quantity;

    if (targetQty > 99) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'VALIDATION_ERROR',
          itemType: 'box',
          targetId: box.id,
          requestedQuantity: targetQty,
          message: 'Refus d ajout au panier : quantite maximale depassee',
        }),
      );
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'La quantité totale par article ne peut pas dépasser 99.',
      });
    }

    const now = new Date().toISOString();

    if (existingItem) {
      existingItem.quantity = targetQty;
      existingItem.unitPrice = box.price;
      existingItem.updatedAt = now;
    } else {
      const newLine: CartLineCache = {
        id: randomUUID(),
        itemType: 'box',
        boxId: box.id,
        quantity: targetQty,
        unitPrice: box.price,
        addedAt: now,
        updatedAt: now,
      };
      cart.items.push(newLine);
    }

    cart.updatedAt = now;
    this.cartCache.set(cart);
    this.logger.log(
      JSON.stringify({
        event: 'CART_ITEM_ADDED',
        itemType: 'box',
        targetId: box.id,
        quantity: targetQty,
        unitPriceCents: box.price,
        message: 'Coffret ajoute au panier',
      }),
    );

    return this.buildCartResponse(cart);
  }

  private async addGiftCardItem(
    cartId: string,
    giftCardInput: {
      amount: number;
      from?: string;
      to?: string;
      message?: string;
    },
    quantity: number,
    expectedPrice?: number,
  ): Promise<CartResponseDto> {
    if (expectedPrice !== undefined && expectedPrice !== giftCardInput.amount) {
      this.logger.warn(
        JSON.stringify({
          event: 'CART_ITEM_ADD_REJECTED',
          reason: 'INVALID_PRICE',
          itemType: 'gift_card',
          expectedPriceCents: giftCardInput.amount,
          receivedPriceCents: expectedPrice,
          message:
            'Refus d ajout au panier : montant de carte cadeau incoherent',
        }),
      );
      throw new BadRequestException({
        code: 'INVALID_PRICE',
        message:
          'Le prix unitaire ne correspond pas au montant de la carte cadeau.',
      });
    }

    const cart = this.getOrCreateCart(cartId);
    const now = new Date().toISOString();

    const newLine: CartLineCache = {
      id: randomUUID(),
      itemType: 'gift_card',
      giftCard: {
        id: randomUUID(),
        amount: giftCardInput.amount,
        from: giftCardInput.from,
        to: giftCardInput.to,
        message: giftCardInput.message,
      },
      quantity,
      unitPrice: giftCardInput.amount,
      addedAt: now,
      updatedAt: now,
    };

    cart.items.push(newLine);
    cart.updatedAt = now;
    this.cartCache.set(cart);
    this.logger.log(
      JSON.stringify({
        event: 'CART_ITEM_ADDED',
        itemType: 'gift_card',
        quantity,
        unitPriceCents: giftCardInput.amount,
        message: 'Carte cadeau ajoutee au panier',
      }),
    );

    return this.buildCartResponse(cart);
  }

  private async buildCartResponse(
    cart: CartCache,
    extraWarnings: CartWarningDto[] = [],
  ): Promise<CartResponseDto> {
    const formatIds = cart.items
      .filter((i) => i.itemType === 'format' && i.formatId)
      .map((i) => i.formatId as string);

    const boxIds = cart.items
      .filter((i) => i.itemType === 'box' && i.boxId)
      .map((i) => i.boxId as string);

    let formatsMap = new Map<string, ProductFormat>();
    if (formatIds.length > 0) {
      const formats = await this.formatRepo.find({
        where: { id: In(formatIds) },
        relations: { product: true },
      });
      formatsMap = new Map(formats.map((f) => [f.id, f]));
    }

    let boxesMap = new Map<string, Box>();
    if (boxIds.length > 0) {
      const boxes = await this.boxRepo.find({
        where: { id: In(boxIds) },
      });
      boxesMap = new Map(boxes.map((b) => [b.id, b]));
    }

    const totals = this.pricingService.calculateCartTotals(
      cart.items.map((item) => ({
        unitPriceCents: item.unitPrice,
        quantity: item.quantity,
      })),
    );

    const warnings: CartWarningDto[] = [];

    const items: CartItemResponseDto[] = cart.items.map((item) => {
      const lineTotalCents = this.pricingService.calculateLineTotal(
        item.unitPrice,
        item.quantity,
      );

      if (item.itemType === 'format' && item.formatId) {
        const format = formatsMap.get(item.formatId);
        const productName = format?.product?.name ?? 'Thé Brume';
        const packagingLabel =
          format?.packaging === Packaging.BAG
            ? 'Sachet'
            : format?.packaging === Packaging.BOX
              ? 'Boîte'
              : 'Boîte métal';
        const variantLabel = format
          ? `${format.quantity} g · ${packagingLabel}`
          : 'Format inconnu';
        const sku = format
          ? `PF-${format.packaging.toUpperCase()}-${format.quantity}G`
          : 'PF-UNKNOWN';

        // Produit retiré de la vente (US-082) : la ligne reste affichée pour que le
        // client la retire, mais elle n'est plus achetable
        const onSale = format ? isFormatOnSale(format) : false;
        if (format && !onSale) {
          warnings.push({
            code: 'PRODUCT_UNAVAILABLE',
            sku,
            message: `${productName} n est plus disponible à la vente.`,
          });
        }
        const isOutOfStock = !format || !onSale || item.quantity > format.stock;
        if (isOutOfStock && (!format || onSale)) {
          warnings.push({
            code: 'OUT_OF_STOCK',
            sku,
            message: `Stock insuffisant pour ${productName}.`,
          });
        }

        return {
          id: item.id,
          itemType: 'format',
          variantId: item.formatId,
          formatId: item.formatId,
          sku,
          productName,
          productSlug: slugify(productName),
          variantLabel,
          imageUrl: format?.product?.image ?? null,
          unitPriceCents: item.unitPrice,
          quantity: item.quantity,
          lineTotalCents,
          availability: isOutOfStock ? 'OUT_OF_STOCK' : 'IN_STOCK',
          ageRestricted: false,
        };
      }

      if (item.itemType === 'box' && item.boxId) {
        const box = boxesMap.get(item.boxId);
        const productName = box?.name ?? 'Coffret Brume';
        const sku = `BOX-${slugify(productName).toUpperCase()}`;

        return {
          id: item.id,
          itemType: 'box',
          boxId: item.boxId,
          sku,
          productName,
          productSlug: slugify(productName),
          variantLabel: 'Coffret assortiment',
          imageUrl: null,
          unitPriceCents: item.unitPrice,
          quantity: item.quantity,
          lineTotalCents,
          availability: 'IN_STOCK',
          ageRestricted: false,
        };
      }

      // Carte cadeau
      const amountEuros = Math.round(item.unitPrice / 100);
      const productName = 'Carte Cadeau Brume';
      const variantLabel = `Carte cadeau ${amountEuros} €`;
      const sku = `GIFTCARD-${amountEuros}E`;

      return {
        id: item.id,
        itemType: 'gift_card',
        giftCard: item.giftCard,
        sku,
        productName,
        productSlug: 'carte-cadeau',
        variantLabel,
        imageUrl: null,
        unitPriceCents: item.unitPrice,
        quantity: item.quantity,
        lineTotalCents,
        availability: 'IN_STOCK',
        ageRestricted: false,
      };
    });

    return {
      id: cart.id,
      items,
      itemsCount: totals.itemsCount,
      itemsTotalCents: totals.itemsTotalCents,
      ageRestricted: false,
      warnings: [...warnings, ...extraWarnings],
      updatedAt: cart.updatedAt,
    };
  }
}
