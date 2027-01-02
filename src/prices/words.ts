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

/**
 * `NEUTRAL` helps to find the word that names the food. Only these may stand in
 * a title beside any food without making it another one.
 */
export const HARMLESS = set(`
  lose loser ware stück stk bund beutel netz schale packung pack becher flasche je ca der die das
  g kg gramm ml l liter
  jung junge junger junges neu neue frisch frische frischer frisches frischen
  deutsch deutsche deutscher deutsches regional regionale heimisch heimische
  klein kleine kleiner groß große großer fein feine feiner zart zarte saftig saftige
  reif reife knackig knackige natur naturbelassen pur original
  premium qualität auslese unbehandelt ungespritzt gold delikatess qualitäts
`);

/** What a pack text may say beside sizes; "1 I" is a litre misprinted. */
export const PACKING = set(`
  i je ca z b zb g kg gramm ml l liter stück stk er x packung pack becher beutel netz schale flasche
  bund lose topf karton schachtel tüte tray sb verpackt vakuumverpackt gewicht füllmenge einwaage
  der die im in am ab bis pro preis paar set kilo
  kl klasse handelsklasse hkl ii ursprung herkunft aus bedienung selbstbedienung theke gekühlt
`);

/** Words of a state that a food in that state may carry. */
export const STATE_WORDS: Readonly<Record<string, readonly string[]>> = {
  frozen: ['tiefgefroren', 'tiefgekühlt', 'gefroren', 'tk', 'tiefkühl', 'tiefkühlware'],
  preserved: ['im', 'in', 'der', 'dose', 'dosen', 'glas', 'konserve', 'abgetropft', 'abtropfgewicht', 'atg'],
  dry: ['getrocknet', 'getrocknete', 'trocken'],
};

const also = (ids: string, text: string): [string, string[]][] =>
  ids.split(' ').map((id) => [id, text.split(' ')]);

const SLICES = 'scheiben scheibe geschnitten';
const CHEESE = `${SLICES} gerieben geriebener mild würzig käse hartkäse schnittkäse`;
const COLD_CUT = `${SLICES} mild würzig geräuchert gekocht gegart`;
const FILLET = 'filet filets brust unterfilet';
const RAW_MEAT = 'mager magere natur küchenfertig fleisch';
const SPICE = 'gemahlen gemahlene ganz ganze';
const MILK = 'haltbar haltbare länger pasteurisiert homogenisiert ultrahocherhitzt h fettarm fettarme';

/** Words that belong to one food and not to every other. */
export const ALSO: Readonly<Record<string, readonly string[]>> = Object.fromEntries([
  ...also('onion', 'gelb gelbe weiß weiße braun braune'),
  ...also('red-onion', 'rot rote'),
  ...also('potato-waxy potato-floury', 'festkochend vorwiegend mehlig mehligkochend kochend fest'),
  ...also('bell-pepper', 'rot rote gelb gelbe grün grüne bunt bunte mix'),
  ...also('apple', 'rot rote grün grüne gelb gelbe'),
  ...also('mushrooms', 'braun braune weiß weiße'),
  ...also('tomato cherry-tomato', 'rot rote bunt bunte'),
  ...also('kidney-beans-dry kidney-beans-can red-lentils-dry', 'rot rote'),
  ...also('white-beans-dry white-beans-can', 'weiß weiße'),
  ...also('brown-lentils-dry', 'braun braune'),
  ...also('olives', 'grün grüne schwarz schwarze entsteint entkernt ohne stein'),
  ...also('sour-cherries-jar', 'entsteint entkernt'),
  ...also('tuna-can', 'naturell'),
  ...also('passata', 'passiert passierte tomaten'),
  ...also('chopped-tomatoes', 'gehackt gehackte stückig stückige geschält geschälte tomaten'),
  ...also('olive-oil rapeseed-oil sunflower-oil', 'nativ natives extra kaltgepresst'),
  ...also('mustard', 'mittelscharf scharf'),
  ...also('honey', 'flüssig cremig'),
  ...also('black-pepper', `${SPICE} schwarz schwarzer`),
  ...also('sweet-paprika', `${SPICE} edelsüß`),
  ...also(
    'caraway cumin cinnamon turmeric nutmeg bay-leaf marjoram thyme oregano juniper cardamom sumac golpar advieh',
    SPICE,
  ),
  ...also('egg', 'm größe freilandhaltung bodenhaltung'),
  ...also('milk-1-5 milk-3-5', MILK),
  ...also(
    'yoghurt-1-5 yoghurt-3-5 greek-yoghurt',
    'stichfest cremig cremige mild milde griechisch griechischer griechische fettarm fettarmer fettarmes',
  ),
  ...also('quark-low-fat', 'mager magere magerstufe'),
  ...also('cream', 'süße'),
  ...also('butter', 'mildgesäuerte süßrahm'),
  ...also('gouda emmental mountain-cheese parmesan', CHEESE),
  ...also('mozzarella feta', 'käse'),
  ...also('salami ham-cooked chicken-breast-sliced smoked-salmon', COLD_CUT),
  ...also('bacon', `${COLD_CUT} gewürfelt`),
  ...also('wiener-sausage bratwurst', 'würstchen mild würzig'),
  ...also('salmon-fillet', 'haut'),
  ...also(
    'beef-mince mixed-mince lamb-mince beef-stewing beef-roulade beef-rump lamb-shoulder lamb-shank pork-shoulder pork-loin pork-neck pork-tenderloin pork-leg-roast chicken-breast chicken-thigh chicken-whole turkey-breast kassler',
    RAW_MEAT,
  ),
  // "Lachs" is the loin of a pig, a fillet beside mince is a second piece
  ...also('pork-loin kassler', `${RAW_MEAT} lachs`),
  ...also('chicken-breast turkey-breast pork-tenderloin chicken-thigh', `${RAW_MEAT} ${FILLET}`),
  ...also('mixed-mince', `${RAW_MEAT} gemischt gemischtes gemischte`),
]);

/** What may follow the cut word without saying that it is another product. */
export const COMMON_COMPLEMENTS = [
  'im netz',
  'im beutel',
  'im bund',
  'im becher',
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
];

export const MEAT_COMPLEMENTS = [
  'ohne knochen',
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
  /secco|(?<![\p{L}])sekt|pizza|flammkuchen|sandwich|burger|spritz|likör|aperitif|alkoholfrei|cocktail|limonade|schorle|dessert|pudding|praline|schokolade|bonbon|riegel/u;

/** Before a food in one word these only praise it: "Goldmais", "Delikatessgurken". */
export const PRAISE = set('gold delikatess premium speise frisch frische qualitäts');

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

/** Phrases for the meat of one animal, or of the two of mixed mince. */
export const ANIMAL_PHRASES: Readonly<Record<string, readonly string[]>> = {
  beef: ['vom rind', 'vom jungbullen'],
  pork: ['vom schwein', 'vom strohschwein'],
  lamb: ['vom lamm'],
  chicken: ['vom hähnchen'],
  turkey: ['von der pute'],
  'beef+pork': ['vom rind und schwein', 'rind und schwein', 'rinder- und', 'rind- und', 'halb und halb'],
};

/** Phrases that belong to one food. */
export const FOOD_PHRASES: Readonly<Record<string, readonly string[]>> = {
  onion: ['suppen- und'],
  'potato-waxy': ['suppen- und'],
  'potato-floury': ['suppen- und'],
  spaghetti: ['spaghetti oder penne'],
  'short-pasta': ['spaghetti oder penne'],
  'pork-loin': ['aus dem lachs'],
  kassler: ['aus dem lachs', 'aus dem nacken'],
  'pork-neck': ['aus dem nacken'],
  'pork-shoulder': ['aus der schulter'],
  'lamb-shoulder': ['aus der schulter'],
  'pork-leg-roast': ['aus der keule'],
  'chicken-thigh': ['aus der keule', 'mit haut'],
  'salmon-fillet': ['mit haut'],
};
