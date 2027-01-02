import { entry as e } from './entry.ts';

export const baking = [
  e('wheat-flour', 'dry', 'g', 'mehl weizenmehl', {
    prefixes: 'weizen haushalts',
    refuse: 'vollkorn dinkel roggen',
  }),
  e('semolina', 'dry', 'g', 'grieß weizengrieß', { prefixes: 'weichweizen' }),
  e('cornstarch', 'dry', 'g', 'speisestärke maisstärke'),
  e('breadcrumbs', 'dry', 'g', 'paniermehl semmelbrösel'),
  e('sugar', 'dry', 'g', 'zucker', { prefixes: 'haushalts raffinade kristall' }),
  e('vanilla-sugar', 'dry', 'g', 'vanillezucker', { prefixes: 'bourbon', phrases: 'vanillinzucker' }),
  e('baking-powder', 'dry', 'g', 'backpulver'),
  e('dry-yeast', 'dry', 'g', 'trockenhefe', { phrases: 'trockenbackhefe' }),
  e('cocoa', 'dry', 'g', 'backkakao', { phrases: 'kakaopulver' }),
];
