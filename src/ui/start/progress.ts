// How far this phone is in the first start. Answers are stored as data; what can be
// skipped leaves no trace there, so this phone remembers the pages it has left.
// Empty on a phone that joins later: then only what is really missing is asked.
const KEY = 'cave_shopping:start';

export function doneHere(): ReadonlySet<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markDone(step: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...doneHere(), step])]));
  } catch {
    // Without storage a reload asks the skippable pages again.
  }
}

export function clearStart(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored then.
  }
}
