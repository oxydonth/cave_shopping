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
import { LACTOSE_FREE, lexicon } from './lexicon/index.ts';
import { ownEntries } from './own.ts';
import { packGrams } from './units.ts';
import {
  ALSO,
  COMMON_COMPLEMENTS,
  CUT_WORDS,
  CUTS,
  type Cut,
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
  type State,
  STATES,
} from './words.ts';

type Reason = MatchResult['reason'];
const FAMILY_NAMES = new Map(FOOD_FAMILIES.map((f) => [f.id, f.de.toLowerCase()]));
const words = (text: string) => text.match(/[\p{L}_]+/gu) ?? [];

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

interface Found {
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

// ---------------------------------------------------------------- nothing left over

const entriesOf = (ids: Id[]) => lexicon.filter((e) => ids.includes(e.id));

/** The words a title may hold beside the ones that named these foods. */
function allowedWords(ids: Id[], ctx: MatchContext): (word: string) => boolean {
  const allowed = new Set<string>(HARMLESS);
  const needs: string[] = [];
  for (const entry of entriesOf(ids)) {
    const food = ctx.ingredients.get(entry.id);
    for (const w of STATE_WORDS[entry.state] ?? []) allowed.add(w);
    for (const w of ALSO[food?.versionOf ?? entry.id] ?? []) allowed.add(w);
    // a jar says nothing of food that does not come fresh
    if (entry.state !== 'fresh' && food && !food.rawAnimal && food.aisle !== 'meat') allowed.add('glas');
    needs.push(...(entry.needs ?? []));
  }
  // "rot" allows "rote", never "Rotwein"
  return (word) =>
    allowed.has(word) ||
    needs.some((need) => word.startsWith(need) && /^(e[rsnm]?)?$/.test(word.slice(need.length)));
}

/** The phrases after which nothing is left to doubt, taken out of the title. */
function withoutComplements(text: string, ids: Id[], meat: boolean): string {
  const own = entriesOf(ids).flatMap((e) => [...(e.complements ?? []), ...(e.phrases ?? [])]);
  const known = [...own, ...COMMON_COMPLEMENTS, ...(meat ? MEAT_COMPLEMENTS : [])]
    .map(normal)
    .sort((a, b) => b.length - a.length);
  let rest = text.replace(/_/g, ' ');
  for (const phrase of known)
    rest = rest.replace(new RegExp(`(?<![\\p{L}])${phrase}(?![\\p{L}])`, 'gu'), ' ');
  return rest;
}

/**
 * Certain only if every word is understood: the words of the title that named
 * nothing, and the words of the pack text that are no packaging.
 */
function leftOver(text: string, packText: string, found: Found, ctx: MatchContext): string[] {
  const allowed = allowedWords(found.ids, ctx);
  const entries = entriesOf(found.ids);
  const used = new Set((found.used ?? []).flatMap((w) => [w, ...w.split('_')]));
  const meat = [...used].some((w) => cutOf(w) || KASSLER.test(w));
  const prefixes = new Set(entries.flatMap((e) => e.prefixes));
  // "Reis: Basmatireis": the kind, before a colon or in brackets
  let named = text;
  for (const id of found.ids) {
    const family = FAMILY_NAMES.get(ctx.ingredients.get(id)?.family ?? '');
    if (family) named = named.replace(new RegExp(`^\\s*${family}\\s*:|\\(\\s*${family}\\s*\\)`, 'u'), ' ');
  }
  const title = withoutComplements(named, found.ids, meat)
    // "Suppen- und Speisezwiebeln": a known beginning that shares the head
    .replace(/([\p{L}]+)-(?=\s|$)/gu, (all, w: string) =>
      prefixes.has(w) || PRAISE.has(w) || (meat && speciesOf(w)) ? ' ' : all,
    );
  // brackets hold what a food is made with: only the closed patterns are taken
  const packing = normal(packText).replace(SIZE_TEXT, ' ').replace(FAT_TEXT, ' ');
  // "Gulasch, Filet": a part of nouns that no food was read from is a second thing
  const alone = title
    .split(SPLIT)
    .flatMap((part) =>
      words(part).filter((w) => !used.has(w)).length && words(part).every(isMeatWord) ? words(part) : [],
    )
    .filter((w) => MEAT_NOUNS.has(w));
  // "Lachs" is the loin of a pig, and a fish everywhere else
  const loin = found.ids.some((id) => id === 'pork-loin' || id === 'kassler');
  // a fillet or breast beside mince or a roast is a second piece
  const fillet = found.ids.some((id) => FILLETS.has(id));
  const meatWord = (w: string) =>
    meat &&
    MEAT_NEUTRAL.has(w) &&
    (w !== 'lachs' || loin) &&
    (fillet || !FILLET_WORDS.has(w)) &&
    (w !== 'fleisch' || found.ids.every((id) => ctx.ingredients.get(id)?.aisle === 'meat'));
  return [
    ...(meat ? alone : []),
    ...words(title).filter((w) => !used.has(w) && !meatWord(w) && !allowed(w)),
    ...words(withoutComplements(packing, found.ids, meat)).filter(
      (w) => !PACKING.has(w) && !ORIGIN.has(w) && !allowed(w),
    ),
  ];
}

const isMeatWord = (w: string) => MEAT_NEUTRAL.has(w) || HARMLESS.has(w);
const FILLETS = new Set(['chicken-breast', 'turkey-breast', 'pork-tenderloin', 'chicken-thigh']);
const FILLET_WORDS = new Set(['filet', 'filets', 'brust', 'unterfilet']);
const MEAT_NOUNS = new Set(['lachs', 'filet', 'filets', 'brust', 'unterfilet', 'fleisch']);

/** A brand is left out unread, so it must not name a food, an animal or a kind of food. */
function brandTells(brand: string): boolean {
  const text = normal(brand);
  return (
    /salat|suppe|sauce|so(ß|ss)e|kuchen|eintopf|auflauf|pfanne|gratin/.test(text) ||
    NEVER_FOOD.test(text) ||
    NOT_COOKING.test(text) ||
    Object.values(STATES).some((re) => re.test(text)) ||
    words(text).some((w) => {
      const found = lookUp(w, builtIn);
      // "Molkerei" only happens to end in an egg
      const food = found && (found.head === w || found.entries.length > 0 || found.head.length >= 5);
      return !!food || !!speciesOf(w) || !!cutOf(w) || w.includes('lachs');
    })
  );
}

/** Two animals are two meats; only mixed mince is made of two. */
function twoAnimals(text: string, ids: Id[]): boolean {
  const animals = new Set<Species>(words(text.replace(/-/g, ' ')).flatMap((w) => speciesOf(w) ?? []));
  if (ids.join() !== 'mixed-mince') return animals.size > 1;
  return [...animals].some((a) => a !== 'beef' && a !== 'pork');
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

// ---------------------------------------------------------------- rule 7: state

const EXPECTS: Readonly<Record<Id, readonly State[]>> = {
  bacon: ['smoked', 'cured'],
  kassler: ['smoked', 'cured'],
  'smoked-salmon': ['smoked', 'cured'],
  bratwurst: ['cooked', 'seasoned'],
  'wiener-sausage': ['smoked', 'cooked', 'cured'],
  'ham-cooked': ['smoked', 'cooked', 'cured'],
  'chicken-breast-sliced': ['smoked', 'cooked', 'cured', 'seasoned'],
  'chickpeas-can': ['cooked'],
  gherkins: ['marinated', 'seasoned', 'sugared'],
  'red-cabbage-jar': ['seasoned'],
  sauerkraut: ['seasoned', 'cooked'],
  'sweetcorn-can': ['cooked'],
  jam: ['sugared'],
};

function treated(ids: Id[], facts: Facts): boolean {
  return (Object.entries(STATES) as [State, RegExp][]).some(
    ([state, re]) =>
      (re.test(facts.full) || facts.hints.has(state)) && ids.some((id) => !EXPECTS[id]?.includes(state)),
  );
}

/** Also sold cooked and sliced, in small packs. */
const SLICED_TOO = new Set(['chicken-breast', 'turkey-breast', 'pork-loin', 'pork-leg-roast', 'kassler']);

function mayBeReadyToEat(ids: Id[], facts: Facts, ctx: MatchContext): boolean {
  // "Delikatess Hähnchenbrust" is the cooked and sliced one
  const raw = ids.some((id) => ctx.ingredients.get(id)?.rawAnimal);
  if (raw && (facts.hints.has('sliced') || /delikatess/.test(facts.full))) return true;
  const { pack } = facts.o;
  return (
    !!pack && !pack.loose && pack.unit === 'g' && pack.amount <= 200 && ids.some((id) => SLICED_TOO.has(id))
  );
}

/** A dish and a food by the same name: rice pudding in cups is not rice. */
const DISH_TOO = new Set(['milchreis']);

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

/** What must be the same for a remembered answer to hold: all but the size, "XXL" and the origin. */
export function titleKey(o: ProductText): string {
  const cleaned = clean(o.title, o.brand, []);
  const dairy = /milch|jogh?urt|quark/.test(cleaned.whole);
  const value = fatOf(o);
  let fat = value === undefined ? '' : String(value);
  if (value === undefined && dairy) fat = `fat:?${o.pack ? ` ${o.pack.amount}${o.pack.unit}` : ''}`;
  const title = cleaned.whole
    .replace(/[\p{L}]+/gu, (word) => (ORIGIN.has(word) ? '' : word))
    .replace(/\s+/g, ' ')
    .trim();
  return [
    o.brand ? normal(o.brand) : '',
    title,
    fat,
    cleaned.organic ? 'bio' : '',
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
  const everything = text;
  // "Nudeln: Spaghetti, Penne": what stands before the colon is the shelf. It is
  // read again by `leftOver`, which lets only a name of the foods pass.
  const colon = text.indexOf(':');
  if (colon >= 0 && words(text.slice(colon)).some((w) => lookUp(w, builtIn)))
    text = text.slice(colon + 1).trim();
  const [before, after] = cut(text);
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

  if (found.status !== 'certain') return found;
  if (NEVER_FOOD.test(full) || hints.has('breaded')) return none(found.ids, 'state');
  if (hints.has('assorted') || /versch[a-z.]* sorten|sortiert/.test(full)) return ask('assorted', found.ids);
  if (treated(found.ids, facts)) return ask('state', found.ids);
  // "gemischt" is never said of one animal's mince
  if (/gemischt/.test(full) && found.ids.some((id) => id === 'beef-mince' || id === 'lamb-mince'))
    return ask('mixed', ['mixed-mince', ...found.ids]);
  if (twoAnimals(full, found.ids)) return ask('mixed', found.ids);
  // frozen meat and fish are another purchase than the fresh food we have
  if (facts.state === 'frozen' && found.ids.some((id) => ctx.ingredients.get(id)?.rawAnimal)) {
    const ours = lexicon.some((e) => found.ids.includes(e.id) && e.state === 'frozen');
    if (!ours) return ask('state', found.ids);
  }
  if (o.pack?.unit === 'ml') {
    const sold = lexicon.filter((e) => found.ids.includes(e.id)).some((e) => e.sold.includes('ml'));
    if (!sold) return none(found.ids, 'state');
  }
  if ([cleaned.text, ...words(before)].some((w) => ASK_FIRST.has(foldWord(w))))
    return ask('shared', found.ids);
  if (o.source !== 'manual' && words(before).some((w) => DISH_TOO.has(w))) return ask('state', found.ids);
  if (mayBeReadyToEat(found.ids, facts, ctx)) return ask('state', found.ids);
  const left = leftOver(everything, o.packText ?? '', found, ctx);
  if (left.length) {
    const behind = words(after).some((w) => left.includes(w));
    return ask(behind ? 'complement' : 'neighbour', found.ids);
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
  const cleaned = clean(o.title, o.brand, ctx.brands);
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

  if (o.source === 'manual') {
    const typed = foldWord(cleaned.text);
    const ids = names(ctx.ingredients).get(typed) ?? names(ctx.ingredients).get(foldWord(o.title));
    if (ids) {
      const shared = ctx.shared.get(typed) ?? (ids.length > 1 || ASK_FIRST.has(typed) ? ids : null);
      if (shared) return result(version(ask('shared', shared)));
      const named = version(certain(ids, words(cleaned.text)));
      if (leftOver(cleaned.text, o.packText ?? '', named, ctx).length || (o.brand && brandTells(o.brand)))
        return result(ask('state', named.ids));
      return result(priced(o, ctx, named.ids, null) ? named : ask('price', named.ids));
    }
  }

  let found = version(read(o, ctx, cleaned));
  // `clean` leaves out a brand at the start, and a reader splits one off
  const title = normal(o.title);
  const left = [o.brand ?? '', ...[...ctx.brands].filter((b) => title.startsWith(`${normal(b)} `))];
  if (found.status === 'certain' && left.some(brandTells)) found = ask('neighbour', found.ids);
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
