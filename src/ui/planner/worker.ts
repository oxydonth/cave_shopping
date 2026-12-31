// Plans a week beside the page: seconds on a phone (WP-4). One input in, one reply out.
import '../../app/zod-setup.ts';
import { buildWeek } from '../../logic/build.ts';
import type { WeekInput } from '../../domain/types.ts';
import type { BuildResult } from '../contract.ts';

export type PlanReply = { result: BuildResult } | { error: string };

// The types of the page's `self`, not of a worker's, are loaded.
const self_ = self as unknown as {
  onmessage: (event: MessageEvent<WeekInput>) => void;
  postMessage(reply: PlanReply): void;
};

self_.onmessage = ({ data }) => {
  try {
    self_.postMessage({ result: buildWeek(data) });
  } catch (error) {
    self_.postMessage({ error: String(error) });
  }
};
