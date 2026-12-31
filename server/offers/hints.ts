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

const NEGATIONS = new Set(['ohne', 'nicht', 'un-']);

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

function wordsOf(text: string): string[] {
  const found =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+-?/gu) ?? [];
  return found.map((word) => (word === 'un-' ? word : word.replace(/-$/, '')));
}

function fits({ words, exact }: Entry, text: string[], at: number): boolean {
  return words.every((word, i) => {
    const there = text[at + i];
    if (there === undefined) return false;
    return exact && i === words.length - 1 ? there === word : there.startsWith(word);
  });
}

// The longer entry wins: more words first, then more letters.
const size = (e: Entry) => e.words.length * 1000 + e.words.join('').length;

export function findHints(texts: string[]): Hint[] {
  const found = new Set<Hint>();
  for (const text of texts) {
    const words = wordsOf(text);
    for (let at = 0; at < words.length;) {
      let best: Entry | undefined;
      for (const e of ENTRIES) if ((!best || size(e) > size(best)) && fits(e, words, at)) best = e;
      if (best) {
        for (const id of best.ids) found.add(id);
        at += best.words.length;
      } else {
        // the word after "ohne" or "nicht" says what the product is not
        at += NEGATIONS.has(words[at]!) ? 2 : 1;
      }
    }
  }
  return [...found].sort();
}

const NUMBER = String.raw`\d+(?:[.,]\d+)?`;
const FAT = new RegExp(String.raw`(${NUMBER})\s*%\s*fett(?:gehalt)?(?![\p{L}])`, 'giu');
const PERCENT = new RegExp(String.raw`(${NUMBER})\s*%`, 'gu');
const DRY_MATTER =
  /^\.?\s*(?:i\.?\s*(?:d\.?\s*)?tr(?![\p{L}])|i(?:n|\.)?\s*(?:der\s*|d\.\s*)?(?:tr\.|trockenmasse))/iu;
// what stands before a number that is only one end of a range, one choice or a limit
const NOT_ONE_VALUE =
  /(?:\d\s*(?:-|–|—|\/|bis|oder|od\.|und)|%\s*(?:,|oder|od\.|und|\+)|(?<![\p{L}])(?:max\.?|maximal|höchstens|weniger als|unter|bis(?: zu)?)|<|≤)\s*$/iu;
// a percentage that ends here is not followed by what it is a share of
const STANDS_ALONE = /^\s*(?:$|[,;.)(+/]|oder(?![\p{L}])|od\.)/iu;
const DAIRY = /(?:milch|joghurt|jogurt|kefir|sahne)(?![\p{L}])/iu;
// there a percentage usually means something else than fat
const NOT_FAT_TITLE = /quark|käse|kakao|schoko|protein|eiweiß|weniger|mehr|gratis|rabatt/iu;

const toNumber = (text: string) => Number(text.replace(',', '.'));
const inBounds = (value: number) => (value >= 0.1 && value <= 100 ? value : undefined);

/** The fat content in percent, only where the texts state exactly one. */
export function readFat(title: string, texts: string[]): number | undefined {
  const all = [title, ...texts].map((text) => text.normalize('NFKC'));
  const values = new Set<number>();
  let stated = false; // some "% Fett" stands there, usable or not
  for (const text of all) {
    for (const match of text.matchAll(FAT)) {
      stated = true;
      if (DRY_MATTER.test(text.slice(match.index + match[0].length))) continue;
      if (NOT_ONE_VALUE.test(text.slice(0, match.index))) return undefined;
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
  const before = title.slice(0, match.index);
  const rest = title.slice(match.index + match[0].length);
  if (NOT_ONE_VALUE.test(before) || /[-–]\s*$/.test(before)) return undefined;
  if (DRY_MATTER.test(rest) || /^\s*(?:i\.|in\s|frucht)/iu.test(rest)) return undefined;
  return inBounds(toNumber(match[1]!));
}
