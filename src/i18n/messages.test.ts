import { describe, expect, it } from 'vitest';
import sync from '../sync/messages.ts';
import barcode from '../ui/barcode/messages.ts';
import ui from '../ui/messages.ts';
import offerEntry from '../ui/offer-entry/messages.ts';
import offers from '../ui/offers/messages.ts';
import ownRecipes from '../ui/own-recipes/messages.ts';
import progress from '../ui/progress/messages.ts';
import receipts from '../ui/receipts/messages.ts';
import stock from '../ui/stock/messages.ts';
import app from './app.ts';
import { english } from './index.ts';

const sets = { app, sync, ui, offerEntry, receipts, offers, stock, ownRecipes, progress, barcode };

describe('message keys', () => {
  it.each(Object.entries(sets))('of %s carry its prefix', (id, messages) => {
    expect(Object.keys(messages).filter((key) => !key.startsWith(`${id}.`))).toEqual([]);
  });

  it('never collide, and every set is loaded', () => {
    const keys = Object.values(sets).flatMap((messages) => Object.keys(messages));
    expect(new Set(keys).size).toBe(keys.length);
    expect(Object.keys(english).sort()).toEqual(keys.sort());
  });
});
