// What the service worker checks when it installs a release.
//
// Every file carries a subresource integrity hash, so a server that switches
// releases during an install cannot mix two of them: the install fails.
//
// The headers of the cached page are the ones it was fetched with. So the
// revision of index.html also covers headers.json: a release that changes only
// the headers still reaches installed phones.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

interface Entry {
  url: string;
  revision: string | null;
  size: number;
  integrity?: string;
}

export function stampPrecache<E extends Entry>(
  entries: E[],
  outDir: string,
  headers: Buffer,
): (E & { integrity: string })[] {
  return entries.map((entry) => {
    const content = readFileSync(path.join(outDir, entry.url));
    const stamped = {
      ...entry,
      integrity: `sha384-${createHash('sha384').update(content).digest('base64')}`,
    };
    if (entry.url === 'index.html') {
      stamped.revision = createHash('md5').update(content).update(headers).digest('hex');
    }
    return stamped;
  });
}
