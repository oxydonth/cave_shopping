// Words that the matching of a printed title needs. Everything is in lower case
// and in the form `cleanTitle` leaves it. No brand names.

const set = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/).filter(Boolean));

/** The title is cut at the first of these: before it stands the product. */
export const CUT_WORDS = set('mit aus in im vom von nach für zum zur auf ohne');

/** Words beside the product that change nothing. */
export const NEUTRAL = set(`
  lose loser lose ware rot rote roter rotes roten gelb gelbe grün grüne weiß weiße weißer weißes
  jung junge junger junges neu neue gerieben geriebener geschnitten scheiben stück stk stücke
  frisch frische frischer frisches frischen deutsch deutsche deutscher deutsches regional regionale
  heimisch heimische klein kleine kleiner groß große großer fein feine feiner mild milde milder
  würzig würzige natur naturbelassen pur original klassisch klassische der die das den ein eine
  je ca bund beutel netz schale packung pack becher flasche tafel dose glas kg g gramm ml l liter
  küchenfertig tafelfertig ungeschält zart zarte saftig saftige süß süße reif reife knackig knackige
  festkochend vorwiegend mehlig mehligkochend mager magere magerer natives nativ extra kaltgepresst
  edelsüß gemahlen gemahlene getrocknet getrocknete ganz ganze ganzer ganzes ungesüßt trocken
  laktosearm premium qualität auslese unbehandelt ungespritzt passiert passierte gehackt gehackte
  stückig stückige entsteint entkernt abgetropft tiefgefroren tiefgekühlt tk haltbar länger
  pasteurisiert homogenisiert ultrahocherhitzt haltbare konserve stichfest cremig cremige
  scheibe gewürfelt braun braune bunt mix auslese griechisch griechischer griechische
  fettarm fettarme fettarmer fettarmes delikatess premium qualitäts
`);

/** What may follow the cut word without saying that it is another product. */
export const COMMON_COMPLEMENTS = [
  'im netz',
  'im beutel',
  'im bund',
  'im becher',
  'im glas',
  'in der schale',
  'im topf',
  'aus deutschland',
  'aus spanien',
  'aus italien',
  'aus den niederlanden',
  'aus der region',
  'aus heimischem anbau',
  'in bedienung',
  'in selbstbedienung',
  'im stück',
  'am stück',
  'in scheiben',
  'in eigenem saft',
  'im eigensaft',
  'im eigenen saft',
];

export const MEAT_COMPLEMENTS = [
  'vom jungbullen',
  'vom rind und schwein',
  'aus dem lachs',
  'aus dem nacken',
  'und',
  'vom rind',
  'vom schwein',
  'vom lamm',
  'vom hähnchen',
  'von der pute',
  'ohne knochen',
  'mit haut',
  'aus der keule',
  'aus der schulter',
  'vom strohschwein',
  'zum schmoren',
  'zum braten',
  'zum kurzbraten',
  'zum grillen',
];

/** Dropped from a title: where it comes from and its quality class. */
export const ORIGIN = set(`
  span ital holl niederl franz griech türk ägypt israel marokk spanisch spanische spanischer spanisches
  italienisch italienische italienischer holländisch holländische niederländische französische
  griechische deutschland spanien italien klasse kl hkl handelsklasse i ii güteklasse xxl xl
  vorteilspack vorteilspackung familienpackung sparpack
`);

export const ORGANIC = set('bio demeter naturland bioland');

/** Nothing of these is a thing we cook with. */
export const NEVER_FOOD = /panier|frittiert|gebraten|futter|\bchips\b|trinkjoghurt|fertiggericht|nuggets/;

export type State = 'marinated' | 'seasoned' | 'smoked' | 'cooked' | 'filled' | 'vegan' | 'sugared' | 'cured';

/**
 * Nobody cooks with these, whatever food their name holds: drinks and sweets.
 * No question is worth asking about them.
 */
export const NOT_COOKING =
  /secco|(?<![\p{L}])sekt|spritz|likör|aperitif|alkoholfrei|cocktail|limonade|schorle|dessert|pudding|praline|schokolade|bonbon|riegel/u;

/** Before a food in one word these only praise it: "Goldmais", "Delikatessgurken". */
export const PRAISE = set('gold delikatess premium speise tafel frisch frische qualitäts');

/** Treatment that makes another product, unless the entry expects it. */
export const STATES: Readonly<Record<State, RegExp>> = {
  marinated: /mariniert|marinade/,
  seasoned: /(?<!un)gewürzt/,
  smoked: /geräuchert|räucher/,
  cooked: /(?<!un)(gekocht|gegart)|vorgegart/,
  filled: /gefüllt/,
  vegan: /vegan|vegetarisch/,
  sugared: /(?<!un)(gezuckert|gesüßt)|in sirup/,
  cured: /gepökelt|gepöckelt/,
};

export const FROZEN = /tiefgefroren|tiefgekühlt|gefroren|tiefkühl|(?<![\p{L}])tk(?![\p{L}])/u;
export const PRESERVED =
  /(?<![\p{L}])(dose|dosen|glas|konserve)(?![\p{L}])|abtropf|(?<![\p{L}])atg(?![\p{L}])/u;

export type Species = 'beef' | 'veal' | 'pork' | 'lamb' | 'chicken' | 'turkey' | 'duck' | 'goose' | 'game';

/** Word beginnings that name the animal, also inside a title's compounds. */
export const SPECIES: Readonly<Record<Species, RegExp>> = {
  beef: /^(rind|rinder|rinds|rindfleisch|jungbulle|jungrind|färse|ochsen|beef)/,
  veal: /^(kalb|kalbs)/,
  pork: /^(schwein|jungschwein|spanferkel|strohschwein)/,
  lamb: /^lamm/,
  chicken: /^(hähnchen|hühnchen|hühner|huhn|poularde|chicken)/,
  turkey: /^(puten|pute$|truthahn)/,
  duck: /^enten|^ente$/,
  goose: /^gänse|^gans$/,
  game: /^(wild$|wildschwein|hirsch|reh)/,
};

export type Cut =
  | 'goulash'
  | 'mince'
  | 'roulade'
  | 'steak'
  | 'strips'
  | 'shoulder'
  | 'neck'
  | 'shank'
  | 'breast'
  | 'fillet'
  | 'thigh'
  | 'leg'
  | 'loin'
  | 'medallion'
  | 'hip';

/** Endings of a word that name a cut. `salmon` is pork loin, not the fish. */
export const CUTS: readonly [RegExp, Cut][] = [
  [/(medaillons?|filetmedaillons?)$/, 'medallion'],
  [/(hüftsteaks?|hüfte)$/, 'hip'],
  [/gulasch$/, 'goulash'],
  [/(hackfleisch|hack|gehacktes|mett)$/, 'mince'],
  [/rouladen?$/, 'roulade'],
  [/steaks?$/, 'steak'],
  [/geschnetzeltes$/, 'strips'],
  [/(schweinelachs|lachsbraten|lachsfleisch|lachssteaks?)$/, 'loin'],
  [/schulter$/, 'shoulder'],
  [/nacken$/, 'neck'],
  [/(haxe|haxen|stelze|stelzen)$/, 'shank'],
  [/(brustfilet|brustfilets|brust|innenfilet)$/, 'breast'],
  [/(oberschenkelfilet|oberschenkelfilets|oberkeule|oberschenkel)$/, 'thigh'],
  [/(schenkel|keule|keulen)$/, 'leg'],
  [/(filet|filets)$/, 'fillet'],
];

/** Words of a meat title beside cut and animal. */
export const MEAT_NEUTRAL = set(`
  gemischt gemischtes gemischte halb filet filets natur mager magere fleisch
  jungbullen brust ober unterfilet küchenfertig und oder dem lachs
`);
