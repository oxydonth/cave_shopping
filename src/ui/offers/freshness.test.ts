import { describe, expect, it } from 'vitest';
import type { OfferCoverage } from '../../domain/types.ts';
import { freshness } from './freshness.ts';

const now = new Date('2027-01-08T12:00:00Z');
const row = (patch: Partial<OfferCoverage> = {}): OfferCoverage => ({
  chain: 'shop-a',
  validOn: '2027-01-09',
  status: 'complete',
  checkedAt: '2027-01-08T06:00:00Z',
  ...patch,
});

describe('how much the offers of a shop can be relied on', () => {
  it('takes only what is said about the day of the trip', () => {
    expect(freshness([row()], '2027-01-09', now)).toMatchObject({ status: 'complete', old: false });
    expect(freshness([row({ validOn: '2027-01-08' })], '2027-01-09', now).status).toBe('unchecked');
    expect(freshness([], '2027-01-09', now).status).toBe('unchecked');
    expect(freshness([row()], null, now).status).toBe('unchecked');
  });

  it('is old after 60 hours, and not at 60 hours', () => {
    // 60 hours before now.
    expect(freshness([row({ checkedAt: '2027-01-06T00:00:00Z' })], '2027-01-09', now).old).toBe(false);
    expect(freshness([row({ checkedAt: '2027-01-05T23:59:00Z' })], '2027-01-09', now).old).toBe(true);
    const partial = row({ status: 'partial', checkedAt: '2027-01-01T00:00:00Z' });
    expect(freshness([partial], '2027-01-09', now)).toMatchObject({ status: 'partial', old: true });
    const unchecked = row({ status: 'unchecked', checkedAt: '2027-01-01T00:00:00Z' });
    expect(freshness([unchecked], '2027-01-09', now)).toMatchObject({ old: false, checkedAt: null });
  });
});
