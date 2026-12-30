// Who is who across the games in a player's history. A player is told by the id their app sends;
// games saved before there were ids go by name, and the viewer may say two are the same person.
import type { ResultPlayer } from '../protocol.js';
import type { MatchRecord } from './history.js';

export const isPlayerId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{8,64}$/i.test(v);

const byName = (name: string): string => 'name:' + name.trim().toLowerCase();

export interface Identities {
  /** The same answer for every appearance of one person. */
  of(p: ResultPlayer): string;
  /** The saved merges (their `from`s) that ended up in this person, for taking them apart. */
  merged(person: string): string[];
}

/** `same`: the viewer's merges, each from one person to another. */
export function identities(matches: readonly MatchRecord[], same: Readonly<Record<string, string>> = {}): Identities {
  const ids = new Map<string, Set<string>>();
  for (const m of matches) {
    for (const p of m.table) {
      if (p.you || !p.playerId) continue;
      const name = byName(p.name);
      ids.set(name, (ids.get(name) ?? new Set()).add(p.playerId));
    }
  }
  // A name that has had exactly one id is that player; one two people have used stays a name.
  const canon = (key: string): string => {
    const known = key.startsWith('name:') ? ids.get(key) : undefined;
    return known?.size === 1 ? 'id:' + [...known][0]! : key;
  };
  const links = new Map<string, string>();
  const root = (key: string): string => {
    let at = key;
    for (let next = links.get(at); next !== undefined; next = links.get(at)) at = next;
    return at;
  };
  for (const [from, into] of Object.entries(same)) {
    // Joined at their ends, so that merges that go round make no loop.
    const a = root(canon(from));
    const b = root(canon(into));
    if (a !== b) links.set(a, b);
  }
  return {
    of: (p) => root(canon(p.playerId ? 'id:' + p.playerId : byName(p.name))),
    merged: (person) => Object.keys(same).filter((from) => root(canon(from)) === person),
  };
}
