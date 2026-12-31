// robots.txt as far as it concerns one path. Pure.

export const AGENT_NAME = 'household-offer-reader';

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

  for (const line of robotsText.split(/\r\n|\r|\n/)) {
    const match = /^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i.exec(line.replace(/#.*/, ''));
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const value = match[2]!;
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

// "*" stands for anything, a final "$" for the end of the path
function matches(pattern: string, path: string): boolean {
  const end = pattern.endsWith('$');
  const body = (end ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${end ? '$' : ''}`).test(path);
}
