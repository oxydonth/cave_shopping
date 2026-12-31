// privacy: sample-data
// 57 invented foods and 67 recipes for tests, shaped after the drafts in docs/plans/WP-3.md but
// with fewer foods. All values are rough guesses and must never be shown or shipped.
import type { Id, Ingredient, Label, Recipe, Slot } from '../../domain/types.ts';

// id aisle kcal protein fat carbs edibleShare keeps:closed/opened/frozen packs, then options.
// "loose" goods are sold by the piece.
const FOODS = `
onion produce 32 1.2 0.2 6.3 0.9 30/7/- - piece=100 loose
leek produce 29 2 0.1 5 0.8 7/4/- - piece=250 loose
potato-waxy produce 73 2 0.4 15.3 0.8 21/21/- - piece=120 loose family=potato
potato-floury produce 73 2 0.4 15.3 0.8 21/21/- - piece=120 loose family=potato
carrot produce 39 .8 0.2 8.5 0.85 21/14/- - piece=100 loose
celeriac produce 27 1.5 0.1 5 0.75 14/7/- - piece=700 loose
white-cabbage produce 25 1.3 0.1 4.7 0.8 21/10/- 1500
lettuce produce 14 1.2 0.1 2.1 0.8 4/2/- 300
cucumber produce 13 .6 0.1 2.4 0.95 7/3/- - piece=400 loose
tomato produce 19 1 0.1 3.5 0.95 7/3/- - piece=100 loose family=tomato
bell-pepper produce 30 1 0.1 6.3 0.8 8/4/- - piece=180 loose
aubergine produce 20 1 0.1 3.8 0.9 7/3/- - piece=300 loose
mushrooms produce 20 3 0 2 0.95 5/3/- 400
radish produce 15 1 0.1 2.5 0.9 5/3/- 200
parsley produce 45 4 0.2 6.8 0.8 4/2/180 40
coriander-leaf produce 25 2.5 0.1 3.5 0.8 4/2/180 30
dill produce 45 3.5 0.2 7.3 0.8 4/2/180 25
chives produce 30 3.5 0.1 3.8 1 4/2/180 25
apple produce 54 .3 0.3 12.5 0.9 28/3/- - piece=200 loose
banana produce 92 1.1 0.5 20.8 0.65 6/2/- - piece=180 loose
mixed-rye-bread bakery 220 6.5 1.1 46 1 5/4/60 500,1000 labels=gluten
wheat-roll bakery 270 9 1.3 55.6 1 2/2/60 - piece=60 step=0.5 loose labels=gluten
flatbread bakery 270 9 1.3 55.6 1 5/3/60 300 labels=gluten
beef-mince meat 215 20 12 6.8 1 1/1/60 400,800 cooked=0.81 rawAnimal family=beef labels=meat
beef-stewing meat 130 21 4.1 2.3 1 3/2/180 500 rawAnimal family=beef labels=meat
ham-cooked meat 110 20 2.7 1.4 1 14/4/60 150 labels=meat+pork
chicken-breast meat 105 23 1.2 0.6 1 2/1/180 400,600 cooked=0.8 rawAnimal family=chicken labels=meat
chicken-thigh meat 170 18 8.7 4.9 1 2/1/180 600 rawAnimal family=chicken labels=meat
egg dairy 137 12 7.9 4.5 0.9 21/21/- 580 piece=60 step=1 labels=egg
milk-1-5 dairy 48 3.4 3.1 1.6 1 8/4/- 1030 labels=lactose
yoghurt-3-5 dairy 65 3.8 4.4 2.5 1 14/4/- 500,1000 labels=lactose
quark-low-fat dairy 67 12 1.7 0.9 1 14/4/- 250,500 labels=lactose
sour-cream dairy 190 3 15.8 8.9 1 14/4/- 200 labels=lactose
butter dairy 740 .7 65.5 36.9 1 30/21/180 250 labels=lactose
emmental dairy 380 28 23.8 13.4 1 30/10/- 250 labels=lactose
feta dairy 270 16 18.3 10.3 1 60/5/- 200 labels=lactose
basmati-rice grains 350 8 1.8 75.5 1 700/300/- 1000 cooked=2.98 family=rice
parboiled-rice grains 350 7 1.8 76.5 1 700/300/- 1000 cooked=2.9 family=rice
short-pasta grains 355 12.5 1.7 72.4 1 700/300/- 500 cooked=2.1 labels=gluten
brown-lentils-dry grains 325 24 1.3 54.3 1 700/300/- 500 cooked=2.73
chickpeas-can cans 120 7 0.5 21.9 1 700/3/- 265
kidney-beans-can cans 100 7 0.4 17.1 1 700/3/- 255
chopped-tomatoes cans 22 1.2 0.1 4.1 1 700/3/- 400 family=tomato
gherkins cans 15 .8 0.1 2.7 1 700/30/- 360
white-beans-can cans 95 7 0.4 15.8 1 700/3/- 240,480
breadcrumbs baking 355 11 1.7 73.9 1 300/90/- 400 labels=gluten
rolled-oats breakfast 368 13 1.8 75 1 300/180/- 500 labels=gluten
peanut-butter breakfast 620 25 46.2 26 1 300/90/- 350 labels=nuts
walnuts nuts 690 16 55.6 31.4 1 180/90/- 200 labels=nuts
almonds nuts 600 24 44.8 25.2 1 300/180/- 200 labels=nuts
raisins nuts 300 2.5 25.8 14.4 1 300/180/- 250
pumpkin-seeds nuts 560 30 39.1 22 1 300/90/- 200
rapeseed-oil oils 884 0 78.6 44.2 1 300/180/- 920
peas-frozen frozen 75 6 0.3 12.1 1 180/90/- 750 cooked=0.89
spinach-frozen frozen 25 3 0.1 3 1 180/90/- 750 cooked=0.84
berries-frozen frozen 45 1 0.2 9.8 1 180/90/- 500
saithe-frozen frozen 77 17 0.8 0.4 1 180/90/- 400 cooked=0.8 rawAnimal labels=fish
`;

// id cuisine slots minutes:active/total keeps:days, f = can be frozen | items for two servings,
// r = raw, p = added on the plate
const RECIPES = `
linseneintopf german DL 20/50 3f | potato-waxy 250, carrot 150, brown-lentils-dry 140, leek 100, mixed-rye-bread 100 p, celeriac 80, onion 80, rapeseed-oil 20
kartoffelsuppe german DL 20/45 3 | potato-floury 500, carrot 150, celeriac 120, leek 120, mixed-rye-bread 120 p, egg 108 p, onion 80, sour-cream 60 rp, butter 18, chives 10 rp
wirsingpfanne-hack german DL 25/45 2f | white-cabbage 450, potato-waxy 450, beef-mince 250, onion 100, sour-cream 80, rapeseed-oil 12
frikadellen-kohlrabi german DL 35/50 2f | potato-waxy 420, carrot 350, beef-mince 260, milk-1-5 120, onion 70, egg 54, breadcrumbs 25, rapeseed-oil 15, butter 10, parsley 10 rp
koenigsberger-klopse german DL 35/55 2f | potato-waxy 500, beef-mince 260, milk-1-5 200, carrot 200, onion 80, egg 54, breadcrumbs 25, butter 20
gefuellte-paprika german DL 25/70 1f | bell-pepper 400, chopped-tomatoes 300, beef-mince 220, parboiled-rice 120, onion 100, yoghurt-3-5 100 rp, rapeseed-oil 12
rindergulasch german DL 25/130 3f | beef-stewing 300, onion 300, bell-pepper 200, short-pasta 150, rapeseed-oil 18
senfeier german DL 20/25 1 | potato-waxy 550, milk-1-5 300, egg 216, lettuce 120 rp, butter 20, rapeseed-oil 8
spinat-ei-kartoffeln german DL 20/25 1 | potato-waxy 580, spinach-frozen 400, egg 216, milk-1-5 100, onion 60, rapeseed-oil 14, butter 12
pellkartoffeln-quark german DL 15/35 1 | potato-waxy 720, quark-low-fat 500 r, cucumber 100 rp, yoghurt-3-5 50 r, radish 50 rp, onion 40 rp, rapeseed-oil 24, chives 20 r
nudelauflauf-gemuese german DL 20/55 3f | chopped-tomatoes 300, aubergine 250, bell-pepper 200, short-pasta 160, milk-1-5 100, onion 80, emmental 70, egg 54, rapeseed-oil 10
seelachs-dillsosse german DL 15/25 1 | potato-waxy 620, saithe-frozen 390, milk-1-5 200, carrot 150, butter 22, dill 20
ofenfisch-kartoffelsalat german DL 25/45 1 | potato-waxy 600, saithe-frozen 350, cucumber 250 r, egg 54, breadcrumbs 50, onion 50, rapeseed-oil 28, dill 10 rp
huehnerfrikassee german DL 25/45 1f | chicken-breast 300, mushrooms 200, peas-frozen 150, carrot 150, milk-1-5 150, parboiled-rice 140, butter 22
ofenhaehnchen-wurzelgemuese german DL 15/60 2 | potato-waxy 520, chicken-thigh 350, carrot 200, celeriac 150, onion 150, rapeseed-oil 22
putengeschnetzeltes german DL 20/25 2f | chicken-breast 300, mushrooms 300, short-pasta 160, onion 100, sour-cream 100, rapeseed-oil 15, parsley 10 rp
haehnchenschnitzel-krautsalat german DL 30/45 2f | potato-waxy 400, white-cabbage 350 r, chicken-breast 300, carrot 100 r, egg 54, breadcrumbs 50, rapeseed-oil 30
bauernfruehstueck german DL 20/25 1 | potato-waxy 600, egg 216, tomato 200 rp, gherkins 120 p, onion 100, ham-cooked 80, milk-1-5 40, rapeseed-oil 24, chives 10 rp
strammer-max german DL 10/10 0 | mixed-rye-bread 240, egg 216, tomato 200 rp, ham-cooked 120, gherkins 120 p, butter 15 r, rapeseed-oil 8, chives 5 rp
nudelsalat-erbsen-ei german DL 20/25 2 | peas-frozen 200, short-pasta 170, egg 162 p, yoghurt-3-5 150 r, carrot 100, gherkins 100 p, rapeseed-oil 15, chives 10 rp
bratkartoffeln-spiegelei german DL 25/25 1 | potato-waxy 800, egg 216 p, gherkins 150 p, onion 120, rapeseed-oil 28
bohneneintopf-weisse-bohnen german DL 15/30 3f | potato-waxy 500, white-beans-can 480, carrot 200, onion 120, rapeseed-oil 24
kartoffelgulasch-bohnen german DL 15/30 3f | potato-waxy 600, kidney-beans-can 510, onion 250, rapeseed-oil 20
weisskohl-moehren-reis german DL 20/30 1 | white-cabbage 350, egg 216 p, carrot 150, parboiled-rice 140, onion 100, rapeseed-oil 24
ghormeh-sabzi persian DL 40/180 1f | beef-stewing 220, onion 150, basmati-rice 130, kidney-beans-can 120, parsley 120, leek 120, spinach-frozen 100, coriander-leaf 60, rapeseed-oil 28
khoresh-gheymeh persian DL 30/120 1f | potato-waxy 250 p, beef-stewing 200, onion 150, basmati-rice 130, brown-lentils-dry 60, rapeseed-oil 26
fesenjan persian DL 25/120 1f | chicken-thigh 250, onion 150, basmati-rice 120, walnuts 80, rapeseed-oil 10
zereshk-polo-ba-morgh persian DL 35/90 1f | chicken-thigh 300, basmati-rice 150, cucumber 150 rp, onion 150, rapeseed-oil 26
adas-polo persian DL 25/90 1f | yoghurt-3-5 200 rp, onion 150, basmati-rice 130, beef-mince 120, brown-lentils-dry 70, raisins 30 p, rapeseed-oil 18
loobia-polo persian DL 30/90 1f | peas-frozen 300, beef-mince 180, onion 150, basmati-rice 140, tomato 100 rp, cucumber 100 rp, rapeseed-oil 24
sabzi-polo-ba-mahi persian DL 35/85 1 | saithe-frozen 350, basmati-rice 150, parsley 50, coriander-leaf 40, dill 30, chives 30, rapeseed-oil 28
kalam-polo persian DL 35/90 1f | white-cabbage 300, beef-mince 200, cucumber 150 rp, onion 150, basmati-rice 140, tomato 100 rp, dill 20, parsley 20, rapeseed-oil 20
estamboli-polo persian DL 25/60 1f | chopped-tomatoes 300, potato-waxy 250, onion 150, basmati-rice 140, beef-mince 140, cucumber 100 rp, rapeseed-oil 20
tahchin-morgh persian DL 35/120 1f | chicken-breast 250, yoghurt-3-5 180, basmati-rice 150, cucumber 150 rp, onion 150, egg 108, tomato 100 rp, rapeseed-oil 22
khoresh-bademjan persian DL 30/120 1f | aubergine 400, beef-stewing 220, chopped-tomatoes 200, onion 150, basmati-rice 130, rapeseed-oil 32
ash-reshteh persian DL 35/90 2 | spinach-frozen 250, chickpeas-can 150, onion 150, kidney-beans-can 120, leek 100, parsley 60, brown-lentils-dry 50, coriander-leaf 40, rapeseed-oil 24
adasi persian BL 10/45 3f | brown-lentils-dry 130, potato-floury 120, onion 120, flatbread 120 p, rapeseed-oil 14
khorak-e-loobia persian DL 15/25 3f | kidney-beans-can 500, mushrooms 200, flatbread 150 p, onion 150, rapeseed-oil 20
abgoosht persian DL 20/160 2f | potato-floury 250, beef-stewing 240, chickpeas-can 150, tomato 150, onion 150, white-beans-can 120, flatbread 120 p, radish 80 rp, rapeseed-oil 5
joojeh-kabab persian DL 25/75 1f | chicken-breast 350, tomato 250 p, basmati-rice 150, onion 150, rapeseed-oil 26
kotlet persian DL 35/50 2f | potato-floury 280, beef-mince 220, tomato 200 rp, flatbread 120 p, gherkins 100 p, onion 80, egg 54, rapeseed-oil 24, parsley 15 rp
kabab-tabei persian DL 20/25 1 | tomato 350, beef-mince 280, flatbread 160 p, onion 100, radish 80 rp, parsley 15 rp, rapeseed-oil 10
kuku-sabzi persian DL 25/50 2f | egg 270, yoghurt-3-5 150 rp, flatbread 120 p, parsley 80, radish 80 rp, coriander-leaf 50, dill 40, chives 40, rapeseed-oil 22, walnuts 20
kuku-sibzamini persian DL 25/50 2f | potato-floury 450, tomato 200 rp, egg 162, cucumber 150 rp, yoghurt-3-5 150 rp, flatbread 100 p, onion 80, rapeseed-oil 26
mirza-ghasemi persian DL 20/60 2 | aubergine 600, tomato 250, egg 162, flatbread 140 p, yoghurt-3-5 100 rp, rapeseed-oil 26
nargesi-esfenaj persian DL 15/25 1 | spinach-frozen 450, egg 216, onion 200, yoghurt-3-5 150 rp, flatbread 140 p, rapeseed-oil 20
omlet-gojeh-farangi persian BLD 15/15 0 | tomato 400, egg 216, flatbread 220, radish 60 rp, rapeseed-oil 20
eshkeneh persian DL 15/25 1 | onion 300, potato-waxy 300, egg 216, flatbread 160 p, rapeseed-oil 24
dal-adas persian DL 15/30 1f | potato-waxy 200, onion 150, brown-lentils-dry 130, basmati-rice 110, rapeseed-oil 22
pamador persian DL 15/30 1 | chopped-tomatoes 500, egg 216, basmati-rice 140, rapeseed-oil 22
overnight-oats-beeren other BS 10/10 2 | yoghurt-3-5 250 r, berries-frozen 200 p, milk-1-5 150 r, rolled-oats 110 r, pumpkin-seeds 20 rp
quark-obst-kerne other BS 10/10 1 | quark-low-fat 400 r, berries-frozen 200 p, banana 160 rp, milk-1-5 60 r, pumpkin-seeds 40 rp
brot-kaese-paprika other BLS 5/5 0 | bell-pepper 300 rp, mixed-rye-bread 220, emmental 80 r, quark-low-fat 80 r
nan-panir-sabzi other BLS 5/5 0 | cucumber 200 rp, flatbread 160, tomato 150 rp, feta 100 r, radish 60 rp, walnuts 20 rp, parsley 10 r
haferbrei-apfel-walnuss other B 10/10 0 | milk-1-5 400, apple 250 rp, rolled-oats 110, walnuts 25 rp
brot-ei-gurke other BL 12/12 0 | mixed-rye-bread 240, egg 216, cucumber 200 rp, chives 5 rp
broetchen-quark-marmelade other B 5/5 0 | quark-low-fat 300 r, apple 200 rp, wheat-roll 180
joghurt-banane-mandeln other BS 5/5 0 | yoghurt-3-5 500 r, banana 240 rp, almonds 40 rp
yeralma-yumurta other B 10/25 1 | potato-waxy 450, egg 216, rapeseed-oil 14
mast-o-khiar other S 5/5 1 | yoghurt-3-5 360 r, cucumber 140 r, raisins 30 rp
khorma-gerdu other S 3/3 0 | walnuts 30 r
gemuesesticks-kraeuterquark other S 10/10 1 | quark-low-fat 250 r, carrot 150 r, carrot 100 rp, bell-pepper 80 rp, chives 10 r, rapeseed-oil 10
obst-nuesse other S 3/3 0 | apple 450 rp, almonds 30 r
apfel-erdnussmus other S 3/3 0 | apple 360 r, peanut-butter 40
kakao-banane other S 5/5 0 | milk-1-5 400 r, banana 200 r
ei-rohkost other S 12/12 1 | egg 216, cucumber 200 rp, radish 100 rp
kichererbsen-paprika other S 5/35 1 | chickpeas-can 265, rapeseed-oil 10
`;

const lines = (table: string) => table.trim().split('\n');

function food(line: string): Ingredient {
  const [id, aisle, kcal, protein, fat, carbs, edibleShare, keeps, packs, ...options] = line.split(' ') as [
    ...string[],
  ] as string[];
  const [closed, opened, frozen] = keeps!.split('/');
  const option = (name: string) => options.find((o) => o.startsWith(name + '='))?.slice(name.length + 1);
  const number = (name: string) => (option(name) === undefined ? undefined : Number(option(name)));
  const gramsPerPiece = number('piece');
  return {
    id: id!,
    name: { de: id!, en: id! },
    source: { kind: 'other', ref: 'invented' },
    per100g: { kcal: +kcal!, protein: +protein!, fat: +fat!, carbs: +carbs!, fibre: 0, alcohol: 0 },
    edibleShare: +edibleShare!,
    ...(gramsPerPiece && { gramsPerPiece }),
    ...(option('step') && { pieceStep: number('step')! }),
    ...(option('cooked') && { cookedFactor: number('cooked')! }),
    packs: options.includes('loose')
      ? [{ grams: gramsPerPiece!, label: 'lose' }]
      : packs!.split(',').map((grams) => ({ grams: +grams, label: grams + ' g' })),
    keepsDays: { closed: +closed!, opened: +opened!, ...(frozen !== '-' && { frozen: +frozen! }) },
    aisle: aisle as Ingredient['aisle'],
    stockUp: false,
    labels: (option('labels')?.split('+') ?? []) as Label[],
    ...(options.includes('rawAnimal') && { rawAnimal: true as const }),
    ...(option('family') && { family: option('family')! }),
  };
}

const SLOT: Record<string, Slot> = { B: 'breakfast', L: 'lunch', D: 'dinner', S: 'snack' };

function recipe(line: string): Recipe {
  const [head, list] = line.split(' | ') as [string, string];
  const [id, cuisine, slots, minutes, keeps] = head.split(' ') as [string, string, string, string, string];
  const [active, total] = minutes.split('/').map(Number);
  const items = list.split(', ').map((entry) => {
    const [ingredientId, grams, marks = ''] = entry.split(' ') as [Id, string, string?];
    return {
      ingredientId,
      grams: Number(grams),
      ...(marks.includes('r') && { raw: true as const }),
      ...(marks.includes('p') && { plate: true as const }),
    };
  });
  return {
    id,
    title: { en: id, de: id },
    cuisine: cuisine as Recipe['cuisine'],
    slots: [...slots].map((letter) => SLOT[letter]!),
    items,
    steps: [],
    minutes: { active: active!, total: total! },
    leftovers: { days: parseInt(keeps), freezable: keeps.endsWith('f') },
    cookEarly: items.some(({ ingredientId }) => {
      const { rawAnimal, aisle, keepsDays } = poolIngredients.get(ingredientId)!;
      return !!rawAnimal && aisle !== 'frozen' && keepsDays.closed <= 2;
    }),
  };
}

export const poolIngredients: ReadonlyMap<Id, Ingredient> = new Map(
  lines(FOODS).map((line) => [line.split(' ')[0]!, food(line)]),
);
export const poolRecipes: ReadonlyMap<Id, Recipe> = new Map(
  lines(RECIPES).map((line) => [line.split(' ')[0]!, recipe(line)]),
);
