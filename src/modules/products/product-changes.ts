import type { Product } from './entities/product.entity';

// Une ligne du journal US-081. Les formats sont désignés par leur référence (immuable).
// L'image n'est jamais recopiée dans le journal : seul son changement est noté.
export interface ProductChangeEntry {
  field: string;
  from?: unknown;
  to?: unknown;
}

const SCALAR_FIELDS = [
  'name',
  'description',
  'origin',
  'typeTea',
  'howMuchCaffeine',
  'moment',
  'published',
] as const;

const FORMAT_FIELDS = ['packaging', 'quantity', 'price', 'stock'] as const;

type FormatSnapshot = Record<(typeof FORMAT_FIELDS)[number], unknown>;

export interface ProductSnapshot {
  scalars: Record<(typeof SCALAR_FIELDS)[number], unknown>;
  image: string | null;
  ingredientIds: string[];
  formats: Map<string, FormatSnapshot>;
}

// Copie des valeurs comparées, à prendre avant toute modification de l'entité
export function snapshotProduct(product: Product): ProductSnapshot {
  return {
    scalars: Object.fromEntries(
      SCALAR_FIELDS.map((field) => [field, product[field]]),
    ) as ProductSnapshot['scalars'],
    image: product.image,
    ingredientIds: product.ingredients.map((item) => item.id).sort(),
    formats: new Map(
      product.formats.map((format) => [
        format.sku,
        Object.fromEntries(
          FORMAT_FIELDS.map((field) => [field, format[field]]),
        ) as FormatSnapshot,
      ]),
    ),
  };
}

export function diffProducts(
  before: ProductSnapshot,
  after: ProductSnapshot,
): ProductChangeEntry[] {
  const changes: ProductChangeEntry[] = [];
  for (const field of SCALAR_FIELDS)
    if (before.scalars[field] !== after.scalars[field])
      changes.push({
        field,
        from: before.scalars[field],
        to: after.scalars[field],
      });
  if (before.image !== after.image) changes.push({ field: 'image' });
  if (before.ingredientIds.join() !== after.ingredientIds.join())
    changes.push({
      field: 'ingredientIds',
      from: before.ingredientIds,
      to: after.ingredientIds,
    });
  for (const [sku, format] of after.formats) {
    const previous = before.formats.get(sku);
    if (!previous) {
      changes.push({ field: `formats.${sku}`, from: null, to: format });
      continue;
    }
    for (const field of FORMAT_FIELDS)
      if (previous[field] !== format[field])
        changes.push({
          field: `formats.${sku}.${field}`,
          from: previous[field],
          to: format[field],
        });
  }
  return changes;
}
