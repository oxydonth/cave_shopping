// privacy: sample-data
// One invented row in every table, and a second person, for tests and demos. The types make a table
// without a row a compile error.
import { rowId } from './ids.ts';
import type { SampleRow } from './memory.ts';
import { TABLE_NAMES, type Rows, type TableName } from './tables.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const SAMPLE_IDS = {
  personA: rowId('people', { position: 1 }),
  personB: rowId('people', { position: 2 }),
  plan: uuid(1),
  batch: uuid(2),
  lot: uuid(3),
  receipt: uuid(4),
  recipe: uuid(5),
  pot: uuid(6),
  op: uuid(7),
  item: uuid(8),
  note: uuid(9),
  line: uuid(10),
  offer: uuid(11),
  manualOffer: uuid(12),
  ownIngredient: uuid(13),
};

const ids = SAMPLE_IDS;

const offer = {
  chain: 'shop-a',
  title: 'Sample rice',
  brand: 'Invented',
  priceCents: 199,
  usualCents: 249,
  pack: { amount: 500, unit: 'g', loose: false },
  packCount: 1,
  packText: '500 g',
  articleNo: 'A1',
  hints: ['long grain'],
  fatPercent: 1,
  validFrom: '2027-01-04',
  validTo: '2027-01-09',
  validToAssumed: false,
  condition: 'none',
  fetchedAt: '2027-01-04T05:00:00Z',
} as const;

type Sampled = { [T in TableName]: { id?: string; row: Rows[T] } };

const rows: Sampled = {
  people: {
    row: {
      position: 1,
      displayName: 'person-a',
      language: 'en',
      dailyKcal: 2222,
      proteinMinG: 111,
      slotShares: { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1 },
      bufferKcal: 111,
      rulesAnswered: true,
      milk: 'lactoseFree',
      milkFine: ['ripened'],
    },
  },
  person_shares: { row: { personId: ids.personB, tableName: 'weight_entries', shared: true } },
  exclusions: { row: { personId: ids.personA, kind: 'label', ref: 'nuts' } },
  avoids: { row: { personId: ids.personA, kind: 'family', ref: 'onion', when: 'raw' } },
  usual_meals: { row: { personId: ids.personA, slot: 'breakfast', recipeId: 'porridge', servings: 1 } },
  settings: { row: { key: 'onlineLookup', value: true } },
  chains: {
    row: {
      slug: 'shop-a',
      name: 'Shop A',
      enabled: true,
      branchCode: 'X1',
      reader: 'auto',
      hasCard: true,
      hasApp: false,
      resumedAt: null,
    },
  },
  pots: { id: ids.pot, row: { name: 'Blue pot', emptyG: 900 } },
  week_plans: {
    id: ids.plan,
    row: { weekStart: '2027-01-03', shoppingDay: '2027-01-04', chosen: true, chains: ['shop-a'] },
  },
  batches: {
    id: ids.batch,
    row: {
      planId: ids.plan,
      recipeId: 'lentil-stew',
      scale: 2,
      cookedOn: '2027-01-04',
      cookDate: '2027-01-04',
      swaps: { yoghurt: 'yoghurt-lactose-free' },
      swapsFor: '1:abc',
    },
  },
  meals: {
    row: {
      planId: ids.plan,
      personId: ids.personA,
      date: '2027-01-04',
      slot: 'dinner',
      kind: 'batch',
      batchId: ids.batch,
      share: 0.5,
      without: ['parsley'],
      kcalAssumed: null,
    },
  },
  guest_meals: {
    row: { planId: ids.plan, date: '2027-01-04', slot: 'dinner', batchId: ids.batch, servings: 1 },
  },
  cook_logs: {
    row: {
      batchId: ids.batch,
      group: null,
      cookedOn: '2027-01-04',
      netG: 1200,
      potId: ids.pot,
      cooking: {
        recipe: 'lentil-stew',
        date: '2027-01-04',
        scale: 1.5,
        swaps: null,
        swapsFor: null,
        ordinary: null,
        meals: { 'somebody|2027-01-04|dinner': 0.5 },
        without: {},
        guests: { '2027-01-04|dinner': 2 },
      },
    },
  },
  list_items: {
    id: ids.item,
    row: {
      planId: ids.plan,
      source: 'plan',
      list: 'week',
      part: 1,
      ingredientId: 'rice',
      text: 'Rice',
      packs: [{ grams: 500, count: 2 }],
      neededG: 700,
      dropped: false,
      chain: 'shop-a',
      checked: true,
      checkedPacks: [{ grams: 500, count: 2 }],
      finished: { trip: 1, on: '2027-01-04' },
    },
  },
  stock_lots: {
    id: ids.lot,
    row: {
      ingredientId: 'rice',
      origin: 'bought',
      ref: ids.item,
      number: 1,
      fromLot: null,
      gotOn: '2027-01-04',
      packGrams: 500,
      place: 'cupboard',
      movedOn: null,
      thawedOn: null,
      openedOn: null,
      useBy: '2027-06-01',
      useByFor: 'closed',
    },
  },
  stock_moves: {
    row: { lotId: ids.lot, kind: 'add', ref: ids.item, op: ids.op, toLot: null, grams: 500, rough: false },
  },
  household_items: {
    id: ids.note,
    row: {
      text: 'Foil',
      place: 'cupboard',
      level: 'some',
      useBy: null,
      grams: null,
      thrownOn: null,
      madeOf: { recipeId: 'lentil-stew', swaps: {} },
    },
  },
  receipts: {
    id: ids.receipt,
    row: {
      chain: 'shop-a',
      boughtOn: '2027-01-04',
      totalCents: 398,
      state: 'done',
      slipKey: 'shop-a|2027-01-04|398',
      distinct: false,
      planId: ids.plan,
      trip: 1,
    },
  },
  receipt_lines: {
    id: ids.line,
    row: {
      receiptId: ids.receipt,
      kind: 'item',
      text: 'RICE 500G',
      packs: 2,
      packGrams: 500,
      loose: false,
      cents: 398,
      priceFrom: 'typed',
      promo: false,
      usualCents: null,
      forLineId: null,
      ingredientId: 'rice',
      titleKey: 'rice',
      listItemId: ids.item,
      toStock: true,
    },
  },
  price_points: {
    row: {
      chain: 'shop-a',
      ingredientId: 'rice',
      seenOn: '2027-01-04',
      source: 'receipt',
      ref: ids.line,
      packGrams: 500,
      packCount: 2,
      loose: false,
      organic: false,
      priceCents: 398,
      promo: false,
      titleKey: 'rice',
    },
  },
  match_decisions: {
    row: {
      chain: 'shop-a',
      titleKey: 'rice',
      ingredientIds: ['rice'],
      verdict: 'is',
      decidedBy: ids.personA,
      centsPerKg: 398,
    },
  },
  manual_offers: { id: ids.manualOffer, row: { ...offer, hints: ['basmati'], source: 'manual' } },
  manual_coverage: {
    row: {
      chain: 'shop-b',
      validOn: '2027-01-04',
      status: 'complete',
      confirmed: false,
      checkedAt: '2027-01-04T08:00:00Z',
    },
  },
  offers: { id: ids.offer, row: { ...offer, hints: ['long grain'], source: 'auto', withdrawn: false } },
  offer_coverage: {
    row: { chain: 'shop-a', validOn: '2027-01-04', status: 'complete', checkedAt: '2027-01-04T05:00:00Z' },
  },
  shop_prices: {
    row: {
      chain: 'shop-a',
      articleNo: '2000001',
      title: 'Basmati rice',
      brand: null,
      priceCents: 249,
      pack: { amount: 1000, unit: 'g', loose: false },
      packCount: 1,
      packText: '1 kg',
      hints: [],
      fatPercent: null,
      seenOn: '2027-01-04',
    },
  },
  offer_sources: {
    row: {
      chain: 'shop-a',
      state: 'ok',
      reason: null,
      lastTry: '2027-01-04T05:00:00Z',
      lastGood: '2027-01-04T05:00:00Z',
      foodCount: 120,
      failures: 0,
      robotsAt: '2027-01-04T05:00:00Z',
    },
  },
  own_recipes: {
    id: ids.recipe,
    row: {
      copiedFrom: null,
      title: { en: 'Invented soup' },
      steps: ['Cook.'],
      notes: null,
      prepAhead: null,
      slots: ['dinner'],
      cuisine: 'other',
      minutes: { active: 10, total: 30 },
      leftovers: { days: 2, freezable: false },
      currentVersion: ids.recipe,
      draft: null,
      status: 'ready',
    },
  },
  own_recipe_versions: {
    id: ids.recipe,
    row: {
      rootId: ids.recipe,
      parentId: null,
      items: [{ ingredientId: 'rice', grams: 200 }],
      servingsTyped: 4,
      cupMl: 250,
    },
  },
  own_recipe_marks: { row: { rootId: ids.recipe, itemKey: 'rice', raw: false, plate: false } },
  own_ingredients: { id: ids.ownIngredient, row: { content: { name: 'Invented paste' }, status: 'ready' } },
  barcodes: {
    row: {
      code: '0000000000000',
      target: 'ingredient',
      ingredientId: 'rice',
      noteText: null,
      packGrams: 500,
      label: 'Rice',
      place: 'cupboard',
      labelsAbsent: [],
    },
  },
  not_sold: { row: { chain: 'shop-a', ingredientId: 'saffron', setOn: '2027-01-04' } },
  accepted_weeks: {
    row: { planId: ids.plan, choices: {}, totals: {}, usual: {}, acceptedAt: '2027-01-03T10:00:00Z' },
  },
  trip_predictions: {
    row: { planId: ids.plan, chain: 'shop-a', trip: 1, lines: [], frozenAt: '2027-01-04T09:00:00Z' },
  },
  trial_entries: { row: { kind: 'note', date: '2027-01-04', ref: 'r1', data: { minutes: 5 } } },
  weight_entries: { row: { personId: ids.personA, date: '2027-01-04', kg: 61.5 } },
  weight_prefs: {
    row: {
      personId: ids.personA,
      enabled: true,
      adviceOn: false,
      heightCm: 171,
      restartOn: null,
      declinedOn: '2027-01-04',
      checkedKg: 60.5,
      checkedOn: '2027-01-04',
      hiddenTooFastUntil: '2027-02-01',
      hiddenFallingUntil: '2027-02-02',
      hiddenUnplannedUntil: '2027-02-03',
      hiddenUnderweightUntil: '2027-02-04',
    },
  },
  weight_goals: { row: { personId: ids.personA, date: '2027-01-04', goal: 'hold' } },
  target_notes: {
    row: {
      personId: ids.personA,
      date: '2027-01-04',
      dailyKcal: 2222,
      bufferKcal: 111,
      acceptedFrom: 2111,
      answer: 'accepted',
    },
  },
  ratings: { row: { personId: ids.personA, recipeId: 'lentil-stew', value: 1, ratedOn: '2027-01-04' } },
};

const personB: Rows['people'] = {
  ...rows.people.row,
  position: 2,
  displayName: 'person-b',
  language: 'de',
  milk: 'all',
  milkFine: null,
};

/** The sample rows, parents first. */
export function sampleRows(): SampleRow[] {
  return TABLE_NAMES.flatMap((table) => {
    const { id, row } = rows[table];
    const first: SampleRow = { table, ...(id ? { id } : {}), patch: row };
    return table === 'people' ? [first, { table, patch: personB }] : [first];
  });
}
