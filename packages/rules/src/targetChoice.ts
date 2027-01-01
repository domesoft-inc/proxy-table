// Targets chosen for several requirements of one spell or ability (CR 601.2c, 115.3).
//
// The same object or player may be chosen for two different instances of the word "target", but
// not where the text says "another target" or "other target": that requirement is marked apart
// (TargetReq.apart), and its targets may be none of those chosen for the requirements before it.
// Within one requirement no target is ever chosen twice (answers.ts).
import type { TargetReq, TotalStat } from './ir.js';
import type { Target } from './state.js';
import { sameTarget } from './state.js';

const STAT_WORDS: Readonly<Record<TotalStat, string>> = { power: 'power', toughness: 'toughness', manaValue: 'mana value' };

/** Why these may not be chosen together under "with total power 10 or less" (CR 601.2c, 608.2d), or null. */
export function totalProblem(limit: { stat: TotalStat; n: number }, values: Readonly<Record<string, number>>, ids: readonly string[]): string | null {
  const total = ids.reduce((sum, id) => sum + (values[id] ?? 0), 0);
  return total <= limit.n ? null : 'Those have total ' + STAT_WORDS[limit.stat] + ' ' + total + ': choose ones with ' + limit.n + ' or less between them.';
}

/** The same for a total that must be reached ("collect evidence 4", CR 701.59a). */
export function shortProblem(limit: { stat: TotalStat; n: number }, values: Readonly<Record<string, number>>, ids: readonly string[]): string | null {
  const total = ids.reduce((sum, id) => sum + (values[id] ?? 0), 0);
  return total >= limit.n ? null : 'Those have total ' + STAT_WORDS[limit.stat] + ' ' + total + ': choose ones with ' + limit.n + ' or more between them.';
}

/** What is wrong with the targets of one requirement taken together: their total, or that they differ (TargetReq.atMost, equal). */
function togetherProblem(req: TargetReq, chosen: readonly Target[]): string | null {
  const ids = chosen.flatMap((t) => ('obj' in t ? [t.obj] : []));
  const total = req.atMost?.values ? totalProblem(req.atMost, req.atMost.values, ids) : null;
  if (total !== null) return total;
  const values = req.equal?.values;
  if (!req.equal || !values || new Set(ids.map((id) => values[id])).size < 2) return null;
  if (req.equal.stat === 'controller') return 'Choose ones of one player for ' + req.text + '.';
  return req.equal.stat === 'graveyard' ? 'Choose cards of one graveyard for ' + req.text + '.' : 'Choose ones with equal ' + STAT_WORDS[req.equal.stat] + ' for ' + req.text + '.';
}

/** What is wrong with these choices between the requirements; null when nothing is. */
export function apartProblem(reqs: readonly TargetReq[], chosen: readonly (readonly Target[] | undefined)[]): string | null {
  for (const [i, req] of reqs.entries()) {
    // (A creature of several types is in the group of each of them.)
    const inGroup = (g: readonly string[]): number => (chosen[i] ?? []).filter((t) => 'obj' in t && g.includes(t.obj)).length;
    if ((req.groups ?? []).some((g) => inGroup(g) > 1)) return req.apartBy ? 'Choose targets that each have a different ' + (req.apartBy === 'manaValue' ? 'mana value' : req.apartBy === 'creatureType' ? 'creature type' : req.apartBy) + ' for ' + req.text + '.' : 'Choose at most one target each of those players controls for ' + req.text + '.';
    if (req.share) {
      // "... a card type with it": with nothing chosen before, nothing shares with it.
      if (req.shareWithPrevious && (chosen[i]?.length ?? 0) > 0 && (chosen[i - 1]?.length ?? 0) === 0) return 'Choose the target before ' + req.text + ' first.';
      const among = [...(req.shareWithPrevious ? chosen[i - 1] ?? [] : []), ...(chosen[i] ?? [])];
      const lists = among.flatMap((t) => ('obj' in t ? [req.kinds?.[t.obj] ?? []] : req.share === 'owner' || req.share === 'controller' ? [['P' + t.player]] : []));
      if (req.share === 'owner' && lists.some((l) => l[0] !== lists[0]?.[0])) return 'Choose cards from the graveyard of the player chosen before for ' + req.text + '.';
      if (req.share === 'yardOf' && lists.some((l) => l[0] !== lists[0]?.[0])) return 'Choose a card in the graveyard of the player who controls the target before it for ' + req.text + '.';
      if (lists.length > 1 && !(lists[0] as string[]).some((k) => lists.every((l) => l.includes(k)))) return 'The targets for ' + req.text + ' have to ' + (req.theirs ? 'be controlled by the player chosen before.' : req.share === 'controller' ? 'have the same controller.' : 'share a ' + (req.share === 'creatureType' ? 'creature type.' : 'card type.'));
    }
    const together = togetherProblem(req, chosen[i] ?? []);
    if (together !== null) return together;
    if (!req.apart) continue;
    const before = chosen.slice(0, i).flatMap((list) => list ?? []);
    if ((chosen[i] ?? []).some((t) => before.some((b) => sameTarget(b, t)))) return 'Choose a different target for ' + req.text + ': the text asks for another one than those before it.';
  }
  return null;
}

/** A search gives up after this many steps (each target tried is one): far more than any text needs. */
const MAX_TRIES = 20000;

/**
 * The least each requirement needs (its min), from what is legal for it, with every "another
 * target" kept apart; the first such choice in the order offered. null when there is none: the
 * spell or ability then has no legal set of targets (CR 601.2c, 603.3d).
 *
 * The order offered can hide a choice behind more tries than the search makes (ten targets taken
 * before the one thing "another target" could be). So when that search gives up, a second one
 * takes first the targets that no later "another target" could want; only if that gives up too is
 * the answer null without there being proof.
 */
export function firstTargets(reqs: readonly TargetReq[], legal: readonly (readonly Target[])[]): Target[][] | null {
  if (reqs.some((req, i) => (legal[i] ?? []).length < req.min)) return null;
  // Of a requirement that takes at most one from each group ("that player controls"), the first of each group. Groups that
  // share a target ("with different creature types") are for the search: which of them to take decides what is left.
  const shared = reqs.map((r) => { const ids = (r.groups ?? []).flat(); return new Set(ids).size < ids.length; });
  const first = legal.map((list, i) => (shared[i] ? list : list.filter((t, k) => !list.slice(0, k).some((u) => sameGroup(reqs[i] as TargetReq, t, u)))));
  if (reqs.some((req, i) => (first[i] ?? []).length < req.min)) return null;
  const plain = reqs.map((req, i) => (first[i] ?? []).slice(0, req.min));
  if (!reqs.some((r) => r.apart || r.share || (r.equal && r.min > 1)) && !reqs.some((r, i) => shared[i] && r.min > 1)) return plain;
  const found = search(reqs, legal);
  if (found !== 'gaveUp') return found;
  // How many later "another target"s could take t: the fewer, the earlier it is tried.
  const wanted = (t: Target, i: number): number => reqs.reduce((n, r, j) => n + (j > i && r.apart && (legal[j] ?? []).some((l) => sameTarget(l, t)) ? 1 : 0), 0);
  const sorted = legal.map((list, i) => list.map((t, k) => ({ t, k, n: wanted(t, i) })).sort((a, b) => a.n - b.n || a.k - b.k).map((e) => e.t));
  const second = search(reqs, sorted);
  return second === 'gaveUp' ? null : second;
}

/** Whether two targets are of one group of a requirement that takes at most one of each. */
function sameGroup(req: TargetReq, a: Target, b: Target): boolean {
  return 'obj' in a && 'obj' in b && (req.groups ?? []).some((g) => g.includes(a.obj) && g.includes(b.obj));
}

/** One search, each requirement's targets tried in the order given. 'gaveUp': out of steps, nothing proved. */
function search(reqs: readonly TargetReq[], legal: readonly (readonly Target[])[]): Target[][] | null | 'gaveUp' {
  let tries = 0;
  const out: Target[][] = [];
  const fill = (i: number): boolean => {
    if (i === reqs.length) return true;
    const req = reqs[i] as TargetReq;
    const before = req.apart ? out.flat() : [];
    const open = (legal[i] ?? []).filter((t) => !before.some((b) => sameTarget(b, t)));
    const next = reqs[i + 1];
    const min = next?.shareWithPrevious && next.min > 0 ? Math.max(req.min, 1) : req.min;
    if (open.length < min) return false;
    // Every way of taking min of them, in the order given.
    const take = (from: number, picked: Target[]): boolean => {
      // Every step counts, not only a finished choice: a choice that cannot be finished is work too.
      if (++tries > MAX_TRIES) return false;
      if (picked.length === min) {
        out[i] = picked;
        if (fill(i + 1)) return true;
        out.length = i;
        return false;
      }
      // (Stops where what is left of open could no longer make up min.)
      for (let k = from; open.length - k >= min - picked.length && tries <= MAX_TRIES; k++) {
        const t = open[k] as Target;
        if (picked.some((u) => sameGroup(req, t, u))) continue;
        // Targets that share no type already can't be made to by taking more: left at once, or many targets would use up the tries.
        const now = [...picked, t];
        if ((req.share || req.equal) && apartProblem(reqs.slice(0, i + 1), [...out.slice(0, i), now]) !== null) continue;
        if (take(k + 1, now)) return true;
      }
      return false;
    };
    return take(0, []);
  };
  if (fill(0)) return out.map((list) => [...list]);
  return tries > MAX_TRIES ? 'gaveUp' : null;
}
