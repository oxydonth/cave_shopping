import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { rowId, uuidV5 } from './ids.ts';

/** The same UUID with the platform's own SHA-1. */
async function reference(namespace: string, name: string): Promise<string> {
  const space = namespace
    .replaceAll('-', '')
    .match(/../g)!
    .map((pair) => parseInt(pair, 16));
  const data = new Uint8Array([...space, ...new TextEncoder().encode(name)]);
  const out = new Uint8Array(await crypto.subtle.digest('SHA-1', data)).slice(0, 16);
  out[6] = (out[6]! & 0x0f) | 0x50;
  out[8] = (out[8]! & 0x3f) | 0x80;
  const hex = Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

describe('derived ids', () => {
  const dns = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

  it('are UUID version 5, for names of any length', async () => {
    expect(uuidV5(dns, 'python.org')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
    await fc.assert(
      fc.asyncProperty(fc.string({ unit: 'grapheme', maxLength: 200 }), async (name) => {
        expect(uuidV5(dns, name)).toBe(await reference(dns, name));
      }),
    );
  });

  it('are the same on both phones and differ between tables and rows', () => {
    const meal = { planId: 'p', personId: 'a', date: '2027-01-04', slot: 'dinner' };
    expect(rowId('meals', meal)).toBe(rowId('meals', { ...meal }));
    expect(rowId('meals', { ...meal, kind: 'batch' })).toBe(rowId('meals', meal));
    expect(rowId('meals', { ...meal, slot: 'lunch' })).not.toBe(rowId('meals', meal));
    expect(rowId('weight_goals', meal)).not.toBe(rowId('target_notes', meal));
  });

  it('name a calculated list row by plan, list, ingredient and part', () => {
    const row = { planId: 'p', source: 'plan', list: 'week', ingredientId: 'rice', part: 1 };
    expect(rowId('list_items', row)).not.toBe(rowId('list_items', { ...row, part: 11 }));
    expect(() => rowId('list_items', { ...row, source: 'manual' })).toThrow('random');
  });

  it('name a split lot by ref and ingredient only', () => {
    const lot = { ref: 'r', ingredientId: 'rice', origin: 'split', packGrams: 500, number: 1 };
    expect(rowId('stock_lots', lot)).toBe(rowId('stock_lots', { ...lot, packGrams: 200 }));
    expect(rowId('stock_lots', { ...lot, origin: 'bought' })).not.toBe(
      rowId('stock_lots', { ...lot, origin: 'bought', packGrams: 200 }),
    );
  });

  it('refuse a row that lacks a naming column, and tables with random ids', () => {
    expect(() => rowId('meals', { planId: 'p' })).toThrow('personId');
    expect(() => rowId('pots', {})).toThrow('random');
  });
});
