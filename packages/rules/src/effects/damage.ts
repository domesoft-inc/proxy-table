// Life, damage, fights and prevention (CR 119, 120, 615, 701.14).
import { howMany, tally } from '../state.js';
import { lethalSize, ruleBoard } from '../rules.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { divided, forEach, loosen, MAX_SWARM_TRIGGERS, withParts } from '../swarm.js';
import type { Hit } from '../damage.js';
import { dealDamage, shieldPick, shieldQuestion } from '../damage.js';
import type { Answer } from '../prompts.js';
import type { ObjectFilter, Quantity, Ref } from '../ir.js';
import { ALL_OF_IT, shieldLasts } from '../shields.js';
import { chosenFor } from '../chosen.js';
import { matchesFilter } from '../triggers.js';
import { SOURCE_TITLE } from '../promptTitles.js';
import { newId } from '../rng.js';
import { dividedShares } from '../division.js';
import { emit } from '../events.js';
import { allChars } from '../characteristics.js';
import { isPlaying } from '../state.js';
import { drawsLater, gainLife } from '../replaceTasks.js';
import { lifeLocked } from '../playerRules.js';
import type { Derived, ObjId, Target, PreventionShield, Seat, Task } from '../state.js';
import { hasType } from '../state.js';
import { drawAtRandom } from './choices.js';
import { noteActed } from './acted.js';
import type { Out, QStep, Run, StepOf } from './context.js';
import { holdsNow } from './flow.js';
import { makePrompt, pushTasks } from '../agenda.js';
import { MANUAL, askFor, chosenOf, derivedOf, legalTargets, lostTarget, objectsOf, players, playersMeant, quantity, sourceDerived, speakOf, whole } from './context.js';
import { began, resultLog } from './results.js';
import { openGroup } from './permanents.js';
import { hasDeathtouch, hasTrample } from '../keywords.js';
import { countersOn, findObject, lifeAfter } from '../state.js';
import type { Applicable } from '../replace.js';
import { lifeGainPlan, markUsed, orderPrompt } from '../replace.js';

export function life(run: Run, step: StepOf<'gainLife' | 'loseLife'>, answers: Answer[] | null = null): Out {
  const { state } = run;
  const total = quantity(run, step.n);
  // "Double your life total", below zero: twice as far below it (CR 107.1b, 701.10d).
  const below = step.op === 'gainLife' && step.doubles === true && total !== null && total < 0;
  const n = below ? -total : whole(total);
  if (n === null) return MANUAL('Change the life totals (the engine could not work out the amount).');
  // After the amount is worked out: "you gain life equal to the life gained this way" speaks of the instruction before.
  const gains = step.op === 'gainLife' && !below;
  began(run, gains ? 'lifeGained' : 'lifeLost');
  if (n === 0) return 'next';
  const attackers = (seat: Seat): number => (state.turn.combat?.attackers ?? []).filter((a) => a.target !== null && 'player' in a.target && a.target.player === seat).reduce((sum, a) => sum + howMany(findObject(state, a.id)), 0);
  // "You gain life rather than lose life from radiation" (CR 729.1a).
  const heals = step.op === 'loseLife' && step.radiation === true && ruleBoard(state, run.lib).mods.some((m) => m.rule.k === 'radHeals' && m.src.controller === run.you);
  if (heals) began(run, 'lifeGained');
  return changeLives(run, gains || heals, players(run, step.who, step.whoRef).map((seat) => ({ seat, n: step.op === 'loseLife' && step.perAttacker ? n * attackers(seat) : n })), answers);
}

/** "For each creature, its controller loses 1 life": what it comes to for each player, changed at once (effects/loop.ts). */
export function lives(run: Run, step: StepOf<'_lives'>, answers: Answer[] | null): Out {
  began(run, step.up ? 'lifeGained' : 'lifeLost');
  return changeLives(run, step.up, step.of, answers);
}

/** Each of these players gains or loses so much life, all at the same time and each in one event (CR 119.3, 119.9, 608.2f). */
function changeLives(run: Run, gain: boolean, of: readonly { seat: Seat; n: number }[], answers: Answer[] | null): Out {
  const { state } = run;
  // CR 119.7, 119.8: a player who can't gain life, or whose life total can't change, stays where they are.
  const those = of.filter(({ seat }) => state.players[seat] && !lifeLocked(state, run.lib, seat, gain ? 'gain' : 'lose'));
  const seats = those.map((x) => x.seat);
  // "If you would gain life, you gain that much plus 1 instead" (CR 614.1a): each player's amount,
  // in the order that player chose when two or more effects change it (CR 616.1; picks in memo.scr).
  const amounts = those.map((x) => x.n);
  const turned = new Set<Seat>();
  if (gain) {
    const picks = Array.isArray(run.memo.scr) ? [...(run.memo.scr as number[])] : [];
    if (answers && answers[0]?.k === 'replacement') picks.push(answers[0].choice);
    const p = { picks, used: 0 };
    const applied: Applicable[] = [];
    const cards: Task[] = [];
    for (const [i, seat] of seats.entries()) {
      const n = amounts[i] ?? 0;
      const plan = lifeGainPlan(state, run.lib, seat, n, p);
      if (plan.ask) {
        run.memo.scr = picks;
        return askFor(run, orderPrompt(state, { seat, options: plan.ask.map((o) => o + ' (' + n + ' life)') }));
      }
      amounts[i] = plan.draws ? 0 : plan.n;
      // "Draw that many cards instead": once this instruction is done.
      if (plan.draws) cards.push(drawsLater(seat, plan.n, 0, []));
      if (plan.lost) turned.add(seat);
      applied.push(...plan.applied);
    }
    for (const c of applied) markUsed(state, c);
    pushTasks(state, cards);
  }
  for (const [i, seat] of seats.entries()) {
    const p = state.players[seat];
    const gets = amounts[i] ?? 0;
    if (!p || gets <= 0) continue;
    // CR 119.3.
    const up = gain && !turned.has(seat);
    // A gain turned into a loss is a loss, which may be forbidden too (CR 119.8).
    if (gain && !up && lifeLocked(state, run.lib, seat, 'lose')) continue;
    p.life = lifeAfter(p.life, up ? gets : -gets);
    emit(state, 'public', { k: 'life', seat, delta: up ? gets : -gets, cause: up ? 'gain' : 'loss' });
    if (up) resultLog(run).lifeGained += gets; else resultLog(run).lifeLost += gets;
  }
  return 'next';
}

/** The picks made so far about shields (memo.scr), with the answer that just came. */
function shieldPicks(run: Run, answers: Answer[] | null): number[] {
  const picks = Array.isArray(run.memo.scr) ? [...(run.memo.scr as number[])] : [];
  if (answers) picks.push(shieldPick(answers[0]));
  return picks;
}

/** Asks the affected player what a shield that is used up prevents, when that is a choice (CR 615.7, 616.1); null when settled. */
function askShields(run: Run, hits: readonly Hit[], picks: number[]): Out | null {
  const q = shieldQuestion(run.state, run.lib, hits, false, picks);
  if (!q) return null;
  run.memo.scr = picks;
  return askFor(run, q);
}

/**
 * "Excess damage is dealt to that creature's controller instead" (CR 120.4a): before anything is dealt or
 * prevented, what each creature, planeswalker or battle is hit with beyond what is enough is dealt to its
 * controller by the same source. when 'trample': only where the source has it.
 */
function spillOver(run: Run, hits: Hit[], pre: ReadonlyMap<ObjId, { left: number | null; walker: number | null }>, when: 'always' | 'trample'): void {
  for (const h of [...hits]) {
    const was = 'obj' in h.to ? pre.get(h.to.obj) : undefined;
    if (!was || !('obj' in h.to) || (when === 'trample' && !hasTrample(h.src.keywords))) continue;
    const enough = [...(was.left === null ? [] : [hasDeathtouch(h.src.keywords) ? Math.min(was.left, 1) : was.left]), ...(was.walker === null ? [] : [was.walker])];
    // Both creature and planeswalker: the greater excess (CR 120.4a).
    const over = enough.length === 0 ? 0 : Math.max(0, h.n - Math.min(...enough));
    if (over <= 0) continue;
    h.n -= over;
    // Of a swarm (swarm.ts) as many deal each part as that takes.
    const each = Math.ceil((h.n + over) / (h.sources ?? 1));
    const by = (start: number, n: number): Partial<Hit> => (h.sources === undefined ? {} : divided(start, n, each));
    hits.push({ ...h, to: { player: chars(run.state, run.lib, h.to.obj).controller }, n: over, ...by(h.n, over) });
    Object.assign(h, by(0, h.n));
  }
}

type Enough = Map<ObjId, { left: number | null; creature: boolean; walker: number | null; many: number }>;

/** What would be enough for each permanent hit, before the damage (CR 120.10). */
function enoughFor(run: Run, hits: readonly Hit[]): Enough {
  const { state, lib } = run;
  // CR 120.10: what would have been enough, as each permanent is before the damage: lethal damage
  // for a creature, the loyalty of a planeswalker, the defense of a battle.
  const pre = new Map() as Enough;
  for (const h of hits) {
    const o = 'obj' in h.to && !pre.has(h.to.obj) ? findObject(state, h.to.obj) : undefined;
    if (!o) continue;
    const d = chars(state, lib, o.id);
    pre.set(o.id, {
      left: hasType(d, 'creature') ? Math.max(0, lethalSize(state, ruleBoard(state, lib), d) - o.damage) : null,
      creature: hasType(d, 'creature'),
      many: howMany(o),
      walker: hasType(d, 'planeswalker') ? countersOn(o, 'loyalty') : hasType(d, 'battle') ? countersOn(o, 'defense') : null,
    });
  }
  return pre;
}

/** Deals these hits, and with them what was gathered before them, as one event; what is asked about it first, or null when it is done. */
function deal(run: Run, own: readonly Hit[], answers: Answer[] | null): Out | null {
  const { state, lib, memo } = run;
  const hits = [...(memo.gathered ?? []), ...own];
  const pre = enoughFor(run, hits);
  const picks = shieldPicks(run, answers);
  const asked = askShields(run, hits, picks);
  if (asked) return asked;
  memo.random = null;
  delete memo.gathered;
  began(run, 'damage');
  noteDealt(run, hits, dealDamage(state, lib, hits, false, picks), pre);
  return null;
}

/** What was dealt is remembered for "this way", with how much of it was excess. */
function noteDealt(run: Run, hits: readonly Hit[], dealt: readonly number[], pre: Enough): void {
  // Only damage really dealt counts for "this way" (prevented damage was not dealt, CR 615.6). The
  // sources that hit one permanent at once are taken together (CR 120.10): its excess is what they
  // dealt beyond what was enough, and 1 is enough once a source with deathtouch has dealt some
  // (CR 120.4a, 702.2c); the greater excess for a permanent that is both creature and planeswalker.
  // Each hit is given what it added to that, so that the hits on one permanent add up to its excess.
  const sums = new Map<ObjId, { n: number; deathtouch: boolean; excess: number }>();
  hits.forEach((h, i) => {
    const n1 = dealt[i] ?? 0;
    if (n1 <= 0) return;
    const was = 'obj' in h.to ? pre.get(h.to.obj) : undefined;
    let excess = 0;
    const many = was?.many ?? 1;
    if (was && 'obj' in h.to) {
      const sum = sums.get(h.to.obj) ?? { n: 0, deathtouch: false, excess: 0 };
      sum.n += n1;
      if (hasDeathtouch(h.src.keywords)) sum.deathtouch = true;
      const lethal = was.left === null ? null : sum.deathtouch ? Math.min(was.left, 1) : was.left;
      const over = Math.max(0, lethal === null ? 0 : sum.n - lethal, was.walker === null ? 0 : sum.n - was.walker);
      excess = over - sum.excess;
      sum.excess = over;
      sums.set(h.to.obj, sum);
    }
    resultLog(run).damage.push({ to: h.to, n: n1, excess, ...('obj' in h.to && pre.get(h.to.obj)?.creature ? { creature: true as const } : {}), ...(many > 1 ? { many } : {}) });
  });
}

/** From here on damage is gathered, or what was gathered is dealt now (StepIR damage.withNext, effects/loop.ts). */
export function gather(run: Run, step: StepOf<'_gather'>, answers: Answer[] | null): Out {
  if (step.on) { run.memo.gathering = true; return 'next'; }
  delete run.memo.gathering;
  return deal(run, [], answers) ?? 'next';
}

export function damage(run: Run, step: StepOf<'damage'>, answers: Answer[] | null = null): Out {
  const { state, lib, memo } = run;
  // "Target player draws two cards", then "deals damage to target player equal to the number of cards in that player's hand": the one dealt the damage, not the first targeted (CR 608.2c).
  const aimed = step.to.t === 'target' && run.st.bindings.player === undefined && JSON.stringify(step.n).includes('"thatPlayer"') ? legalTargets(run, step.to.i).find((t) => 'player' in t) : undefined;
  const asking: Run = aimed ? { ...run, st: { ...run.st, bindings: { ...run.st.bindings, player: aimed } } } : run;
  let n = whole(quantity(asking, step.n));
  if (asking.blind != null) run.blind = asking.blind;
  // "Each ... to another creature chosen at random": each of a swarm (swarm.ts) draws for itself, and may hit one of the others. Of more than are taken out one by one the rest draw together.
  if (step.random && !memo.random && step.from?.t === 'each') loosen(state, objectsOf(run, step.from), MAX_SWARM_TRIGGERS);
  // "Each Dragon you control deals 1 damage to ...": every one of them deals it, at the same time (CR 120.1, 608.2c).
  const group = step.from?.t === 'each' || (step.fromAll && step.from) || (step.from?.t === 'target' && step.from.req.max > 1) ? objectsOf(run, step.from).map((id) => chars(state, lib, id)) : null;
  // None of them is there: nothing deals damage, and nothing was dealt "this way" (what an instruction before dealt is forgotten).
  // What was gathered before this is dealt all the same.
  const none = (): Out => {
    if (step.withNext || memo.gathering) return 'next';
    if (memo.gathered && memo.gathered.length > 0) return [{ op: '_gather', on: false }];
    began(run, 'damage');
    return 'next';
  };
  const byHand = (text: string): QStep[] => [...(memo.gathered && memo.gathered.length > 0 && !memo.gathering ? [{ op: '_gather' as const, on: false }] : []), ...MANUAL(text)];
  if (group !== null && group.length === 0 && run.blind == null) {
    // "... deals 1 damage to itself. Tap them": with none of them there, "them" is nothing, not what was spoken of before.
    if (step.to.t === 'it' && step.to.itself === true) memo.them = [];
    return none();
  }
  // "At end of combat, sacrifice it and it deals 5 damage to you": gone before then, it deals the damage all the same, as it last was (CR 603.7c, 608.2h).
  const src = group ? group[0] ?? null : step.from ? derivedOf(run, step.from) ?? (step.from.t === 'it' && memo.them.length === 0 && run.st.bindings.it !== undefined && !lostTarget(run, step.from) ? derivedOf(run, { t: 'bound', name: 'it' }) : null) : sourceDerived(run);
  // "~ deals damage equal to its power" with nothing spoken of before: "its" is the source dealing it.
  // With several sources each deals what its own power comes to (CR 608.2h): the amount is worked out for each.
  // "When this creature enters, target creature you control deals damage equal to its power": the target's, not that of what entered.
  const dealer = step.from?.t === 'target' && src !== null && !/"t":"it"[^}]*"noun"/.test(JSON.stringify(step.n));
  // Among several sources "its" is each of them, whatever else was spoken of before (the creature that entered, say).
  const own = (group !== null || n === null || dealer) && typeof step.n === 'object' && 'stat' in step.n && step.n.of.t === 'it' ? step.n.stat : null;
  const ownOf = (d: Derived): number => Math.max(0, (own === 'manaValue' ? d.manaValue : own === 'power' ? d.power : d.toughness) ?? 0);
  if (own !== null && src) n = ownOf(src);
  // "Target creature you control deals damage equal to twice its power to ...": any other amount of "it", with nothing spoken of before, is of the creature dealing it.
  else if (n === null && group === null && src && step.from !== undefined && typeof step.n === 'object' && JSON.stringify(step.n).includes('"t":"it"') && objectsOf(run, { t: 'it' }).length === 0) {
    const spoken = memo.them;
    memo.them = [src.id];
    n = whole(quantity(run, step.n));
    memo.them = spoken;
  }
  // Any other amount that speaks of "it" among several sources ("its power plus 1", "the number of
  // +1/+1 counters on it"): worked out for each source with "it" as that source (CR 608.2h).
  const each = own === null && (group !== null || dealer) && typeof step.n === 'object' && JSON.stringify(step.n).includes('"t":"it"') ? new Map<ObjId, number | null>() : null;
  if (each !== null && src !== null) {
    const spoken = memo.them;
    for (const from of group ?? [src]) { memo.them = [from.id]; each.set(from.id, whole(quantity(run, step.n))); }
    memo.them = spoken;
    if ([...each.values()].some((x) => x === null)) return byHand('Each of them deals its damage (the engine could not work out how much each deals).');
    n = each.get(src.id) ?? 0;
  }
  const amountOf = (from: Derived): number => (own !== null ? ownOf(from) : each !== null ? each.get(from.id) ?? 0 : n ?? 0);
  // "Divided as you choose among ...": the shares announced with the targets (CR 601.2d, division.ts).
  const shares = step.divide ? dividedShares(state, lib, run.obj, step.to) : undefined;
  if (shares === null) return byHand('Deal the damage, divided as the card says (the engine could not tell how it was divided).');
  // "Target creature you control deals damage equal to its power to ...": with that creature gone, or no longer a legal
  // target, nothing deals damage and nothing is known of its power (CR 608.2b).
  if ((!src && step.from !== undefined && lostTarget(run, step.from)) || (n === null && shares === undefined && typeof step.n === 'object' && 'stat' in step.n && lostTarget(run, step.n.of))) return none();
  // "Equipped creature deals 2 damage to ..." of an Equipment on nothing: there is no creature to deal it (CR 609.3).
  if (!src && (step.from?.t === 'enchanted' || step.from?.t === 'equipped')) return none();
  if ((n === null && shares === undefined) || !src) return byHand('Deal the damage (the engine could not work out the amount or its source).');
  // "Target creature deals damage to itself": with nothing spoken of before, "it" is the creature dealing the damage.
  // Among several sources each one is that for itself: "each creature deals damage ... to itself" (CR 608.2h).
  // Said in so many words ("to itself") it is that whatever was spoken of before: the creature that entered is not "itself".
  const said = step.to.t === 'it' && step.to.itself === true;
  const itself = step.to.t === 'it' && (said || (step.from !== undefined && memo.them.length === 0)) && findObject(state, src.id)?.zone === 'battlefield';
  const sources = group ?? [src];
  // Every source that was dealt its own damage is "them" for the instruction after ("Tap them").
  // "Target creature deals damage ... to each other creature": other than the creature dealing it.
  const spokenBefore = memo.them;
  // "... to its controller": the controller of the creature dealing it, whatever the ability heard of before (CR 608.2c).
  const itsPlayer = step.to.t === 'player' && (step.to.p === 'controllerOfIt' || step.to.p === 'ownerOfIt');
  if (step.from?.t === 'target' && group === null && ((step.to.t === 'each' && step.to.filter.notRef?.t === 'it') || itsPlayer)) memo.them = [src.id];
  const seats = group === null ? playersMeant(run, step.to) : null;
  let objs = shares ? shares.flatMap((s) => ('obj' in s.to ? [s.to.obj] : [])) : itself ? sources.map((from) => from.id) : said ? [] : objectsOf(run, step.to);
  memo.them = spokenBefore;
  const fixed = step.unpreventable || (step.unpreventableIf && holdsNow(run, step.unpreventableIf) === true) ? { unpreventable: true as const } : {};
  // Divided evenly among what is still a legal target (CR 107.1a, 608.2b).
  const among = step.evenly ? objs.length + playersMeant(run, step.to).length : 1;
  const evenly = (x: number): number => (step.evenly ? Math.floor(x / Math.max(1, among)) : x);
  // "To another creature chosen at random": one pick for each source, made once (a question about shields runs this again).
  if (step.random && !memo.random) {
    memo.random = {};
    for (const from of sources) {
      const able = objs.filter((id) => id !== from.id);
      let drawn: ObjId | undefined;
      // What the one drawn came off may be hit by the next.
      objs = withParts(state, objs, () => { drawn = drawAtRandom(run, able, 1)[0]; });
      if (drawn !== undefined) memo.random[from.id] = drawn;
    }
  }
  const struck = memo.random ?? null;
  // Each of a swarm among several sources deals it (swarm.ts); to itself each deals its own only.
  const ofAll = (from: Derived): { n: number; sources?: number } => { const one = evenly(amountOf(from)); return group === null || howMany(from) === 1 ? { n: one } : { n: forEach(one, from), sources: howMany(from) }; };
  // "Each creature deals 1 damage to its controller", with nothing spoken of before: each one's own controller (CR 608.2h).
  const theirOwn = group !== null && memo.them.length === 0 && step.to.t === 'player' && step.to.p === 'controllerOfIt';
  const hits: Hit[] = step.random ? sources.flatMap((from) => {
    const id = struck?.[from.id];
    return id === undefined ? [] : [{ src: from, to: { obj: id }, ...ofAll(from), ...fixed }];
  }) : shares ? shares.map((s) => ({ src, to: s.to, n: s.n, ...fixed })) : sources.flatMap((from) => [
    ...(itself ? [from.id] : objs).map((id) => ({ src: from, to: { obj: id }, ...(itself ? { n: evenly(amountOf(from)), itself: true as const } : ofAll(from)), ...fixed })),
    ...(theirOwn ? [from.controller] : seats ?? playersMeant(run, step.to)).map((seat) => ({ src: from, to: { player: seat }, ...ofAll(from), ...fixed })),
  ]);
  if (step.spill) spillOver(run, hits, enoughFor(run, hits), step.spill);
  // "3 damage to each creature and each player", "for each creature, ~ deals 1 damage to it": dealt together with what comes next (CR 120.3, 608.2f).
  if (step.withNext || memo.gathering) {
    memo.gathered = [...(memo.gathered ?? []), ...hits];
    memo.random = null;
  } else {
    const asked = deal(run, hits, answers);
    if (asked) return asked;
  }
  // (Not between the two halves of one sentence whose source is "it": the second half speaks of the same source.)
  if (step.keepIt && step.from?.t === 'target') memo.them = [src.id];
  else if (!(step.keepIt && step.from?.t === 'it')) speakOf(run, step.to, objs);
  return 'next';
}

/**
 * "Each of those tokens fights a different one of those creatures": the controller pairs them off one
 * by one, and then every fight happens at the same time (CR 701.14a, 608.2d). Whoever is left over fights nothing.
 */
function fightEach(run: Run, step: StepOf<'fight'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const able = (id: ObjId): boolean => findObject(state, id)?.zone === 'battlefield' && hasType(chars(state, lib, id), 'creature');
  const mine = objectsOf(run, step.a).filter(able);
  const foes = objectsOf(run, step.b).filter((id) => able(id) && !mine.includes(id));
  const pairs: ObjId[] = Array.isArray(memo.scr) ? [...(memo.scr as ObjId[])] : [];
  const all = Math.min(mine.length, foes.length);
  let shields = answers;
  if (answers && pairs.length < all) {
    const said = chosenOf(answers, 0)[0];
    const left = foes.filter((id) => !pairs.includes(id));
    pairs.push(said !== undefined && left.includes(said) ? said : left[0] as ObjId);
    shields = null;
  }
  while (pairs.length < all) {
    const left = foes.filter((id) => !pairs.includes(id));
    if (left.length === 1) { pairs.push(left[0] as ObjId); continue; }
    memo.scr = pairs;
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing who fights whom',
      body: { k: 'chooseObjects', from: left, min: 1, max: 1, text: 'Choose what ' + chars(state, lib, mine[pairs.length] as ObjId).name + ' (' + (pairs.length + 1) + ' of ' + all + ') fights.' },
      default: { k: 'chooseObjects', objs: [left[0] as ObjId] },
    }));
  }
  memo.scr = pairs;
  const hits = pairs.flatMap((foe, i): Hit[] => {
    const a = chars(state, lib, mine[i] as ObjId);
    const b = chars(state, lib, foe);
    return [{ src: a, to: { obj: b.id }, n: Math.max(0, a.power ?? 0) }, { src: b, to: { obj: a.id }, n: Math.max(0, b.power ?? 0) }];
  });
  if (hits.length === 0) return 'next';
  const picks = shieldPicks(run, shields);
  const asked = askShields(run, hits, picks);
  if (asked) return asked;
  pairs.forEach((foe, i) => { noteActed(state, mine[i] as ObjId, 'fights'); noteActed(state, foe, 'fights'); });
  dealDamage(state, lib, hits, false, picks);
  return 'next';
}

export function fight(run: Run, step: StepOf<'fight'>, answers: Answer[] | null = null): Out {
  const { state, lib } = run;
  if (step.each) return fightEach(run, step, answers);
  // CR 701.14a: each deals damage equal to its power to the other.
  const named = objectsOf(run, step.a);
  const a = named[0];
  const b = step.pair ? named[1] : objectsOf(run, step.b)[0];
  if (step.pair) run.memo.them = [];
  if (a === undefined || b === undefined || a === b) return 'next';   // CR 701.14b
  const da = chars(state, lib, a);
  const db = chars(state, lib, b);
  if (!hasType(da, 'creature') || !hasType(db, 'creature')) return 'next';
  const hits: Hit[] = [{ src: da, to: { obj: b }, n: Math.max(0, da.power ?? 0) }, { src: db, to: { obj: a }, n: Math.max(0, db.power ?? 0) }];
  const picks = shieldPicks(run, answers);
  const asked = askShields(run, hits, picks);
  if (asked) { if (step.pair) run.memo.them = named; return asked; }
  noteActed(state, a, 'fights');
  noteActed(state, b, 'fights');
  const pre = enoughFor(run, hits);
  began(run, 'damage');
  noteDealt(run, hits, dealDamage(state, lib, hits, false, picks), pre);
  if (step.pair) run.memo.them = [a, b];
  return 'next';
}

/**
 * The sources of damage that can be chosen now (CR 609.7a): permanents, spells on the stack, the
 * source of an ability on the stack wherever everyone can see it, and what is face up in the
 * command zone. The likeliest first: another player's spells and abilities, then their attackers.
 */
function damageSources(run: Run, filter: ObjectFilter): ObjId[] {
  const { state, lib } = run;
  const ctx = { controller: run.you, source: run.self, lki: run.st.sourceLki, lib };
  const stacked = [...state.zones.stack].reverse().filter((id) => id !== run.obj.id).flatMap((id) => {
    const o = findObject(state, id);
    if (o?.kind !== 'ability') return o ? [id] : [];
    const src = o.stack?.source ?? null;
    const at = src === null ? undefined : findObject(state, src);
    return at && !at.status.faceDown && (at.zone === 'battlefield' || at.zone === 'graveyard' || at.zone === 'exile' || at.zone === 'command') ? [at.id] : [];
  });
  const all = [...new Set([...stacked, ...state.zones.battlefield, ...state.zones.command])].filter((id) => !findObject(state, id)?.status.faceDown || findObject(state, id)?.zone === 'battlefield');
  const rank = (id: ObjId): number => {
    const d = chars(state, lib, id);
    if (d.controller === run.you) return 4;
    return stacked.includes(id) ? 0 : state.turn.combat?.attackers.some((a) => a.id === id) ? 1 : d.types.includes('creature') ? 2 : 3;
  };
  return all.filter((id) => matchesFilter(state, filter, chars(state, lib, id), ctx)).map((id, i) => ({ id, i, r: rank(id) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.id);
}

/** The one source its controller chooses now (CR 609.7a), or the question which; null when there is none. */
function sourceChosen(run: Run, filter: ObjectFilter, answers: Answer[] | null, text: string): ObjId | null | { ask: Out } {
  const { state } = run;
  const from = damageSources(run, filter);
  if (!answers && from.length > 1) {
    return { ask: askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: SOURCE_TITLE,
      body: { k: 'chooseObjects', from, min: 1, max: 1, text },
      default: { k: 'chooseObjects', objs: from.slice(0, 1) },
    })) };
  }
  const said = answers ? chosenOf(answers, 0)[0] : undefined;
  return said !== undefined && from.includes(said) ? said : from[0] ?? null;
}

/** "The next 1 damage that would be dealt to ~ this turn is dealt to target creature you control instead" (CR 614.9). */
function redirectNext(run: Run, step: StepOf<'redirect'>, next: NonNullable<StepOf<'redirect'>['next']>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const by = next.by ? objectsOf(run, next.by)[0] : undefined;
  if (next.by && by === undefined) return 'next';
  if (by !== undefined) memo.them = [by];   // "Its controller", "that spell's controller".
  const to = objectsOf(run, step.to).find((x) => findObject(state, x)?.zone === 'battlefield');
  // "That source's controller": known once the source is chosen.
  const ofSource = next.chosenSource !== undefined && step.to.t === 'player' && step.to.p === 'controllerOfIt';
  let toSeat = to === undefined && !ofSource ? playersMeant(run, step.to)[0] : undefined;
  const objs = next.what ? objectsOf(run, next.what) : [];
  const seats = [...(next.player ? players(run, next.player) : []), ...(next.what ? playersMeant(run, next.what) : [])];
  const anyone = !next.what && !next.player;
  if ((to === undefined && toSeat === undefined && !ofSource) || (!anyone && objs.length === 0 && seats.length === 0)) return 'next';
  const n = next.n === undefined ? ALL_OF_IT : whole(quantity(run, next.n));
  if (n === null) return MANUAL('Have that damage dealt elsewhere (the engine could not work out how much).');
  let source: ObjId | null = by ?? null;
  if (next.chosenSource) {
    const chosen = sourceChosen(run, next.chosenSource, answers, 'Choose the source whose ' + (next.allTurn ? '' : 'next ') + 'damage is dealt elsewhere.');
    if (chosen === null) return 'next';
    if (typeof chosen !== 'string') return chosen.ask;
    source = chosen;
  }
  if (ofSource && source !== null) toSeat = chars(state, run.lib, source).controller;
  const id = newId(state, 'rd', (x) => (state.redirects ?? []).some((r) => r.next?.id === x));
  state.redirects = [...(state.redirects ?? []).filter((r) => r.turn === state.turn.number), {
    turn: state.turn.number, seat: run.you, to: to ?? '', ...(toSeat !== undefined ? { toSeat } : {}),
    next: { id, left: n, turn: state.turn.number, combat: next.combat === true, objs: anyone ? null : objs, side: 'to', ...(seats.length > 0 ? { seats } : {}), ...(next.andPermanents ? { withPermanents: next.andPermanents } : {}),
      ...(next.n === undefined && !next.allTurn ? { nextTime: true as const } : {}), ...(source !== null ? { from: { id: source, filter: clone(next.chosenSource ?? {}), you: run.you } } : {}) },
  }];
  if (to !== undefined) memo.them = [to];
  return 'next';
}

/** A shield against one source its controller chooses now (CR 609.7a, 615.8, 615.9). */
function againstChosen(run: Run, step: StepOf<'prevent'>, given: ObjectFilter, answers: Answer[] | null): Out {
  const { state, memo } = run;
  // The chosen color is what it is now, whatever becomes of the permanent it was chosen for (CR 608.2h).
  const { chosenColor, ...rest } = given;
  const color = chosenColor ? chosenFor(state, run.self, run.st.sourceLki).color : undefined;
  if (chosenColor && color === undefined) return 'next';
  const filter: ObjectFilter = color === undefined ? rest : { ...rest, colors: [color] };
  const objs = step.what ? objectsOf(run, step.what) : null;
  const seats = [...(step.player ? players(run, step.player) : []), ...(step.what ? playersMeant(run, step.what) : [])];
  if (objs !== null && objs.length === 0 && seats.length === 0) return 'next';
  // "The next 3 damage that a source of your choice would deal" (CR 615.7).
  const next = step.n === undefined ? undefined : whole(quantity(run, step.n));
  if (next === null) return MANUAL('Prevent that damage (the engine could not work out how much).');
  if (next !== undefined && next <= 0) return 'next';
  const chosen = sourceChosen(run, filter, answers, 'Choose the source whose damage is prevented.');
  if (chosen === null) return 'next';
  if (typeof chosen !== 'string') return chosen.ask;
  const id = newId(state, 'sh', (x) => (state.shields ?? []).some((s) => s.id === x));
  state.shields = [...(state.shields ?? []).filter((s) => shieldLasts(state, s)), {
    turn: state.turn.number, combat: step.combat === true, objs: step.player ? [] : objs, side: 'to', from: { id: chosen, filter: clone(filter), you: run.you },
    ...(seats.length > 0 ? { seats } : {}), ...(step.andPermanents ? { withPermanents: step.andPermanents } : {}), ...(step.nextTime ? { nextTime: true as const, left: ALL_OF_IT, id } : next !== undefined ? { left: next, id } : {}), ...riders(run, step),
  }];
  memo.shield = step.nextTime || next !== undefined ? id : null;
  if (objs !== null && objs.length > 0) memo.them = objs;
  return 'next';
}

/** What follows the damage a shield prevents (CR 615.5). */
const riders = (run: Run, step: StepOf<'prevent'>): Pick<PreventionShield, 'after'> => {
  if (!step.after) return {};
  const own = { you: run.you, source: run.self, ...(step.after.from ? { from: clone(step.after.from) } : {}) };
  if (!('strikes' in step.after)) return { after: { ...clone(step.after), ...own } };
  const { strikes } = step.after;
  const src = sourceDerived(run);
  if (!src) return {};
  if (strikes === 'sourceController') return { after: { strikes, src: clone(src), ...own } };
  // A target that is no longer legal is dealt nothing (CR 608.2b).
  const to: Target[] = [...objectsOf(run, strikes).map((obj) => ({ obj })), ...playersMeant(run, strikes).map((player) => ({ player }))];
  return to.length > 0 ? { after: { strikes: to, src: clone(src), ...own } } : {};
};

export function prevent(run: Run, step: StepOf<'prevent'>, answers: Answer[] | null = null): Out {
  const { state, memo } = run;
  if (step.chosenSource) return againstChosen(run, step, step.chosenSource, answers);
  if (step.divide && step.what) {
    const shares = dividedShares(state, run.lib, run.obj, step.what);
    if (shares === null) return MANUAL('Prevent the damage, divided as the card says (the engine could not tell how it was divided).');
    for (const { to, n } of shares) guard(run, step, n, 'obj' in to ? [to.obj] : [], 'player' in to ? [to.player] : []);
    return 'next';
  }
  if (step.n !== undefined && step.side !== 'by') return shield(run, step, step.n);
  // "The next 1 damage that would be dealt by ~": used up as it prevents, whatever the damage is dealt to (CR 615.7).
  if (step.n !== undefined && step.what) {
    const n = whole(quantity(run, step.n));
    if (n === null) return MANUAL('Prevent that damage (the engine could not work out how much).');
    for (const only of n > 0 ? objectsOf(run, step.what) : []) state.shields = [...(state.shields ?? []).filter((s) => shieldLasts(state, s)), { turn: state.turn.number, combat: step.combat === true, objs: null, side: 'to', left: n, id: newId(state, 'sh', (x) => (state.shields ?? []).some((s) => s.id === x)), sources: { filter: {}, you: run.you, only } }];
    return 'next';
  }
  // "All damage that would be dealt to ~ by target creature" (CR 609.7, 615.1): one shield for each such source.
  if (step.from && step.what) {
    const to = objectsOf(run, step.what);
    for (const only of to.length > 0 ? objectsOf(run, step.from) : []) state.shields = [...(state.shields ?? []).filter((s) => shieldLasts(state, s)), { turn: state.turn.number, combat: step.combat === true, objs: to, side: 'to', sources: { filter: {}, you: run.you, only } }];
    return 'next';
  }
  if (step.nextTime) {
    const objs = step.what ? objectsOf(run, step.what) : [];
    // "The next time target creature would deal damage": from that one only, to anything (CR 615.8).
    if (step.side === 'by') {
      for (const only of objs) {
        const id = newId(state, 'sh', (x) => (state.shields ?? []).some((s) => s.id === x));
        state.shields = [...(state.shields ?? []).filter((s) => shieldLasts(state, s)), { turn: state.turn.number, combat: step.combat === true, objs: null, side: 'to', left: ALL_OF_IT, id, nextTime: true, sources: { filter: {}, you: run.you, only }, ...riders(run, step) }];
        memo.shield = id;
      }
      if (objs.length > 0) memo.them = objs;
      return 'next';
    }
    guard(run, step, ALL_OF_IT, objs, [...(step.player ? players(run, step.player) : []), ...(step.what ? playersMeant(run, step.what) : [])]);
    return 'next';
  }
  // CR 615.1: lasts for this turn; shields of earlier turns are dropped as a new one is made.
  const now = step.what ? objectsOf(run, step.what) : null;
  // "By creatures", "to creatures you control": it changes no characteristic, so one that comes later is under it too (CR 611.2c).
  const open = step.what?.t === 'each' ? openGroup(run, step.what, true) : null;
  if (now !== null && now.length === 0 && !open) {
    speakOf(run, step.what as Ref, now);
    return 'next';
  }
  const objs = open ? [] : now;
  const id = step.told ? newId(state, 'sh', (x) => (state.shields ?? []).some((s) => s.id === x)) : null;
  memo.shield = id;
  state.shields = [...(state.shields ?? []).filter((s) => shieldLasts(state, s)), {
    ...(id ? { id } : {}),
    turn: state.turn.number, combat: step.combat === true, objs, side: step.side ?? 'both',
    ...(step.player ? { seats: players(run, step.player) } : {}), ...(step.player && step.andPermanents ? { withPermanents: step.andPermanents } : {}), ...(step.sources ? { sources: { filter: clone(step.sources), you: run.you } } : {}),
    ...(step.thisCombat ? { thisCombat: true as const } : {}), ...(step.dur ? { until: run.you } : {}), ...(open ? { ...open, you: run.you } : {}),
    ...(step.avenge && sourceDerived(run) ? { avenge: clone(sourceDerived(run)!) } : {}), ...riders(run, step),
  }];
  // After "creatures other than target creature", "it" is that creature.
  const left = step.what?.t === 'each' ? step.what.filter.notRef : undefined;
  if (left) memo.them = objectsOf(run, left);
  else if (now) memo.them = now;
  return 'next';
}

/** "All damage that would be dealt to you and creatures you control is dealt to that creature instead" (CR 614.9), until the turn ends. */
export function redirect(run: Run, step: StepOf<'redirect'>, answers: Answer[] | null = null): Out {
  const { state } = run;
  if (step.next) return redirectNext(run, step, step.next, answers);
  const to = objectsOf(run, step.to);
  for (const id of to) if (findObject(state, id)?.zone === 'battlefield') state.redirects = [...(state.redirects ?? []).filter((r) => r.turn === state.turn.number), { turn: state.turn.number, seat: run.you, to: id }];
  run.memo.them = to;
  return 'next';
}

/**
 * "Prevent the next N damage that would be dealt to ... this turn" (CR 615.7): a shield that is
 * used up, for the permanents and players named as it is made. The instruction after may wait on
 * it ("when damage is prevented this way": memo.shield).
 */
function shield(run: Run, step: StepOf<'prevent'>, amount: Quantity): Out {
  const { state, memo } = run;
  memo.shield = null;
  const n = whole(quantity(run, amount));
  if (n === null) return MANUAL('Prevent that damage (the engine could not work out how much).');
  const objs = step.what ? objectsOf(run, step.what) : [];
  const seats = [...(step.player ? players(run, step.player) : []), ...(step.what ? playersMeant(run, step.what) : [])];
  if (step.apiece) {
    for (const id of objs) guard(run, step, n, [id], []);
    for (const seat of seats) guard(run, step, n, [], [seat]);
    memo.them = objs;
  } else guard(run, step, n, objs, seats);
  return 'next';
}
/** The sources a shield is against: those of a description, or this very permanent. The chosen type is what it is now. */
function sourcesOf(run: Run, step: StepOf<'prevent'>): Pick<PreventionShield, 'sources'> {
  if (!step.nextTime || !step.sources) return {};
  const { nameIsSelf, chosenType, ...rest } = step.sources;
  if (nameIsSelf) return { sources: { filter: {}, you: run.you, only: run.self ?? '' } };
  if (!chosenType) return { sources: { filter: clone(rest), you: run.you } };
  const type = chosenFor(run.state, run.self, run.st.sourceLki).types?.[0];
  return { sources: { filter: type === undefined ? { colors: [] } : { ...clone(rest), subtypes: [type] }, you: run.you } };
}
function guard(run: Run, step: StepOf<'prevent'>, n: number, objs: ObjId[], seats: Seat[]): void {
  const { state, memo } = run;
  // "Any target. If it's a green creature ...": "it" is that target, and no object where a player was chosen (CR 608.2c).
  if (step.what?.t === 'target' && step.what.req.what === 'any' && objs.length === 0) memo.them = [];
  if (n <= 0 || (objs.length === 0 && seats.length === 0)) return;
  const id = newId(state, 'sh', (x) => (state.shields ?? []).some((s) => s.id === x));
  state.shields = [...(state.shields ?? []).filter((s) => shieldLasts(state, s)), {
    turn: state.turn.number, combat: step.combat === true, objs, side: 'to', left: n, id,
    ...(seats.length > 0 ? { seats } : {}), ...(step.andPermanents ? { withPermanents: step.andPermanents } : {}), ...(step.nextTime ? { nextTime: true as const } : {}), ...sourcesOf(run, step), ...riders(run, step),
  }];
  memo.shield = id;
  if (objs.length > 0) memo.them = objs;
}

/** CR 119.5: the player gains or loses what makes their life total that number; one who can't do that keeps theirs. */
export function setLife(run: Run, step: StepOf<'setLife'>): Out {
  const n = quantity(run, step.n);
  if (n === null) return MANUAL('Set the life total (the engine could not work out to what).');
  setLives(run, players(run, step.who, step.whoRef).map((seat) => ({ seat, n: n - (run.state.players[seat]?.life ?? 0) })));
  return 'next';
}

function setLives({ state, lib }: Run, wanted: { seat: Seat; n: number }[]): void {
  for (const { seat, n } of wanted) {
    if (n === 0 || lifeLocked(state, lib, seat, n > 0 ? 'gain' : 'lose')) continue;
    if (n > 0) gainLife(state, lib, seat, n);
    else {
      state.players[seat]!.life = lifeAfter(state.players[seat]!.life, n);
      emit(state, 'public', { k: 'life', seat, delta: n, cause: 'loss' });
    }
  }
}

/** Each life total becomes the number of creatures that player controls: the difference is gained or lost (CR 119.5). */
export function lifeToCreatures(run: Run): Out {
  const { state, lib } = run;
  const creatures = allChars(state, lib, 'battlefield').filter((d) => d.types.includes('creature'));
  // Counted for everybody first: it is one instruction (CR 608.2f).
  const wanted = state.players.filter((p) => isPlaying(state, p.seat)).map((p) => ({ seat: p.seat, n: tally(creatures.filter((d) => d.controller === p.seat)) - p.life }));
  setLives(run, wanted);
  return 'next';
}
