// privacy: sample-data
// The worker itself, with a clock that the test turns: only here the emergency brake is connected.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OptimiseInput, OptimiseResult } from '../domain/types.ts';
import { optimise } from './index.ts';
import { BRAKE_MS } from './limits.ts';
import { wrongMoney, wrongRules } from './test/checks.ts';
import { invented } from './test/data.ts';
import type { OptimiseReply } from './worker.ts';

const replies: OptimiseReply[] = [];
const thread = {
  onmessage: null as ((event: { data: OptimiseInput }) => void) | null,
  postMessage: (reply: OptimiseReply) => void replies.push(reply),
};

beforeEach(async () => {
  replies.length = 0;
  vi.stubGlobal('self', thread);
  vi.resetModules();
  await import('./worker.ts');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const given = invented(6081, { shops: 3, home: 0.3 }).input;
/**
 * The answer, and how often the worker looked at the clock. `at` says how late it is then, in milliseconds;
 * the clock itself does not begin at 0.
 */
function ask(input: OptimiseInput, at: (asked: number) => number): { asked: number; answer: OptimiseReply } {
  let asked = 0;
  const now = vi.spyOn(Date, 'now').mockImplementation(() => 1_000_000 + at(asked++));
  thread.onmessage!({ data: input });
  now.mockRestore();
  return { asked, answer: replies.at(-1)! };
}
const resultOf = (answer: OptimiseReply): OptimiseResult => {
  if (!('result' in answer)) throw new Error(`No result: ${JSON.stringify(answer)}`);
  return answer.result;
};

describe('the worker', () => {
  it('answers like the same comparison on the page, as long as 10 seconds are not over', () => {
    const { asked, answer } = ask(given, (n) => (n === 0 ? 0 : BRAKE_MS));
    expect(asked).toBeGreaterThan(30);
    expect(BRAKE_MS).toBe(10_000);
    expect(resultOf(answer)).toEqual(optimise(given));
    expect(resultOf(answer)).toMatchObject({ finished: true, notSearched: [] });
    const parts = replies.slice(0, -1).map((reply) => ('progress' in reply ? reply.progress : NaN));
    expect(parts).toEqual([...parts].sort((a, b) => a - b));
    expect(parts.at(-1)).toBe(1);
  });

  it.each([1, 12, 40])('stops after look %s at the clock if it is later, with a valid week', (most) => {
    const { asked, answer } = ask(given, (n) => (n > most ? BRAKE_MS + 1 : n));
    // It does not go on looking once it is late.
    expect(asked).toBe(most + 2);
    const found = resultOf(answer);
    expect(found).toMatchObject({ finished: false, pair: null, noWeek: [] });
    expect([...found.ranked.flatMap((one) => one.chains), ...found.notSearched].sort()).toEqual(given.chains);
    for (const option of found.ranked)
      expect([...wrongRules(given, option), ...wrongMoney(given, option)]).toEqual([]);
  });

  it('says so if something goes wrong', () => {
    const { answer } = ask({ ...given, recipes: null as never }, () => 0);
    expect(answer).toEqual({ error: expect.stringMatching(/Error/) });
  });
});
