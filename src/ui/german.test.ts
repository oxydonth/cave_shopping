// Everything that belongs to no screen step has German; the steps write their own.
import { describe, expect, it } from 'vitest';
import app from '../i18n/app.ts';
import german from '../i18n/de/app.ts';
import barcodeDe from '../i18n/de/barcode.ts';
import offerEntryDe from '../i18n/de/offerEntry.ts';
import offersDe from '../i18n/de/offers.ts';
import ownRecipesDe from '../i18n/de/ownRecipes.ts';
import progressDe from '../i18n/de/progress.ts';
import receiptsDe from '../i18n/de/receipts.ts';
import stockDe from '../i18n/de/stock.ts';
import syncDe from '../i18n/de/sync.ts';
import sync from '../sync/messages.ts';
import barcode from './barcode/messages.ts';
import commonDe from './common-messages.de.ts';
import common from './common-messages.ts';
import offerEntry from './offer-entry/messages.ts';
import offers from './offers/messages.ts';
import ownRecipes from './own-recipes/messages.ts';
import progress from './progress/messages.ts';
import receipts from './receipts/messages.ts';
import statusDe from './status/messages.de.ts';
import status from './status/messages.ts';
import stock from './stock/messages.ts';

const SETS: [string, Record<string, string>, Record<string, string>][] = [
  ['app', app, german],
  ['sync', sync, syncDe],
  ['common', common, commonDe],
  ['status', status, statusDe],
  ['barcode', barcode, barcodeDe],
  ['offerEntry', offerEntry, offerEntryDe],
  ['offers', offers, offersDe],
  ['ownRecipes', ownRecipes, ownRecipesDe],
  ['progress', progress, progressDe],
  ['receipts', receipts, receiptsDe],
  ['stock', stock, stockDe],
];
const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe.each(SETS)('German of %s', (_, english, de) => {
  it('has every key, with the same placeholders', () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(english).sort());
    for (const [key, text] of Object.entries(english)) expect(holes(de[key]!)).toEqual(holes(text));
  });
});
