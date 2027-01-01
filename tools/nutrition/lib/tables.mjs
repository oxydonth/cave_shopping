// The tables of docs/plans/WP-2.md that the build holds the seeds against. They
// are written here a second time on purpose: a slip in a seed does not pass.

const list = (text) => text.split(/\s+/).filter(Boolean);

/** Ids by the labels they carry; every other id has none. */
export const LABEL_GROUPS = [
  [
    ['pork', 'meat'],
    list(
      `mixed-mince pork-shoulder pork-loin pork-neck wiener-sausage red-cabbage-jar pork-tenderloin pork-leg-roast`,
    ),
  ],
  [['pork', 'meat', 'gluten', 'lactose'], list(`kassler bacon ham-cooked kale-frozen salami`)],
  [['pork', 'meat', 'gluten', 'lactose', 'egg'], list(`bratwurst`)],
  [
    ['meat'],
    list(
      `beef-mince lamb-mince beef-stewing beef-roulade lamb-shoulder lamb-shank chicken-breast chicken-thigh chicken-whole turkey-breast beef-rump`,
    ),
  ],
  [['meat', 'gluten', 'lactose'], list(`chicken-breast-sliced`)],
  [['fish'], list(`salmon-fillet trout smoked-salmon tuna-can saithe-frozen prawns-frozen`)],
  [['nuts'], list(`peanut-butter walnuts almonds pistachio-slivers almond-slivers`)],
  [
    ['gluten'],
    list(
      `wholemeal-bread wheat-roll oat-drink short-pasta pearl-barley wheat-flour semolina rolled-oats advieh couscous`,
    ),
  ],
  [['gluten', 'lactose'], list(`mixed-rye-bread lavash breadcrumbs vegetable-broth-powder kashk`)],
  [['gluten', 'lactose', 'egg'], list(`flatbread spaetzle-fresh potato-dumpling-dough`)],
  [['gluten', 'lactose', 'alcohol'], list(`toast-bread`)],
  [['gluten', 'egg'], list(`spaghetti egg-noodles reshteh`)],
  [['gluten', 'alcohol'], list(`beer`)],
  [
    ['lactose'],
    list(
      `milk-1-5 milk-3-5 yoghurt-1-5 yoghurt-3-5 greek-yoghurt quark-low-fat cream sour-cream creme-fraiche butter parmesan feta mozzarella cream-cheese ghee peas-frozen spinach-frozen green-beans-frozen broad-beans-frozen milk-1-5-lactose-free milk-3-5-lactose-free yoghurt-1-5-lactose-free yoghurt-3-5-lactose-free greek-yoghurt-lactose-free quark-low-fat-lactose-free cream-lactose-free sour-cream-lactose-free creme-fraiche-lactose-free butter-lactose-free mozzarella-lactose-free cream-cheese-lactose-free skyr cottage-cheese`,
    ),
  ],
  [['lactose', 'egg'], list(`gouda emmental mountain-cheese`)],
  [['egg'], list(`egg mayonnaise`)],
  [['alcohol'], list(`white-wine red-wine verjuice rose-water`)],
];

/** Groups with little lactose, and the lactose-free products: docs/plans/lactose-free.md. */
export const LACTOSE = {
  butter: list('butter ghee'),
  ripened: list('parmesan emmental gouda mountain-cheese'),
  hidden: list(
    `mixed-rye-bread toast-bread flatbread lavash breadcrumbs spaetzle-fresh potato-dumpling-dough peas-frozen spinach-frozen broad-beans-frozen kale-frozen green-beans-frozen vegetable-broth-powder kassler bacon ham-cooked bratwurst chicken-breast-sliced salami`,
  ),
  free: list(
    `milk-1-5-lactose-free milk-3-5-lactose-free yoghurt-1-5-lactose-free yoghurt-3-5-lactose-free greek-yoghurt-lactose-free quark-low-fat-lactose-free cream-lactose-free sour-cream-lactose-free creme-fraiche-lactose-free butter-lactose-free mozzarella-lactose-free cream-cheese-lactose-free`,
  ),
};

export const expectedLabels = (id) => LABEL_GROUPS.find(([, ids]) => ids.includes(id))?.[0] ?? [];

/**
 * Bought dry and steeped, never eaten: they count as nothing. An exception to the
 * nutrition table, for these ids only.
 */
export const INFUSIONS = ['black-tea'];

/** Sold ready, and often heated again at home: a row cooked once more is another food. */
export const FINISHED_AT_HOME = [
  'bacon',
  'bratwurst',
  'ham-cooked',
  'kassler',
  'smoked-salmon',
  'wiener-sausage',
];

/** The findings a match can excuse, each by its own name and with a reason. */
export const EXCUSABLE = ['balance', 'other-energy', 'cooked', 'raw-word', 'water'];

/** What each name must say the food is without. */
export const WITHOUT = Object.fromEntries(
  [
    [['milk'], list('wholemeal-bread wheat-roll cocoa mayonnaise')],
    [['milk', 'gluten'], ['wiener-sausage']],
    [['egg'], list('short-pasta parmesan')],
    [['gluten'], ['baking-powder']],
    [['wine'], list('mustard sauerkraut red-cabbage-jar')],
  ].flatMap(([what, ids]) => ids.map((id) => [id, what])),
);

/** The word in each language, and the label a "without" name must not have. */
export const WITHOUT_WORDS = {
  milk: { de: 'Milch', en: 'milk', label: 'lactose' },
  egg: { de: 'Ei', en: 'egg', label: 'egg' },
  gluten: { de: 'Gluten', en: 'gluten', label: 'gluten' },
  wine: { de: 'Wein', en: 'wine', label: 'alcohol' },
  alcohol: { de: 'Alkohol', en: 'alcohol', label: 'alcohol' },
};

export const FAMILY_MEMBERS = {
  onion: list('onion red-onion spring-onion'),
  tomato: list('tomato cherry-tomato chopped-tomatoes passata tomato-paste'),
  potato: list('potato-waxy potato-floury'),
  'green-beans': list('green-beans green-beans-frozen'),
  'broad-beans': list('broad-beans-frozen broad-beans-dry'),
  spinach: list('spinach spinach-frozen'),
  'red-cabbage': list('red-cabbage red-cabbage-jar'),
  chilli: list('chilli chilli-flakes'),
  dill: list('dill dried-dill'),
  mint: list('mint dried-mint'),
  apple: list('apple apple-sauce'),
  'kidney-beans': list('kidney-beans-dry kidney-beans-can'),
  'white-beans': list('white-beans-dry white-beans-can'),
  chickpeas: list('chickpeas-dry chickpeas-can'),
  lentils: list('brown-lentils-dry red-lentils-dry'),
  rice: list('basmati-rice parboiled-rice round-rice'),
  pasta: list('spaghetti short-pasta egg-noodles'),
  flatbread: list('flatbread lavash'),
  almonds: list('almonds almond-slivers'),
  sesame: list('sesame tahini'),
  milk: list('milk-1-5 milk-1-5-lactose-free milk-3-5 milk-3-5-lactose-free'),
  yoghurt: list(
    'yoghurt-1-5 yoghurt-1-5-lactose-free yoghurt-3-5 yoghurt-3-5-lactose-free greek-yoghurt greek-yoghurt-lactose-free',
  ),
  beef: list('beef-mince beef-stewing beef-roulade mixed-mince beef-rump'),
  lamb: list('lamb-mince lamb-shoulder lamb-shank'),
  chicken: list('chicken-breast chicken-breast-sliced chicken-thigh chicken-whole'),
  salmon: list('salmon-fillet smoked-salmon'),
  celery: list('celery celeriac'),
};

export const MINCE = list('beef-mince mixed-mince lamb-mince');
export const POULTRY = list('chicken-breast chicken-thigh chicken-whole turkey-breast');
const FRESH_FISH = list('salmon-fillet trout');
/**
 * Sold cured, often uncooked: cooked through at home like raw meat, though the
 * values are those of the ready cut, and it keeps longer than fresh meat.
 */
export const CURED_RAW = ['kassler'];
export const CURED_RAW_LIMITS = [3, 7];

export const RAW_ANIMAL = [
  ...CURED_RAW,
  ...MINCE,
  ...list(
    'beef-stewing beef-roulade lamb-shoulder lamb-shank pork-shoulder pork-loin pork-neck pork-tenderloin pork-leg-roast beef-rump',
  ),
  ...POULTRY,
  ...FRESH_FISH,
  ...list('saithe-frozen prawns-frozen'),
];
/** Days `closed` that are fixed, not only limited. */
export const FIXED_CLOSED = Object.fromEntries([
  ...[...MINCE, ...FRESH_FISH].map((id) => [id, 1]),
  ...POULTRY.map((id) => [id, 2]),
]);

export const PIECE_STEPS = {
  egg: 1,
  bratwurst: 1,
  'wiener-sausage': 1,
  trout: 1,
  'chicken-whole': 1,
  'dried-lime': 1,
  'wheat-roll': 0.5,
};

/** Longest time in a home freezer. An id that is not here is not for freezing. */
export const FREEZE_DAYS = Object.fromEntries(
  [
    [
      60,
      [
        ...MINCE,
        ...list(`kassler bacon ham-cooked chicken-breast-sliced bratwurst wiener-sausage smoked-salmon
          salmon-fillet trout mixed-rye-bread wholemeal-bread toast-bread wheat-roll flatbread lavash`),
      ],
    ],
    [
      180,
      [
        ...POULTRY,
        ...list(`beef-stewing beef-roulade lamb-shoulder lamb-shank pork-shoulder pork-loin pork-neck pork-tenderloin pork-leg-roast beef-rump butter butter-lactose-free
          parsley dill chives coriander-leaf mint chilli spinach green-beans`),
      ],
    ],
  ].flatMap(([days, ids]) => ids.map((id) => [id, days])),
);

export const LIQUIDS = list(`milk-1-5 milk-3-5 oat-drink cream rapeseed-oil olive-oil sunflower-oil
  wine-vinegar white-wine red-wine beer rose-water verjuice kashk pomegranate-molasses
  milk-1-5-lactose-free milk-3-5-lactose-free cream-lactose-free`);

/** `keepsDays.closed` by aisle; other aisles 60 to 730. */
export const CLOSED_LIMITS = {
  meat: [1, 30],
  fish: [1, 14],
  bakery: [2, 14],
  produce: [2, 90],
  dairy: [5, 90],
  frozen: [90, 365],
};
export const RAW_ANIMAL_LIMITS = [1, 3];
