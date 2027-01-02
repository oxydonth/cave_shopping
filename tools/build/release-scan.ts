// What must never be inside a release: an address, a key or a path of anyone.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** Every host an http(s) address in a release may name. Add to it only after a look. */
export const HOSTS = new Set<string>([
  'bit.ly', // workbox: the address in an error message
  'creativecommons.org', // the licence of the food values, which must be linked
  'doi.org', // the nutrition table the food values come from
  'opendatacommons.org', // the licence of the reported prices, which must be linked
  'prices.openfoodfacts.org', // their source, named to the reader; the app asks it for nothing
  'json-schema.org', // zod: names of JSON Schema drafts
  'localhost', // react-router: a base for parsing relative addresses
  'react.dev', // React: addresses in error messages
  'reactrouter.com', // react-router: an address in an error message
  'www.postgresql.org', // pg: an address in a warning about SSL modes
  'www.w3.org', // XML namespaces
]);

const rules: [string, RegExp][] = [
  [
    'private address',
    /(?<![\d.])(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2})(?![\d.])/,
  ],
  ['tailnet name', /[a-z0-9-]+\.ts\.net\b/i],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['database address with a password', /\b(?:postgres|postgresql):\/\/[^\s/:@'"]+:[^\s/@'"]+@/i],
  ['home folder', /(?:\/home\/|\/Users\/|[A-Z]:\\+Users\\+)[A-Za-z0-9._-]+/],
];

// An address with its scheme, the slashes also as JSON may write them; without a scheme
// only at the start of a string, so that a comment or a long run of characters is none.
const ADDRESS =
  /\b(?:https?|wss?):(?:\\?\/){2}([a-z0-9.-]+)|(?<=["'`(=])(?:\\?\/){2}((?:[a-z0-9-]+\.)+[a-z]{2,})/gi;

export function scanText(text: string): string[] {
  const found = rules.filter(([, rule]) => rule.test(text)).map(([name]) => name);
  for (const [, withScheme, without] of text.matchAll(ADDRESS)) {
    const host = withScheme ?? without;
    if (!HOSTS.has(host!.toLowerCase())) found.push(`host ${host}`);
  }
  return found;
}

/** The findings in an unpacked release, as `file: what`. */
export function scanRelease(folder: string, canaries: string[] = []): string[] {
  const findings = new Set<string>();
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(folder, file);
    if (entry.name === 'config.json') findings.add(`${name}: a config file`);
    const text = readFileSync(file, 'latin1');
    for (const what of scanText(text)) findings.add(`${name}: ${what}`);
    if (canaries.some((canary) => text.includes(canary))) findings.add(`${name}: canary`);
  }
  return [...findings];
}
