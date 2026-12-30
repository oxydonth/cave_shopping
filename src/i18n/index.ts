import app from './app.ts';
import sync from '../sync/messages.ts';
import ui from '../ui/messages.ts';
import barcode from '../ui/barcode/messages.ts';
import offerEntry from '../ui/offer-entry/messages.ts';
import offers from '../ui/offers/messages.ts';
import ownRecipes from '../ui/own-recipes/messages.ts';
import progress from '../ui/progress/messages.ts';
import receipts from '../ui/receipts/messages.ts';
import stock from '../ui/stock/messages.ts';
import type { Lang } from './lang.ts';
import { createTranslator, type Dictionary, type Params } from './translate.ts';

export const english = {
  ...app,
  ...sync,
  ...ui,
  ...offerEntry,
  ...receipts,
  ...offers,
  ...stock,
  ...ownRecipes,
  ...progress,
  ...barcode,
};

export type MessageKey = keyof typeof english;
export type PluralBase = MessageKey extends infer K ? (K extends `${infer B}.other` ? B : never) : never;

// Only the files named after `app` and the slot ids are dictionaries.
const files = import.meta.glob<Dictionary>(
  './{de,fa}/{app,ui,sync,offerEntry,receipts,offers,stock,ownRecipes,progress,barcode}.ts',
  { eager: true, import: 'default' },
);

const others: Partial<Record<Lang, Dictionary>> = {};
for (const [path, dictionary] of Object.entries(files)) {
  const lang = path.split('/')[1] as Lang;
  others[lang] = { ...others[lang], ...dictionary };
}

const translator = createTranslator(english, others);

export const t: (key: MessageKey, params?: Params) => string = translator.t;
export const tn: (base: PluralBase, count: number, params?: Params) => string = translator.tn;
