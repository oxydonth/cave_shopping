// Lactose-free versions are made from these entries (index.ts).
import { entry as e } from './entry.ts';

export const dairy = [
  e('egg', 'chilled', 'g piece', 'ei eier', {
    prefixes: 'freiland bodenhaltungs hühner frühstücks',
    phrases: 'eier aus freilandhaltung|eier aus bodenhaltung',
  }),
  e('milk-1-5', 'chilled', 'ml g', 'milch', { prefixes: 'h frisch voll land weide alpen bergbauern heu' }),
  e('milk-3-5', 'chilled', 'ml g', 'milch', { prefixes: 'h frisch voll land weide alpen bergbauern heu' }),
  e('oat-drink', 'dry', 'ml', 'haferdrink', { phrases: 'hafer drink' }),
  e('yoghurt-1-5', 'chilled', 'g ml', 'joghurt jogurt', { prefixes: 'natur voll sahne bio' }),
  e('yoghurt-3-5', 'chilled', 'g ml', 'joghurt jogurt', { prefixes: 'natur voll sahne bio' }),
  e('greek-yoghurt', 'chilled', 'g', 'joghurt jogurt', {
    needs: 'griechisch',
    prefixes: 'natur',
    complements: 'nach griechischer art',
  }),
  e('quark-low-fat', 'chilled', 'g', 'quark magerquark speisequark', { prefixes: 'mager speise' }),
  e('cream', 'chilled', 'ml g', 'sahne schlagsahne schlagrahm', {
    prefixes: 'schlag koch',
    refuse: 'saure kochsahne',
  }),
  e('sour-cream', 'chilled', 'ml g', 'schmand', { phrases: 'saure sahne|sauerrahm' }),
  e('creme-fraiche', 'chilled', 'g ml', 'crèmefraîche', {
    phrases: 'crème fraîche|creme fraiche|crème fraiche',
  }),
  e('butter', 'chilled', 'g', 'butter', {
    prefixes: 'süßrahm sauerrahm mildgesäuerte deutsche marken',
    refuse: 'erdnussbutter kräuterbutter streichzart gesalzen',
  }),
  e('gouda', 'chilled', 'g', 'gouda'),
  e('emmental', 'chilled', 'g', 'emmentaler'),
  e('parmesan', 'chilled', 'g', 'parmesan', { phrases: 'parmigiano reggiano' }),
  e('feta', 'chilled', 'g', 'feta'),
  e('mozzarella', 'chilled', 'g', 'mozzarella', { prefixes: 'büffel', refuse: 'büffelmozzarella' }),
  e('cream-cheese', 'chilled', 'g', 'frischkäse', { prefixes: 'doppelrahm', refuse: 'körniger kräuter' }),
  e('skyr', 'chilled', 'g ml', 'skyr', { prefixes: 'natur' }),
  e('cottage-cheese', 'chilled', 'g', 'hüttenkäse', { phrases: 'körniger frischkäse|cottage cheese' }),
  e('mountain-cheese', 'chilled', 'g', 'bergkäse', { prefixes: 'alpen allgäuer' }),
  // the word alone is mostly the dried pasta
  e('spaetzle-fresh', 'chilled', 'g', 'spätzle', { prefixes: 'eier', needs: 'frisch' }),
  e('potato-dumpling-dough', 'chilled', 'g', 'kloßteig', {
    prefixes: 'kartoffel',
    phrases: 'kartoffel knödelteig',
  }),
];
