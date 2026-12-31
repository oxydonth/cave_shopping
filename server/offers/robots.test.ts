import { describe, expect, it } from 'vitest';
import { isRobotsFile, mayFetch } from './robots.ts';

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
    ['our name with a version', 'User-agent: household-offer-reader/1.0\nDisallow: /', false],
    ['an escaped letter', 'User-agent: *\nDisallow: /%61ngebote', false],
    ['two names for one group', 'User-agent: a\nUser-agent: *\nDisallow: /angebote', false],
    ['the longer rule', 'User-agent: *\nDisallow: /\nAllow: /angebote', true],
    ['the longer ban', 'User-agent: *\nAllow: /a\nDisallow: /angebote', false],
    ['a tie', 'User-agent: *\nDisallow: /angebote\nAllow: /angebote', true],
    ['a star and an end', 'User-agent: *\nDisallow: /*.html$', false],
    ['an end that does not fit', 'User-agent: *\nDisallow: /angebote$', true],
    ['a comment', 'User-agent: * # all\r\nDisallow: /angebote # these', false],
  ])('%s', (_, text, expected) => expect(mayFetch(text, PATH)).toBe(expected));

  it('reads an escaped path like the plain one', () => {
    expect(mayFetch('User-agent: *\nDisallow: /angebote', '/%61ngebote.html')).toBe(false);
    expect(mayFetch('User-agent: *\nDisallow: /a%2fb', '/a%2Fb')).toBe(false);
    expect(mayFetch('User-agent: *\nDisallow: /a%2Fb', '/a/b')).toBe(true);
  });

  it.each<[string, string, boolean]>([
    ['/a*c', '/abc', false],
    ['/a*c', '/abXc/d', false],
    ['/a*b*c', '/aXbXc', false],
    ['/a*c*b', '/aXbXc', true],
    ['/a*c$', '/acXc', false],
    ['/a*c$', '/acXd', true],
    ['/ab*ab$', '/ab', true],
    ['/a**c', '/ac', false],
    ['/a$', '/a', false],
    ['/a$', '/ab', true],
    ['/a*$', '/abc', false],
    ['*c', '/abc', false],
  ])('matches %s against %s', (rule, path, allowed) => {
    expect(mayFetch(`User-agent: *\nDisallow: ${rule}`, path)).toBe(allowed);
  });

  it.each(['<!doctype html><p>Disallow: nothing</p>', 'Wartungsarbeiten', '# only a comment', 'a: b'])(
    'takes %s for no robots.txt and allows nothing',
    (text) => {
      expect(isRobotsFile(text)).toBe(false);
      expect(mayFetch(text, PATH)).toBe(false);
    },
  );

  it.each(['', ' \n', 'Sitemap: https://x.test/s.xml', '\ufeffUser-agent: *'])('takes %j for one', (text) => {
    expect(isRobotsFile(text)).toBe(true);
    expect(mayFetch(text, PATH)).toBe(true);
  });

  it('reads a dot as a dot', () => {
    expect(mayFetch('User-agent: *\nDisallow: /a.b', '/axb')).toBe(true);
  });
});
