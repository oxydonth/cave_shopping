// Drinks are matched only through a remembered answer (match.ts); the entries
// let them be suggested.
import { entry as e } from './entry.ts';

export const drinks = [
  e('white-wine', 'preserved', 'ml', 'weißwein'),
  e('red-wine', 'preserved', 'ml', 'rotwein'),
  e('beer', 'preserved', 'ml', 'bier pils pilsener', { prefixes: 'export' }),
  e('black-tea', 'dry', 'g', 'schwarztee', { phrases: 'schwarzer tee' }),
];
