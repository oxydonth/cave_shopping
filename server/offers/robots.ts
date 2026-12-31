// robots.txt as far as it concerns one path. Pure.

export const AGENT_NAME = 'household-offer-reader';

// Real files have a few dozen lines. A file beyond these limits is not read at all
// and allows nothing.
export const ROBOTS_LIMITS = { chars: 100_000, rules: 1_000, line: 4_096 };

interface Rule {
  allow: boolean;
  path: string;
}

/**
 * Rules for our name, otherwise for "*"; the longest matching rule wins and "allow"
 * wins a tie. Blank lines and other lines do not end a group.
 */
export function mayFetch(robotsText: string, path: string): boolean {
  const own: Rule[] = [];
  const all: Rule[] = [];
  let named = false;
  let agents: string[] = [];
  let closed = true; // a rule was read, so the next "User-agent" starts a new group

  if (robotsText.length > ROBOTS_LIMITS.chars || path.length > ROBOTS_LIMITS.line) return false;
  let rules = 0;
  for (const line of robotsText.split(/\r\n|\r|\n/)) {
    if (line.length > ROBOTS_LIMITS.line) return false;
    const content = line.split('#', 1)[0]!;
    const colon = content.indexOf(':');
    if (colon < 0) continue;
    const key = content.slice(0, colon).trim().toLowerCase();
    if (key !== 'user-agent' && key !== 'allow' && key !== 'disallow') continue;
    if (++rules > ROBOTS_LIMITS.rules) return false;
    const value = content.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (closed) agents = [];
      closed = false;
      const agent = value.toLowerCase().split('/')[0]!.trim(); // "name/1.0" names us too
      agents.push(agent);
      named ||= agent === AGENT_NAME;
      continue;
    }
    closed = true;
    if (value === '') continue; // "Disallow:" forbids nothing
    const rule = { allow: key === 'allow', path: unescaped(value) };
    if (agents.includes(AGENT_NAME)) own.push(rule);
    if (agents.includes('*')) all.push(rule);
  }

  const wanted = unescaped(path);
  let best: Rule | undefined;
  for (const rule of named ? own : all) {
    if (!matches(rule.path, wanted)) continue;
    const longer = !best || rule.path.length > best.path.length;
    if (longer || (rule.path.length === best!.path.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

// "%61" is "a": letters, digits and -._~ mean the same written either way
const unescaped = (path: string) =>
  path.replace(/%([0-9a-f]{2})/gi, (escape, hex: string) => {
    const character = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9._~-]/.test(character) ? character : escape.toUpperCase();
  });

// "*" stands for anything, a final "$" for the end of the path. Each part between
// two stars is taken at its first place, so the path is passed only once.
function matches(pattern: string, path: string): boolean {
  const end = pattern.endsWith('$');
  const [first = '', ...parts] = (end ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(first)) return false;
  const last = end ? parts.pop() : undefined;
  let at = first.length;
  for (const part of parts) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  if (!end) return true;
  if (last === undefined) return at === path.length;
  return path.length - last.length >= at && path.endsWith(last);
}
