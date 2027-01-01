// Compares the shops beside the page. One input in; progress, and then one answer out. The clock is only
// an emergency brake: everything else is counted, so that both phones find the same week.
import '../app/zod-setup.ts';
import type { OptimiseInput, OptimiseResult } from '../domain/types.ts';
import { BRAKE_MS } from './limits.ts';
import { compare } from './shops.ts';

export type OptimiseReply = { progress: number } | { result: OptimiseResult } | { error: string };

// The types of the page's `self`, not of a worker's, are loaded.
const self_ = self as unknown as {
  onmessage: (event: MessageEvent<OptimiseInput>) => void;
  postMessage(reply: OptimiseReply): void;
};

self_.onmessage = ({ data }) => {
  const start = Date.now();
  try {
    const { result } = compare(data, {
      onProgress: (progress) => self_.postMessage({ progress }),
      isLate: () => Date.now() - start > BRAKE_MS,
    });
    self_.postMessage({ result });
  } catch (error) {
    self_.postMessage({ error: String(error) });
  }
};
