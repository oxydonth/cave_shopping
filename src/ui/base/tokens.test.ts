import { describe, expect, it } from 'vitest';

// Vitest empties CSS imports, and the app's types have no Node: this declares the one call.
declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: URL, encoding: 'utf8'): string };
};
const css = process
  .getBuiltinModule('node:fs')
  .readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

const tokens = new Map(
  [...css.matchAll(/--([\w-]+): light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\);/g)].map(
    ([, name, light, dark]) => [name!, { light: light!, dark: dark! }],
  ),
);

/** WCAG 2.2. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};

const BACKGROUNDS = ['ground', 'surface', 'sunken'];
const TEXTS = ['ink', 'muted', 'action', 'good', 'warn', 'bad', 'person-a', 'person-b'];

describe.each(['light', 'dark'] as const)('contrast, %s', (theme) => {
  const colour = (name: string) => tokens.get(name)![theme];

  it.each(TEXTS)('%s is at least 4.7:1 on every background', (text) => {
    for (const background of BACKGROUNDS) {
      expect(contrast(colour(text), colour(background)), background).toBeGreaterThanOrEqual(4.7);
    }
  });

  it('control edges are at least 3.1:1 on every background', () => {
    for (const background of BACKGROUNDS) {
      expect(contrast(colour('line'), colour(background)), background).toBeGreaterThanOrEqual(3.1);
    }
  });

  it('text on the main button is at least 4.7:1', () => {
    expect(contrast(colour('on-action'), colour('action'))).toBeGreaterThanOrEqual(4.7);
  });
});
