// A shop refuses this server, not one household: nobody's job asks it again until
// somebody has turned it on after the last refusal.
export function refusalHolds(
  households: readonly { refusedAt: string | null; resumedAt: string | null }[],
): boolean {
  const last = (stamps: (string | null)[]) =>
    stamps
      .map((s) => s ?? '')
      .sort()
      .at(-1) ?? '';
  return last(households.map((h) => h.refusedAt)) > last(households.map((h) => h.resumedAt));
}
