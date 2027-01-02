import { describe, expect, it } from 'vitest';
import type { OfferSource, Shop } from '../../domain/types.ts';
import { activeShops, shopKey, sourceState } from './shops.ts';

const shop = (chain: string, isOn = true): Shop => ({
  chain,
  name: chain,
  isOn,
  hasCard: false,
  hasApp: false,
});

describe('the shops that count', () => {
  it('are those that are on, at most five, on every phone the same', () => {
    const many = ['f', 'b', 'e', 'a', 'd', 'c'].map((chain) => shop(chain));
    expect(activeShops([...many, shop('0', false)]).map((s) => s.chain)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('the key of a shop', () => {
  it('is made of its name, in small letters, digits and hyphens', () => {
    expect(shopKey(' Aldi Nord ')).toBe('aldi-nord');
    expect(shopKey('Bäcker Süß & Co.')).toBe('baecker-suess-co');
    expect(shopKey('Café 24')).toBe('cafe-24');
  });

  it('is a short hash for a name with no Latin letters', () => {
    expect(shopKey('بازار')).toMatch(/^shop-[a-z0-9]+$/);
    expect(shopKey('بازار')).toBe(shopKey(' بازار '));
    expect(shopKey('بازار')).not.toBe(shopKey('نانوایی'));
  });
});

const source = (patch: Partial<OfferSource> = {}): OfferSource => ({
  chain: 'aldi-nord',
  mode: 'auto',
  enabled: true,
  branchCode: null,
  state: 'ok',
  reason: null,
  lastTry: '2027-01-06T05:00:00.000Z',
  lastGood: '2027-01-06T05:00:00.000Z',
  foodCount: 100,
  ...patch,
});

describe("where a shop's offers come from", () => {
  const now = new Date('2027-01-07T12:00:00.000Z');

  it('says how old they are', () => {
    expect(sourceState(source(), now)).toEqual({ kind: 'ok', day: '2027-01-06' });
    expect(sourceState(source(), new Date('2027-01-09T00:00:00.000Z'))).toEqual({
      kind: 'old',
      day: '2027-01-06',
    });
  });

  it('says when none can have come', () => {
    expect(sourceState(undefined, now)).toEqual({ kind: 'manual' });
    expect(sourceState(source({ mode: 'manual' }), now)).toEqual({ kind: 'manual' });
    expect(sourceState(source({ chain: 'kaufland' }), now)).toEqual({ kind: 'branch' });
    expect(sourceState(source({ state: 'never', lastGood: null }), now)).toEqual({ kind: 'never' });
  });

  it('says when reading failed or was refused', () => {
    expect(sourceState(source({ state: 'failed' }), now)).toEqual({
      kind: 'failedSince',
      day: '2027-01-06',
    });
    expect(sourceState(source({ state: 'failed', lastGood: null }), now)).toEqual({ kind: 'failed' });
    expect(sourceState(source({ state: 'refused', enabled: false }), now)).toEqual({ kind: 'refused' });
    // Turned on again: the refusal is over.
    expect(sourceState(source({ state: 'refused' }), now)).toMatchObject({ kind: 'ok' });
  });
});
