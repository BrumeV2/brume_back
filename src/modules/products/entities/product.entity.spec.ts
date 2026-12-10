import { isOnSale } from './product.entity';

describe('isOnSale (US-082)', () => {
  it.each([
    [{ published: true, archived: false }, true],
    [{ published: false, archived: false }, false],
    [{ published: true, archived: true }, false],
    [{ published: false, archived: true }, false],
    // produit partiellement chargé : seul un refus explicite le retire
    [{}, true],
  ])('%o → %s', (product, expected) => {
    expect(isOnSale(product)).toBe(expected);
  });
});
