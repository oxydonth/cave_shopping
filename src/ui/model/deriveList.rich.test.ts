// What WP4's `allocate` gives beyond the stand-in (`later`, `takenOverGrams`, `refill`,
// `freeze`), made by hand, so that the change to the real function breaks nothing.
import { describe, expect, it, vi } from 'vitest';
import type { ListItem, Need, WeekPlan } from '../../domain/types.ts';
import { ingredients, recipes } from '../fake/data.ts';
import { deriveList, toFreeze } from './deriveList.ts';
import { allocate, type Allocation } from './logic.ts';

vi.mock('./logic.ts', async (original) => ({
  ...(await original<typeof import('./logic.ts')>()),
  allocate: vi.fn(),
}));

type Given = Partial<Omit<Allocation, 'needs'> & { needs: (Need & { takenOverGrams?: number })[] }>;

/** `allocate` answers each plan with its hand-made result. */
function results(byPlan: Record<string, Given>) {
  vi.mocked(allocate).mockImplementation((plan) => ({
    uses: [],
    free: [],
    needs: [],
    later: [],
    unknown: [],
    ...byPlan[plan.id],
  }));
}

const need = (ingredientId: string, grams: number, more: object = {}) => ({
  ingredientId,
  grams,
  usedGrams: grams,
  firstUse: '2027-01-09',
  ...more,
});

const plan = (id: string, shoppingDay: string, patch: Partial<WeekPlan> = {}): WeekPlan => ({
  id,
  shoppingDay,
  weekStart: shoppingDay,
  batches: [],
  meals: [],
  guests: [],
  ...patch,
});
const older = plan('old', '2027-01-02');
const next = plan('new', '2027-01-09');

const derive = (of: WeekPlan, today: string, rows: ListItem[] = [], open = [older, next]) =>
  deriveList(of, open, rows, [], recipes, ingredients, today, null);

const ticked = (planId: string, ingredientId: string, grams: number): ListItem => ({
  id: `${planId}-${ingredientId}`,
  ingredientId,
  text: '',
  packs: [{ grams, count: 1 }],
  chain: null,
  list: 'week',
  checked: true,
  checkedPacks: [{ grams, count: 1 }],
  finished: null,
  part: 1,
  neededGrams: grams,
  source: 'plan',
  weekPlanId: planId,
});

describe('a richer allocation', () => {
  it('takes bought weight as it is, with no edible share applied again', () => {
    // 750 g of edible carrot are 937.5 g in the shop, and that is what `allocate` says.
    const carrot = { ...ingredients.get('carrot')!, edibleShare: 0.8 };
    const foods = new Map([...ingredients, ['carrot', carrot]]);
    results({ new: { needs: [need('carrot', 937.5)] } });
    const [row] = deriveList(next, [], [], [], recipes, foods, '2027-01-04', null).put;
    expect(row).toMatchObject({ neededGrams: 937.5, packs: [{ grams: 1000, count: 1 }] });
  });

  it('buys nothing of what is only for later', () => {
    results({ new: { later: [{ ingredientId: 'trout', grams: 300, firstUse: '2027-01-16' }] } });
    expect(derive(next, '2027-01-09')).toEqual({ put: [], remove: [] });
  });

  it('adds nothing on top of what the needs say the older plan left for this trip', () => {
    results({
      old: { later: [{ ingredientId: 'chicken', grams: 400, firstUse: '2027-01-09' }] },
      new: { needs: [need('chicken', 1000, { takenOverGrams: 400 })] },
    });
    expect(derive(next, '2027-01-05').put).toMatchObject([{ ingredientId: 'chicken', neededGrams: 1000 }]);
  });

  describe('on the next shopping day', () => {
    const left = need('chicken', 400);

    it('lists what the next trip brings for the older plan only there', () => {
      results({
        old: { needs: [left] },
        new: { needs: [need('chicken', 1000, { takenOverGrams: 400 })] },
      });
      // The day before, both plans are apart.
      expect(derive(older, '2027-01-08').put).toMatchObject([{ neededGrams: 400 }]);
      expect(derive(older, '2027-01-09').put).toEqual([]);
      expect(derive(next, '2027-01-09').put).toMatchObject([{ neededGrams: 1000 }]);
    });

    it('keeps on the older list what the next plan does not bring', () => {
      results({
        old: { needs: [need('chicken', 400), need('rice', 200)] },
        new: { needs: [need('chicken', 1000, { takenOverGrams: 100 })] },
      });
      expect(derive(older, '2027-01-09').put).toMatchObject([
        { ingredientId: 'chicken', neededGrams: 300 },
        { ingredientId: 'rice', neededGrams: 200 },
      ]);
    });

    it('drops a need that was more than its use only for keeping', () => {
      // Two packs are needed because one spoils; the use itself is taken over.
      results({
        old: { needs: [need('chicken', 600, { usedGrams: 400 })] },
        new: { needs: [need('chicken', 400, { takenOverGrams: 400 })] },
      });
      expect(derive(older, '2027-01-09').put).toEqual([]);
    });

    it('counts what was ticked for the older plan and never put away', () => {
      results({
        old: { needs: [left] },
        new: { needs: [need('chicken', 1000, { takenOverGrams: 400 })] },
      });
      const trolley = [ticked('old', 'chicken', 600)];
      // 600 g in the trolley serve the 400 g taken over, not the new week.
      expect(derive(next, '2027-01-09', trolley).put).toMatchObject([{ neededGrams: 600 }]);
      expect(derive(next, '2027-01-08', trolley).put).toMatchObject([{ neededGrams: 1000 }]);
    });

    it('does not count it once the older plan has cooked with that food', () => {
      results({ new: { needs: [need('chicken', 1000, { takenOverGrams: 400 })] } });
      const cooked = plan('old', '2027-01-02', {
        batches: [{ id: 'b', recipeId: 'chicken-tray', scale: 1, cookDate: '2027-01-05', cooked: true }],
      });
      const rows = [ticked('old', 'chicken', 600)];
      expect(derive(next, '2027-01-09', rows, [cooked, next]).put).toMatchObject([{ neededGrams: 1000 }]);
    });

    it('looks at what the pot was cooked with, not at what the recipe names', () => {
      results({ new: { needs: [need('trout', 1000, { takenOverGrams: 400 })] } });
      const rows = [ticked('old', 'trout', 600)];
      const grams = (recipeId: string, swaps?: Record<string, string>) => {
        const batch = { id: 'b', recipeId, scale: 1, cookDate: '2027-01-05', cooked: true as const };
        const cooked = plan('old', '2027-01-02', { batches: [{ ...batch, ...(swaps && { swaps }) }] });
        return derive(next, '2027-01-09', rows, [cooked, next]).put.map((row) => row.neededGrams);
      };
      expect(grams('chicken-tray')).toEqual([600]);
      expect(grams('chicken-tray', { chicken: 'trout' })).toEqual([1000]);
      // Nobody here knows what it held.
      expect(grams('from-a-newer-app')).toEqual([1000]);
      expect(grams('chicken-tray', { rice: 'from-a-newer-app' })).toEqual([1000]);
    });
  });

  it('puts a refill on the stock-up list, beside what the week needs', () => {
    results({ new: { needs: [need('barberry', 20), need('barberry', 80, { refill: true })] } });
    const rows = derive(next, '2027-01-04').put;
    expect(rows.map((r) => [r.list, r.neededGrams])).toEqual([
      ['week', 20],
      ['stockUp', 80],
    ]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
  });

  it('does not ask for a refill that is already on this trip', () => {
    results({ new: { needs: [need('barberry', 20), need('barberry', 80, { refill: true })] } });
    const along: ListItem = {
      ...ticked('new', 'barberry', 100),
      id: 'along',
      source: 'manual',
      checked: false,
      checkedPacks: null,
    };
    // The added row covers the refill, never what the week's dishes need.
    expect(derive(next, '2027-01-04', [along]).put.map((r) => r.list)).toEqual(['week']);
    // One added to another week's trip does not count here.
    const elsewhere = { ...along, weekPlanId: 'old' };
    expect(derive(next, '2027-01-04', [elsewhere]).put.map((r) => r.list)).toEqual(['week', 'stockUp']);
  });

  it('marks the rows of which something goes into the freezer', () => {
    const rows = [
      { ...ticked('new', 'chicken', 600), id: 'meat' },
      { ...ticked('new', 'rice', 1000), id: 'grain' },
    ];
    vi.mocked(allocate).mockImplementation((_, stock) => ({
      free: [],
      needs: [],
      later: [],
      unknown: [],
      uses: stock.map((s) => ({
        stockId: s.id,
        ingredientId: s.ingredientId,
        batchId: 'b',
        date: '2027-01-14',
        grams: s.grams,
        ...(s.ingredientId === 'chicken' && { freeze: true as const }),
      })),
    }));
    const data = {
      plans: [
        plan('new', '2027-01-09', {
          batches: [{ id: 'b', recipeId: 'chicken-tray', scale: 1, cookDate: '2027-01-14' }],
        }),
      ],
      planInfo: new Map(),
      list: rows,
    };
    expect([...toFreeze(data, [], recipes, ingredients, '2027-01-09')]).toEqual(['meat']);
  });
});
