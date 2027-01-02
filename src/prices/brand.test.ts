// All brands are invented.
import { describe, expect, it } from 'vitest';
import { splitBrand } from './brand.ts';

describe('a brand in capitals', () => {
  it.each([
    ['MUSTERHOF Frischkäse', 'MUSTERHOF', 'Frischkäse'],
    ['GUT BEISPIEL Rinder-Gulasch', 'GUT BEISPIEL', 'Rinder-Gulasch'],
    ['M&M’HOF XXL Wiener', 'M&M’HOF', 'XXL Wiener'],
    ['Rote Spitzpaprika', undefined, 'Rote Spitzpaprika'],
    ['BIO Haferflocken', undefined, 'BIO Haferflocken'],
    ['MUSTERHOF', undefined, 'MUSTERHOF'],
    ['SPEISEZWIEBELN ROT', undefined, 'SPEISEZWIEBELN ROT'],
  ])('%s', (line, brand, title) => {
    expect(splitBrand(line)).toEqual({ ...(brand ? { brand } : {}), title });
  });
});
