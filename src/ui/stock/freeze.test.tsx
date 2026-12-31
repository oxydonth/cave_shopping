// What has to go into the freezer and comes out of it, on the real port and the built-in dishes.
import { describe, expect, it } from 'vitest';
import type { DateStr } from '../../domain/types.ts';
import { openStore, setupOf } from '../fake/scenarios.ts';
import '../list/routes.tsx';
import { boughtActions } from '../model/inventory.ts';
import { weekStartOf } from '../model/logic.ts';
import type { AppPort, Snapshot } from '../port.ts';
import { createRealPort } from '../real/port.ts';
import { weekInput } from '../week/weekInput.ts';

/** A Wednesday, and the shopping day of the week built. */
const SHOPPING: DateStr = '2027-01-06';
let ops = 0;
const op = () => `op-${++ops}`;

interface Under {
  port: AppPort;
  /** Set by the test: the day this phone is on. */
  day: DateStr;
}

async function built(seed: number): Promise<Under> {
  let ticks = 0;
  const now = () => Date.parse(`${SHOPPING}T12:00:00Z`) + ticks++;
  const store = openStore(setupOf('noPlan', SHOPPING), SHOPPING, now);
  const under = { day: SHOPPING } as Under;
  under.port = createRealPort(store, { today: () => under.day });
  const s = under.port.getSnapshot();
  const input = weekInput(s, SHOPPING, weekStartOf(SHOPPING, 6), { seed });
  const result = await under.port.build(input, new AbortController().signal);
  const plan = 'plan' in result ? result.plan : result.closest;
  await under.port.dispatch({ opId: op(), kind: 'savePlan', plan, chains: [] });
  return under;
}

const openRows = (s: Snapshot) =>
  s.list.filter((row) => row.source === 'plan' && row.list === 'week' && !row.checked && !row.finished);
const rowNames = (s: Snapshot) => openRows(s).map((r) => `${r.ingredientId} ${r.neededGrams}`);

async function shop({ port, day }: Under): Promise<void> {
  for (const row of openRows(port.getSnapshot())) {
    await port.dispatch({ opId: op(), kind: 'checkItem', itemId: row.id, packs: row.packs });
  }
  const s = port.getSnapshot();
  const done = s.list.filter((r) => r.checked && !r.finished);
  const items = done.map((r) => ({ id: r.id, chain: r.chain }));
  const actions = boughtActions(done, s.ingredients, day);
  await port.dispatch({ opId: op(), kind: 'finishShopping', items, on: day, actions });
}

const SEEDS = Array.from({ length: 12 }, (_, n) => n + 1);

describe('after "Done shopping"', () => {
  it('asks for nothing that was just bought, also what has to be frozen', async () => {
    for (const seed of SEEDS) {
      const under = await built(seed);
      await shop(under);
      expect(rowNames(under.port.getSnapshot()), `seed ${seed}`).toEqual([]);
    }
  }, 60_000);
});
