import 'dotenv/config';
import { DataSource } from 'typeorm';
import { getDatabaseConfig } from '../../config/database.config';
import { CaffeineLevel } from '../../modules/products/enums/caffeine-level.enum';
import { ConsumptionMoment } from '../../modules/products/enums/consumption-moment.enum';
import { Packaging } from '../../modules/products/enums/packaging.enum';

const db = getDatabaseConfig();

const dataSource = new DataSource({
  type: 'postgres',
  host: db.host,
  port: db.port,
  username: db.user,
  password: db.password,
  database: db.name,
});

// Les six thés de démonstration du front, avec leurs identifiants stables.
const MOCK_PRODUCTS = [
  {
    name: 'Matcha cérémonie',
    origin: 'Uji, Japon',
    typeTea: 'vert',
    caffeine: CaffeineLevel.HIGH,
    moment: ConsumptionMoment.MORNING,
  },
  {
    name: 'Sencha du matin',
    origin: 'Shizuoka, Japon',
    typeTea: 'vert',
    caffeine: CaffeineLevel.MEDIUM,
    moment: ConsumptionMoment.MORNING,
  },
  {
    name: 'Long Jing',
    origin: 'Hangzhou, Chine',
    typeTea: 'vert',
    caffeine: CaffeineLevel.MEDIUM,
    moment: ConsumptionMoment.NOON,
  },
  {
    name: 'Genmaicha',
    origin: 'Kyoto, Japon',
    typeTea: 'vert',
    caffeine: CaffeineLevel.LOW,
    moment: ConsumptionMoment.NOON,
  },
  {
    name: 'Darjeeling first flush',
    origin: 'Darjeeling, Inde',
    typeTea: 'noir',
    caffeine: CaffeineLevel.MEDIUM,
    moment: ConsumptionMoment.SNACK,
  },
  {
    name: 'Chaï maison',
    origin: 'Assam, Inde',
    typeTea: 'noir',
    caffeine: CaffeineLevel.MEDIUM,
    moment: ConsumptionMoment.SNACK,
  },
];

function productId(index: number): string {
  return `a0000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

// Correspondance explicite avec les variantes de test du front.
const MOCK_VARIANTS = [
  // Produit 1 : Matcha
  {
    id: 'b0000000-0000-4000-8000-000000000101',
    product: 1,
    sku: 'MAT-50G',
    packaging: Packaging.BOX,
    quantity: 50,
    price: 2400,
    stock: 40,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000102',
    product: 1,
    sku: 'MAT-100G',
    packaging: Packaging.BOX,
    quantity: 100,
    price: 4200,
    stock: 40,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000103',
    product: 1,
    sku: 'MAT-REC-100G',
    packaging: Packaging.BAG,
    quantity: 100,
    price: 3600,
    stock: 3,
  },
  // Produit 2 : Sencha
  {
    id: 'b0000000-0000-4000-8000-000000000201',
    product: 2,
    sku: 'SEN-50G',
    packaging: Packaging.BOX,
    quantity: 50,
    price: 1500,
    stock: 40,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000202',
    product: 2,
    sku: 'SEN-100G',
    packaging: Packaging.BOX,
    quantity: 100,
    price: 2600,
    stock: 40,
  },
  // Produit 3 : Long Jing
  {
    id: 'b0000000-0000-4000-8000-000000000301',
    product: 3,
    sku: 'LJ-50G',
    packaging: Packaging.BOX,
    quantity: 50,
    price: 2600,
    stock: 3,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000302',
    product: 3,
    sku: 'LJ-100G',
    packaging: Packaging.BOX,
    quantity: 100,
    price: 4600,
    stock: 0,
  },
  // Produit 4 : Genmaicha
  {
    id: 'b0000000-0000-4000-8000-000000000401',
    product: 4,
    sku: 'GEN-100G',
    packaging: Packaging.BOX,
    quantity: 100,
    price: 1300,
    stock: 40,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000402',
    product: 4,
    sku: 'GEN-REC-200G',
    packaging: Packaging.BAG,
    quantity: 200,
    price: 2200,
    stock: 40,
  },
  // Produit 5 : Darjeeling
  {
    id: 'b0000000-0000-4000-8000-000000000501',
    product: 5,
    sku: 'DAR-50G',
    packaging: Packaging.BOX,
    quantity: 50,
    price: 2200,
    stock: 40,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000502',
    product: 5,
    sku: 'DAR-100G',
    packaging: Packaging.BOX,
    quantity: 100,
    price: 3900,
    stock: 40,
  },
  // Produit 6 : Chaï
  {
    id: 'b0000000-0000-4000-8000-000000000601',
    product: 6,
    sku: 'CHAI-100G',
    packaging: Packaging.BOX,
    quantity: 100,
    price: 1500,
    stock: 40,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000602',
    product: 6,
    sku: 'CHAI-250G',
    packaging: Packaging.BAG,
    quantity: 250,
    price: 3200,
    stock: 40,
  },
];

async function seedMockVariants() {
  // eslint-disable-next-line no-process-env -- données de démonstration locales uniquement
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Seed interdit en production');
  }
  await dataSource.initialize();
  await dataSource.transaction(async (manager) => {
    for (const [index, product] of MOCK_PRODUCTS.entries()) {
      await manager.query(
        `INSERT INTO products ("id", "name", "origin", "typeTea", "howMuchCaffeine", "moment")
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ("id") DO NOTHING`,
        [
          productId(index + 1),
          product.name,
          product.origin,
          product.typeTea,
          product.caffeine,
          product.moment,
        ],
      );
    }
    for (const v of MOCK_VARIANTS) {
      await manager.query(
        `INSERT INTO product_formats ("id", "productId", "sku", "packaging", "quantity", "price", "stock")
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT ("id") DO NOTHING`,
        [
          v.id,
          productId(v.product),
          v.sku,
          v.packaging,
          v.quantity,
          v.price,
          v.stock,
        ],
      );
    }
  });

  console.log(
    `${MOCK_PRODUCTS.length} produits et ${MOCK_VARIANTS.length} variantes de démonstration initialisés (données existantes conservées).`,
  );
  await dataSource.destroy();
}

seedMockVariants().catch(async (err) => {
  console.error(err);
  if (dataSource.isInitialized) await dataSource.destroy();
  process.exitCode = 1;
});
