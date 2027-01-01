import { entry as e } from './entry.ts';

export const nuts = [
  e('walnuts', 'dry', 'g', 'walnusskerne walnüsse'),
  e('almonds', 'dry', 'g', 'mandeln', { prefixes: '', refuse: 'gebrannt gesalzen' }),
  e('sesame', 'dry', 'g', 'sesam sesamsaat'),
  e('raisins', 'dry', 'g', 'rosinen', { phrases: 'sultaninen' }),
  e('dates', 'dry', 'g', 'datteln'),
  e('dried-apricots', 'dry', 'g', 'trockenaprikosen', {
    phrases: 'getrocknete aprikosen|aprikosen getrocknet',
  }),
  e('prunes', 'dry', 'g', 'trockenpflaumen backpflaumen'),
  e('pumpkin-seeds', 'dry', 'g', 'kürbiskerne'),
];
