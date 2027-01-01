// The committed seeds and ranges, held against the tables of the plans. They need
// no nutrition values.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IDS_BY_AISLE, INGREDIENT_IDS } from '../../src/data/ingredients/ids.ts';
import { build, readInput } from './build.mjs';
import * as tables from './lib/tables.mjs';

const dir = new URL('.', import.meta.url).pathname;
const input = await readInput(dir);
const seeds = input.seeds as {
  id: string;
  name: { de: string; en: string };
  state: string;
  search: { de: string; en: string };
  edibleShare: number;
  gramsPerPiece?: number;
  pieceStep?: number;
  keepsDays: { closed: number; frozen?: number };
  labels: string[];
  family?: string;
  rawAnimal?: true;
  versionOf?: string;
  lactose?: string;
}[];
const seed = (id: string) => seeds.find((s) => s.id === id)!;

const plan = (name: string) => readFileSync(new URL(`../../docs/plans/${name}`, import.meta.url), 'utf8');
const wp2 = plan('WP-2.md');
const between = (from: string, to: string) =>
  wp2.slice(wp2.indexOf(from), wp2.indexOf(to, wp2.indexOf(from) + 1));
const ticked = (text: string) => [...text.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]!);
const sorted = <T>(list: T[]) => [...list].sort();

describe('the tables of the build', () => {
  it('hold the labels of the plan', () => {
    const rows = [...between('| Labels | Ids |', '`lactose` means').matchAll(/^\| ([^|]+) \| ([^|]+) \|$/gm)]
      .map(([, labels, ids]) => [labels!.toLowerCase().split(/, | and /), ids!.split(', ')] as const)
      .filter(([labels]) => !['labels', 'none'].includes(labels[0]!));
    const planned = Object.fromEntries(
      rows.flatMap(([labels, ids]) => ids.map((id) => [id, sorted(labels)])),
    );
    const built = Object.fromEntries(
      tables.LABEL_GROUPS.flatMap(([labels, ids]) => ids.map((id) => [id, sorted(labels)])),
    );
    expect(built).toEqual(planned);
    expect(INGREDIENT_IDS.length - Object.keys(built).length).toBe(120);
  });

  it('hold the "without" ids of the plan', () => {
    const rows = [
      ...between('| "ohne …" in both names |', '`bratwurst` varies').matchAll(
        /^\| ohne (\S.*?) \| (.+) \|$/gm,
      ),
    ];
    const english: Record<string, string> = {
      Milch: 'milk',
      Ei: 'egg',
      Gluten: 'gluten',
      Wein: 'wine',
      Alkohol: 'alcohol',
    };
    const planned = Object.fromEntries(
      rows.flatMap(([, what, ids]) =>
        ticked(ids!).map((id) => [id, what!.split(' und ').map((w) => english[w])]),
      ),
    );
    expect(tables.WITHOUT).toEqual(planned);
  });

  it('hold the families, raw animal foods and piece steps of the plan', () => {
    const families = [
      ...between('### Families', '**Rule:**').matchAll(/^\| `([a-z-]+)` \|[^|]+\| (.+) \|$/gm),
    ];
    expect(tables.FAMILY_MEMBERS).toEqual(
      Object.fromEntries(families.map(([, id, members]) => [id, members!.split(', ')])),
    );
    const raw = between('- **`rawAnimal`:**', 'Never for cured');
    expect(sorted(tables.RAW_ANIMAL)).toEqual(
      sorted(ticked(raw).filter((id) => INGREDIENT_IDS.includes(id))),
    );
    expect(tables.RAW_ANIMAL).toHaveLength(22);
    const steps = between('| Step | Ids |', '- **Keeping times:**');
    expect(tables.PIECE_STEPS).toEqual(
      Object.fromEntries([
        ...ticked(/^\| 1 \|.*$/m.exec(steps)![0]).map((id) => [id, 1]),
        ...ticked(/^\| 0\.5 \|.*$/m.exec(steps)![0]).map((id) => [id, 0.5]),
      ]),
    );
  });
});

describe('milk', () => {
  const rows = [
    ...plan('lactose-free.md').matchAll(/^\| (Has a version|`butter`|`ripened`|None) \| (.+?) \| .+ \|$/gm),
  ].map(([, group, foods]) => [group!.replaceAll('`', ''), ticked(foods!)] as const);
  const planned = (group: string) => sorted(rows.flatMap(([g, ids]) => (g === group ? ids : [])));
  const milky = seeds.filter((s) => s.labels.includes('lactose') && !s.versionOf).map((s) => s.id);
  const inGroup = (group: string) => sorted(seeds.filter((s) => s.lactose === group).map((s) => s.id));

  it('is in 40 foods, in the groups of the plan', () => {
    expect(milky).toHaveLength(40);
    expect(inGroup('butter')).toEqual(planned('butter'));
    expect(inGroup('ripened')).toEqual(planned('ripened'));
    const elsewhere = rows.flatMap(([, ids]) => ids);
    expect(inGroup('hidden')).toEqual(sorted(milky.filter((id) => !elsewhere.includes(id))));
    expect(inGroup('hidden')).toHaveLength(19);
    for (const id of planned('None')) expect(seed(id).lactose, id).toBeUndefined();
    expect(planned('None')).toEqual(['cottage-cheese', 'feta', 'kashk', 'skyr']);
  });

  it('has 12 lactose-free versions, each beside its food and with its label', () => {
    const versions = seeds.filter((s) => s.versionOf);
    expect(sorted(versions.map((s) => s.versionOf!))).toEqual(planned('Has a version'));
    expect(versions).toHaveLength(12);
    expect(inGroup('free')).toEqual(sorted(versions.map((s) => s.id)));
    for (const s of versions) {
      expect(s.id).toBe(`${s.versionOf}-lactose-free`);
      expect(INGREDIENT_IDS.indexOf(s.id)).toBe(INGREDIENT_IDS.indexOf(s.versionOf!) + 1);
      expect(s.labels).toEqual(seed(s.versionOf!).labels);
      expect(s.name.de).toMatch(/^Laktosefreie[r]? /);
      expect(s.name.en).toMatch(/^Lactose-free /);
      expect(input.ranges[s.id]).toMatchObject({
        kcal: (input.ranges[s.versionOf!] as { kcal: number[] }).kcal,
      });
    }
  });
});

describe('the seeds', () => {
  it('are one per id, filed by aisle', () => {
    for (const [aisle, ids] of Object.entries(IDS_BY_AISLE)) {
      const file = JSON.parse(readFileSync(`${dir}seed/${aisle}.json`, 'utf8')) as { id: string }[];
      expect(file.map((s) => s.id)).toEqual(ids);
    }
    expect(seeds).toHaveLength(222);
  });

  it('pass every rule that needs no nutrition value and no alias', () => {
    const result = build({ ...input, matches: {}, extract: { foods: {} }, aliases: {} });
    const rest = result.findings.filter(
      (f) => f.rule !== 'aliases' && !(f.rule === 'sources' && f.values['field'] === 'nutrition'),
    );
    expect(rest).toEqual([]);
  });

  it('have a state and search words', () => {
    for (const s of seeds) {
      expect(['raw', 'dry', 'drained', 'ready']).toContain(s.state);
      expect(s.search.de && s.search.en, s.id).toBeTruthy();
      if (/-dry$/.test(s.id)) expect(s.state, s.id).toBe('dry');
      if (/-can$/.test(s.id)) expect(s.state, s.id).toBe('drained');
    }
  });

  it('have ranges for exactly these ids', () => {
    expect(sorted(Object.keys(input.ranges))).toEqual(sorted([...INGREDIENT_IDS]));
  });

  it('count eggs, and know what may be frozen', () => {
    const egg = seed('egg');
    expect(Math.abs(egg.gramsPerPiece! * egg.edibleShare - 55)).toBeLessThanOrEqual(0.5);
    for (const id of ['beef-mince', 'beef-stewing', 'mixed-rye-bread'])
      expect(seed(id).keepsDays.frozen, id).toBeGreaterThan(0);
    for (const id of ['egg', 'yoghurt-3-5', 'peas-frozen'])
      expect(seed(id).keepsDays.frozen, id).toBeUndefined();
  });

  it('give every dish of the recipe plan its labels', () => {
    const letters: [string, string][] = [
      ['P', 'pork'],
      ['M', 'meat'],
      ['F', 'fish'],
      ['N', 'nuts'],
      ['G', 'gluten'],
      ['L', 'lactose'],
      ['E', 'egg'],
      ['A', 'alcohol'],
    ];
    const dishes = plan('WP-3.md')
      .split('\n')
      .map((line) => line.split('|').map((cell) => cell.trim()))
      .filter((cells) => /^`[a-z0-9-]+`$/.test(cells[1] ?? '') && /^\d+–\d+$/.test(cells[5] ?? ''));
    expect(dishes).toHaveLength(85);
    for (const cells of dishes) {
      const items = cells[4]!.split(', ').map((item) => item.split(' ')[0]!);
      const found = new Set(items.flatMap((id) => seed(id).labels));
      const calculated = letters.filter(([, label]) => found.has(label)).map(([letter]) => letter);
      expect(sorted(calculated), cells[1]).toEqual(sorted([...cells[8]!]));
    }
  });
});

describe('the expected ranges', () => {
  const kcal = (id: string) => (input.ranges[id] as { kcal: [number, number] }).kcal;
  const holds = (id: string, value: number) => value >= kcal(id)[0] && value <= kcal(id)[1];

  it.each<[string, ...number[]]>([
    ['kassler', 110, 125],
    ['potato-dumpling-dough', 90, 104],
    ['cream-cheese', 225, 249],
    ['lamb-shank', 200],
    ['lamb-shoulder', 150, 170],
    ['pork-shoulder', 150, 170],
    ['chicken-whole', 215],
    ['trout', 141],
  ])('admit a sensible %s', (id, ...values) => {
    for (const value of values) expect(holds(id, value), `${value}`).toBe(true);
  });

  it.each<[string, number]>([
    ['cocoa', 380],
    ['prawns-frozen', 99],
  ])('refuse the other product for %s', (id, value) => {
    expect(holds(id, value)).toBe(false);
  });
});

describe('the gate', () => {
  it('has a locked range for every id, and none has moved since', () => {
    expect(sorted(Object.keys(input.lock!))).toEqual(sorted([...INGREDIENT_IDS]));
    const { findings } = build({ ...input, matches: {}, extract: { foods: {} }, aliases: {} });
    expect(findings.filter((f) => f.rule === 'expected')).toEqual([]);
  });
});
