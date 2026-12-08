import type { Product } from './entities/product.entity';
import { CaffeineLevel } from './enums/caffeine-level.enum';
import { ConsumptionMoment } from './enums/consumption-moment.enum';
import { Packaging } from './enums/packaging.enum';
import { diffProducts, snapshotProduct } from './product-changes';

function product(): Product {
  return {
    name: 'Assam',
    description: null,
    origin: 'Inde',
    typeTea: 'noir',
    image: 'data:image/png;base64,AAAA',
    howMuchCaffeine: CaffeineLevel.HIGH,
    moment: ConsumptionMoment.MORNING,
    published: false,
    ingredients: [{ id: 'b' }, { id: 'a' }],
    formats: [
      {
        id: 'f1',
        sku: 'AS-BAG-50',
        packaging: Packaging.BAG,
        quantity: 50,
        price: 590,
        stock: 3,
      },
    ],
  } as unknown as Product;
}

describe('diffProducts', () => {
  it('ne relève rien quand rien ne change, ordre des ingrédients compris', () => {
    const before = product();
    const after = product();
    after.ingredients.reverse();
    expect(
      diffProducts(snapshotProduct(before), snapshotProduct(after)),
    ).toEqual([]);
  });

  it('relève les champs, la composition et les formats, image sans valeur', () => {
    const current = product();
    const before = snapshotProduct(current);
    current.name = 'Assam Royal';
    current.published = true;
    current.image = 'data:image/png;base64,BBBB';
    current.ingredients = [{ id: 'a' }, { id: 'c' }] as Product['ingredients'];
    current.formats[0].price = 690;
    current.formats.push({
      sku: 'AS-TIN-100',
      packaging: Packaging.TIN,
      quantity: 100,
      price: 1290,
      stock: 0,
    } as Product['formats'][number]);

    expect(diffProducts(before, snapshotProduct(current))).toEqual([
      { field: 'name', from: 'Assam', to: 'Assam Royal' },
      { field: 'published', from: false, to: true },
      { field: 'image' },
      { field: 'ingredientIds', from: ['a', 'b'], to: ['a', 'c'] },
      { field: 'formats.AS-BAG-50.price', from: 590, to: 690 },
      {
        field: 'formats.AS-TIN-100',
        from: null,
        to: { packaging: 'tin', quantity: 100, price: 1290, stock: 0 },
      },
    ]);
  });
});
