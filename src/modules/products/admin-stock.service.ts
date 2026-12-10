import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { availabilityOf, isAvailable } from './availability/availability';
import {
  MAX_STOCK,
  StockAdjustmentDto,
  StockLevelDto,
  StockMovementDto,
} from './dto/stock-adjustment.dto';
import { ProductFormat } from './entities/product-format.entity';
import { StockMovement } from './entities/stock-movement.entity';
import { StockMovementType } from './enums/stock-movement-type.enum';

// Historique renvoyé par GET …/stock-movements : les plus récents d'abord
const MOVEMENTS_LIMIT = 100;

@Injectable()
export class AdminStockService {
  private readonly logger = new Logger(AdminStockService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  // US-005 : la ligne du format est verrouillée (SELECT … FOR UPDATE) le temps de
  // calculer le nouveau stock, de l'écrire et de journaliser le mouvement. Deux
  // ajustements simultanés s'appliquent donc l'un après l'autre sur la valeur à jour :
  // aucun n'est perdu et le stock ne peut pas passer sous zéro.
  async adjust(
    productId: string,
    formatId: string,
    dto: StockAdjustmentDto,
    userId: string,
  ): Promise<StockLevelDto> {
    const { format, movement } = await this.dataSource.transaction(
      async (manager) => {
        const format = await lockFormat(manager, productId, formatId);
        if (!format) throw formatNotFound();
        if (
          dto.expectedStock !== undefined &&
          dto.expectedStock !== format.stock
        )
          throw stockConflict(format.stock);

        const stock = format.stock + dto.delta;
        if (stock < 0) throw outOfStock(format.stock, -dto.delta);
        if (stock > MAX_STOCK) throw stockTooHigh();

        await manager.update(ProductFormat, { id: format.id }, { stock });
        const movement = await manager.save(
          manager.create(StockMovement, {
            formatId: format.id,
            type: StockMovementType.ADJUSTMENT,
            delta: dto.delta,
            stockAfter: stock,
            reason: dto.reason,
            userId,
          }),
        );
        return { format: { ...format, stock }, movement };
      },
    );
    this.logger.log(
      `Stock ajusté format=${format.id} sku=${format.sku} delta=${movement.delta} stock=${format.stock} par utilisateur=${userId}`,
    );
    const availability = availabilityOf(format.stock);
    return {
      productId,
      formatId: format.id,
      sku: format.sku,
      stock: format.stock,
      availability,
      isOrderable: isAvailable(availability),
      movement: toMovementDto(movement),
    };
  }

  async findMovements(
    productId: string,
    formatId: string,
  ): Promise<StockMovementDto[]> {
    const exists = await this.dataSource.manager.existsBy(ProductFormat, {
      id: formatId,
      product: { id: productId },
    });
    if (!exists) throw formatNotFound();
    const movements = await this.dataSource.manager.find(StockMovement, {
      where: { formatId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: MOVEMENTS_LIMIT,
    });
    return movements.map(toMovementDto);
  }
}

// Stock saisi à la création d'un format (US-080, nouveau format en US-081) :
// ouvre l'historique du format. Un stock initial nul ne crée pas de mouvement.
export async function recordInitialStock(
  manager: EntityManager,
  formats: readonly ProductFormat[],
  userId: string,
) {
  const movements = formats
    .filter((format) => format.stock > 0)
    .map((format) =>
      manager.create(StockMovement, {
        formatId: format.id,
        type: StockMovementType.INITIAL,
        delta: format.stock,
        stockAfter: format.stock,
        reason: null,
        userId,
      }),
    );
  if (movements.length) await manager.save(movements);
}

// Verrou seul, sans jointure : FOR UPDATE ne porte que sur la ligne du format
function lockFormat(
  manager: EntityManager,
  productId: string,
  formatId: string,
): Promise<ProductFormat | null> {
  return manager
    .createQueryBuilder(ProductFormat, 'format')
    .select(['format.id', 'format.sku', 'format.stock'])
    .where('format.id = :formatId', { formatId })
    .andWhere('format."productId" = :productId', { productId })
    .setLock('pessimistic_write')
    .getOne();
}

function toMovementDto(movement: StockMovement): StockMovementDto {
  return {
    id: movement.id,
    type: movement.type,
    delta: movement.delta,
    stockAfter: movement.stockAfter,
    reason: movement.reason,
    userId: movement.userId,
    createdAt: movement.createdAt,
  };
}

function formatNotFound() {
  return new NotFoundException({
    code: 'NOT_FOUND',
    message: 'Format introuvable pour ce produit.',
  });
}

function stockConflict(current: number) {
  return new ConflictException({
    code: 'STOCK_CONFLICT',
    message: `Le stock a changé entre-temps (stock actuel : ${current}). Vérifiez-le avant de recommencer.`,
  });
}

function outOfStock(available: number, requested: number) {
  return new ConflictException({
    code: 'OUT_OF_STOCK',
    message: `Sortie de ${requested} impossible : seulement ${Math.max(available, 0)} en stock.`,
    details: [{ field: 'delta', constraints: ['nonNegativeStock'] }],
  });
}

function stockTooHigh() {
  return new BadRequestException({
    code: 'VALIDATION_ERROR',
    message: `Le stock ne peut pas dépasser ${MAX_STOCK} unités.`,
    details: [{ field: 'delta', constraints: ['maxStock'] }],
  });
}
