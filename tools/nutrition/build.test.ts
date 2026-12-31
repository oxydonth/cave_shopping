import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { build, run, withVersions } from './build.mjs';
import { COOKED_RICE, world, type Seed, type World } from './test/world.ts';

/** What stops the build, as `rule id field`, after planting a fault. */
function failures(plant: (w: World, seed: (id: string) => Seed) => void): string[] {
  const w = world();
  plant(w, (id) => w.seeds.find((s) => s.id === id)!);
  return build(w).failed.map((f) => `${f.rule} ${f.id} ${String(f.values['field'] ?? '')}`.trim());
}
const code = (w: World, id: string) => w.extract.foods[w.matches[id]!.code]!;
/** Gives a row other names, as if they had been reviewed. */
function rename(w: World, id: string, de: string, en: string) {
  Object.assign(code(w, id), { de, en });
  w.matches[id]!.blsName = de;
}

describe('build', () => {
  it('builds the invented world, with vinegar, wine and kohlrabi', () => {
    const result = build(world());
    expect(result.failed).toEqual([]);
    expect(result.findings.map((f) => `${f.rule} ${f.id}`)).toEqual(['other-energy wine-vinegar']);
    const by = new Map(result.ingredients.map((i) => [i.id, i]));
    expect(by.get('kohlrabi')?.per100g.kcal).toBe(27.7);
    expect(by.get('wine-vinegar')?.per100g.kcal).toBe(20);
    expect(by.get('carrot')).toMatchObject({
      aisle: 'produce',
      stockUp: false,
      source: { kind: 'bls', ref: 'T0' },
    });
    expect(result.sources['wine-vinegar']).toMatchObject({
      otherKcal: 18,
      nutrition: { key: 'bls:T11', quality: 'published' },
    });
  });

  it('takes every nutrient from the BLS row', () => {
    const w = world();
    for (const i of build(w).ingredients) {
      const { values } = code(w, i.id);
      expect([i.per100g.protein, i.per100g.fat, i.per100g.carbs, i.per100g.fibre, i.per100g.alcohol]).toEqual(
        [values['PROT625'], values['FAT'], values['CHO'], values['FIBT'], values['ALC']],
      );
    }
  });

  it('asks for a source for every filled field', () => {
    for (const field of ['edibleShare', 'packs', 'keepsDays', 'gramsPerPiece'])
      expect(failures((_, seed) => delete seed('carrot').sources[field])).toEqual([
        `sources carrot ${field}`,
      ]);
    expect(failures((_, seed) => delete seed('milk-1-5').sources['gramsPerMl'])).toEqual([
      'sources milk-1-5 gramsPerMl',
    ]);
    expect(failures((_, seed) => delete seed('basmati-rice').sources['cookedFactor'])).toEqual([
      'sources basmati-rice cookedFactor',
    ]);
    expect(failures((w) => delete w.matches['carrot'])).toContain('sources carrot nutrition');
    expect(failures((w) => delete w.extract.foods['T0'])).toEqual(['sources carrot nutrition']);
    expect(failures((w) => w.seeds.push(w.seeds[0]!))).toContain('sources carrot duplicate id');
    expect(failures((w) => w.seeds.shift())).toContain('sources carrot seed');
  });

  it('uses a source other than the BLS', () => {
    const w = world();
    delete w.matches['carrot'];
    const seed = w.seeds[0]!;
    seed.other = {
      kind: 'other',
      ref: 'invented row',
      sourceName: 'Carrot, raw',
      carbMethod: 'byDifference',
      protein: 1,
      fat: 0.2,
      carbohydrate: 9,
      fibre: 3,
    };
    seed.sources['nutrition'] = { key: 'usda:0', quality: 'published' };
    const result = build(w);
    expect(result.failed).toEqual([]);
    expect(result.ingredients[0]?.per100g.carbs).toBe(6);
    expect(result.ingredients[0]?.source).toEqual({ kind: 'other', ref: 'invented row' });
  });

  it('stops at cooked rice under a dry id', () => {
    const found = failures((w) => {
      w.extract.foods['T9'] = COOKED_RICE;
      w.matches['basmati-rice']!.blsName = COOKED_RICE.de;
      delete w.matches['basmati-rice']!.cookedCode;
    });
    expect(found).toEqual(
      expect.arrayContaining([
        'state basmati-rice cooking word',
        'state basmati-rice water',
        'expected basmati-rice kcal',
      ]),
    );
  });

  it('stops at a boiled carrot under a raw id', () => {
    expect(failures((w) => rename(w, 'carrot', 'Möhre gekocht', 'Carrot boiled'))).toEqual([
      'state carrot cooking word',
      'state carrot raw',
    ]);
  });

  it('judges raw and drained entries', () => {
    expect(failures((w) => (code(w, 'carrot').values['WATER'] = 30))).toContain('state carrot water');
    expect(failures((w) => rename(w, 'carrot', 'Möhre', 'Carrot'))).toEqual(['state carrot raw']);
    expect(failures((w) => rename(w, 'tuna-can', 'Thunfisch', 'Tuna'))).toEqual(['state tuna-can drained']);
    expect(failures((w) => (code(w, 'tuna-can').values['WATER'] = 40))).toContain('state tuna-can water');
    expect(
      failures((w) => {
        code(w, 'tuna-can').values['WATER'] = 40;
        w.matches['tuna-can']!.note = 'checked';
      }),
    ).toEqual(['state tuna-can water', 'balance tuna-can']);
    expect(
      failures((w) => {
        code(w, 'tuna-can').values['WATER'] = 40;
        w.matches['tuna-can']!.excuses = { water: 'pressed dry', balance: 'pressed dry' };
      }),
    ).toEqual([]);
  });

  it('compares the published energy, forgiving only the oligosaccharide error', () => {
    expect(failures((w) => (code(w, 'carrot').values['ENERCC'] = 50))).toEqual(['published-energy carrot']);
  });

  it('holds kcal, share and piece weight against the ranges', () => {
    expect(failures((_, seed) => (seed('egg').edibleShare = 0.09))).toContain('expected egg edibleShare');
    expect(
      failures((_, seed) => {
        seed('carrot').gramsPerPiece = 900;
        seed('carrot').packs = [{ grams: 900, label: 'lose' }];
      }),
    ).toEqual(['expected carrot gramsPerPiece']);
    expect(failures((w) => (w.ranges['carrot']!['kcal'] = [20, 80]))).toEqual(['expected carrot kcal width']);
    expect(failures((w) => (w.ranges['carrot']!['edibleShare'] = [0.7, 0.9]))).toEqual([
      'expected carrot edibleShare width',
    ]);
    expect(failures((w) => (w.ranges['carrot']!['gramsPerPiece'] = [50, 100]))).toEqual([
      'expected carrot gramsPerPiece width',
    ]);
    expect(failures((w) => delete w.ranges['carrot'])).toEqual([
      'expected carrot kcal range',
      'expected carrot edibleShare range',
      'expected carrot gramsPerPiece range',
    ]);
  });

  it('wants a note for a range widened after the lock', () => {
    const widen = (w: World) => {
      w.lock = structuredClone(w.ranges);
      w.ranges['carrot']!['kcal'] = [20, 55];
    };
    expect(failures(widen)).toEqual(['expected carrot kcal moved']);
    expect(
      failures((w) => {
        widen(w);
        w.ranges['carrot']!['note'] = 'carrot: young carrots';
      }),
    ).toEqual([]);
    for (const note of ['young carrots', 'carrot:', 'carrot:  ', 'kohlrabi: young carrots'])
      expect(
        failures((w) => {
          widen(w);
          w.ranges['carrot']!['note'] = note;
        }),
      ).toEqual(['expected carrot kcal moved']);
  });

  it('keeps packs, days, pieces and factors within limits', () => {
    expect(failures((_, seed) => (seed('milk-1-5').gramsPerMl = 1.6))).toEqual([
      'limits milk-1-5 gramsPerMl',
    ]);
    expect(failures((_, seed) => delete seed('white-wine').gramsPerMl)).toEqual([
      'limits white-wine gramsPerMl',
    ]);
    expect(failures((_, seed) => (seed('carrot').keepsDays.closed = 200))).toEqual([
      'limits carrot keepsDays.closed',
    ]);
    expect(failures((_, seed) => (seed('basmati-rice').cookedFactor = 1.2))).toContain(
      'limits basmati-rice cookedFactor',
    );
    expect(failures((_, seed) => (seed('wholemeal-bread').packs = [{ grams: 6000, label: 'x' }]))).toEqual([
      'limits wholemeal-bread packs',
    ]);
    expect(failures((_, seed) => delete seed('egg').pieceStep)).toEqual(['limits egg pieceStep']);
    expect(failures((_, seed) => (seed('egg').gramsPerPiece = 70))).toContain('limits egg gramsPerPiece');
    expect(failures((_, seed) => delete seed('beef-mince').keepsDays.frozen)).toEqual([
      'limits beef-mince keepsDays.frozen',
    ]);
    expect(failures((_, seed) => (seed('egg').keepsDays.frozen = 30))).toEqual([
      'limits egg keepsDays.frozen',
    ]);
    expect(failures((_, seed) => (seed('trout').keepsDays.frozen = 90))).toEqual([
      'limits trout keepsDays.frozen',
    ]);
  });

  it('knows the raw animal foods', () => {
    expect(failures((_, seed) => (seed('tuna-can').rawAnimal = true))).toEqual([
      'limits tuna-can keepsDays.closed',
      'rawAnimal tuna-can rawAnimal',
    ]);
    expect(failures((_, seed) => delete seed('trout').rawAnimal)).toContain('rawAnimal trout rawAnimal');
    expect(failures((_, seed) => (seed('beef-mince').keepsDays.closed = 2))).toEqual([
      'rawAnimal beef-mince keepsDays.closed',
    ]);
    const cookedChicken = failures((w) => {
      rename(w, 'chicken-breast', 'Hähnchen Brust gegart', 'Chicken breast cooked');
      Object.assign(code(w, 'chicken-breast').values, { PROT625: 31, ENERCC: 133 });
    });
    expect(cookedChicken).toEqual(
      expect.arrayContaining(['state chicken-breast cooking word', 'state chicken-breast protein']),
    );
  });

  it('holds families against the table', () => {
    const family = { id: 'mint', de: 'Minze', en: 'Mint' };
    expect(failures((w) => w.families!.push(family))).toEqual(['families mint members']);
    expect(failures((_, seed) => (seed('carrot').family = 'roots'))).toEqual([
      'shape carrot family',
      'families carrot family',
    ]);
    expect(failures((w) => (w.families![0]!.de = ''))).toContain('families milk label');
    // An invented mixed sauce with a family link is caught by the table.
    expect(failures((_, seed) => (seed('kohlrabi').family = 'tomato'))).toEqual(['families kohlrabi family']);
    // A retired member still counts.
    expect(failures((_, seed) => Object.assign(seed('milk-1-5'), { retired: true }))).toEqual([]);
  });

  it('holds labels and "without" names against the tables', () => {
    expect(failures((_, seed) => (seed('wholemeal-bread').labels = []))).toEqual([
      'labels wholemeal-bread labels',
    ]);
    expect(failures((_, seed) => (seed('wholemeal-bread').labels = ['gluten', 'lactose']))).toEqual([
      'labels wholemeal-bread labels',
      'names wholemeal-bread lactose',
    ]);
    expect(failures((_, seed) => (seed('wholemeal-bread').name.de = 'Vollkornbrot'))).toEqual([
      'names wholemeal-bread name.de',
    ]);
    expect(failures((_, seed) => (seed('wholemeal-bread').name.en = 'Wholemeal bread'))).toEqual([
      'names wholemeal-bread name.en',
    ]);
    expect(failures((w) => w.vinegar!.contains.push('nothing'))).toEqual(['names nothing VINEGAR']);
    expect(
      failures((w) => {
        w.seeds.push({ ...w.seeds.find((s) => s.id === 'wine-vinegar')!, id: 'apple-vinegar' });
        w.matches['apple-vinegar'] = w.matches['wine-vinegar']!;
        w.ranges['apple-vinegar'] = w.ranges['wine-vinegar']!;
        w.aliases['apple-vinegar'] = ['apple vinegar'];
        w.accepted.shared!['weinessig'] = ['wine-vinegar', 'apple-vinegar'];
        w.accepted.shared!['wine vinegar'] = ['wine-vinegar', 'apple-vinegar'];
      }),
      // An id that is not in ids.ts has no aisle either, and no match.
    ).toEqual([
      'shape apple-vinegar aisle',
      'names wine-vinegar family',
      'names apple-vinegar family',
      'sources apple-vinegar match',
    ]);
  });

  it('keeps one clean alias list', () => {
    expect(failures((w) => delete w.aliases['carrot'])).toEqual(['aliases carrot entry']);
    expect(failures((w) => (w.aliases['unicorn'] = ['x']))).toEqual(['aliases unicorn id']);
    expect(failures((w) => w.aliases['carrot']!.push('Kohlrabi'))).toEqual([
      'aliases kohlrabi shared',
      'aliases carrot shared',
    ]);
    expect(failures((w) => w.aliases['carrot']!.push('x', 'X'))).toEqual(['aliases carrot repeated']);
    expect(failures((w) => w.aliases['carrot']!.push(' '))).toEqual(['aliases carrot empty']);
    expect(failures((w) => w.aliases['carrot']!.push('\u0643'))).toEqual(['aliases carrot Arabic']);
    expect(failures((w) => delete w.accepted.shared!['milk'])).toEqual([
      'aliases milk-1-5 shared',
      'aliases milk-3-5 shared',
    ]);
    const lost = failures((w) => (w.aliases['milk-1-5'] = ['Milch']));
    expect(lost).toEqual(['aliases milk-1-5 family word en']);
    expect(
      failures((w) => {
        w.aliases['milk-1-5'] = ['Milch'];
        w.accepted.familyExceptions = [{ family: 'milk', lang: 'en', id: 'milk-1-5', note: 'invented' }];
      }),
    ).toEqual([]);
  });

  it('wants a note for a warning', () => {
    expect(failures((w) => delete w.matches['wine-vinegar']!.excuses)).toEqual(['other-energy wine-vinegar']);
    expect(failures((w) => (code(w, 'carrot').values['WATER'] = 75))).toEqual(['balance carrot']);
    expect(failures((w) => (w.extract.foods['C2']!.values['CHO'] = 40))).toEqual(['cooked basmati-rice']);
  });

  it('gives a version everything of its ordinary food that it does not say itself', () => {
    const id = 'milk-1-5-lactose-free';
    const withMilk = (change: (w: World, seed: Seed) => void = () => {}) => {
      const w = world();
      const own = {
        id,
        name: { de: 'Laktosefreie Milch', en: 'Lactose-free milk' },
        versionOf: 'milk-1-5',
        lactose: 'free',
      };
      const full = withVersions([...w.seeds, own as Seed], w.matches);
      Object.assign(w, full);
      w.ids = [...w.ids!, id];
      w.ranges[id] = w.ranges['milk-1-5']!;
      w.lock = w.ranges;
      w.aliases[id] = ['laktosefreie Milch'];
      change(w, w.seeds.at(-1)!);
      return build(w);
    };
    const failed = (change: (w: World, seed: Seed) => void) =>
      withMilk(change).failed.map((f) => `${f.rule} ${f.id} ${String(f.values['field'])}`);

    const result = withMilk();
    expect(result.failed.filter((f) => f.id === id || f.id === 'milk-1-5')).toEqual([]);
    const { name, versionOf, lactose, ...rest } = result.ingredients.find((i) => i.id === id)!;
    const { name: ordinaryName, ...ordinary } = result.ingredients.find((i) => i.id === 'milk-1-5')!;
    expect(name).not.toEqual(ordinaryName);
    expect([versionOf, lactose]).toEqual(['milk-1-5', 'free']);
    expect({ ...rest, id: 'milk-1-5', aisle: ordinary.aisle }).toEqual(ordinary);
    const note = 'as the ordinary food, not checked on a pack';
    for (const field of ['nutrition', 'edibleShare', 'packs', 'keepsDays', 'gramsPerMl'])
      expect(result.sources[id]?.[field], field).toMatchObject({ quality: 'analogue', note });

    expect(failed((_, seed) => (seed.versionOf = 'milk-3-5'))).toContain(`labels ${id} versionOf`);
    expect(failed((_, seed) => (seed.versionOf = 'unicorn'))).toContain(`shape ${id} versionOf`);
    expect(failed((w) => (w.seeds.find((s) => s.id === 'milk-1-5')!.versionOf = 'milk-3-5'))).toContain(
      `shape ${id} versionOf`,
    );
    expect(failed((_, seed) => delete seed.lactose)).toContain(`labels ${id} lactose`);
    expect(failed((w) => (w.seeds.find((s) => s.id === 'milk-3-5')!.lactose = 'hidden'))).toContain(
      'labels milk-3-5 lactose',
    );
  });

  it('writes the two files and notices when they no longer match', async () => {
    const out = mkdtempSync(join(tmpdir(), 'nutrition-'));
    expect((await run(world(), out, { check: true })).stale).toEqual(['ingredients.json', 'sources.json']);
    await run(world(), out);
    expect((await run(world(), out, { check: true })).stale).toEqual([]);
    const path = join(out, 'ingredients.json');
    writeFileSync(path, readFileSync(path, 'utf8').replace('"fat": 14', '"fat": 14.5'));
    expect((await run(world(), out, { check: true })).stale).toEqual(['ingredients.json']);
  });

  it('takes a label listed twice for what it is', () => {
    const asPork = (labels: string[]) =>
      failures((w, seed) => {
        const mince = seed('beef-mince');
        Object.assign(mince, { id: 'pork-shoulder', labels, family: undefined });
        mince.keepsDays = { closed: 3, opened: 2, frozen: 180 };
        for (const map of [w.matches, w.ranges, w.aliases] as Record<string, unknown>[]) {
          map['pork-shoulder'] = map['beef-mince'];
          delete map['beef-mince'];
        }
        w.ids = w.ids!.map((id) => (id === 'beef-mince' ? 'pork-shoulder' : id));
      });
    expect(asPork(['pork', 'meat'])).toEqual([]);
    expect(asPork(['meat'])).toEqual(['labels pork-shoulder labels']);
    expect(asPork(['meat', 'meat'])).toEqual(['shape pork-shoulder labels', 'labels pork-shoulder labels']);
  });

  it('wants the reviewed name of the row', () => {
    expect(failures((w) => (w.matches['carrot']!.blsName = 'Zwiebel roh'))).toEqual([
      'sources carrot blsName',
    ]);
    expect(failures((w) => delete (w.matches['carrot'] as { blsName?: string }).blsName)).toEqual([
      'sources carrot blsName',
    ]);
  });

  it('wants a note when a locked range moves or an id is not locked', () => {
    const lockedThen = (change: (w: World) => void) =>
      failures((w) => {
        w.lock = structuredClone(w.ranges);
        change(w);
      });
    const kcal = (w: World) => w.ranges['carrot']!['kcal'] as [number, number];
    // Shifted, not wider.
    expect(lockedThen((w) => (w.ranges['carrot']!['kcal'] = [kcal(w)[0] + 1, kcal(w)[1] + 1]))).toEqual([
      'expected carrot kcal moved',
    ]);
    expect(lockedThen((w) => (w.ranges['carrot']!['kcal'] = [kcal(w)[0] - 1, kcal(w)[1] - 1]))).toEqual([
      'expected carrot kcal moved',
    ]);
    expect(lockedThen((w) => (w.ranges['carrot']!['kcal'] = [kcal(w)[0] + 1, kcal(w)[1] - 1]))).toEqual([]);
    expect(lockedThen((w) => delete w.lock!['carrot'])).toEqual([
      'expected carrot kcal unlocked',
      'expected carrot edibleShare unlocked',
      'expected carrot gramsPerPiece unlocked',
    ]);
    expect(
      lockedThen((w) => {
        delete w.lock!['carrot'];
        w.ranges['carrot']!['note'] = 'carrot: added later';
      }),
    ).toEqual([]);
  });

  it('refuses a missing state, a nameless other row and a lost cooked row', () => {
    for (const state of [undefined, 'Dry'])
      expect(failures((_, seed) => (seed('basmati-rice').state = state as string))).toContain(
        'state basmati-rice state',
      );
    const elsewhere = (sourceName?: string) =>
      failures((w, seed) => {
        delete w.matches['basmati-rice'];
        const row = { kind: 'other', ref: 'x', sourceName, carbMethod: 'available' };
        seed('basmati-rice').other = { ...row, protein: 7, fat: 1, carbohydrate: 78, fibre: 1 };
        seed('basmati-rice').sources['nutrition'] = { key: 'usda:0', quality: 'published' };
        seed('basmati-rice').noCookedRow = 'no BLS row';
      });
    expect(elsewhere('Rice, raw')).toEqual([]);
    for (const blank of [undefined, '', '  '])
      expect(elsewhere(blank)).toEqual(['state basmati-rice sourceName']);
    expect(failures((w) => (w.matches['basmati-rice']!.cookedCode = 'NOPE'))).toEqual([
      'sources basmati-rice cookedCode',
    ]);
  });

  it('accepts only rows of the reviewed archive', () => {
    expect(failures((w) => (w.extract.sha256 = '0'.repeat(64)))).toEqual(['sources bls-extract sha256']);
    expect(failures((w) => delete (w.extract as { sha256?: string }).sha256)).toEqual([
      'sources bls-extract sha256',
    ]);
  });

  it('fails a food without its opened days', () => {
    expect(failures((_, seed) => delete (seed('carrot').keepsDays as { opened?: number }).opened)).toContain(
      'shape carrot keepsDays.opened',
    );
  });

  it('holds the limits of state and balance exactly', () => {
    const water = (id: string, value: number) => failures((w) => (code(w, id).values['WATER'] = value));
    // Rice: the rest of 100 g is 87 g besides water, so 17 g is the most that still adds up.
    expect(water('basmati-rice', 17)).toEqual([]);
    expect(water('basmati-rice', 21)).toContain('state basmati-rice water');
    const protein = (value: number) =>
      failures((w) => {
        const { values } = code(w, 'chicken-breast');
        Object.assign(values, { PROT625: value, ENERCC: 4 * value + 9, WATER: 98 - value });
        w.ranges['chicken-breast']!['kcal'] = [90, 125];
      });
    expect(protein(25)).toEqual([]);
    expect(protein(26)).toEqual(['state chicken-breast protein']);
    expect(failures((w) => (code(w, 'basmati-rice').en = 'Rice polished boiled'))).toEqual([
      'state basmati-rice cooking word',
    ]);
    // Carrot: 1 + 0.2 + 6 + 3 g and 1 g ash, so 11.2 g besides water.
    expect(water('carrot', 93.8)).toEqual([]);
    expect(water('carrot', 94)).toEqual(['balance carrot']);
    expect(water('carrot', 78)).toEqual(['balance carrot']);
  });

  it('wants a reason where no cooked row checks the factor', () => {
    const without = (reason?: string) =>
      failures((w, seed) => {
        delete w.matches['basmati-rice']!.cookedCode;
        seed('basmati-rice').noCookedRow = reason;
      });
    for (const blank of [undefined, ' ']) expect(without(blank)).toEqual(['state basmati-rice noCookedRow']);
    expect(without('no cooked row in the BLS')).toEqual([]);
  });

  it('refuses a match for an unknown id', () => {
    expect(failures((w) => (w.matches['unicorn'] = w.matches['carrot']!))).toEqual(['sources unicorn match']);
  });

  it('wants the lock once a value has a source', () => {
    expect(failures((w) => (w.lock = null))).toEqual(['expected ranges-lock lock']);
    const empty = failures((w) => {
      w.lock = null;
      w.matches = {};
    });
    expect(empty).not.toContain('expected ranges-lock lock');
  });

  it('counts the one infusion as nothing and lets no other food use that', () => {
    const tea = (change: (w: World, seed: Seed) => void = () => {}) => {
      const w = world();
      const seed: Seed = {
        ...structuredClone(w.seeds.find((s) => s.id === 'basmati-rice')!),
        id: 'black-tea',
        name: { de: 'Schwarzer Tee', en: 'Black tea' },
        infusion: true,
      };
      delete seed.family;
      delete seed.cookedFactor;
      delete seed.sources['cookedFactor'];
      w.seeds.push(seed);
      w.ids = [...w.ids!, 'black-tea'];
      w.ranges['black-tea'] = { kcal: [0, 0], edibleShare: [0.95, 1] };
      w.lock = w.ranges;
      w.aliases['black-tea'] = ['tea'];
      change(w, seed);
      return build(w);
    };
    const failed = (change: (w: World, seed: Seed) => void) =>
      tea(change).failed.map((f) => `${f.rule} ${f.id} ${String(f.values['field'])}`);
    const result = tea();
    expect(result.failed.filter((f) => f.id === 'black-tea')).toEqual([]);
    expect(result.ingredients.find((i) => i.id === 'black-tea')).toMatchObject({
      per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0, fibre: 0, alcohol: 0 },
      source: { kind: 'other', ref: 'infusion' },
    });
    expect(result.sources['black-tea']?.nutrition).toMatchObject({ key: 'infusion', quality: 'assumed' });
    expect(failed((_, seed) => delete seed.infusion)).toContain('sources black-tea infusion');
    expect(failed((_, seed) => (seed.state = 'ready'))).toContain('sources black-tea infusion');
    expect(failed((w) => (w.matches['black-tea'] = w.matches['carrot']!))).toContain(
      'sources black-tea infusion',
    );
    // The flag alone buys nothing: the food still needs its values.
    const other = failed((w) => {
      delete w.matches['basmati-rice'];
      w.seeds.find((s) => s.id === 'basmati-rice')!.infusion = true;
    });
    expect(other).toContain('sources basmati-rice infusion');
    expect(other).toContain('sources basmati-rice nutrition');
  });

  it('stops at boiled or fried bacon', () => {
    const bacon = (de: string, en: string) =>
      failures((w) => {
        w.seeds.push({
          ...structuredClone(w.seeds[0]!),
          id: 'bacon',
          name: { de: 'Speck', en: 'Bacon' },
          state: 'ready',
        });
        w.extract.foods['B1'] = { de, en, values: code(w, 'carrot').values };
        w.matches['bacon'] = { code: 'B1', blsName: de, checkedBy: 'opus' };
      }).filter((f) => f.startsWith('state bacon'));
    expect(bacon('Speck gebraten', 'Bacon fried')).toEqual(['state bacon cooking word']);
    expect(bacon('Speck gekocht', 'Bacon boiled')).toEqual(['state bacon cooking word']);
    expect(bacon('Speck geräuchert', 'Bacon smoked')).toEqual([]);
  });

  it('takes a cooked row of the same food only', () => {
    const cooked = (de: string) =>
      failures((w) => {
        w.extract.foods['C9'] = { ...COOKED_RICE, de };
        w.matches['basmati-rice']!.cookedCode = 'C9';
      });
    expect(cooked('Reis poliert, gekocht')).toEqual([]);
    for (const de of ['Schwein Schulter roh', 'Schwein Schulter gekocht', 'Reis poliert, roh'])
      expect(cooked(de)).toEqual(['sources basmati-rice cookedCode']);
  });

  it('wants a note for an analogue or assumed value, and who checked the match', () => {
    expect(failures((w) => (w.matches['carrot']!.analogue = true))).toEqual(['sources carrot note']);
    expect(
      failures((w) => Object.assign(w.matches['carrot']!, { analogue: true, note: 'a relative' })),
    ).toEqual([]);
    const assumed = (note?: string) =>
      failures((w, seed) => {
        delete w.matches['carrot'];
        const row = { kind: 'other', ref: 'x', sourceName: 'Carrot, raw', carbMethod: 'available' };
        seed('carrot').other = { ...row, protein: 1, fat: 0.2, carbohydrate: 6, fibre: 3 };
        seed('carrot').sources['nutrition'] = { key: 'estimate', quality: 'assumed', ...{ note } };
      });
    expect(assumed()).toEqual(['sources carrot note']);
    expect(assumed('a typical value')).toEqual([]);
    for (const who of [undefined, 'haiku'])
      expect(failures((w) => (w.matches['carrot']!.checkedBy = who))).toEqual(['sources carrot checkedBy']);
  });

  it('refuses a match that would override another source', () => {
    expect(failures((_, seed) => (seed('carrot').other = { sourceName: 'Carrot, raw' }))).toEqual([
      'sources carrot other',
    ]);
  });

  it('lets an excuse cover only the rule it names', () => {
    const both = (excuses: Record<string, string>) =>
      failures((w) => {
        code(w, 'carrot').values['WATER'] = 75;
        code(w, 'carrot').values['OA'] = 3;
        code(w, 'carrot').values['ENERCC']! += 9;
        w.ranges['carrot']!['kcal'] = [20, 55];
        w.lock = structuredClone(w.ranges);
        w.matches['carrot']!.excuses = excuses;
        w.matches['carrot']!.note = 'checked';
      });
    expect(both({ balance: 'dry sample' })).toEqual(['other-energy carrot']);
    expect(both({ balance: ' ', 'other-energy': 'acids' })).toEqual(['balance carrot']);
    expect(both({ balance: 'dry sample', 'other-energy': 'acids' })).toEqual([]);
    expect(failures((w) => (w.matches['carrot']!.excuses = { energy: 'no' }))).toEqual([
      'sources carrot excuses',
    ]);
  });

  it('lets cured meat sold uncooked be ready and raw animal, with its own days', () => {
    const kassler = (closed: number) =>
      failures((w) => {
        w.seeds.push({
          ...structuredClone(w.seeds.find((s) => s.id === 'beef-mince')!),
          id: 'kassler',
          name: { de: 'Kasseler', en: 'Kassler' },
          state: 'ready',
          keepsDays: { closed, opened: 3, frozen: 60 },
        });
      }).filter((f) => /^(rawAnimal|limits) kassler/.test(f));
    expect(kassler(5)).toEqual([]);
    for (const days of [2, 8]) expect(kassler(days)).toContain('limits kassler keepsDays.closed');
  });

  it('stops at a ready food whose row was cooked again', () => {
    const row = (id: string, de: string) =>
      failures((w) => {
        w.seeds.push({ ...structuredClone(w.seeds[0]!), id, name: { de: id, en: id }, state: 'ready' });
        w.extract.foods['B1'] = { de, en: 'Cooked cured ware', values: code(w, 'carrot').values };
        w.matches[id] = { code: 'B1', blsName: de, checkedBy: 'opus' };
      }).filter((f) => f === `state ${id} cooking word`);
    for (const [id, de] of [
      ['kassler', 'Kasseler gekocht'],
      ['kassler', 'Kasseler gebraten'],
      ['smoked-salmon', 'Lachs pochiert'],
      ['ham-cooked', 'Schwein Schinken Rohpökelware gebraten'],
      ['wiener-sausage', 'Wiener Würstchen gegrillt'],
    ] as const)
      expect(row(id, de), de).toHaveLength(1);
    expect(row('ham-cooked', 'Schwein Kochschinken, Kochpökelware')).toEqual([]);
  });

  it('refuses a marinated row unless the name says so', () => {
    for (const id of ['chicken-breast', 'beef-mince'])
      expect(failures((w) => rename(w, id, 'Fleisch mariniert, roh', 'Meat marinated, raw'))).toContain(
        `state ${id} marinated`,
      );
    expect(
      failures((w, seed) => {
        rename(w, 'chicken-breast', 'Fleisch mariniert, roh', 'Meat marinated, raw');
        seed('chicken-breast').name = { de: 'Hähnchen, mariniert', en: 'Chicken, marinated' };
      }),
    ).toEqual([]);
  });
});
