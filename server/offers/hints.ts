// Words of a shop's description that the matching of offers needs, and the fat
// content. The descriptions themselves are thrown away. No imports: the matcher
// and the entry screen use this file too.

export type Hint =
  // species
  | 'beef'
  | 'veal'
  | 'pork'
  | 'lamb'
  | 'chicken'
  | 'turkey'
  | 'duck'
  | 'goose'
  | 'game'
  // cut
  | 'shoulder'
  | 'leg'
  | 'neck'
  | 'loin'
  | 'fillet'
  | 'belly'
  | 'breast'
  | 'boneless'
  // state
  | 'frozen'
  | 'raw'
  | 'cooked'
  | 'ownJuice'
  | 'sugared'
  // processing
  | 'seasoned'
  | 'refined'
  | 'marinated'
  | 'breaded'
  | 'smoked'
  | 'cured'
  | 'sliced'
  | 'grated'
  | 'peeled'
  | 'inShell'
  | 'vegan'
  // potatoes and pasta
  | 'waxy'
  | 'mainlyWaxy'
  | 'floury'
  | 'spaghetti'
  | 'penne'
  | 'fusilli'
  | 'farfalle'
  | 'tagliatelle'
  | 'macaroni'
  | 'lasagne'
  | 'soupPasta'
  // several kinds
  | 'assorted';

// An entry is the beginning of a word, or of each word of a phrase. A final "$"
// means that the last word must end there: "rind$" is not "Rinde".
export const HINTS: Readonly<Record<Hint, readonly string[]>> = {
  beef: [
    'rind$',
    'rinds$',
    'rinder',
    'rindfleisch',
    'rindsr',
    'rindsg',
    'jungbulle',
    'jungrind',
    'färse',
    'ochse$',
    'ochsen$',
    'ochsenfleisch',
    'roastbeef',
    'beef$',
  ],
  veal: ['kalb$', 'kalbs', 'kalbfleisch'],
  pork: ['schwein', 'jungschwein', 'spanferkel'],
  lamb: ['lamm'],
  chicken: ['hähnchen', 'hühnchen', 'hühner', 'huhn', 'poularde', 'maishähnchen', 'chicken'],
  turkey: ['pute$', 'puten', 'truthahn', 'truthähn'],
  duck: ['ente$', 'enten'],
  goose: ['gans$', 'gänse'],
  game: [
    'wildfleisch',
    'wildbret',
    'wildbraten',
    'wildgulasch',
    'wildragout',
    'wildschwein',
    'vom wild$',
    'hirsch',
    'rehfleisch',
    'rehkeule',
    'rehrücken',
    'rehbraten',
    'rehgulasch',
  ],
  shoulder: ['schulter'],
  leg: ['keule', 'schenkel', 'oberkeule', 'unterkeule', 'oberschenkel', 'unterschenkel'],
  neck: ['nacken', 'hals$', 'halsgrat'],
  loin: ['lende', 'lendchen', 'rücken', 'kotelett'],
  fillet: ['filet', 'innenfilet'],
  belly: ['bauch'],
  breast: ['brust'],
  boneless: ['ohne knochen', 'knochenlos', 'entbeint', 'ausgebeint', 'ausgelöst'],
  frozen: ['tiefgefroren', 'tiefgekühlt', 'gefroren', 'tiefkühl', 'tk$'],
  raw: ['roh$', 'rohe$', 'roher$', 'rohes$', 'rohen$'],
  cooked: ['gekocht', 'gegart', 'vorgekocht', 'vorgegart'],
  ownJuice: ['im eigensaft', 'eigenen saft', 'eigenem saft'],
  sugared: ['gezuckert', 'gesüßt', 'mit zucker$', 'in sirup', 'in zuckersirup'],
  seasoned: ['gewürzt', 'vorgewürzt'],
  refined: ['verfeinert', 'veredelt'],
  marinated: ['mariniert', 'vormariniert', 'marinade'],
  breaded: ['paniert', 'vorpaniert', 'panade', 'knusperpanade'],
  smoked: ['geräuchert', 'räucher', 'heißgeräuchert', 'kaltgeräuchert', 'buchenholzgeräuchert', 'smoked'],
  cured: ['gepökelt', 'pökel', 'kasseler', 'kassler'],
  sliced: ['geschnitten', 'vorgeschnitten', 'in scheiben', 'scheibletten'],
  grated: ['gerieben', 'geraspelt'],
  peeled: ['geschält'],
  inShell: ['in der schale', 'in schale'],
  vegan: ['vegan'],
  waxy: ['festkochend', 'fest kochend'],
  mainlyWaxy: ['vorwiegend festkochend', 'vorwiegend fest kochend', 'vorw festkochend', 'vorw fest kochend'],
  floury: ['mehlig'],
  spaghetti: ['spaghetti', 'spagetti'],
  penne: ['penne'],
  fusilli: ['fusilli'],
  farfalle: ['farfalle'],
  tagliatelle: ['tagliatelle'],
  macaroni: ['makkaroni', 'maccheroni', 'macaroni'],
  lasagne: ['lasagne'],
  soupPasta: ['suppennudel'],
  assorted: ['versch sorten', 'verschiedene sorten', 'verschiedenen sorten'],
};

// Words that start like a hint and are something else. They give nothing.
const OTHER = ['hühnerei', 'hirschhorn', 'wild gefangen'];

// The word after these says what the product is not.
const NEGATIONS = new Set([
  'ohne',
  'nicht',
  'nie',
  'un-',
  'kein',
  'keine',
  'keinem',
  'keinen',
  'keiner',
  'keines',
  'weder',
  'statt',
  'anstatt',
  'anstelle',
]);
// words between the negation and the word that it is about: "nicht vom Schwein"
const FILLERS = new Set([
  'vom',
  'von',
  'aus',
  'mit',
  'zum',
  'zur',
  'der',
  'die',
  'das',
  'dem',
  'den',
  'ein',
  'eine',
  'einem',
  'einen',
  'zusatz',
  'an',
  'fleisch',
  'anteile',
  'zugesetzt',
  'zugesetzte',
  'zugesetztem',
  'zugesetzten',
  'zusätzlich',
]);
// "ohne Schwein und Rind": the negation goes on to words of the same group
const JOINS = new Set(['und', 'oder', 'noch', 'sowie', ',']);
// "mit und ohne Knochen", "auch ohne": both are sold, so neither holds
const BOTH_BEFORE = new Set(['auch', 'teils', 'teilweise']);

const GROUPS: readonly (readonly Hint[])[] = [
  ['beef', 'veal', 'pork', 'lamb', 'chicken', 'turkey', 'duck', 'goose', 'game'],
  ['shoulder', 'leg', 'neck', 'loin', 'fillet', 'belly', 'breast', 'boneless'],
  ['frozen', 'raw', 'cooked', 'ownJuice', 'sugared'],
  [
    'seasoned',
    'refined',
    'marinated',
    'breaded',
    'smoked',
    'cured',
    'sliced',
    'grated',
    'peeled',
    'inShell',
    'vegan',
  ],
  ['waxy', 'mainlyWaxy', 'floury'],
  ['spaghetti', 'penne', 'fusilli', 'farfalle', 'tagliatelle', 'macaroni', 'lasagne', 'soupPasta'],
];
const groupOf = (id: Hint) => GROUPS.findIndex((group) => group.includes(id));

// A longer text is not read: the real ones have some thousand characters at most.
const MOST_TEXT = 10_000;
const MOST_TITLE = 500;

// as it stands and in NFKC, which can make a text many times longer
const tooLong = (text: string, most: number) => text.length > most || text.normalize('NFKC').length > most;

interface Entry {
  words: string[];
  exact: boolean;
  ids: Hint[];
}

const ENTRIES: Entry[] = [
  ...(Object.entries(HINTS) as [Hint, readonly string[]][]).flatMap(([id, list]) =>
    list.map((text) => entry(text, [id])),
  ),
  ...OTHER.map((text) => entry(text, [])),
];

function entry(text: string, ids: Hint[]): Entry {
  const exact = text.endsWith('$');
  return { words: (exact ? text.slice(0, -1) : text).split(' '), exact, ids };
}

// words in lower case, and "," for every mark that ends a part of a sentence
function wordsOf(text: string): string[] {
  const found =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+-?|[,;!?()\n]/gu) ?? [];
  return found.map((word) => {
    if (/^[,;!?()\n]$/.test(word)) return ',';
    return word === 'un-' ? word : word.replace(/-$/, '');
  });
}

function fits({ words, exact }: Entry, text: string[], at: number): boolean {
  return words.every((word, i) => {
    const there = text[at + i];
    // "schweinefleischfrei" is the opposite of what it starts with
    if (there === undefined || (there.includes('frei') && /.{3}frei(?:e[mnrs]?)?$/.test(there))) return false;
    return exact && i === words.length - 1 ? there === word : there.startsWith(word);
  });
}

// The longer entry wins: more words first, then more letters.
const size = (e: Entry) => e.words.length * 1000 + e.words.join('').length;

function entryAt(words: string[], at: number): Entry | undefined {
  let best: Entry | undefined;
  for (const e of ENTRIES) if ((!best || size(e) > size(best)) && fits(e, words, at)) best = e;
  return best;
}

function isBothWays(words: string[], at: number): boolean {
  if (words[at] !== 'ohne') return false;
  const before = words[at - 1] ?? '';
  if (before === 'mit' || BOTH_BEFORE.has(before)) return true;
  return ['und', 'oder', 'bzw'].includes(before) && words[at - 2] === 'mit';
}

// how many words the negation at `at` takes, 0 if there is none
function negated(words: string[], at: number): number {
  const word = words[at]!;
  const freeFrom = word === 'frei' && (words[at + 1] === 'von' || words[at + 1] === 'vom');
  if (!freeFrom && (!NEGATIONS.has(word) || words[at + 1] === 'nur')) return 0;
  let next = at + 1;
  while (FILLERS.has(words[next] ?? '')) next++;
  const first = entryAt(words, next);
  let end = next + (first?.words.length ?? 1);
  const groups = new Set(first?.ids.map(groupOf));
  while (JOINS.has(words[end] ?? '')) {
    let other = end + 1;
    while (JOINS.has(words[other] ?? '') || FILLERS.has(words[other] ?? '')) other++;
    const e = entryAt(words, other);
    if (!e || e.words[0] === 'ohne' || !(word === 'weder' || e.ids.some((id) => groups.has(groupOf(id)))))
      break;
    end = other + e.words.length;
  }
  return end - at;
}

export function findHints(texts: string[]): Hint[] {
  const found = new Set<Hint>();
  let withBones = false;
  for (const text of texts) {
    if (tooLong(text, MOST_TEXT)) continue;
    const words = wordsOf(text);
    withBones ||= words.some((word, i) => word === 'mit' && words[i + 1] === 'knochen');
    for (let at = 0; at < words.length;) {
      if (isBothWays(words, at)) {
        at += 1;
        continue;
      }
      const best = entryAt(words, at);
      if (best) {
        for (const id of best.ids) found.add(id);
        at += best.words.length;
      } else {
        at += negated(words, at) || 1;
      }
    }
  }
  if (withBones) found.delete('boneless');
  return [...found].sort();
}

const NUMBER = String.raw`\d+(?:[.,]\d+)?`;
const FAT = new RegExp(String.raw`(?<!\d)(${NUMBER})\s*%\s*fett(?:gehalt)?(?![\p{L}])`, 'giu');
const PERCENT = new RegExp(String.raw`(?<!\d)(${NUMBER})\s*%`, 'gu');
const DRY_MATTER =
  /^[\s.,;:*([]*(?:i\.?\s*(?:d\.?\s*)?t(?:r(?![\p{L}])|\.)|i(?:n|m|\.)?\s*(?:der\s*|d\.\s*)?(?:tr\.|trockenmasse))/iu;
// The only things that may follow "% Fett". Anything else may change what the number
// means ("30 % Fett reduziert"), so it is not read.
const AFTER_FAT =
  /^\s*(?:$|[,;.!)*+|/•·]|\d|\((?!\s*(?:i\b|in\b|tr))|[\r\n\u2028]|(?:im milchanteil|gekühlt|ultrahocherhitzt|pasteurisiert|homogenisiert|länger haltbar|laktosefrei)(?![\p{L}]))/iu;
// what stands before a number that is only one end of a range, one choice or a limit
const NOT_ONE_VALUE =
  /(?:\d\s*(?:-|–|—|\/|bis|oder|od\.|und)|%\s*(?:,|oder|od\.|und|\+)|(?<![\p{L}])(?:max\.?|maximal|höchstens|weniger als|unter|um|reduziert|weniger|bis(?: zu)?|trockenmasse:?|tr\.:?)|<|≤|[-−])\s*$/iu;
// a percentage that ends here is not followed by what it is a share of
const STANDS_ALONE = /^\s*(?:$|[,;.)(+/]|oder(?![\p{L}])|od\.)/iu;
const DAIRY = /(?:milch|joghurt|jogurt|kefir|sahne)(?![\p{L}])/iu;
// there a percentage usually means something else than fat
const NOT_FAT_TITLE =
  /quark|käse|kakao|schoko|protein|eiweiß|weniger|mehr|gratis|rabatt|kokos|hafer|soja|mandel|dinkel|cashew|pflanz|vegan/iu;
// what may follow the percentage of a title: nothing, a mark, a size or a price
const AFTER_TITLE_FAT = /^\s*(?:$|[,;.!)*|/(]|\d|(?:fett|gekühlt|länger haltbar|laktosefrei)(?![\p{L}]))/iu;
const MOST_DAIRY_FAT = 45;

// runs of white space as one, keeping the ends of lines
const oneSpace = (text: string) => text.replace(/\s+/g, (run) => (/[\r\n\u2028]/.test(run) ? '\n' : ' '));
// what stands shortly before a number; the patterns for it need no more
const before = (text: string, at: number) => text.slice(Math.max(0, at - 60), at);

const toNumber = (text: string) => Number(text.replace(',', '.'));
const inBounds = (value: number) => (value >= 0.1 && value <= 100 ? value : undefined);

/** The fat content in percent, only where the texts state exactly one. */
export function readFat(title: string, texts: string[]): number | undefined {
  // a part of a text could say something else than the whole, so none of it is read
  if (tooLong(title, MOST_TITLE) || texts.some((text) => tooLong(text, MOST_TEXT))) return undefined;
  const all = [title, ...texts].map((text) => oneSpace(text.normalize('NFKC')));
  const values = new Set<number>();
  let stated = false; // some "% Fett" stands there, usable or not
  for (const text of all) {
    for (const match of text.matchAll(FAT)) {
      stated = true;
      if (DRY_MATTER.test(text.slice(match.index + match[0].length))) continue;
      if (NOT_ONE_VALUE.test(before(text, match.index))) return undefined;
      if (!AFTER_FAT.test(text.slice(match.index + match[0].length))) return undefined;
      values.add(toNumber(match[1]!));
    }
  }

  if (!stated) return fromTitle(all[0]!);
  const [value, second] = values;
  if (value === undefined || second !== undefined) return undefined;
  for (const text of all) {
    // another percentage that stands alone is another variety
    for (const match of text.matchAll(PERCENT)) {
      const rest = text.slice(match.index + match[0].length);
      if (toNumber(match[1]!) !== value && STANDS_ALONE.test(rest)) return undefined;
    }
    // in a list of varieties every line must say the same
    const lines = text.split(/[\r\n\u2028]+/).filter((line) => /^\s*[*•·-]\s/.test(line));
    const withFat = lines.filter((line) => line.search(FAT) >= 0).length;
    if (withFat > 0 && withFat < lines.length) return undefined;
  }
  return inBounds(value);
}

// "Milch 3,5%": only for milk, yoghurt, kefir and cream, and only one percentage.
function fromTitle(title: string): number | undefined {
  if (!DAIRY.test(title) || NOT_FAT_TITLE.test(title)) return undefined;
  const [match, second] = title.matchAll(PERCENT);
  if (!match || second) return undefined;
  const start = before(title, match.index);
  const rest = title.slice(match.index + match[0].length);
  if (NOT_ONE_VALUE.test(start) || /–\s*$/.test(start)) return undefined;
  if (DRY_MATTER.test(rest) || !AFTER_TITLE_FAT.test(rest)) return undefined;
  const value = toNumber(match[1]!);
  return value <= MOST_DAIRY_FAT ? inBounds(value) : undefined;
}
