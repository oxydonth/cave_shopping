// The rules that need the seed, the sources or the BLS row, on top of those in
// check.ts. Build only. An entry is `{ seed, ingredient, sources, food, cooked }`;
// `ingredient.per100g` is missing while a food has no nutrition source yet.
import { foldWord, sharedAliases } from '../../../src/data/ingredients/aliases.ts';
import { checkIngredient, checkVersion } from '../../../src/data/ingredients/check.ts';
import { fromBls } from './energy.mjs';
import * as tables from './tables.mjs';

const finding = (id, rule, values = {}, level = 'error') => ({ id, rule, level, values });
const warning = (id, rule, values) => finding(id, rule, values, 'warning');

const outside = (value, [low, high]) => !(value >= low - 1e-9 && value <= high + 1e-9);
// As sets: a label listed twice must not stand in for a missing one.
const sameSet = (a, b) => new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));

export const excuse = (match, rule) => Boolean(match?.excuses?.[rule]?.trim());

const STATES = ['raw', 'dry', 'drained', 'ready'];
const COOKING_DE =
  /gekocht|gegart|gebraten|gegrillt|gedünstet|geschmort|gebacken|frittiert|pochiert|gedämpft|gargezogen|gratiniert|getoastet/i;
const COOKING_EN = /\b(boiled|cooked|fried|roasted|baked|poached|steamed|toasted)\b/i;
const RAW_WORDS = /\broh\b|\braw\b|tiefgefroren/i;

function families(entries, ctx) {
  const found = [];
  const seen = new Set();
  for (const family of ctx.families) {
    if (!family.de?.trim() || !family.en?.trim())
      found.push(finding(family.id, 'families', { field: 'label' }));
    for (const label of new Set([family.de, family.en])) {
      if (seen.has(label)) found.push(finding(family.id, 'families', { field: 'label twice' }));
      seen.add(label);
    }
    const members = entries.filter((e) => e.seed.family === family.id);
    if (members.length < 2)
      found.push(finding(family.id, 'families', { field: 'members', value: members.length }));
  }
  for (const { seed } of entries) {
    const expected = Object.keys(tables.FAMILY_MEMBERS).find((f) =>
      tables.FAMILY_MEMBERS[f].includes(seed.id),
    );
    if (seed.family !== expected) found.push(finding(seed.id, 'families', { field: 'family' }));
  }
  return found;
}

function publishedEnergy({ seed, ingredient, sources, food }) {
  if (!food || !ingredient.per100g || food.values.ENERCC === null) return [];
  const published = food.values.ENERCC;
  const ours = ingredient.per100g.kcal;
  const fits = (kcal) => Math.abs(published - kcal) <= Math.max(1, 0.01 * kcal);
  if (fits(ours) || fits(ours + 2 * (food.values.OLSAC ?? 0))) return [];
  return [finding(seed.id, 'published-energy', { published, expected: ours, otherKcal: sources.otherKcal })];
}

function expected({ seed, ingredient }, ctx) {
  const { id } = seed;
  const range = ctx.ranges[id];
  const lock = ctx.lock?.[id];
  const found = [];
  const fields = [
    ['kcal', ingredient.per100g?.kcal, ([l, h]) => h - l > Math.max(40, 0.3 * ((l + h) / 2)) + 1e-9],
    ['edibleShare', ingredient.edibleShare, ([l, h]) => h - l > 0.15 + 1e-9],
    ['gramsPerPiece', ingredient.gramsPerPiece, ([l, h]) => h > 1.6 * l + 1e-9],
  ];
  for (const [field, value, tooWide] of fields) {
    const limits = range?.[field];
    if (!limits) {
      // Every food has a range for energy and share; a piece weight needs one too.
      if (field !== 'gramsPerPiece' || ingredient.gramsPerPiece !== undefined)
        found.push(finding(id, 'expected', { field: `${field} range` }));
      continue;
    }
    const [low, high] = limits;
    if (tooWide(limits)) found.push(finding(id, 'expected', { field: `${field} width`, low, high }));
    // Once the lock exists, a range may only shrink, unless a note names the id and says why.
    const locked = lock?.[field];
    const explained = range.note?.startsWith(`${id}: `) && range.note.slice(id.length + 2).trim() !== '';
    if (ctx.lock && !explained) {
      if (!locked) found.push(finding(id, 'expected', { field: `${field} unlocked`, low, high }));
      else if (low < locked[0] - 1e-9 || high > locked[1] + 1e-9)
        found.push(finding(id, 'expected', { field: `${field} moved`, low, high }));
    }
    if (value !== undefined && outside(value, limits))
      found.push(finding(id, 'expected', { field, value, low, high }));
  }
  return found;
}

function limits({ seed, ingredient }, ctx) {
  const { id } = seed;
  const found = [];
  const wrong = (field, value) => found.push(finding(id, 'limits', { field, value }));
  const { gramsPerMl, cookedFactor, gramsPerPiece, pieceStep, keepsDays, edibleShare } = ingredient;

  if (gramsPerMl !== undefined && outside(gramsPerMl, [0.85, 1.45])) wrong('gramsPerMl', gramsPerMl);
  if (gramsPerMl === undefined && tables.LIQUIDS.includes(id)) wrong('gramsPerMl');
  for (const pack of ingredient.packs ?? [])
    if (outside(pack.grams, [id === 'saffron' ? 0.1 : 5, 5000])) wrong('packs', pack.grams);
  if (cookedFactor !== undefined && outside(cookedFactor, seed.state === 'dry' ? [2, 3.5] : [0.5, 1.25]))
    wrong('cookedFactor', cookedFactor);

  const aisle = ctx.aisleOf(id);
  let closed = tables.CLOSED_LIMITS[aisle] ?? [60, 730];
  if (seed.rawAnimal && aisle !== 'frozen')
    closed = tables.CURED_RAW.includes(id) ? tables.CURED_RAW_LIMITS : tables.RAW_ANIMAL_LIMITS;
  if (outside(keepsDays.closed, closed)) wrong('keepsDays.closed', keepsDays.closed);

  const freeze = tables.FREEZE_DAYS[id];
  if (keepsDays.frozen !== undefined && !(keepsDays.frozen <= (freeze ?? 0)))
    wrong('keepsDays.frozen', keepsDays.frozen);
  if (keepsDays.frozen === undefined && freeze !== undefined) wrong('keepsDays.frozen');

  if (pieceStep !== tables.PIECE_STEPS[id]) wrong('pieceStep', pieceStep);
  // WP3's recipes count eggs in steps of 55 g.
  if (id === 'egg' && !(Math.abs(gramsPerPiece * edibleShare - 55) <= 0.5))
    wrong('gramsPerPiece', gramsPerPiece);
  return found;
}

function rawAnimal({ seed, ingredient }) {
  const { id } = seed;
  const found = [];
  if (
    Boolean(seed.rawAnimal) !== tables.RAW_ANIMAL.includes(id) ||
    (seed.rawAnimal && seed.state !== 'raw' && !tables.CURED_RAW.includes(id))
  )
    found.push(finding(id, 'rawAnimal', { field: 'rawAnimal' }));
  const fixed = tables.FIXED_CLOSED[id];
  if (fixed !== undefined && ingredient.keepsDays.closed !== fixed)
    found.push(finding(id, 'rawAnimal', { field: 'keepsDays.closed', value: ingredient.keepsDays.closed }));
  return found;
}

function labels({ seed }) {
  const { id, name } = seed;
  const found = [];
  if (!sameSet(seed.labels, tables.expectedLabels(id)))
    found.push(finding(id, 'labels', { field: 'labels' }));
  const group = Object.keys(tables.LACTOSE).find((g) => tables.LACTOSE[g].includes(id));
  if (seed.lactose !== group) found.push(finding(id, 'labels', { field: 'lactose' }));
  const ordinary = group === 'free' ? id.replace(/-lactose-free$/, '') : undefined;
  if (seed.versionOf !== ordinary) found.push(finding(id, 'labels', { field: 'versionOf' }));
  return found.concat(
    Object.entries(tables.WITHOUT_WORDS).flatMap(([what, words]) => {
      const said = {
        de: new RegExp(`\\bohne\\b[^),]*\\b${words.de}\\b`).test(name.de),
        en: new RegExp(`\\bwithout\\b[^),]*\\b${words.en}\\b`, 'i').test(name.en),
      };
      const required = tables.WITHOUT[id]?.includes(what);
      const problems = [];
      if ((said.de || said.en) && seed.labels.includes(words.label))
        problems.push(finding(id, 'names', { field: words.label }));
      for (const lang of ['de', 'en'])
        if (required && !said[lang]) problems.push(finding(id, 'names', { field: `name.${lang}` }));
      return problems;
    }),
  );
}

function vinegar(entries, ctx) {
  const found = [
    ...ctx.vinegar.contains,
    ...ctx.vinegar.itself.flatMap((what) => ('ingredientId' in what ? [what.ingredientId] : [])),
  ]
    .filter((id) => !ctx.ids.includes(id))
    .map((id) => finding(id, 'names', { field: 'VINEGAR' }));
  const vinegars = entries.filter((e) => /(^|-)vinegar$/.test(e.seed.id));
  if (vinegars.length > 1)
    for (const { seed } of vinegars)
      if (seed.family !== 'vinegar') found.push(finding(seed.id, 'names', { field: 'family' }));
  return found;
}

function state({ seed, ingredient, sources, food, match }, ctx) {
  const { id } = seed;
  const found = [];
  const wrong = (field, value) => found.push(finding(id, 'state', { field, value }));
  const names = food ? [food.de, food.en] : [seed.other?.sourceName ?? '', seed.other?.sourceName ?? ''];
  const water = food?.values.WATER ?? null;
  const [de, en] = names;

  if (!STATES.includes(seed.state)) wrong('state');
  // The word and name checks of a row from elsewhere read its sourceName.
  if (seed.other && !seed.other.sourceName?.trim()) wrong('sourceName');
  const asBought = seed.state === 'raw' || seed.state === 'dry';
  // In English the BLS calls cured cooked ware "cooked" as sold, so for food
  // sold ready only the German word tells a second cooking.
  if (asBought && (COOKING_DE.test(de) || COOKING_EN.test(en))) wrong('cooking word');
  else if (tables.FINISHED_AT_HOME.includes(id) && COOKING_DE.test(de)) wrong('cooking word');
  const marinated = /mariniert|marinated/i;
  if (marinated.test(`${de} ${en}`) && !marinated.test(`${seed.name.de} ${seed.name.en}`)) wrong('marinated');
  if (!sources.nutrition) return found;
  // Without the cooked row nothing checks the factor, so say why there is none.
  if (seed.state === 'dry' && ingredient.cookedFactor && !match?.cookedCode && !seed.noCookedRow?.trim())
    wrong('noCookedRow');
  const fresh = ['meat', 'fish', 'produce', 'frozen'].includes(ctx.aisleOf(id));
  if (seed.state === 'raw' && fresh) {
    if (water !== null && water < 40) wrong('water', water);
    if (!RAW_WORDS.test(`${de} ${en}`) && !excuse(match, 'raw-word')) wrong('raw');
    if (seed.labels.includes('meat') && ingredient.per100g?.protein > 25)
      wrong('protein', ingredient.per100g.protein);
  }
  if (seed.state === 'dry' && water !== null && water > 20) wrong('water', water);
  if (seed.state === 'drained') {
    if (!/abgetropft|drained/i.test(`${de} ${en}`)) wrong('drained');
    const excused = (id === 'tuna-can' || id === 'olives') && excuse(match, 'water');
    if (water !== null && outside(water, [50, 95]) && !excused) wrong('water', water);
  }
  return found;
}

function infusion({ seed, match }) {
  const listed = tables.INFUSIONS.includes(seed.id);
  if (Boolean(seed.infusion) === listed && !(listed && (seed.state !== 'dry' || seed.other || match)))
    return [];
  return [finding(seed.id, 'sources', { field: 'infusion' })];
}

const QUALITIES = ['published', 'label', 'analogue', 'assumed'];

// The words of the raw row's name, without "roh".
const nameWords = (name) => name.match(/[\p{L}\p{N}%]+/gu)?.filter((word) => word !== 'roh') ?? [];
/** A cooked row of the same food: it says so, and keeps every word of the other. */
const cooks = (cooked, food) =>
  COOKING_DE.test(cooked.de) && nameWords(food.de).every((word) => nameWords(cooked.de).includes(word));

function matched({ seed, sources, match, food, cooked }) {
  const found = [];
  const { nutrition } = sources;
  if (['analogue', 'assumed'].includes(nutrition?.quality) && !nutrition.note?.trim())
    found.push(finding(seed.id, 'sources', { field: 'note' }));
  if (!match) return found;
  if (seed.other) found.push(finding(seed.id, 'sources', { field: 'other' }));
  if (!['opus', 'sonnet', 'human'].includes(match.checkedBy))
    found.push(finding(seed.id, 'sources', { field: 'checkedBy' }));
  if (Object.keys(match.excuses ?? {}).some((rule) => !tables.EXCUSABLE.includes(rule)))
    found.push(finding(seed.id, 'sources', { field: 'excuses' }));
  if (cooked && food && !cooks(cooked, food))
    found.push(finding(seed.id, 'sources', { field: 'cookedCode' }));
  // The name that was reviewed must be the row's, so a mistyped code cannot pass.
  if (food && match.blsName !== food.de) found.push(finding(seed.id, 'sources', { field: 'blsName' }));
  if (match.cookedCode && !cooked) found.push(finding(seed.id, 'sources', { field: 'cookedCode' }));
  return found;
}

function sourced({ seed, ingredient, sources }) {
  const needed = ['nutrition', 'edibleShare', 'packs', 'keepsDays'];
  for (const field of ['cookedFactor', 'gramsPerPiece', 'gramsPerMl'])
    if (ingredient[field] !== undefined) needed.push(field);
  return needed
    .filter((field) => !(sources[field]?.key && QUALITIES.includes(sources[field].quality)))
    .map((field) => finding(seed.id, 'sources', { field }));
}

function aliases(entries, ctx) {
  const found = [];
  const ids = new Set(entries.map((e) => e.seed.id));
  for (const id of ids) if (!ctx.aliases[id]?.length) found.push(finding(id, 'aliases', { field: 'entry' }));
  for (const [id, words] of Object.entries(ctx.aliases)) {
    if (!ids.has(id)) found.push(finding(id, 'aliases', { field: 'id' }));
    const folded = words.map(foldWord);
    if (folded.some((w) => w === '')) found.push(finding(id, 'aliases', { field: 'empty' }));
    if (new Set(folded).size !== folded.length) found.push(finding(id, 'aliases', { field: 'repeated' }));
    if (words.some((w) => /[\u0643\u064a]/.test(w))) found.push(finding(id, 'aliases', { field: 'Arabic' }));
  }

  const names = new Map(entries.map((e) => [e.seed.id, { name: e.seed.name }]));
  const accepted = new Map(
    Object.entries(ctx.accepted.shared ?? {}).map(([word, list]) => [foldWord(word), list]),
  );
  for (const { word, ids: found_ } of sharedAliases(ctx.aliases, names))
    for (const id of found_)
      if (!accepted.get(word)?.includes(id)) found.push(finding(id, 'aliases', { field: 'shared', word }));

  // A family's own word leads to every member. "Milk" alone means the ordinary one, never a version.
  for (const family of ctx.families)
    for (const lang of ['de', 'en']) {
      const word = foldWord(family[lang]);
      for (const { seed } of entries.filter((e) => e.seed.family === family.id && !e.seed.versionOf)) {
        const words = [seed.name.de, seed.name.en, ...(ctx.aliases[seed.id] ?? [])].map(foldWord);
        const excused = (ctx.accepted.familyExceptions ?? []).some(
          (x) => x.family === family.id && x.lang === lang && x.id === seed.id && x.note,
        );
        if (!words.includes(word) && !excused)
          found.push(finding(seed.id, 'aliases', { field: `family word ${lang}`, word }));
      }
    }
  return found;
}

function balance({ seed, ingredient, food }) {
  const { WATER: water, ASH: ash, OA: acids } = food?.values ?? {};
  if (!ingredient.per100g || water == null || ash == null) return [];
  const { protein, fat, carbs, fibre, alcohol } = ingredient.per100g;
  const sum = protein + fat + carbs + fibre + alcohol + (acids ?? 0) + water + ash;
  return outside(sum, [90, 105]) ? [warning(seed.id, 'balance', { sum })] : [];
}

function otherEnergy({ seed, sources }) {
  return sources.otherKcal > 5 ? [warning(seed.id, 'other-energy', { otherKcal: sources.otherKcal })] : [];
}

function cooked({ seed, ingredient, cooked: food }) {
  if (seed.state !== 'dry' || !food || !ingredient.cookedFactor || !ingredient.per100g) return [];
  const after = fromBls(food.values).per100g?.kcal;
  const ratio = ingredient.per100g.kcal / after;
  if (Math.abs(ratio - ingredient.cookedFactor) <= 0.15 * ingredient.cookedFactor) return [];
  return [warning(seed.id, 'cooked', { factor: ingredient.cookedFactor, ratio })];
}

const perEntry = [publishedEnergy, expected, limits, rawAnimal, labels, state, matched, sourced, infusion];
const perEntryWarnings = [balance, otherEnergy, cooked];

/** All findings. `ctx`: ids, aisleOf, families, vinegar, ranges, lock, aliases, accepted. */
export function audit(entries, ctx) {
  const found = [];
  const seen = new Set();
  const all = new Map(entries.map((e) => [e.seed.id, e.ingredient]));
  for (const entry of entries) {
    const { seed, ingredient, sources } = entry;
    if (seen.has(seed.id)) found.push(finding(seed.id, 'sources', { field: 'duplicate id' }));
    seen.add(seed.id);
    // Without nutrition only the shape can be checked.
    found.push(
      ...checkIngredient(
        ingredient.per100g
          ? ingredient
          : { ...ingredient, per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0, fibre: 0, alcohol: 0 } },
        {
          quality: ingredient.source.kind === 'label' ? 'label' : 'published',
          otherKcal: sources.otherKcal,
          only: ingredient.per100g ? undefined : ['shape'],
        },
      ),
      ...checkVersion(ingredient, all),
    );
    for (const rule of [...perEntry, ...perEntryWarnings]) found.push(...rule(entry, ctx));
  }
  for (const id of ctx.ids) if (!seen.has(id)) found.push(finding(id, 'sources', { field: 'seed' }));
  return [...found, ...families(entries, ctx), ...vinegar(entries, ctx), ...aliases(entries, ctx)];
}
