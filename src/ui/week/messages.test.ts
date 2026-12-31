// The German of the week and of eating out is complete.
import { describe, expect, it } from 'vitest';
import eatingOutDe from '../eating-out/messages.de.ts';
import eatingOut from '../eating-out/messages.ts';
import weekDe from './messages.de.ts';
import week from './messages.ts';

const SETS: [string, Record<string, string>, Record<string, string>][] = [
  ['week', week, weekDe],
  ['eating out', eatingOut, eatingOutDe],
];
const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe.each(SETS)('German of %s', (_, english, de) => {
  it('has every key, with the same placeholders', () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(english).sort());
    for (const [key, text] of Object.entries(english)) expect(holes(de[key]!)).toEqual(holes(text));
  });
});
