// Plans a week beside the page: seconds on a phone (WP-4). One input in, one reply out.
// A meal out too: repairing the week takes over 100 ms with the processor slowed six times.
import '../../app/zod-setup.ts';
import { buildWeek } from '../../logic/build.ts';
import { eatOut } from '../../logic/eatOut.ts';
import type { WeekInput } from '../../domain/types.ts';
import type { BuildResult } from '../contract.ts';

export type EatOutArgs = Parameters<typeof eatOut>;
export type EatOutAnswer = ReturnType<typeof eatOut>;
export type PlanReply = { result: BuildResult } | { options: EatOutAnswer['options'] } | { error: string };

// The types of the page's `self`, not of a worker's, are loaded.
const self_ = self as unknown as {
  onmessage: (event: MessageEvent<WeekInput | { eatOut: EatOutArgs }>) => void;
  postMessage(reply: PlanReply): void;
};

self_.onmessage = ({ data }) => {
  try {
    if ('eatOut' in data) self_.postMessage(eatOut(...data.eatOut));
    else self_.postMessage({ result: buildWeek(data) });
  } catch (error) {
    self_.postMessage({ error: String(error) });
  }
};
