import { entry as e } from './entry.ts';

export const fish = [
  e('salmon-fillet', 'chilled', 'g', 'lachsfilet lachsfilets', {
    prefixes: 'atlantik',
    complements: 'mit haut|ohne haut',
  }),
  e('trout', 'chilled', 'g piece', 'forelle forellen', { prefixes: 'regenbogen lachs' }),
  e('smoked-salmon', 'chilled', 'g', 'räucherlachs', {
    phrases: 'geräucherter lachs',
    complements: 'in scheiben',
  }),
];
