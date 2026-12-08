import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { flattenValidationErrors } from '../../../app.setup';
import { UpdateProductDto } from './update-product.dto';

const FORMAT_ID = '00000000-0000-4000-8000-0000000000f1';

async function check(body: Record<string, unknown>) {
  const dto = plainToInstance(UpdateProductDto, { version: 1, ...body });
  const errors = flattenValidationErrors(
    await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
  );
  return { dto, errors, fields: errors.map((error) => error.field) };
}

describe('UpdateProductDto', () => {
  it('accepte une modification partielle sans réécrire les champs absents', async () => {
    const { dto, errors } = await check({ name: ' Assam Royal ' });
    expect(errors).toEqual([]);
    expect(dto.name).toBe('Assam Royal');
    // pas de défaut hérité de la création : published reste absent
    expect(dto.published).toBeUndefined();
    expect(dto.formats).toBeUndefined();
  });

  it('accepte la modification du seul prix d’un format existant', async () => {
    const { dto, errors } = await check({
      formats: [{ id: FORMAT_ID.toUpperCase(), price: 690 }],
    });
    expect(errors).toEqual([]);
    expect(dto.formats![0]).toMatchObject({ id: FORMAT_ID, price: 690 });
  });

  it('normalise et accepte un nouveau format complet', async () => {
    const { dto, errors } = await check({
      formats: [
        { sku: ' as-tin-100 ', packaging: 'tin', quantity: 100, price: 1290 },
      ],
    });
    expect(errors).toEqual([]);
    expect(dto.formats![0].sku).toBe('AS-TIN-100');
  });

  it.each([
    ['sans version', { version: undefined }, 'version'],
    ['nom nul', { name: null }, 'name'],
    ['nom vide', { name: '  ' }, 'name'],
    ['caféine nulle', { howMuchCaffeine: null }, 'howMuchCaffeine'],
    ['publication nulle', { published: null }, 'published'],
    ['composition vide', { ingredientIds: [] }, 'ingredientIds'],
    ['formats vides', { formats: [] }, 'formats'],
    ['prix nul', { formats: [{ id: FORMAT_ID, price: 0 }] }, 'formats.0.price'],
    [
      'nouveau format incomplet',
      { formats: [{ sku: 'NEW-1', packaging: 'bag' }] },
      'formats.0.quantity',
    ],
    [
      'même format cité deux fois',
      {
        formats: [
          { id: FORMAT_ID, price: 690 },
          { id: FORMAT_ID, price: 790 },
        ],
      },
      'formats',
    ],
    [
      'deux nouveaux formats de même référence',
      {
        formats: [
          { sku: 'NEW-1', packaging: 'bag', quantity: 50, price: 590 },
          { sku: 'new-1', packaging: 'tin', quantity: 50, price: 990 },
        ],
      },
      'formats',
    ],
    ['champ inconnu', { createdById: FORMAT_ID }, 'createdById'],
  ])('refuse : %s', async (_label, body, field) => {
    const { fields } = await check(body);
    expect(fields).toContain(field);
  });
});
