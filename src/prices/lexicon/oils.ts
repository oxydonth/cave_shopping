import { entry as e } from './entry.ts';

export const oils = [
  e('rapeseed-oil', 'dry', 'ml g', 'rapsöl'),
  e('olive-oil', 'dry', 'ml g', 'olivenöl'),
  e('sunflower-oil', 'dry', 'ml g', 'sonnenblumenöl'),
  e('ghee', 'chilled', 'g', 'butterschmalz ghee'),
  e('wine-vinegar', 'dry', 'ml g', 'weinessig', { prefixes: 'weißwein rotwein' }),
  e('mustard', 'dry', 'g ml', 'senf', { prefixes: 'tafel delikatess' }),
  e('mayonnaise', 'dry', 'g ml', 'mayonnaise', { prefixes: 'delikatess', refuse: 'salatmayonnaise' }),
  e('tahini', 'dry', 'g', 'tahin tahini sesammus'),
  e('vegetable-broth-powder', 'dry', 'g', 'gemüsebrühe', { refuse: 'flüssig würfel' }),
];
