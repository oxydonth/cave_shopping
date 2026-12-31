import { describe, expect, it } from 'vitest';
import german from './messages.de.ts';
import english from './messages.ts';

const holes = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(([hole]) => hole).sort();

describe('the German texts of the list', () => {
  it('has every key, with the same placeholders', () => {
    const de: Record<string, string> = german;
    expect(Object.keys(de).sort()).toEqual(Object.keys(english).sort());
    for (const [key, text] of Object.entries(english)) expect(holes(de[key]!), key).toEqual(holes(text));
  });
});
