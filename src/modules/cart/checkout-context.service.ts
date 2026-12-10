import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Checkout } from './entities/checkout.entity';
import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CartItemResponseDto } from './dto/cart-item-response.dto';
import { CartWarningDto } from './dto/cart-response.dto';
import { CartDiscrepancyDto } from './dto/cart-validation-response.dto';
import { CheckoutContext } from './interfaces/checkout-context.interface';

const DEFAULT_CONTEXT_TTL_MS = 2 * 60 * 60 * 1000; // 2 heures (D-011)

const itemsKey = (items: CartItemResponseDto[]) =>
  JSON.stringify(
    items.map((i) => [
      i.itemType,
      i.formatId ?? i.variantId ?? null,
      i.boxId ?? null,
      i.giftCard ?? null,
      i.quantity,
      i.unitPriceCents,
    ]),
  );

@Injectable()
export class CheckoutContextService implements OnModuleDestroy, OnModuleInit {
  private readonly logger = new Logger(CheckoutContextService.name);
  // shortcut: checkout IDs stay process-local; share cart state before horizontal scaling.
  private readonly byCartId = new Map<string, CheckoutContext>();
  private readonly byContextId = new Map<string, CheckoutContext>();
  private cleanupInterval?: NodeJS.Timeout;
  private running?: Promise<number>;
  private readonly retentionSeconds: number;
  private readonly cleanupSeconds: number;

  constructor(
    @InjectRepository(Checkout)
    private readonly repository: Repository<Checkout>,
    config: ConfigService,
  ) {
    const retention = config
      .get<string>('CHECKOUT_RETENTION_SECONDS', '86400')
      .trim();
    this.retentionSeconds = Number(retention);
    this.cleanupSeconds = Number(
      config.get<string>('CHECKOUT_CLEANUP_INTERVAL_SECONDS', '600'),
    );
    if (
      !retention ||
      !Number.isSafeInteger(this.retentionSeconds) ||
      this.retentionSeconds < 0 ||
      this.retentionSeconds > 31536000
    )
      throw new Error('CHECKOUT_RETENTION_SECONDS hors limites (0–31536000).');
    if (
      !Number.isInteger(this.cleanupSeconds) ||
      this.cleanupSeconds < 1 ||
      this.cleanupSeconds > 86400
    )
      throw new Error(
        'CHECKOUT_CLEANUP_INTERVAL_SECONDS hors limites (1–86400).',
      );
  }

  async onModuleInit(): Promise<void> {
    const cleanup = () =>
      this.purgeExpired().catch(() =>
        this.logger.error('CHECKOUT_CLEANUP_DATABASE_ERROR'),
      );
    await cleanup();
    this.cleanupInterval = setInterval(() => {
      void cleanup();
    }, this.cleanupSeconds * 1000);
    this.cleanupInterval.unref();
  }

  async persist(context: CheckoutContext): Promise<void> {
    if (!context.cartId.startsWith('user:')) return;
    const snapshot = structuredClone(context);
    try {
      const rows = await this.repository.query<{ id: string }[]>(
        `
        INSERT INTO contextes_checkout AS current (id, utilisateur_id, snapshot)
        SELECT $1::uuid, $2::uuid, $3::jsonb
        WHERE ($3::jsonb->>'expiresAt')::numeric > EXTRACT(EPOCH FROM clock_timestamp()) * 1000
        ON CONFLICT (id) DO UPDATE SET snapshot = EXCLUDED.snapshot
        WHERE current.utilisateur_id = EXCLUDED.utilisateur_id
          AND current.finalized_at IS NULL
          AND (current.snapshot->>'expiresAt')::numeric > EXTRACT(EPOCH FROM clock_timestamp()) * 1000
          AND (current.snapshot->>'updatedAt')::timestamptz <= (EXCLUDED.snapshot->>'updatedAt')::timestamptz
          AND (current.snapshot->>'version')::integer <= (EXCLUDED.snapshot->>'version')::integer
          AND ((current.snapshot->>'updatedAt')::timestamptz < (EXCLUDED.snapshot->>'updatedAt')::timestamptz
            OR (current.snapshot->>'version')::integer < (EXCLUDED.snapshot->>'version')::integer
            OR current.snapshot = EXCLUDED.snapshot)
        RETURNING id
      `,
        [snapshot.id, snapshot.cartId.slice(5), JSON.stringify(snapshot)],
      );
      if (!rows.length)
        throw new ConflictException({
          code: 'CHECKOUT_NOT_EDITABLE',
          message: 'Le checkout a changé ou ne peut plus être modifié.',
        });
    } catch (error) {
      // Do not keep a rejected proposal as the next in-memory checkout.
      const cached = this.byCartId.get(snapshot.cartId);
      if (
        cached?.id === snapshot.id &&
        cached.version <= snapshot.version &&
        Date.parse(cached.updatedAt) <= Date.parse(snapshot.updatedAt)
      )
        this.remove(snapshot.cartId);
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    await this.running;
  }

  get(contextId: string): CheckoutContext | null {
    const context = this.byContextId.get(contextId);
    if (!context) {
      return null;
    }
    if (Date.now() >= context.expiresAt) {
      this.remove(context.cartId);
      return null;
    }
    return context;
  }

  getByCartId(cartId: string): CheckoutContext | null {
    const context = this.byCartId.get(cartId);
    if (!context) {
      return null;
    }
    if (Date.now() >= context.expiresAt) {
      this.remove(cartId);
      return null;
    }
    return context;
  }

  save(context: CheckoutContext): void {
    const previous = this.byCartId.get(context.cartId);
    if (previous && previous.id !== context.id)
      this.byContextId.delete(previous.id);
    this.byCartId.set(context.cartId, context);
    this.byContextId.set(context.id, context);
  }

  remove(cartId: string): void {
    const existing = this.byCartId.get(cartId);
    if (existing) {
      this.byCartId.delete(cartId);
      this.byContextId.delete(existing.id);
    }
  }

  /**
   * Création ou reprise idempotente d un contexte de checkout versionné.
   * Si le panier n a pas changé depuis la dernière validation, le même contexte
   * et le même numéro de version sont conservés.
   */
  createOrUpdateContext(params: {
    cartId: string;
    status: 'valid' | 'changed' | 'blocked' | 'empty';
    itemsCount: number;
    itemsTotalCents: number;
    items: CartItemResponseDto[];
    warnings: CartWarningDto[];
    discrepancies: CartDiscrepancyDto[];
  }): CheckoutContext {
    const existing = this.getByCartId(params.cartId);
    const now = new Date().toISOString();
    const expiresAt = Date.now() + DEFAULT_CONTEXT_TTL_MS;

    if (existing) {
      // Vérification d idempotence : les totaux et items ont-ils changé ?
      const isIdentical =
        existing.status === params.status &&
        existing.itemsTotalCents === params.itemsTotalCents &&
        existing.itemsCount === params.itemsCount &&
        existing.discrepancies.length === params.discrepancies.length &&
        existing.warnings.length === params.warnings.length &&
        // Same totals with a swapped variant must still bump the version (US-027 offers).
        itemsKey(existing.items) === itemsKey(params.items);

      if (isIdentical) {
        this.logger.debug(
          `Reprise idempotente du contexte de checkout ${existing.id} (version ${existing.version}) pour le panier ${params.cartId}`,
        );
        // Prolongation de la validité
        existing.expiresAt = expiresAt;
        existing.updatedAt = now;
        return existing;
      }

      // Le panier a évolué : nouvelle version
      const updated: CheckoutContext = {
        id: existing.id,
        cartId: params.cartId,
        version: existing.version + 1,
        status: params.status,
        itemsCount: params.itemsCount,
        itemsTotalCents: params.itemsTotalCents,
        items: params.items,
        warnings: params.warnings,
        discrepancies: params.discrepancies,
        createdAt: existing.createdAt,
        updatedAt: now,
        expiresAt,
      };

      this.save(updated);
      this.logger.log(
        `Mise a jour du contexte de checkout ${updated.id} a la version ${updated.version} pour le panier ${params.cartId}`,
      );
      return updated;
    }

    // Nouveau contexte (version 1)
    const newContext: CheckoutContext = {
      id: randomUUID(),
      cartId: params.cartId,
      version: 1,
      status: params.status,
      itemsCount: params.itemsCount,
      itemsTotalCents: params.itemsTotalCents,
      items: params.items,
      warnings: params.warnings,
      discrepancies: params.discrepancies,
      createdAt: now,
      updatedAt: now,
      expiresAt,
    };

    this.save(newContext);
    this.logger.log(
      `Creation du contexte de checkout ${newContext.id} (version 1) pour le panier ${params.cartId}`,
    );
    return newContext;
  }

  purgeExpired(): Promise<number> {
    if (this.running) return this.running;
    this.running = this.deleteExpired().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async deleteExpired(): Promise<number> {
    const now = Date.now();
    for (const [cartId, context] of this.byCartId.entries()) {
      if (now >= context.expiresAt) this.remove(cartId);
    }
    // Multiple instances may own active IDs: only expired, non-finalized rows qualify.
    const rows = await this.repository.query<{ id: string }[]>(
      `
      DELETE FROM contextes_checkout
      WHERE finalized_at IS NULL
        AND (snapshot->>'expiresAt')::numeric < (EXTRACT(EPOCH FROM statement_timestamp()) - $1) * 1000
      RETURNING id
    `,
      [this.retentionSeconds],
    );
    for (const { id } of rows) {
      const cached = this.byContextId.get(id);
      if (cached && this.byCartId.get(cached.cartId)?.id === id)
        this.remove(cached.cartId);
    }
    return rows.length;
  }
}
