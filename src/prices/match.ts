// Which food a printed product title means. Only the END of a compound names
// the food, and the first rule that decides wins. A wrong "certain" is worse than
// a question. Rule numbers: docs/plans/WP-8.md.
import { findHints, readFat } from '../../server/offers/hints.ts';
import { aliases, ASK_FIRST, foldWord } from '../data/ingredients/aliases.ts';
import type {
  Decision,
  Id,
  Ingredient,
  LexiconEntry,
  MatchContext,
  MatchResult,
  ProductText,
} from '../domain/types.ts';
import { normalizeDigits } from '../i18n/digits.ts';
import { FAMILIES as FOOD_FAMILIES } from '../data/ingredients/lists.ts';
import { KNOWN_BRANDS } from './brands.ts';
import { knownFood } from './known.ts';
import { LACTOSE_FREE, lexicon } from './lexicon/index.ts';
import { ownEntries } from './own.ts';
import { packGrams } from './units.ts';
import {
  ALSO,
  ANIMAL_PHRASES,
  COMMON_COMPLEMENTS,
  CUT_WORDS,
  CUTS,
  type Cut,
  FOOD_PHRASES,
  FROZEN,
  HARMLESS,
  PACKING,
  STATE_WORDS,
  MEAT_COMPLEMENTS,
  MEAT_NEUTRAL,
  NEUTRAL,
  NEVER_FOOD,
  NOT_COOKING,
  PRAISE,
  ORGANIC,
  ORIGIN,
  PRESERVED,
  SPECIES,
  type Species,
} from './words.ts';

type Reason = MatchResult['reason'];
const FAMILY_NAMES = new Map(FOOD_FAMILIES.map((f) => [f.id, f.de.toLowerCase()]));
const words = (text: string): string[] => text.match(/[\p{L}_]+/gu) ?? [];

// ---------------------------------------------------------------- the index

interface Index {
  heads: Map<string, LexiconEntry[]>;
  phrases: [RegExp, string][];
}

const key = (phrase: string) => phrase.replaceAll(' ', '_');

function indexOf(entries: readonly LexiconEntry[]): Index {
  const heads = new Map<string, LexiconEntry[]>();
  const phrases = new Set<string>();
  for (const entry of entries) {
    // a version is found through its food
    if (entry.id.endsWith(LACTOSE_FREE)) continue;
    for (const phrase of entry.phrases ?? []) phrases.add(phrase);
    for (const head of [...entry.heads, ...(entry.phrases ?? []).map(key)]) {
      heads.set(head, [...(heads.get(head) ?? []), entry]);
    }
  }
  return {
    heads,
    phrases: [...phrases]
      .sort((a, b) => b.length - a.length)
      .map((phrase) => [new RegExp(`(?<![\\p{L}_])${phrase}(?![\\p{L}_])`, 'gu'), key(phrase)]),
  };
}

const builtIn = indexOf(lexicon);
const ownIndexes = new WeakMap<ReadonlyMap<Id, Ingredient>, Index>();
function ownIndex(ingredients: ReadonlyMap<Id, Ingredient>): Index {
  let index = ownIndexes.get(ingredients);
  if (!index) ownIndexes.set(ingredients, (index = indexOf(ownEntries(ingredients.values()))));
  return index;
}

// ---------------------------------------------------------------- rule 1: clean

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", nbsp: ' ', lt: '<', gt: '>' };

const normal = (text: string) =>
  normalizeDigits(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/[‐-―−]/g, '-')
    .replace(/["'„“”‚‘’»«*®™]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const FAT_TEXT =
  /\d+(?:[.,]\d+)?\s*%(?:\s*fett(?:gehalt)?)?(?:\s*(?:i\.?\s*(?:d\.?\s*)?tr\.?|im milchanteil))?/g;
const FAT_SAID =
  /\d+(?:[.,]\d+)?\s*%\s*fett\p{L}*(?:\s*i\.\s?tr\.?)?|fett(?:gehalt)?:?\s*(?:max\.?\s*)?\d+(?:[.,]\d+)?\s*%/gu;
const SIZE_TEXT =
  /(?<![\p{L}\d])(?:ca\.?\s*)?(?:\d+\s*x\s*)?\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?[\s-]*(?:g|kg|ml|cl|l|liter|stück|stk\.?|er)(?![\p{L}])-?/gu;

interface Cleaned {
  /** for the key: everything that tells products apart */
  whole: string;
  /** for the rules: without size, fat and origin */
  text: string;
  organic: boolean;
  lactoseFree: boolean;
}

function clean(title: string, brand: string | undefined, brands: Iterable<string>): Cleaned {
  let text = normal(title);
  const known = [...(brand ? [brand] : []), ...brands].map(normal).filter(Boolean);
  for (const name of known.sort((a, b) => b.length - a.length)) {
    if (text.startsWith(`${name} `)) {
      text = text.slice(name.length + 1);
      break;
    }
  }
  let organic = false;
  text = text.replace(/(?<![\p{L}])([\p{L}]+)(?![\p{L}])-?/gu, (all, word: string) => {
    if (!ORGANIC.has(word)) return all;
    organic = true;
    return '';
  });
  const whole = text
    .replace(SIZE_TEXT, ' ')
    .replace(/(?<![\p{L}])xxl(?![\p{L}])/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const lactoseFree = /(?<!auch )(?<![\p{L}])(laktosefrei|lactosefrei)/u.test(whole);
  text = whole
    .replace(FAT_TEXT, ' ')
    .replace(/(?:auch )?(?<![\p{L}])(?:laktose|lactose)frei(?:e[rsnm]?)?(?![\p{L}])/gu, ' ')
    .replace(/(?<![\p{L}])g\.\s?g\.\s?a\.?|(?<![\p{L}])g\.\s?u\.(\s?a\.)?/gu, ' ')
    .replace(/(?<![\p{L}])od\./gu, ' oder ')
    .replace(/(\p{L})-(?=\p{L})/gu, '$1')
    .replace(/\d+/g, ' ')
    .replace(/[.!?|]/g, ' ')
    .replace(/(?<![\p{L}])[\p{L}]+(?![\p{L}])/gu, (word) => (ORIGIN.has(word) ? ' ' : word))
    .replace(/\s+/g, ' ')
    .trim();
  return { whole, text, organic, lactoseFree };
}

// ---------------------------------------------------------------- the fat content

const FAMILIES: readonly (readonly Id[])[] = [
  ['milk-1-5', 'milk-3-5'],
  ['yoghurt-1-5', 'yoghurt-3-5', 'greek-yoghurt'],
  ['quark-low-fat'],
];
const familyOf = (id: Id) => FAMILIES.find((family) => family.includes(id));

const fatOf = (o: ProductText): number | undefined =>
  o.fatPercent ?? readFat(o.title, o.packText ? [o.packText] : []);

function byFat(value: number, family: readonly Id[]): Id | null {
  const bands: [number, number, Id][] = [
    [1.5, 1.8, 'milk-1-5'],
    [3.5, 3.8, 'milk-3-5'],
    [1.5, 1.8, 'yoghurt-1-5'],
    [3.5, 3.8, 'yoghurt-3-5'],
    [9, 11, 'greek-yoghurt'],
    [0, 0.5, 'quark-low-fat'],
  ];
  return bands.find(([low, high, id]) => family.includes(id) && value >= low && value <= high)?.[2] ?? null;
}

function byName(text: string, family: readonly Id[]): Id | null {
  const names: [RegExp, Id][] = [
    [/vollmilch/, 'milk-3-5'],
    [/fettarme[rn]?[\s-]*(frisch)?milch/, 'milk-1-5'],
    [/magerquark|magerstufe|quark[,\s]+mager/, 'quark-low-fat'],
    [/griechisch/, 'greek-yoghurt'],
    [/fettarme[rsn]?[\s-]*(natur)?jogh?urt/, 'yoghurt-1-5'],
  ];
  return names.find(([re, id]) => family.includes(id) && re.test(text))?.[1] ?? null;
}

// ---------------------------------------------------------------- one part of a title

export interface Found {
  status: MatchResult['status'];
  ids: Id[];
  reason: Reason;
  suggest: Id[];
  fatUnknown?: true;
  /** the words of the title that named the food */
  used?: string[];
}
const certain = (ids: Id[], used: string[] = []): Found => ({
  status: 'certain',
  ids,
  reason: 'rule',
  suggest: ids,
  used,
});
const ask = (reason: Reason, suggest: Id[]): Found => ({ status: 'ask', ids: [], reason, suggest });
const none = (suggest: Id[] = [], reason: Reason = 'unknown'): Found => ({
  status: 'none',
  ids: [],
  reason,
  suggest,
});

interface Facts {
  /** the whole title with the pack text, for words that may stand anywhere */
  full: string;
  hints: ReadonlySet<string>;
  state: 'frozen' | 'preserved' | 'dry' | null;
  o: ProductText;
}

const starts = (full: string, word: string) => new RegExp(`(?<![\\p{L}])${word}`, 'u').test(full);

/** The head at the end of a word, the longest first, with the entries that allow what stands before it. */
function lookUp(
  word: string,
  index: Index,
): { entries: LexiconEntry[]; all: LexiconEntry[]; head: string } | null {
  for (let at = 0; at < word.length; at++) {
    const head = word.slice(at);
    const all = index.heads.get(head);
    if (!all) continue;
    const before = word.slice(0, at).replace(/_$/, '');
    const plain = before === '' || PRAISE.has(before);
    return { entries: all.filter((e) => plain || e.prefixes.includes(before)), all, head };
  }
  return null;
}

function lexiconFound(word: string, facts: Facts): Found {
  const found = lookUp(word, builtIn);
  if (!found) return none();
  const refused = (e: LexiconEntry) => e.refuse?.some((term) => facts.full.includes(term)) ?? false;
  if (found.entries.length === 0) {
    const ids = found.all.filter((e) => !refused(e)).map((e) => e.id);
    return ids.length ? ask('prefix', ids) : none();
  }
  const allowed = found.entries.filter((e) => !refused(e));
  if (allowed.length === 0) return none();
  const all = allowed.map((e) => e.id);

  // potatoes that are "mainly waxy" serve both dishes
  if (facts.hints.has('mainlyWaxy') && all.includes('potato-waxy'))
    return certain(['potato-waxy', 'potato-floury'], [word]);

  // the food in the state that the title says
  let entries = allowed;
  if (facts.state) {
    const same = entries.filter((e) => e.state === facts.state);
    if (same.length) entries = same;
    else if (facts.state !== 'dry') {
      if (entries.some((e) => e.state === 'fresh' || e.id.endsWith('-dry'))) return none(all, 'state');
      if (facts.state === 'frozen') return ask('state', all);
    }
  }

  const met = entries.filter((e) => e.needs?.some((term) => starts(facts.full, term)));
  entries = met.length ? met : entries.filter((e) => !e.needs);
  if (entries.length === 0) return ask('state', all);

  if (!facts.state) {
    const fresh = entries.filter((e) => e.state === 'fresh');
    if (fresh.length) entries = fresh;
    else if (new Set(entries.map((e) => e.state)).size > 1 && !familyOf(entries[0]!.id)) {
      return ask(
        'state',
        entries.map((e) => e.id),
      );
    } else if (facts.o.source !== 'manual' && entries.every((e) => e.state === 'frozen')) {
      // without the word it may as well be fresh
      return ask(
        'state',
        entries.map((e) => e.id),
      );
    }
  }

  const ids = entries.map((e) => e.id);
  const family = familyOf(ids[0]!) && [...new Set(ids.flatMap((id) => familyOf(id) ?? [id]))];
  if (family) {
    const value = fatOf(facts.o);
    if (value !== undefined) {
      const id = byFat(value, family);
      return id ? certain([id], [word]) : none(family);
    }
    const named = byName(facts.full, family);
    if (named) return certain([named], [word]);
    return { ...ask('state', family), fatUnknown: true };
  }
  return ids.length === 1 ? certain(ids, [word]) : ask('shared', ids);
}

// ---------------------------------------------------------------- rule 6: meat

const ALWAYS_MEAT: ReadonlySet<Cut> = new Set([
  'goulash',
  'mince',
  'roulade',
  'steak',
  'strips',
  'medallion',
  'hip',
]);
const MEAT_PREFIX =
  /^(rind|rinder|rinds|schwein|schweine|schweins|lamm|hähnchen|hühnchen|puten|jungbullen|misch)?(minuten|ober|unter)?$/;

const BY_CUT: Record<Cut, Partial<Record<Species, Id>>> = {
  goulash: { beef: 'beef-stewing' },
  mince: { beef: 'beef-mince', lamb: 'lamb-mince' },
  roulade: { beef: 'beef-roulade' },
  steak: {},
  strips: { chicken: 'chicken-breast', turkey: 'turkey-breast' },
  shoulder: { pork: 'pork-shoulder', lamb: 'lamb-shoulder' },
  neck: { pork: 'pork-neck' },
  shank: { lamb: 'lamb-shank' },
  breast: { chicken: 'chicken-breast', turkey: 'turkey-breast' },
  fillet: { chicken: 'chicken-breast', turkey: 'turkey-breast', pork: 'pork-tenderloin' },
  thigh: { chicken: 'chicken-thigh' },
  leg: { chicken: 'chicken-thigh' },
  loin: { pork: 'pork-loin' },
  medallion: { turkey: 'turkey-breast', pork: 'pork-tenderloin' },
  hip: { beef: 'beef-rump' },
};

function cutOf(word: string): { cut: Cut; before: string } | null {
  // a steak of the neck is neck
  const plain = word.replace(/nacken(steaks?|braten)$/, 'nacken');
  for (const [re, cut] of CUTS) {
    const match = re.exec(plain);
    if (match) return { cut, before: plain.slice(0, match.index) };
  }
  return null;
}

const speciesOf = (word: string): Species | undefined =>
  (Object.keys(SPECIES) as Species[]).find((s) => SPECIES[s].test(word));

/** `null` where the part names no cut of meat. */
function meatFound(part: string[], all: string[], facts: Facts): Found | null {
  part = part.flatMap((w) => w.split('_'));
  all = all.flatMap((w) => w.split('_'));
  if (part.some((w) => /kass[e]?ler|aufschnitt/.test(w))) return null;
  const cutWord = [...part].reverse().find((w) => cutOf(w));
  if (!cutWord) return null;
  const { cut, before } = cutOf(cutWord)!;
  const species = new Set<Species>(all.flatMap((w) => speciesOf(w) ?? []));
  for (const hint of facts.hints) if (hint in SPECIES) species.add(hint as Species);
  const mixed = cut === 'mince' && species.has('beef') && species.has('pork') && species.size === 2;
  const suggest = [...new Set(Object.values(BY_CUT[cut]))];
  if (species.size === 0) {
    if (cut === 'mince' && all.some((w) => w.startsWith('gemischt')))
      return certain(['mixed-mince'], [cutWord]);
    return ALWAYS_MEAT.has(cut) ? ask('species', suggest) : null;
  }
  if (species.size > 1 && !mixed) return ask('species', suggest);
  const animal = [...species][0]!;
  let id: Id | undefined = mixed ? 'mixed-mince' : BY_CUT[cut][animal];
  const fromLoin = all.some((w) => /lachs|minuten/.test(w)) || facts.hints.has('loin');
  if (cut === 'steak' && animal === 'pork' && fromLoin) {
    id = 'pork-loin';
  }
  // pork steaks may be from the loin we have, or from another cut
  if (!id && cut === 'steak' && animal === 'pork') return ask('complement', ['pork-loin']);
  if (!id) return none(suggest);
  if (!MEAT_PREFIX.test(before)) return ask('prefix', [id]);
  const other = part.filter(
    (w) => w !== cutWord && !speciesOf(w) && !MEAT_NEUTRAL.has(w) && !NEUTRAL.has(w) && !cutOf(w),
  );
  if (other.length) return ask('neighbour', [id]);
  const withBones = /mit knochen/.test(facts.full) && !/ohne knochen/.test(facts.full);
  if (withBones && ['shoulder', 'neck', 'thigh'].includes(cut)) return ask('state', [id]);
  if (cut === 'leg' && !facts.hints.has('boneless')) return ask('complement', [id]);
  // the animal once more is another thing: "Hähnchenfilet, Hähnchen"
  const beast = speciesOf(cutWord) ? undefined : part.find((w) => speciesOf(w) && !cutOf(w));
  return certain([id], beast ? [cutWord, beast] : [cutWord]);
}

/** Cured pork is Kasseler, whichever of these cuts its name adds. */
const KASSLER = /^kass?e?ler(lachs|lachsbraten|nacken|braten|rücken|kamm|kotelett)?$/;
const KASSLER_CUT = /^(lachs|lachsbraten|nacken|braten|rücken|kamm|kotelett)$/;

function kasslerFound(words_: string[], facts: Facts): Found | null {
  const all = words_.flatMap((w) => w.split('_'));
  if (!all.some((w) => KASSLER.test(w))) return null;
  const other = all.filter((w) => !KASSLER.test(w) && !KASSLER_CUT.test(w) && !NEUTRAL.has(w));
  if (other.length) return null;
  // one cut: a second is another piece of meat
  const cuts = all.filter((w) => KASSLER_CUT.test(w) || (KASSLER.exec(w)?.[1] ?? '') !== '');
  if (cuts.length > 1) return ask('complement', ['kassler']);
  return /mit knochen/.test(facts.full)
    ? ask('state', ['kassler'])
    : certain(
        ['kassler'],
        all.filter((w) => KASSLER.test(w) || KASSLER_CUT.test(w)),
      );
}

// ---------------------------------------------------------------- rules 2 to 5

const SPLIT = /\s*(?:,|\/|&|\+|;|(?<![\p{L}_])(?:oder|und|bzw)(?![\p{L}_]))\s*/u;

/** The product words before the first cut word or bracket, and what follows. */
function cut(text: string): [before: string, after: string] {
  const at = [...text.matchAll(/[\p{L}_]+|[([]/gu)].find(
    (m) => CUT_WORDS.has(m[0]) || m[0] === '(' || m[0] === '[',
  );
  return at && at.index > 0 ? [text.slice(0, at.index).trim(), text.slice(at.index).trim()] : [text, ''];
}

function partFound(part: string[], all: string[], facts: Facts): Found {
  const meat = meatFound(part, all, facts);
  if (meat) return meat;
  const content = part.filter((w) => !NEUTRAL.has(w));
  // a phrase decides even where a neutral word follows it
  const head = [...content].reverse().find((w) => lookUp(w, builtIn)) ?? content.at(-1);
  if (head === undefined) return none();
  const found = lexiconFound(head, facts);
  const others = content.filter((w) => w !== head);
  if (others.length === 0 || found.status === 'none') {
    // "Butter Toast" is no butter; a later unknown word makes it something else
    return content.at(-1) === head || found.status === 'none' ? found : none(found.suggest);
  }
  return ask('neighbour', found.suggest);
}

function combine(found: Found[]): Found {
  const telling = found.length > 1 ? found.filter((f) => f.status !== 'none' || f.suggest.length) : found;
  if (found.length === 1) return found[0]!;
  const suggest = [...new Set(found.flatMap((f) => f.suggest))];
  if (telling.length === 0) return none();
  const same = new Set(found.map((f) => `${f.status} ${f.reason} ${[...f.ids].sort().join()}`));
  const used = found.flatMap((f) => f.used ?? []);
  if (same.size === 1) return { ...found[0]!, used };
  if (found.every((f) => f.status === 'certain')) {
    const ids = [...new Set(found.flatMap((f) => f.ids))];
    const together = lexicon.some(
      (e) =>
        ids.includes(e.id) &&
        e.alsoWith &&
        ids.every((id) => id === e.id || e.alsoWith!.some((w) => w.ids.includes(id))),
    );
    if (together) return certain(ids, used);
  }
  return ask('mixed', suggest);
}

// ---------------------------------------------------------------- every word, once

/** What a word of an offer is. Every kind but `unknown` is a word that is positively known. */
export type Kind =
  'food' | 'number' | 'origin' | 'quality' | 'form' | 'harmless' | 'brand' | 'version' | 'unknown';

export interface Word {
  text: string;
  kind: Kind;
  from: 'brand' | 'title' | 'packText';
}

const NOT_JOINED =
  /(?<![\d\s-](?:g|kg|ml|cl|l))(?<!(?<![\p{L}])(?:bio|demeter|naturland|bioland))(?<=\p{L})-(?=\p{L})/gu;

const entriesOf = (ids: Id[]) => lexicon.filter((e) => ids.includes(e.id));

/** Every name that is cut off a title before the food is looked for. */
const brandNames = (ctx: MatchContext): string[] => [...Object.keys(KNOWN_BRANDS), ...ctx.brands];

/** The known brands that may stand beside every one of these foods. */
const brandsFor = (ids: Id[], ctx: MatchContext): string[] =>
  Object.entries(KNOWN_BRANDS)
    .filter(
      ([, sells]) =>
        sells === 'all' ||
        ids.every((id) => {
          const food = ctx.ingredients.get(id);
          return sells.includes(food?.versionOf ?? id) || sells.includes(food?.aisle ?? '');
        }),
    )
    .map(([name]) => normal(name))
    .sort((a, b) => b.length - a.length);

/**
 * The phrases that may stand beside these foods, each as a whole: a word like
 * "und" or "mit" is understood only inside one of them.
 */
function phrasesOf(ids: Id[]): string[] {
  const animals = new Set(ids.map((id) => animalsOf(id).join('+')));
  const meat = ids.flatMap((id) => (animalsOf(id).length && id !== 'egg' ? [id] : []));
  return [
    ...entriesOf(ids).flatMap((e) => [...(e.complements ?? []), ...(e.phrases ?? [])]),
    ...COMMON_COMPLEMENTS,
    ...(meat.length ? MEAT_COMPLEMENTS : []),
    ...[...animals].flatMap((a) => ANIMAL_PHRASES[a] ?? []),
    ...ids.flatMap((id) => FOOD_PHRASES[id] ?? []),
  ]
    .map(normal)
    .sort((a, b) => b.length - a.length);
}

/**
 * Every word of the brand, the title and the pack text with its class, for an
 * offer that may be `found`. Nothing is taken out before, and a word that no
 * rule knows is `unknown`: there is no list of forbidden words.
 */
export function classify(o: ProductText, found: Found, ctx: MatchContext): Word[] {
  const { ids } = found;
  const entries = entriesOf(ids);
  const used = new Set((found.used ?? []).flatMap((w) => [w, ...w.split('_')]));
  const prefixes = new Set(entries.flatMap((e) => e.prefixes));
  const needs = entries.flatMap((e) => e.needs ?? []);
  const raw = ids.some((id) => ctx.ingredients.get(id)?.rawAnimal);
  const also = new Set<string>();
  const families = new Set<string>();
  for (const id of ids) {
    const food = ctx.ingredients.get(id);
    const entry = entries.find((e) => e.id === id);
    for (const w of STATE_WORDS[entry?.state ?? ''] ?? []) also.add(w);
    for (const w of ALSO[food?.versionOf ?? id] ?? []) also.add(w);
    // a jar says nothing of food that does not come fresh
    if (entry && entry.state !== 'fresh' && food && !food.rawAnimal && food.aisle !== 'meat')
      also.add('glas');
    const family = FAMILY_NAMES.get(food?.family ?? '');
    if (family) families.add(family);
  }
  const phrases = phrasesOf(ids);
  const brands = brandsFor(ids, ctx);

  const kindOf = (w: string, from: Word['from'], shelf: boolean, dashed: boolean): Kind => {
    if (shelf && families.has(w)) return 'form';
    if (from === 'title' && used.has(w)) return 'food';
    if (ORGANIC.has(w) || /^(laktose|lactose)frei(e[rsnm]?)?$/.test(w)) return 'version';
    // "Suppen- und Speisezwiebeln": a known beginning that shares the head
    if (dashed && (prefixes.has(w) || PRAISE.has(w))) return 'form';
    // "Delikatess Hähnchenbrust" is the cooked and sliced one
    if (w === 'delikatess' && raw) return 'unknown';
    if (also.has(w) || needs.some((n) => w.startsWith(n) && /^(e[rsnm]?)?$/.test(w.slice(n.length))))
      return 'harmless';
    if (ORIGIN.has(w)) return 'origin';
    if (PRAISE.has(w)) return 'quality';
    if (HARMLESS.has(w)) return 'harmless';
    return from === 'packText' && PACKING.has(w) ? 'form' : 'unknown';
  };

  const textWords = (rawText: string, from: 'title' | 'packText'): Word[] => {
    let text = normal(rawText);
    // "Lamm-Hackfleisch" is one word, as it is for the food; not "500-g-Beutel" or "Bio-Apfel"
    if (from === 'title') text = text.replace(NOT_JOINED, '');
    const words_: Word[] = [];
    const brand = from === 'title' ? brands.find((b) => text.startsWith(`${b} `)) : undefined;
    if (brand) {
      text = text.slice(brand.length);
      words_.push(...words(brand).map((w): Word => ({ text: w, kind: 'brand', from: 'brand' })));
    }
    // where the closed patterns and the listed phrases stand
    const spans: [number, number, Kind][] = [];
    for (const [re, kind] of [
      [SIZE_TEXT, 'number'],
      [FAT_TEXT, 'version'],
      [/(?<![\p{L}])g\.\s?g\.\s?a\.?|(?<![\p{L}])g\.\s?u\.(\s?a\.)?/gu, 'quality'],
      // "auch laktosefrei": the ordinary one, which is also sold without
      [/(?<![\p{L}])auch (laktose|lactose)frei(e[rsnm]?)?(?![\p{L}])/gu, 'form'],
      ...phrases.map((p) => [new RegExp(`(?<![\\p{L}])${p}(?![\\p{L}])`, 'gu'), 'form'] as const),
    ] as [RegExp, Kind][]) {
      for (const m of text.matchAll(re)) spans.push([m.index, m.index + m[0].length, kind]);
    }
    for (const m of text.matchAll(/[\p{L}_]+/gu)) {
      const w = m[0];
      const before = text.slice(0, m.index);
      const after = text.slice(m.index + w.length);
      const shelf =
        from === 'title' &&
        ((/^\s*\)/.test(after) && /\(\s*$/.test(before)) || (/^\s*:/.test(after) && !before.trim()));
      const span = spans.find(([a, b]) => m.index >= a && m.index < b)?.[2];
      words_.push({ text: w, kind: span ?? kindOf(w, from, shelf, /^-(\s|$)/.test(after)), from });
    }
    return words_;
  };

  // a brand is passed over as a whole or not at all
  const field = normal(o.brand ?? '');
  const kind: Kind = brands.includes(field) ? 'brand' : 'unknown';
  return [
    ...words(field).map((text): Word => ({ text, kind, from: 'brand' })),
    ...textWords(o.title, 'title'),
    ...textWords(o.packText ?? '', 'packText'),
  ];
}

// ---------------------------------------------------------------- rule 7: may it be certain?

/** The animals a food is made of; no other food is made of any. */
function animalsOf(id: Id): Species[] {
  if (id === 'mixed-mince') return ['beef', 'pork'];
  if (/^(bacon|ham-cooked|salami|wiener-sausage|bratwurst|kassler)$/.test(id)) return ['pork'];
  if (id === 'egg') return ['chicken'];
  return (['beef', 'pork', 'lamb', 'chicken', 'turkey'] as const).filter((a) => id.startsWith(a));
}

/** What a hint may say of a food and agree with it. A hint that is not here agrees with none. */
const HINT_FITS: Readonly<Record<string, RegExp>> = {
  // cut
  shoulder: /shoulder|kassler/,
  leg: /thigh|leg-roast|shank/,
  neck: /neck|kassler/,
  loin: /loin|kassler/,
  fillet: /breast|tenderloin|fillet|saithe|trout/,
  breast: /breast/,
  boneless: /beef|pork|lamb|chicken|turkey|mince|kassler|salmon|saithe/,
  // state and form
  raw: /beef|pork|lamb|chicken|turkey|mince|salmon|trout|egg/,
  ownJuice: /-can$|tomatoes/,
  sliced: /salami|ham|sliced|bacon|smoked-salmon|gouda|emmental|cheese|bread/,
  grated: /gouda|emmental|parmesan|cheese|mozzarella/,
  peeled: /tomatoes|prawns/,
  smoked: /^(bacon|kassler|smoked-salmon|wiener-sausage|ham-cooked|chicken-breast-sliced)$/,
  cured: /^(bacon|kassler|smoked-salmon|wiener-sausage|ham-cooked|chicken-breast-sliced)$/,
  cooked:
    /^(bratwurst|wiener-sausage|ham-cooked|chicken-breast-sliced|sauerkraut)$|^(chickpeas|sweetcorn)-can$/,
  seasoned: /^(bratwurst|chicken-breast-sliced|gherkins|red-cabbage-jar|sauerkraut)$/,
  marinated: /^gherkins$/,
  sugared: /^(gherkins|jam)$/,
  // potatoes and pasta
  waxy: /potato-waxy/,
  mainlyWaxy: /potato/,
  floury: /potato-floury/,
  spaghetti: /spaghetti/,
  penne: /short-pasta/,
  fusilli: /short-pasta/,
  farfalle: /short-pasta/,
  macaroni: /short-pasta/,
  tagliatelle: /egg-noodles/,
  soupPasta: /egg-noodles/,
};

/** Grams up to which a pack is a small one. */
const SMALL_PACK = 200;
/** Also sold cooked and sliced, in small packs. */
const SLICED_TOO = new Set(['chicken-breast', 'turkey-breast', 'pork-loin', 'pork-leg-roast', 'kassler']);
/** A dish and a food by the same name: rice pudding in cups is not rice. */
const DISH_TOO = new Set(['milchreis']);

type Offered = { text: string; pack: ProductText['pack'] };
const said = (words: RegExp) => (o: Offered) => words.test(o.text);
const counted = (o: Offered) => !!o.pack && (o.pack.loose || o.pack.unit === 'piece');
const herb = (o: Offered) => counted(o) || /bund|topf|frisch/u.test(o.text);

/**
 * Names of a food that also name another thing a supermarket sells. Such a name
 * is certain only where this holds; else the offer is asked about.
 */
const ALSO_ANOTHER: Readonly<Record<string, (o: Offered) => boolean>> = {
  // pastry
  hörnchen: said(/nudel|teigware|pasta/u),
  // a roast of nuts
  nussbraten: said(/schwein/u),
  // Wiener Boden, Wiener Schnitzel
  wiener: said(/würstchen/u),
  // the spice
  paprika: (o) =>
    counted(o) ||
    (!!o.pack && o.pack.unit === 'g' && o.pack.amount >= 250) ||
    /(?<![\p{L}])(rot|rote|gelb|gelbe|grün|grüne|bunt|bunte|mix)(?![\p{L}])/u.test(o.text),
  // pickles in a jar
  gurke: counted,
  gurken: counted,
  // a dish
  chili: (o) => counted(o) || /schote|rot|grün/u.test(o.text),
  chilis: (o) => counted(o) || /schote|rot|grün/u.test(o.text),
  // dry maize
  mais: said(PRESERVED),
  // grilled, or any part of a chicken
  hähnchen: (o) => o.pack?.unit === 'piece' || /ganz/u.test(o.text),
  // the fresh root
  kurkuma: (o) => /gemahlen/u.test(o.text) || (!!o.pack && o.pack.unit === 'g' && o.pack.amount <= 100),
  // dried in a jar, or the seed
  koriander: herb,
  dill: herb,
  petersilie: herb,
  basilikum: herb,
  minze: herb,
  pfefferminze: herb,
  schnittlauch: herb,
};

/** A choice or a ratio that no word shows: "Rind/Schwein", "50:50". */
const CHOICE_SIGN = /[&+/]|\d\s*:\s*\d|\p{Extended_Pictographic}/u;

/**
 * The one place that lets a match by rule be certain: one food, every word of
 * the brand, the title and the pack text known, and the hints agreeing.
 */
function judge(found: Found, o: ProductText, ctx: MatchContext): Found {
  if (found.status !== 'certain') return found;
  const { ids } = found;
  const words_ = classify(o, found, ctx);
  const title = words_.filter((w) => w.from === 'title');
  const full = normal(`${o.title} ${o.packText ?? ''}`);
  const hints = new Set<string>([...(o.hints ?? []), ...findHints([o.title, o.packText ?? ''])]);

  // what cannot be cooked with is not asked about
  if (NEVER_FOOD.test(full) || hints.has('breaded')) return none(ids, 'state');
  if (hints.has('assorted')) return ask('assorted', ids);

  // every hint must be one that these foods may carry
  const named = new Set<string>(
    words_.filter((w) => w.from !== 'brand').flatMap((w) => speciesOf(w.text) ?? []),
  );
  const agrees = (hint: string) => {
    // a nut in its shell is not the kernel; elsewhere a skin changes nothing
    if (hint === 'inShell') return ids.every((id) => ctx.ingredients.get(id)?.aisle !== 'nuts');
    // frozen meat and fish are another purchase than the fresh food we have
    if (hint === 'frozen')
      return (
        lexicon.some((e) => ids.includes(e.id) && e.state === 'frozen') ||
        !ids.some((id) => ctx.ingredients.get(id)?.rawAnimal)
      );
    if (hint in SPECIES)
      return ids.some((id) => animalsOf(id).includes(hint as Species)) && (!named.size || named.has(hint));
    return ids.some((id) => HINT_FITS[hint]?.test(id));
  };
  if (![...hints].every(agrees)) return ask('state', ids);
  const { pack } = o;
  if (
    pack &&
    !pack.loose &&
    pack.unit === 'g' &&
    pack.amount <= SMALL_PACK &&
    ids.some((id) => SLICED_TOO.has(id))
  )
    return ask('state', ids);
  if (o.source !== 'manual' && title.some((w) => DISH_TOO.has(w.text))) return ask('state', ids);

  const offered: Offered = { text: full, pack: o.pack };
  const open = title.some(
    (w) =>
      w.kind === 'food' &&
      ALSO_ANOTHER[w.text]?.(offered) === false &&
      (w.text !== 'hähnchen' || ids.includes('chicken-whole')),
  );
  if (o.source !== 'manual' && open) return ask('shared', ids);

  const unknown = words_.filter((w) => w.kind === 'unknown');
  if (unknown.length) {
    const behind = words(cut(normal(o.title))[1]);
    return ask(unknown.some((w) => behind.includes(w.text)) ? 'complement' : 'neighbour', ids);
  }
  if (CHOICE_SIGN.test(full.replace(FAT_TEXT, ' '))) return ask('mixed', ids);

  const meat = ids.some((id) => ctx.ingredients.get(id)?.aisle === 'meat');
  const versions = words_.filter((w) => w.kind === 'version');
  // on meat a share that is not called fat is a share of an animal: "50 % Lamm"
  if (meat && full.replace(FAT_SAID, ' ').includes('%')) return ask('mixed', ids);
  // "laktosefrei - Vollmilch" offers a second one beside the first
  const foods = words_.filter((w) => w.kind === 'food').map((w) => w.text);
  if (versions.some((w) => /frei/.test(w.text)) && new Set(foods).size < foods.length)
    return ask('mixed', ids);

  // "Mischhackfleisch Lamm": the word of a mixture names only the mixed mince
  const mixture = words_.some((w) => w.kind === 'food' && /^(misch|gemischt|halb)/.test(w.text));
  if (meat && mixture && ids.join() !== 'mixed-mince') return ask('mixed', ['mixed-mince', ...ids]);
  // "Rinderhackfleisch, Rind und Schwein" does not say which of the two it is
  const oneOfTwo = words_.some((w) => w.kind === 'food' && cutOf(w.text) && speciesOf(w.text));
  const both = /(?<![\p{L}])(rinder|rinds?|schweine?)-\s*(und|&)\s/u.test(normal(o.title));
  if (ids.join() === 'mixed-mince' && oneOfTwo && !both) return ask('mixed', ['beef-mince', ...ids]);

  // versions: one of a kind, and none offered beside something else
  const fats = new Set([...full.matchAll(FAT_TEXT)].map((m) => parseFloat(m[0].replace(',', '.'))));
  const free = (from: Word['from']) => versions.some((w) => w.from === from && /frei/.test(w.text));
  const listed = /[,;]/.test(normal(o.title).replace(FAT_TEXT, ' '));
  if (fats.size > 1 || (listed && free('title'))) return ask('mixed', ids);
  // the title decides which product it is
  if (free('packText') && !free('title')) return ask('state', ids);

  if (o.pack?.unit === 'ml') {
    const sold = entriesOf(ids).some((e) => e.sold.includes('ml'));
    if (!sold) return none(ids, 'state');
  }
  if (title.some((w) => ASK_FIRST.has(foldWord(w.text)))) return ask('shared', ids);
  return found;
}

// ---------------------------------------------------------------- suggestions

function suggestions(found: Id[], text: string, ctx: MatchContext): Id[] {
  const ids: Id[] = [...found];
  const families = new Set(found.flatMap((id) => ctx.ingredients.get(id)?.family ?? []));
  for (const [id, i] of ctx.ingredients) if (i.family && !i.versionOf && families.has(i.family)) ids.push(id);
  const all = words(text);
  for (const index of [builtIn, ownIndex(ctx.ingredients)]) {
    for (const word of all) {
      for (let length = word.length; length >= 4; length--) {
        const at = index.heads.get(word.slice(-length)) ?? index.heads.get(word.slice(0, length));
        if (at) ids.push(...at.map((e) => e.id));
      }
    }
  }
  const telling = new Set(all.filter((w) => w.length >= 4 && !NEUTRAL.has(w)));
  for (const [id, i] of ctx.ingredients) {
    if (i.versionOf) continue; // offered only for a title that says so
    // what stands in brackets says what a food is without
    if (words(normal((i.name.de ?? '').replace(/\(.*?\)/g, ''))).some((w) => telling.has(w))) ids.push(id);
  }
  return [...new Set(ids)]
    .filter((id) => ctx.ingredients.has(id) && !ctx.ingredients.get(id)!.retired)
    .slice(0, 3);
}

// ---------------------------------------------------------------- the key

export const decisionKey = (chain: string, key: string): string => `${chain}\n${key}`;

/** A text as it is judged, without the numbers of size and price. */
const judged = (text: string) =>
  normal(text)
    .replace(/\|/g, ' ')
    .replace(SIZE_TEXT, ' ')
    .replace(/(?<![\p{L}])(xxl|xl)(?![\p{L}])/gu, ' ')
    .replace(/\d+(?:[.,]\d+)?\s*(?:€|euro)/g, ' ')
    .replace(/=\s*\d+(?:[.,]\d+)?/g, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What must be the same for a remembered answer to hold: everything that was
 * judged, that is brand, title, pack text and the reader's hints and fat.
 */
export function titleKey(o: ProductText): string {
  return [
    judged(o.brand ?? ''),
    judged(o.title),
    judged(o.packText ?? ''),
    // `observe.ts` reads the organic mark here
    clean(o.title, o.brand, []).organic ? 'bio' : '',
    o.fatPercent ?? '',
    // A cup and a tub may be two foods (a fruit yoghurt, sliced turkey), so a small
    // pack has answers of its own. Other sizes of the same words are the same food.
    o.pack && !o.pack.loose && o.pack.unit === 'g' && o.pack.amount <= SMALL_PACK ? 'small' : '',
    ...[...(o.hints ?? [])].sort(),
  ].join('|');
}

// ---------------------------------------------------------------- the match

const NAMES = new WeakMap<ReadonlyMap<Id, Ingredient>, Map<string, Id[]>>();
function names(ingredients: ReadonlyMap<Id, Ingredient>): Map<string, Id[]> {
  let map = NAMES.get(ingredients);
  if (map) return map;
  NAMES.set(ingredients, (map = new Map()));
  for (const [id, i] of ingredients) {
    for (const word of [i.name.de, i.name.en, i.name.fa, ...(aliases[id] ?? [])]) {
      if (!word) continue;
      const ids = map.get(foldWord(word)) ?? [];
      if (!ids.includes(id)) map.set(foldWord(word), [...ids, id]);
    }
  }
  return map;
}

function read(o: ProductText, ctx: MatchContext, cleaned: Cleaned): Found {
  let text = cleaned.text;
  // "mit Butter" after the brand: the title names no product
  if (CUT_WORDS.has(words(text)[0] ?? '')) return none();
  const packText = normal(o.packText ?? '');
  const full = `${cleaned.whole} ${packText}`;
  const hints = new Set<string>([...(o.hints ?? []), ...findHints([o.title, o.packText ?? ''])]);
  const state =
    hints.has('frozen') || FROZEN.test(full)
      ? 'frozen'
      : PRESERVED.test(full) || hints.has('ownJuice')
        ? 'preserved'
        : /getrocknet/.test(full)
          ? 'dry'
          : null;
  const facts: Facts = { full, hints, state, o };

  for (const [re, token] of builtIn.phrases) text = text.replace(re, token);
  // "Nudeln: Spaghetti, Penne": what stands before the colon is the shelf; `judge`
  // reads it again and lets only the kind of the foods pass
  const colon = text.indexOf(':');
  if (colon >= 0 && words(text.slice(colon)).some((w) => lookUp(w, builtIn)))
    text = text.slice(colon + 1).trim();
  const [before] = cut(text);
  const all = words(text);
  const parts = before
    .split(SPLIT)
    // "Suppen- und Speisekartoffeln": the first shares the head of the second
    .map((part) => words(part.replace(/[\p{L}]+-(?=\s|$)/gu, ' ')))
    // a part of harmless words alone says nothing; `leftOver` sees every word anyway
    .filter((part) => part.some((w) => !NEUTRAL.has(w) && !MEAT_NEUTRAL.has(w)));

  let found: Found;
  // species split from its cut: "Rind, Hackfleisch", "Rinder- und Schweinehackfleisch"
  const oneCut = words(before).filter((w) => cutOf(w)).length <= 1;
  const whole = kasslerFound(words(before), facts) ?? (oneCut ? meatFound(words(before), all, facts) : null);
  if (whole) found = whole;
  else if (parts.length === 0) {
    const plain = words(before);
    found = plain.length ? partFound(plain, all, facts) : none();
  } else {
    // where several parts name a food, each is read by its own words: what one
    // says ("rote", "griechisch") is not said of the other
    const own = (part: string[]) => partFound(part, part, { ...facts, full: part.join(' ') });
    const several = parts.filter((part) => own(part).status !== 'none').length > 1;
    found = combine(parts.map((part) => (several ? own(part) : partFound(part, all, facts))));
    // whose fat it is, is not said
    if (several && found.status === 'certain' && facts.full.search(FAT_TEXT) >= 0)
      found = ask('mixed', found.ids);
  }

  return found;
}

function priced(o: ProductText, ctx: MatchContext, ids: Id[], level: number | null | undefined): boolean {
  const ingredient = ctx.ingredients.get(ids[0]!);
  const reference = level ?? ctx.typicalCentsPerKg(ids[0]!);
  if (!ingredient || !reference || !o.priceCents || !o.pack) return true;
  const grams = packGrams(ingredient, o.pack, o.title);
  if (!grams) return true;
  const perKg = (o.priceCents * 1000) / (grams * (o.packCount ?? 1));
  return perKg >= reference * 0.25 && perKg <= reference * 4;
}

export function matchOffer(o: ProductText, ctx: MatchContext): MatchResult {
  const cleaned = clean(o.title, o.brand, brandNames(ctx));
  const result = (found: Found, suggest = found.suggest): MatchResult => ({
    status: found.status,
    ingredientIds: found.ids,
    organic: cleaned.organic,
    ...(found.fatUnknown ? { fatUnknown: true as const } : {}),
    suggested: suggestions(suggest, cleaned.whole, ctx),
    reason: found.reason,
  });
  const version = (found: Found): Found => {
    if (!cleaned.lactoseFree) return found;
    const map = (id: Id) => (ctx.ingredients.has(id + LACTOSE_FREE) ? id + LACTOSE_FREE : id);
    return { ...found, ids: found.ids.map(map), suggest: found.suggest.map(map) };
  };

  // rule 0: a person's answer
  const decision: Decision | undefined = ctx.decisions.get(decisionKey(o.chain ?? '', titleKey(o)));
  if (decision) {
    if (decision.verdict === 'never') return result(none([], 'decision'));
    const ids = decision.ingredientIds.filter((id) => ctx.ingredients.has(id));
    if (ids.length) {
      const found: Found = { ...certain(ids), reason: 'decision' };
      if (priced(o, ctx, ids, decision.centsPerKg)) {
        const fatUnknown = fatOf(o) === undefined && ids.some((id) => familyOf(id));
        return result(fatUnknown ? { ...found, fatUnknown: true } : found);
      }
      return result(ask('price', ids));
    }
  }

  // our list of a shop's own products, where title and pack are still those we looked at
  const listed = knownFood(o);
  if (listed !== undefined) {
    const ids = listed && ctx.ingredients.has(listed) ? [listed] : [];
    return result({ ...(ids.length ? certain(ids) : none([])), reason: 'list' }, []);
  }

  if (o.source === 'manual') {
    const typed = foldWord(cleaned.text);
    const ids = names(ctx.ingredients).get(typed) ?? names(ctx.ingredients).get(foldWord(o.title));
    if (ids) {
      const shared = ctx.shared.get(typed) ?? (ids.length > 1 || ASK_FIRST.has(typed) ? ids : null);
      if (shared) return result(version(ask('shared', shared)));
      const named = version(judge(certain(ids, words(cleaned.text)), o, ctx));
      if (named.status !== 'certain') return result(named);
      return result(priced(o, ctx, named.ids, null) ? named : ask('price', named.ids));
    }
  }

  let found = version(judge(read(o, ctx, cleaned), o, ctx));
  // what cannot be cooked with is not worth a question, nor is a half-fitting
  // word ("Knallerbsen") on an offer that states no size at all
  const unweighed =
    o.source === 'auto' &&
    o.pack === null &&
    !/\d/.test(o.packText ?? '') &&
    (found.reason === 'prefix' || found.reason === 'neighbour');
  if (NOT_COOKING.test(cleaned.whole) || unweighed) found = none(found.suggest);
  // drinks count only after an answer
  if (found.status !== 'none' && found.suggest.some((id) => ctx.ingredients.get(id)?.aisle === 'drinks')) {
    found = none(found.suggest);
  }

  // a household's own food is never certain by rule
  const own = words(cleaned.text).flatMap((w) => lookUp(w, ownIndex(ctx.ingredients))?.all ?? []);
  const phrase = ownIndex(ctx.ingredients).phrases.flatMap(([re, token]) =>
    re.test(cleaned.text) ? (ownIndex(ctx.ingredients).heads.get(token) ?? []) : [],
  );
  for (const [re] of ownIndex(ctx.ingredients).phrases) re.lastIndex = 0;
  const ownIds = [...new Set([...phrase, ...own].map((e) => e.id))];
  if (ownIds.length && found.status !== 'certain') return result(ask('own', ownIds));

  if (found.status === 'certain' && !priced(o, ctx, found.ids, null)) found = ask('price', found.ids);
  if (o.source === 'manual' && found.status === 'none') return result(ask('manual', found.suggest));
  return result(found, [...found.suggest, ...ownIds]);
}
