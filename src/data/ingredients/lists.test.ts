import { describe, expect, it } from 'vitest';
import plan from '../../../docs/plans/WP-2.md?raw';
import recipePlan from '../../../docs/plans/WP-3.md?raw';
import { AISLES, attribution, FAMILIES, IDS_BY_AISLE, INGREDIENT_IDS, VINEGAR } from './index.ts';

const section = (text: string, from: string, to?: string) => {
  const rest = text.slice(text.indexOf(from) + from.length);
  return to === undefined ? rest : rest.slice(0, rest.indexOf(to));
};
const rows = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m.slice(1));

describe('the fixed lists', () => {
  const listed = rows(section(plan, '## Ingredient list'), /^\| `(\w+)` \((\d+)\) \| (.+) \|$/gm);

  it('hold the ids of the plan, aisle by aisle in walking order', () => {
    expect(Object.fromEntries(listed.map(([aisle, , ids]) => [aisle!, ids!.split(', ')]))).toEqual(
      IDS_BY_AISLE,
    );
    expect(listed.map(([aisle]) => aisle)).toEqual(AISLES.map((a) => a.id));
    expect(Object.keys(IDS_BY_AISLE)).toEqual(AISLES.map((a) => a.id));
    for (const [aisle, count] of listed)
      expect(IDS_BY_AISLE[aisle as keyof typeof IDS_BY_AISLE]).toHaveLength(Number(count));
  });

  it('hold 222 different ids and no empty aisle', () => {
    expect(INGREDIENT_IDS).toHaveLength(222);
    expect(new Set(INGREDIENT_IDS).size).toBe(222);
    for (const ids of Object.values(IDS_BY_AISLE)) expect(ids.length).toBeGreaterThan(0);
  });

  it('hold every id that the recipes use', () => {
    const appendix = section(recipePlan, '## Appendix: ingredient ids used');
    const used = rows(appendix.slice(appendix.indexOf(':')), /`([a-z0-9-]+)`/g).map(([id]) => id!);
    expect(used).toHaveLength(114);
    expect(used.filter((id) => !INGREDIENT_IDS.includes(id))).toEqual([]);
  });

  it('name the families of the plan', () => {
    const table = rows(
      section(plan, '### Families', '**Rule:**'),
      /^\| `([a-z-]+)` \| (.+?) · (.+?) \| (.+?) \|$/gm,
    );
    expect(table.map(([id, de, en]) => ({ id, de, en }))).toEqual(FAMILIES);
    expect(FAMILIES).toHaveLength(27);
    const members = table.flatMap(([, , , list]) => list!.split(', '));
    expect(new Set(members).size).toBe(members.length);
    expect(members).toHaveLength(72);
    expect(members.filter((id) => !INGREDIENT_IDS.includes(id))).toEqual([]);
  });

  it('name only existing ids for vinegar', () => {
    const ids = [
      ...VINEGAR.contains,
      ...VINEGAR.itself.flatMap((w) => ('ingredientId' in w ? w.ingredientId : [])),
    ];
    expect(ids.filter((id) => !INGREDIENT_IDS.includes(id))).toEqual([]);
  });

  it('credit the publisher of the nutrition table', () => {
    for (const part of ['Max Rubner-Institut', 'CC BY 4.0', 'https://doi.org/', 'energy recalculated'])
      expect(attribution).toContain(part);
  });
});
