import { describe, expect, it } from 'vitest';
import { mayFetch } from './robots.ts';

const PATH = '/angebote.html';

describe('mayFetch', () => {
  it.each<[string, string, boolean]>([
    ['no rules', '', true],
    ['everything banned', 'User-agent: *\nDisallow: /', false],
    ['the page banned', 'User-agent: *\nDisallow: /angebote', false],
    ['other paths banned', 'User-agent: *\nDisallow: /konto\nDisallow: /*.klstorefinder*', true],
    ['an empty ban', 'User-agent: *\nDisallow:', true],
    [
      'blank lines in a group',
      'User-agent: *\n\nSitemap: https://x.test/s.xml\n\nDisallow: /angebote',
      false,
    ],
    ['rules for another', 'User-agent: otherbot\nDisallow: /', true],
    [
      'rules for us only',
      'User-agent: *\nDisallow: /\n\nUser-agent: Household-Offer-Reader\nDisallow:',
      true,
    ],
    ['a ban for us', 'User-agent: *\nAllow: /\n\nUser-agent: household-offer-reader\nDisallow: /', false],
    ['two names for one group', 'User-agent: a\nUser-agent: *\nDisallow: /angebote', false],
    ['the longer rule', 'User-agent: *\nDisallow: /\nAllow: /angebote', true],
    ['the longer ban', 'User-agent: *\nAllow: /a\nDisallow: /angebote', false],
    ['a tie', 'User-agent: *\nDisallow: /angebote\nAllow: /angebote', true],
    ['a star and an end', 'User-agent: *\nDisallow: /*.html$', false],
    ['an end that does not fit', 'User-agent: *\nDisallow: /angebote$', true],
    ['a comment', 'User-agent: * # all\r\nDisallow: /angebote # these', false],
  ])('%s', (_, text, expected) => expect(mayFetch(text, PATH)).toBe(expected));

  it('reads a dot as a dot', () => {
    expect(mayFetch('User-agent: *\nDisallow: /a.b', '/axb')).toBe(true);
  });
});
