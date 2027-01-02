import { entry as e } from './entry.ts';

const pasta = (hint: string, ids: string[]) => ({ hint, ids });

export const grains = [
  e('basmati-rice', 'dry', 'g', 'basmatireis basmati', { phrases: 'basmati reis' }),
  e('parboiled-rice', 'dry', 'g', 'reis parboiledreis', { prefixes: 'spitzen langkorn parboiled' }),
  e('round-rice', 'dry', 'g', 'rundkornreis milchreis', { refuse: 'fertig becher' }),
  e('spaghetti', 'dry', 'g', 'spaghetti spagetti spaghettini', {
    alsoWith: [pasta('penne', ['short-pasta']), pasta('fusilli', ['short-pasta'])],
  }),
  e('short-pasta', 'dry', 'g', 'penne fusilli farfalle rigatoni maccheroni makkaroni hörnchen spirelli', {
    alsoWith: [pasta('spaghetti', ['spaghetti'])],
  }),
  e('egg-noodles', 'dry', 'g', 'eiernudeln bandnudeln', { prefixes: 'eier' }),
  e('pearl-barley', 'dry', 'g', 'perlgraupen graupen'),
  e('brown-lentils-dry', 'dry', 'g', 'tellerlinsen berglinsen linsen'),
  e('red-lentils-dry', 'dry', 'g', 'linsen', { needs: 'rot', phrases: 'rote linsen' }),
  e('yellow-split-peas-dry', 'dry', 'g', 'schälerbsen', { prefixes: 'gelbe' }),
  e('chickpeas-dry', 'dry', 'g', 'kichererbsen'),
  e('kidney-beans-dry', 'dry', 'g', 'kidneybohnen'),
  e('white-beans-dry', 'dry', 'g', 'bohnen', { needs: 'weiße', phrases: 'weiße bohnen' }),
  e('mung-beans-dry', 'dry', 'g', 'mungbohnen'),
  e('couscous', 'dry', 'g', 'couscous kuskus'),
  e('pinto-beans-dry', 'dry', 'g', 'wachtelbohnen pintobohnen'),
];
