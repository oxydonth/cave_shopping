import { entry as e } from './entry.ts';

export const frozen = [
  e('peas-frozen', 'frozen', 'g', 'erbsen', { prefixes: 'garten junge' }),
  e('spinach-frozen', 'frozen', 'g', 'spinat blattspinat', { prefixes: 'blatt' }),
  e('broad-beans-frozen', 'frozen', 'g', 'saubohnen', { phrases: 'dicke bohnen' }),
  e('kale-frozen', 'frozen', 'g', 'grünkohl'),
  e('berries-frozen', 'frozen', 'g', 'beerenmischung beerenmix', { prefixes: 'wald' }),
  e('saithe-frozen', 'frozen', 'g', 'seelachsfilet seelachsfilets', { prefixes: 'alaska' }),
  e('prawns-frozen', 'frozen', 'g', 'garnelen', { prefixes: 'riesen', refuse: 'salat' }),
  e('green-beans-frozen', 'frozen', 'g', 'brechbohnen prinzessbohnen', { phrases: 'grüne bohnen' }),
];
