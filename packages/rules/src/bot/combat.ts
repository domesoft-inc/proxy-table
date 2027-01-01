// Attacking and blocking for the computer player. It works out each fight the way a careful person
// does at the table: who could block this, what would each of us lose, and can I afford the swing
// back? It decides nothing about the rules: the engine offers the attackers, targets and blocks, and
// checks the declaration.
import type { ObjectView } from '../contracts.js';
import type { AnswerOf, PromptBodyOf } from '../prompts.js';
import type { ObjId, Seat, Target } from '../state.js';
import { creaturesOf, find, has, isObj, left, lifeOf, power, type Table, worthOf } from './table.js';

/** How the computer player plays: how much it risks and how far it looks. */
export interface Nerve {
  /** What it will risk for the damage an attack does; 1 is an even trade. */
  boldness: number;
  /** The life it wants to be sure of after the other players' next attack. */
  safety: number;
}

/** Damage a creature deals in one combat when nothing stops it. */
export const swing = (o: ObjectView): number => power(o) * (has(o, 'doubleStrike') ? 2 : 1);

/** How many attacking Warriors come along when this attacks (mobilize, CR 702.181a); X counts as its power. */
export const mobilized = (o: ObjectView): number =>
  (o.rules?.abilities ?? []).reduce((n, a) => {
    const m = /\bmobilize (\d+|x)\b/i.exec(a.text)?.[1];
    return n + (m === undefined ? 0 : /x/i.test(m) ? power(o) : Number(m));
  }, 0);

/** A guess at whether blocker may block attacker; for my own blocks the engine says so exactly. */
export function mayBlock(blocker: ObjectView, attacker: ObjectView): boolean {
  if (blocker.tapped) return false;
  if (has(attacker, 'flying') && !has(blocker, 'flying') && !has(blocker, 'reach')) return false;
  if (has(attacker, 'shadow') !== has(blocker, 'shadow') || (has(attacker, 'horsemanship') && !has(blocker, 'horsemanship'))) return false;
  if ((has(attacker, 'fear') || has(attacker, 'intimidate')) && !blocker.rules?.types.some((x) => x.toLowerCase() === 'artifact')) {
    if (has(attacker, 'fear') ? !blocker.rules?.colors.includes('B') : !blocker.rules?.colors.some((c) => attacker.rules?.colors.includes(c))) return false;
  }
  if (has(attacker, 'skulk') && power(blocker) > power(attacker)) return false;
  return !attacker.rules?.abilities.some((a) => /can't be blocked(?:\.|$| this turn)/i.test(a.text));
}

const early = (o: ObjectView): boolean => has(o, 'firstStrike') || has(o, 'doubleStrike');
const tough = (o: ObjectView): boolean => has(o, 'indestructible');
const lethal = (from: ObjectView, to: ObjectView): boolean => !tough(to) && power(from) > 0 && (has(from, 'deathtouch') || swing(from) >= left(to));

/** Who dies when these two fight. */
export function fight(a: ObjectView, b: ObjectView): { a: boolean; b: boolean } {
  let aDies = lethal(b, a);
  let bDies = lethal(a, b);
  // First strike kills before it is hit back (CR 702.7b).
  if (early(a) && !early(b) && bDies && (has(a, 'deathtouch') || power(a) >= left(b))) aDies = false;
  else if (early(b) && !early(a) && aDies && (has(b, 'deathtouch') || power(b) >= left(a))) bDies = false;
  return { a: aDies, b: bDies };
}

/** Damage a side would take from these attackers if it blocks the worst of them, one each. */
function through(attackers: ObjectView[], blockers: ObjectView[]): number {
  const free = [...blockers];
  let n = 0;
  for (const a of [...attackers].sort((x, y) => swing(y) - swing(x))) {
    const need = has(a, 'menace') ? 2 : 1;
    const by = free.filter((b) => mayBlock(b, a)).sort((x, y) => Number(has(x, 'flying') || has(x, 'reach')) - Number(has(y, 'flying') || has(y, 'reach')) || left(x) - left(y)).slice(0, need);
    if (by.length < need) {
      n += swing(a);
      continue;
    }
    for (const b of by) free.splice(free.indexOf(b), 1);
    if (has(a, 'trample')) n += Math.max(0, swing(a) - by.reduce((k, b) => k + (has(a, 'deathtouch') ? 1 : left(b)), 0));
  }
  return n;
}

/** Whether these attackers would finish that player even against its best simple blocks. */
function finishes(t: Table, seat: Seat, attackers: ObjectView[]): boolean {
  const blockers = creaturesOf(t, seat).filter((o) => !o.tapped);
  if (through(attackers, blockers) >= lifeOf(t, seat)) return true;
  const taken = t.view.players.find((p) => p.seat === seat)?.commanderDamage ?? {};
  // CR 903.10a: 21 combat damage from one commander.
  return attackers.some((a) => a.rules?.commander && a.card !== null && !blockers.some((b) => mayBlock(b, a)) && (taken[a.card] ?? 0) + swing(a) >= 21);
}

export function chooseAttacks(t: Table, body: PromptBodyOf<'attackers'>, nerve: Nerve): AnswerOf<'attackers'> {
  const mine = body.options.flatMap((o) => {
    const it = find(t, o.id);
    // A cost to attack (CR 508.1g) is paid only by whoever must attack anyway.
    const targets = o.targets.filter((_, i) => !o.costs?.[i]);
    return it ? [{ it, targets, must: body.must.includes(o.id), all: o.targets }] : [];
  });
  const attacks: AnswerOf<'attackers'>['attacks'] = [];
  const at = (targets: Target[], seat: Seat): Target | undefined => targets.find((x) => !isObj(x) && x.player === seat);

  // 1. Somebody dead on the table: everything at them.
  for (const seat of [...t.foes].sort((a, b) => lifeOf(t, a) - lifeOf(t, b))) {
    const able = mine.filter((m) => at(m.targets, seat) && swing(m.it) > 0);
    if (able.length > 0 && finishes(t, seat, able.map((m) => m.it))) {
      // A creature that must attack and cannot reach them goes where it can.
      for (const m of mine) {
        // ("If a creature attacks, all attack if able": whatever can attack without paying goes too.)
        const target = at(m.targets, seat) ?? (m.must ? m.all[0] : body.together ? m.targets[0] : undefined);
        if (target && (m.must || body.together || swing(m.it) > 0)) attacks.push({ id: m.it.id, target });
      }
      return { k: 'attackers', attacks };
    }
  }

  // 2. Otherwise each creature attacks where the fight it would get is worth it.
  const plan: { it: ObjectView; target: Target; gain: number; must: boolean }[] = [];
  const bests: typeof plan = [];
  const total = mine.reduce((n, m) => n + swing(m.it), 0);
  for (const m of mine) {
    let best: { target: Target; gain: number } | null = null;
    for (const target of m.must && m.targets.length === 0 ? m.all : m.targets) {
      const goal = isObj(target) ? find(t, target.obj) : undefined;
      const seat = isObj(target) ? goal?.protector ?? goal?.controller : target.player;
      if (seat === undefined) continue;
      const life = Math.max(1, lifeOf(t, seat));
      // The Warriors of mobilize attack too, and are gone at end of turn whatever happens to them: what they do is on top.
      const along = mobilized(m.it) * (0.22 + 3 / life) * 0.8;
      const walker = goal ? Math.min(1, swing(m.it) / Math.max(1, goal.rules?.loyalty ?? goal.counters.defense ?? 3)) * worthOf(goal) * 0.8 : 0;
      const damage = goal ? walker : swing(m.it) * (0.22 + 3 / life) + (m.it.rules?.abilities.some((a) => /combat damage to a player|whenever [^.]*attacks/i.test(a.text)) ? 1.2 : 0);
      const blockers = creaturesOf(t, seat).filter((b) => mayBlock(b, m.it));
      let worst = damage;
      if (blockers.length >= (has(m.it, 'menace') ? 2 : 1)) {
        for (const b of blockers) {
          const f = fight(m.it, b);
          const net = (f.b ? worthOf(b) : 0) - (f.a ? worthOf(m.it) : 0) - (f.a || f.b ? 0 : 0.1);
          worst = Math.min(worst, net);
        }
        // Every attacker they block is another they do not.
        const crowd = Math.min(0.75, total > 0 ? (mine.length - blockers.length) / (mine.length + 1) : 0);
        if (crowd > 0) worst += (damage - worst) * crowd;
      }
      const gain = (worst < 0 ? damage * 0.3 * nerve.boldness + worst : worst) + along;
      // Of equal fights, the player who is the bigger threat, then the lower life.
      const bias = isObj(target) ? 0 : 0.02 * creaturesOf(t, seat).length + 0.3 / life;
      if (!best || gain + bias > best.gain) best = { target, gain: gain + bias };
    }
    if (best) bests.push({ it: m.it, target: best.target, gain: best.gain, must: m.must });
    if (best && (m.must || (best.gain > 0.05 && swing(m.it) + mobilized(m.it) > 0))) plan.push({ it: m.it, target: best.target, gain: best.gain, must: m.must });
  }

  // 3. Keep enough at home for the swing back: the least useful attackers stay until it is safe.
  const home = creaturesOf(t, t.me);
  const danger = (group = plan): number => {
    const away = new Set(group.filter((p) => !has(p.it, 'vigilance')).map((p) => p.it.id));
    const guard = home.filter((o) => !away.has(o.id)).map((o) => ({ ...o, tapped: o.tapped && !has(o, 'vigilance') && away.has(o.id) }));
    const hits = t.foes.map((s) => through(creaturesOf(t, s).filter((o) => !has(o, 'defender')), guard)).sort((a, b) => b - a);
    return hits.reduce((n, h, i) => n + (i === 0 ? h : h * 0.5), 0);
  };
  const life = lifeOf(t, t.me);
  while (plan.some((p) => !p.must && !has(p.it, 'vigilance'))) {
    const before = danger();
    if (life - before >= Math.min(nerve.safety, life * 0.45)) break;
    const stay = plan.filter((p) => !p.must && !has(p.it, 'vigilance')).sort((a, b) => a.gain - b.gain)[0]!;
    plan.splice(plan.indexOf(stay), 1);
    // Staying home that does not help is only a wasted attack.
    if (danger() >= before && life - before > 0) {
      plan.push(stay);
      break;
    }
  }
  // When one attacks, all that can must: then all of them, or none where that is no good.
  // (No good either where those that go along were to guard against the swing back.)
  const bare = (): boolean => danger(bests) > danger([]) && life - danger(bests) < Math.min(nerve.safety, life * 0.45);
  const going = !body.together || plan.length === 0 ? plan : plan.some((p) => p.must) || (bests.reduce((n, p) => n + p.gain, 0) > 0 && !bare()) ? bests : [];
  return { k: 'attackers', attacks: going.map((p) => ({ id: p.it.id, target: p.target })) };
}

/** The same at every level: a gentle opponent is less bold and overlooks an attack or an answer (mind.ts Style), but blocks as well as it can. */
export function chooseBlocks(t: Table, body: PromptBodyOf<'blockers'>): AnswerOf<'blockers'> {
  const coming = (t.view.combat?.attackers ?? []).filter((a) => a.defender === t.me).flatMap((a) => {
    const it = find(t, a.id);
    return it ? [{ it, atMe: a.target !== null && !isObj(a.target) }] : [];
  });
  const free = new Map(body.options.flatMap((o) => {
    const it = find(t, o.id);
    return it ? [[o.id, { it, can: o.canBlock, must: o.must === true, cost: o.cost !== undefined }] as const] : [];
  }));
  const blocks = new Map<ObjId, ObjId>();
  /** How many blockers an attacker takes (CR 509.1b): the prompt says when it is more than one. */
  const need = (a: ObjectView): number => body.needs?.[a.id] ?? (has(a, 'menace') ? 2 : 1);
  const on = (a: ObjId): ObjectView[] => [...blocks].filter(([, x]) => x === a).flatMap(([b]) => find(t, b) ?? []);
  const put = (b: ObjId, a: ObjId): void => {
    blocks.set(b, a);
    free.delete(b);
  };
  const able = (a: ObjectView): { it: ObjectView; must: boolean }[] => [...free.values()].filter((f) => f.can.includes(a.id) && !f.cost);
  const danger = (): number => coming.filter((c) => c.atMe).reduce((n, c) => {
    const by = on(c.it.id);
    if (by.length === 0) return n + swing(c.it);
    return n + (has(c.it, 'trample') ? Math.max(0, swing(c.it) - by.reduce((k, b) => k + left(b), 0)) : 0);
  }, 0);
  const life = lifeOf(t, t.me);

  // 1. Fights worth having, the most dangerous attacker first.
  for (const { it: a, atMe } of [...coming].sort((x, y) => worthOf(y.it) + swing(y.it) - worthOf(x.it) - swing(x.it))) {
    const takes = need(a);
    const saved = atMe ? swing(a) * (0.12 + 2.2 / Math.max(3, life)) : 1;
    const each = able(a).map((f) => {
      const r = fight(a, f.it);
      return { f, kills: r.a, dies: r.b, score: (r.a ? worthOf(a) : 0) - (r.b ? worthOf(f.it) : 0) + saved + (f.must ? 5 : 0) };
    }).sort((x, y) => y.score - x.score || worthOf(x.f.it) - worthOf(y.f.it));
    if (takes === 1 && each[0] && each[0].score > 0.35 * (each[0].dies && !each[0].kills ? 6 : 1)) {
      put(each[0].f.it.id, a.id);
      continue;
    }
    // Two on one (or as many as it takes), when together they bring it down and little is lost.
    if (takes >= 2 && each.length >= takes && !tough(a)) {
      const pair = each.slice().sort((x, y) => power(y.f.it) - power(x.f.it)).slice(0, takes).map((x) => x.f.it);
      const kills = pair.reduce((n, b) => n + swing(b), 0) >= left(a) || pair.some((b) => has(b, 'deathtouch') && power(b) > 0);
      const lost = pair.filter((b) => lethal(a, b)).map(worthOf).sort((x, y) => y - x)[0] ?? 0;
      if (kills && worthOf(a) + saved > lost + 0.5) for (const b of pair) put(b.id, a.id);
    }
  }

  // 2. Still dying: chump with the least, the biggest hit first.
  const taken = t.view.players.find((p) => p.seat === t.me)?.commanderDamage ?? {};
  const deadly = (a: ObjectView): boolean => a.rules?.commander === true && a.card !== null && (taken[a.card] ?? 0) + swing(a) >= 21;
  for (const { it: a, atMe } of [...coming].sort((x, y) => Number(deadly(y.it)) - Number(deadly(x.it)) || swing(y.it) - swing(x.it))) {
    if (!atMe || on(a.id).length > 0 || (danger() < life && !deadly(a))) continue;
    const by = [...free.values()].filter((f) => f.can.includes(a.id)).sort((x, y) => worthOf(x.it) - worthOf(y.it)).slice(0, need(a));
    if (by.length === need(a)) for (const f of by) put(f.it.id, a.id);
  }

  // 3. Whoever has to block does (CR 509.1c).
  for (const f of [...free.values()]) {
    if (!f.must || !free.has(f.it.id)) continue;
    // With as many others as the attacker takes, the least of them first; the one that takes the fewest.
    const groups = f.can.flatMap((id) => {
      const a = coming.find((c) => c.it.id === id)?.it;
      if (!a) return [];
      const more = Math.max(0, need(a) - on(id).length - 1);
      const others = able(a).filter((x) => x.it.id !== f.it.id).sort((x, y) => Number(y.must) - Number(x.must) || worthOf(x.it) - worthOf(y.it)).slice(0, more);
      return others.length === more ? [{ id, all: [f.it.id, ...others.map((x) => x.it.id)] }] : [];
    }).sort((x, y) => x.all.length - y.all.length);
    for (const b of groups[0]?.all ?? []) put(b, groups[0]?.id as ObjId);
  }
  return { k: 'blockers', blocks: [...blocks].map(([id, a]) => ({ id, attackers: [a] })) };
}
