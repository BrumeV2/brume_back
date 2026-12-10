import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, QueryFailedError } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { AdminAuditService } from '../admin-security/admin-audit.service';
import { recordInitialStock } from './admin-stock.service';
import { AdminProductDto, ProductChangeDto } from './dto/admin-product.dto';
import { CreateProductDto } from './dto/create-product.dto';
import {
  UpdateProductDto,
  UpdateProductFormatDto,
} from './dto/update-product.dto';
import { Ingredient } from './entities/ingredient.entity';
import { ProductChange } from './entities/product-change.entity';
import { ProductFormat } from './entities/product-format.entity';
import { Product } from './entities/product.entity';
import { IngredientType } from './enums/ingredient-type.enum';
import { diffProducts, snapshotProduct } from './product-changes';
import type { ProductChangeEntry } from './product-changes';

const SKU_UNIQUE_CONSTRAINT = 'UQ_product_formats_sku';
const PACKAGING_UNIQUE_CONSTRAINT = 'UQ_product_formats_packaging_quantity';
const UNIQUE_VIOLATION = '23505';
const ingredientTypeOrder = Object.values(IngredientType);
// Journal renvoyé par GET …/changes : les plus récentes d'abord
const CHANGES_LIMIT = 100;

type FieldError = { field: string; constraints: string[] };

@Injectable()
export class AdminProductsService {
  private readonly logger = new Logger(AdminProductsService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AdminAuditService,
  ) {}

  // US-080 : produit, formats et ingrédients enregistrés dans une seule transaction.
  // Toute erreur annule l'ensemble : jamais de produit partiel.
  async create(
    dto: CreateProductDto,
    userId: string,
  ): Promise<AdminProductDto> {
    const skus = dto.formats.map((format) => format.sku);
    let product: Product;
    try {
      product = await this.dataSource.transaction((manager) =>
        this.insert(manager, dto, userId, skus),
      );
    } catch (error) {
      // Création concurrente d'une même référence entre le contrôle et l'insertion
      if (isViolation(error, SKU_UNIQUE_CONSTRAINT))
        throw skuConflict(dto.formats, skus);
      throw error;
    }
    this.logger.log(
      `Produit créé id=${product.id} publié=${product.published} formats=${product.formats.length} par utilisateur=${userId}`,
    );
    return toAdminProductDto(product);
  }

  async findOne(id: string): Promise<AdminProductDto> {
    const product = await this.dataSource.manager.findOne(Product, {
      where: { id },
      relations: { formats: true, ingredients: true },
    });
    if (!product) throw productNotFound();
    return toAdminProductDto(product);
  }

  async findChanges(id: string): Promise<ProductChangeDto[]> {
    if (!(await this.dataSource.manager.existsBy(Product, { id })))
      throw productNotFound();
    const changes = await this.dataSource.manager.find(ProductChange, {
      where: { productId: id },
      order: { version: 'DESC' },
      take: CHANGES_LIMIT,
    });
    return changes.map((change) => ({
      version: change.version,
      userId: change.userId,
      changes: change.changes,
      createdAt: change.createdAt,
    }));
  }

  // US-081 : modification atomique avec concurrence optimiste.
  // La ligne produit est verrouillée, puis la version reçue est comparée à la version
  // en base : deux modifications fondées sur la même version ne peuvent pas aboutir
  // toutes les deux. Tout refus annule l'ensemble, jamais de mise à jour partielle.
  // Les commandes ne lisent pas le catalogue (prix et composition copiés dans OrderItem),
  // elles ne sont donc pas affectées.
  async update(
    id: string,
    dto: UpdateProductDto,
    userId: string,
  ): Promise<AdminProductDto> {
    let result: { product: Product; changes: ProductChangeEntry[] };
    try {
      result = await this.dataSource.transaction((manager) =>
        this.applyUpdate(manager, id, dto, userId),
      );
    } catch (error) {
      if (isViolation(error, SKU_UNIQUE_CONSTRAINT)) {
        const added = (dto.formats ?? []).flatMap((format) =>
          format.id || !format.sku ? [] : [format.sku],
        );
        throw skuConflict(dto.formats ?? [], added);
      }
      // Contrainte différée : ne peut échouer qu'au commit
      if (isViolation(error, PACKAGING_UNIQUE_CONSTRAINT))
        throw duplicatePackaging();
      throw error;
    }
    const { product, changes } = result;
    if (changes.length)
      this.logger.log(
        `Produit modifié id=${product.id} version=${product.version} champs=${changes.map((change) => change.field).join(',')} par utilisateur=${userId}`,
      );
    return toAdminProductDto(product);
  }

  private async applyUpdate(
    manager: EntityManager,
    id: string,
    dto: UpdateProductDto,
    userId: string,
  ): Promise<{ product: Product; changes: ProductChangeEntry[] }> {
    // Verrou seul (sans jointure : FOR UPDATE refuse le côté nullable d'une jointure externe)
    const locked = await manager.findOne(Product, {
      select: { id: true, version: true },
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!locked) throw productNotFound();
    if (locked.version !== dto.version) throw versionConflict(locked.version);

    const product = await manager.findOneOrFail(Product, {
      where: { id },
      relations: { formats: true, ingredients: true },
    });
    const before = snapshotProduct(product);

    if (dto.name !== undefined) product.name = dto.name;
    if (dto.description !== undefined) product.description = dto.description;
    if (dto.origin !== undefined) product.origin = dto.origin;
    if (dto.typeTea !== undefined) product.typeTea = dto.typeTea;
    if (dto.image !== undefined) product.image = dto.image;
    if (dto.howMuchCaffeine !== undefined)
      product.howMuchCaffeine = dto.howMuchCaffeine;
    if (dto.moment !== undefined) product.moment = dto.moment;
    if (dto.published !== undefined) product.published = dto.published;
    if (dto.ingredientIds)
      product.ingredients = await findIngredients(manager, dto.ingredientIds);
    const known = new Set(product.formats.map((format) => format.id));
    if (dto.formats) await applyFormats(manager, product, dto.formats);

    const changes = diffProducts(before, snapshotProduct(product));
    // Rien de changé : ni nouvelle version, ni journal
    if (!changes.length) return { product, changes };

    product.version += 1;
    const saved = await manager.save(product);
    await manager.save(
      manager.create(ProductChange, {
        productId: id,
        userId,
        version: saved.version,
        changes,
      }),
    );
    // US-005 : stock initial des formats ajoutés (id attribué par la sauvegarde)
    await recordInitialStock(
      manager,
      saved.formats.filter((format) => !known.has(format.id)),
      userId,
    );
    await this.audit.record(
      {
        actorId: userId,
        action: 'PRODUCT_UPDATED',
        resourceType: 'product',
        resourceId: saved.id,
        metadata: {
          version: saved.version,
          changedFields: changes.map((change) => change.field),
        },
      },
      manager,
    );
    return { product: saved, changes };
  }

  // US-082 : retire le produit de la vente sans rien supprimer. La ligne est verrouillée
  // le temps de la transition : de deux archivages simultanés, un seul produit une
  // version et une entrée de journal. Archiver un produit déjà archivé ne change rien
  // (idempotent) : même réponse, ni version ni journal supplémentaires.
  // Formats (id, sku), journal et mouvements de stock restent en place : une commande
  // passée garde ses références. Les paniers sont revalidés à leur prochaine lecture.
  async archive(id: string, userId: string): Promise<AdminProductDto> {
    const { product, archived } = await this.dataSource.transaction(
      async (manager) => {
        const locked = await manager.findOne(Product, {
          select: { id: true, version: true, archived: true },
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked) throw productNotFound();

        let archived = false;
        if (!locked.archived) {
          const version = locked.version + 1;
          await manager.update(
            Product,
            { id },
            {
              archived: true,
              archivedAt: new Date(),
              archivedById: userId,
              version,
            },
          );
          await manager.save(
            manager.create(ProductChange, {
              productId: id,
              userId,
              version,
              changes: [{ field: 'archived', from: false, to: true }],
            }),
          );
          archived = true;
        }
        const product = await manager.findOneOrFail(Product, {
          where: { id },
          relations: { formats: true, ingredients: true },
        });
        return { product, archived };
      },
    );
    if (archived)
      this.logger.log(
        `Produit archivé id=${product.id} version=${product.version} formats=${product.formats.length} par utilisateur=${userId}`,
      );
    else
      this.logger.log(
        `Archivage sans effet id=${product.id} : déjà archivé (utilisateur=${userId})`,
      );
    return toAdminProductDto(product);
  }

  private async insert(
    manager: EntityManager,
    dto: CreateProductDto,
    userId: string,
    skus: string[],
  ): Promise<Product> {
    const ingredients = await findIngredients(manager, dto.ingredientIds);
    await assertSkusFree(manager, dto.formats, skus);

    const saved = await manager.save(
      manager.create(Product, {
        name: dto.name,
        description: dto.description ?? null,
        origin: dto.origin ?? null,
        typeTea: dto.typeTea ?? null,
        image: dto.image ?? null,
        howMuchCaffeine: dto.howMuchCaffeine,
        moment: dto.moment,
        published: dto.published,
        createdById: userId,
        ingredients,
        formats: dto.formats.map((format) =>
          manager.create(ProductFormat, {
            sku: format.sku,
            packaging: format.packaging,
            quantity: format.quantity,
            price: format.price,
            stock: format.stock,
          }),
        ),
      }),
    );
    // US-005 : le stock initial ouvre l'historique de chaque format
    await recordInitialStock(manager, saved.formats, userId);
    await this.audit.record(
      {
        actorId: userId,
        action: 'PRODUCT_CREATED',
        resourceType: 'product',
        resourceId: saved.id,
        metadata: {
          published: saved.published,
          formatsCount: saved.formats.length,
        },
      },
      manager,
    );
    return saved;
  }
}

async function findIngredients(
  manager: EntityManager,
  ids: string[],
): Promise<Ingredient[]> {
  const ingredients = await manager.findBy(Ingredient, { id: In(ids) });
  if (ingredients.length !== ids.length)
    throw validationError('Un ou plusieurs ingrédients sont introuvables.', [
      { field: 'ingredientIds', constraints: ['exists'] },
    ]);
  return ingredients;
}

async function assertSkusFree(
  manager: EntityManager,
  formats: { id?: string; sku?: string }[],
  skus: string[],
) {
  if (!skus.length) return;
  const taken = await manager.find(ProductFormat, {
    select: { id: true, sku: true },
    where: { sku: In(skus) },
  });
  if (taken.length)
    throw skuConflict(
      formats,
      taken.map((format) => format.sku),
    );
}

// Modifie les formats cités par id, ajoute ceux sans id. Aucun format n'est supprimé :
// une commande passée peut toujours tracer son format (référence et id stables).
async function applyFormats(
  manager: EntityManager,
  product: Product,
  inputs: UpdateProductFormatDto[],
) {
  const byId = new Map(product.formats.map((format) => [format.id, format]));
  const errors: FieldError[] = [];
  const added: ProductFormat[] = [];

  inputs.forEach((input, index) => {
    if (input.id === undefined) {
      added.push(
        manager.create(ProductFormat, {
          sku: input.sku,
          packaging: input.packaging,
          quantity: input.quantity,
          price: input.price,
          stock: input.stock ?? 0,
        }),
      );
      return;
    }
    const format = byId.get(input.id);
    if (!format) {
      errors.push({ field: `formats.${index}.id`, constraints: ['exists'] });
      return;
    }
    if (input.sku !== undefined && input.sku !== format.sku) {
      errors.push({
        field: `formats.${index}.sku`,
        constraints: ['immutable'],
      });
      return;
    }
    // US-005 : le stock d'un format existant ne change que par un ajustement journalisé
    // (POST …/stock-adjustments). Le renvoyer inchangé reste permis.
    if (input.stock !== undefined && input.stock !== format.stock) {
      errors.push({
        field: `formats.${index}.stock`,
        constraints: ['useStockAdjustment'],
      });
      return;
    }
    if (input.packaging !== undefined) format.packaging = input.packaging;
    if (input.quantity !== undefined) format.quantity = input.quantity;
    if (input.price !== undefined) format.price = input.price;
  });
  if (errors.length)
    throw validationError('Un ou plusieurs formats sont invalides.', errors);

  product.formats.push(...added);
  const couples = product.formats.map(
    (format) => `${format.packaging}:${format.quantity}`,
  );
  if (new Set(couples).size !== couples.length) throw duplicatePackaging();

  await assertSkusFree(
    manager,
    inputs,
    added.map((format) => format.sku),
  );
}

function isViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = error.driverError as {
    code?: string;
    constraint?: string;
  };
  return (
    driverError.code === UNIQUE_VIOLATION &&
    driverError.constraint === constraint
  );
}

function validationError(message: string, details: FieldError[]) {
  return new BadRequestException({
    code: 'VALIDATION_ERROR',
    message,
    details,
  });
}

function productNotFound() {
  return new NotFoundException({
    code: 'NOT_FOUND',
    message: 'Produit introuvable.',
  });
}

function versionConflict(current: number) {
  return new ConflictException({
    code: 'VERSION_CONFLICT',
    message: `Le produit a été modifié entre-temps (version actuelle : ${current}). Rechargez-le avant de recommencer.`,
  });
}

function duplicatePackaging() {
  return validationError(
    'Chaque format doit avoir un couple conditionnement + grammage distinct.',
    [{ field: 'formats', constraints: ['uniquePackagingQuantity'] }],
  );
}

// 409 conforme au contrat : VALIDATION_ERROR, un détail par nouveau format concerné
function skuConflict(
  formats: { id?: string; sku?: string }[],
  taken: string[],
) {
  const fields = formats.flatMap((format, index) =>
    !format.id && format.sku && taken.includes(format.sku)
      ? [`formats.${index}.sku`]
      : [],
  );
  return new ConflictException({
    code: 'VALIDATION_ERROR',
    message: 'Une ou plusieurs références de format sont déjà utilisées.',
    details: (fields.length ? fields : ['formats.sku']).map((field) => ({
      field,
      constraints: ['unique'],
    })),
  });
}

export function toAdminProductDto(product: Product): AdminProductDto {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    origin: product.origin,
    typeTea: product.typeTea,
    image: product.image,
    howMuchCaffeine: product.howMuchCaffeine,
    moment: product.moment,
    published: product.published,
    archived: product.archived,
    archivedAt: product.archivedAt,
    archivedById: product.archivedById,
    version: product.version,
    ingredients: [...product.ingredients]
      .sort(
        (a, b) =>
          ingredientTypeOrder.indexOf(a.type) -
            ingredientTypeOrder.indexOf(b.type) || a.name.localeCompare(b.name),
      )
      .map((ingredient) => ({
        id: ingredient.id,
        name: ingredient.name,
        type: ingredient.type,
      })),
    formats: [...product.formats]
      .sort((a, b) => a.price - b.price || a.quantity - b.quantity)
      .map((format) => ({
        id: format.id,
        sku: format.sku,
        packaging: format.packaging,
        quantity: format.quantity,
        price: format.price,
        stock: format.stock,
      })),
    createdById: product.createdById,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}
