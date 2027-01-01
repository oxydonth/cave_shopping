import { entry as e } from './entry.ts';

export const cans = [
  e('chickpeas-can', 'preserved', 'g', 'kichererbsen'),
  e('kidney-beans-can', 'preserved', 'g', 'kidneybohnen'),
  e('sweetcorn-can', 'preserved', 'g', 'gemüsemais mais zuckermais', { refuse: 'maiskolben' }),
  e('chopped-tomatoes', 'preserved', 'g ml', 'tomaten', {
    needs: 'gehackt stückig geschält',
    phrases: 'gehackte tomaten|tomaten gehackt|stückige tomaten|pizzatomaten|geschälte tomaten',
  }),
  e('passata', 'preserved', 'g ml', 'passata', { phrases: 'passierte tomaten|tomaten passiert' }),
  e('tomato-paste', 'preserved', 'g', 'tomatenmark'),
  e('sauerkraut', 'preserved', 'g', 'sauerkraut', { prefixes: 'wein fass' }),
  e('red-cabbage-jar', 'preserved', 'g', 'rotkohl blaukraut rotkraut', { prefixes: 'apfel' }),
  e('gherkins', 'preserved', 'g', 'gewürzgurken cornichons essiggurken', { prefixes: 'delikatess' }),
  e('olives', 'preserved', 'g', 'oliven', { complements: 'ohne stein' }),
  e('sour-cherries-jar', 'preserved', 'g', 'sauerkirschen schattenmorellen'),
  e('tuna-can', 'preserved', 'g', 'thunfisch', {
    prefixes: '',
    refuse: 'salat',
    complements: 'in eigenem saft|im eigenen saft|im eigensaft|naturell',
  }),
  e('white-beans-can', 'preserved', 'g', 'bohnen', { needs: 'weiße', phrases: 'weiße bohnen' }),
  e('capers', 'preserved', 'g', 'kapern'),
  e('apple-sauce', 'preserved', 'g', 'apfelmark'),
];
