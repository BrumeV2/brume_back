import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { flattenValidationErrors } from '../../../app.setup';
import { StockAdjustmentDto } from './stock-adjustment.dto';

async function check(body: Record<string, unknown>) {
  const dto = plainToInstance(StockAdjustmentDto, body);
  const errors = flattenValidationErrors(
    await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
  );
  return { dto, fields: errors.map((error) => error.field) };
}

describe('StockAdjustmentDto', () => {
  it.each([20, -3])('accepte un delta de %s avec motif', async (delta) => {
    const { dto, fields } = await check({
      delta,
      reason: '  Réception fournisseur  ',
    });
    expect(fields).toEqual([]);
    expect(dto.reason).toBe('Réception fournisseur');
  });

  it('accepte un stock attendu', async () => {
    const { fields } = await check({
      delta: 1,
      reason: 'Retour',
      expectedStock: 0,
    });
    expect(fields).toEqual([]);
  });

  it.each([
    ['delta nul', { delta: 0, reason: 'Inventaire' }, 'delta'],
    ['delta décimal', { delta: 1.5, reason: 'Inventaire' }, 'delta'],
    ['delta en texte', { delta: '5', reason: 'Inventaire' }, 'delta'],
    ['delta hors bornes', { delta: 1_000_001, reason: 'Inventaire' }, 'delta'],
    ['delta absent', { reason: 'Inventaire' }, 'delta'],
    ['motif absent', { delta: 1 }, 'reason'],
    ['motif trop court', { delta: 1, reason: '  ab ' }, 'reason'],
    ['motif trop long', { delta: 1, reason: 'x'.repeat(201) }, 'reason'],
    [
      'stock attendu négatif',
      { delta: 1, reason: 'Inventaire', expectedStock: -1 },
      'expectedStock',
    ],
    ['champ inconnu', { delta: 1, reason: 'Inventaire', stock: 10 }, 'stock'],
  ])('refuse : %s', async (_label, body, field) => {
    const { fields } = await check(body);
    expect(fields).toContain(field);
  });
});
