import type { Id, Person } from '../../domain/types.ts';
import { personName } from '../model/names.ts';
import type { Snapshot } from '../port.ts';

/** Both people with their names, the one this phone belongs to first. */
export function meFirst(s: Pick<Snapshot, 'me' | 'people' | 'profiles'>): { person: Person; name: string }[] {
  const order = (id: Id) => (id === s.me ? 0 : 1);
  // `profiles` and `people` are sorted by id, so the order is the same on every visit.
  return [...s.people]
    .sort((a, b) => order(a.id) - order(b.id))
    .map((person) => ({ person, name: personName(s.profiles, person.id) }));
}
