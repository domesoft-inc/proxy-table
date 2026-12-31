// A random player for property tests: it picks among what a seat's view would offer (its
// prompt, its legal actions), with table fixes mixed in.
import type { Action, FixOp } from '../actions.js';
import type { SeatView } from '../contracts.js';
import { openPrompts } from '../agenda.js';
import { defaultAnswer, legalActions, waitingOn } from '../engine.js';
import { STAGE1_KEYWORDS } from '../ir.js';
import type { Answer, Prompt } from '../prompts.js';
import { nextInt, seedFrom } from '../rng.js';
import type { RngState } from '../rng.js';
import type { ManaType, ObjId, Seat, Target, ZoneName } from '../state.js';
import { STEPS, ZONE_NAMES } from '../state.js';
import { viewFor } from '../view.js';
import type { Table } from './harness.js';
import { apartProblem } from '../targetChoice.js';
import { token, tokenDefOf } from './scenario.js';

/** A seeded source of choices, separate from the game's own generator. */
export class Dice {
  private readonly r: { rng: RngState };
  constructor(...seed: number[]) {
    this.r = { rng: seedFrom(seed) };
  }
  int(n: number): number {
    return n <= 0 ? 0 : nextInt(this.r, n);
  }
  chance(p: number): boolean {
    return this.int(10000) < p * 10000;
  }
  one<T>(xs: readonly T[]): T | undefined {
    return xs[this.int(xs.length)];
  }
  some<T>(xs: readonly T[], p: number): T[] {
    return xs.filter(() => this.chance(p));
  }
  shuffle<T>(xs: readonly T[]): T[] {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  }
}

export interface Move { seat: Seat; action: Action; kind: 'default' | 'answer' | 'hint' | 'fix' | 'other' }

export interface PlayerOptions {
  /** How often a move is a table fix instead of a game action (0 to 1). */
  fixes: number;
  /** How often a seat with priority takes something other than the default. */
  eager: number;
  /** How often a prompt gets a random answer instead of its default. */
  wild: number;
  /**
   * Every creature that can attack does, and every creature that can block blocks: combat is then
   * a matter of having creatures, not of the dice (the property test's combat check).
   */
  brawl?: boolean;
}

export const CALM: PlayerOptions = { fixes: 0, eager: 0.75, wild: 0.5 };
export const MEDDLING: PlayerOptions = { fixes: 0.08, eager: 0.75, wild: 0.5 };
/** Plays what it can and fights with everything, every combat. */
export const BRAWLER: PlayerOptions = { fixes: 0, eager: 0.9, wild: 0.5, brawl: true };

/** A random answer to a prompt, legal or not: the engine must refuse what is not. */
export function randomAnswer(p: Prompt, dice: Dice, brawl = false): Answer {
  const b = p.body;
  if (brawl && b.k === 'attackers') return { k: 'attackers', attacks: b.options.flatMap((o) => (o.targets[0] ? [{ id: o.id, target: o.targets[0] }] : [])) };
  if (brawl && b.k === 'blockers') return { k: 'blockers', blocks: b.options.flatMap((o) => (o.canBlock[0] ? [{ id: o.id, attackers: [o.canBlock[0]] }] : [])) };
  switch (b.k) {
    case 'mulligan': return { k: 'mulligan', keep: !dice.chance(0.2) };
    case 'bottom': return { k: 'bottom', objs: dice.shuffle(b.from).slice(0, b.n) };
    case 'attackers': return {
      k: 'attackers',
      attacks: b.options.filter((o) => b.must.includes(o.id) || dice.chance(0.6)).flatMap((o) => {
        const target = dice.one(o.targets);
        return target ? [{ id: o.id, target }] : [];
      }),
    };
    case 'blockers': return {
      k: 'blockers',
      blocks: b.options.filter(() => dice.chance(0.5)).flatMap((o) => {
        const attacker = dice.one(o.canBlock);
        return attacker ? [{ id: o.id, attackers: [attacker] }] : [];
      }),
    };
    case 'assignDamage': {
      // Everything on one random recipient, or the default split.
      if (dice.chance(0.5)) return p.default;
      const at = dice.int(b.recipients.length);
      return { k: 'assignDamage', amounts: b.recipients.map((_, i) => (i === at ? b.total : 0)) };
    }
    case 'targets': {
      const chosen = b.legal.map((legal) => { const t = dice.one(legal); return t ? [t] : []; });
      // "another target" (CR 115.3): a random choice that names one thing twice gives way to the default.
      return apartProblem(b.reqs, chosen) === null && !(b.now && b.reqs.some((r, i) => (chosen[i] ?? []).length < r.min)) ? { k: 'targets', chosen } : p.default;
    }
    case 'orderTriggers': return { k: 'orderTriggers', order: dice.shuffle(b.items.map((i) => i.id)) };
    case 'commanderToCommand': return { k: 'commanderToCommand', move: dice.chance(0.6) };
    case 'legend': return { k: 'legend', keep: dice.one(b.objs) ?? '' };
    case 'yesNo': return { k: 'yesNo', yes: dice.chance(0.5) };
    case 'x': return { k: 'x', x: Math.min(dice.int(4), b.max ?? 3) };
    case 'chooseObjects': return { k: 'chooseObjects', objs: dice.shuffle(b.from).slice(0, b.min + dice.int(b.max - b.min + 1)) };
    default: return p.default;
  }
}

const MANA: ManaType[] = ['W', 'U', 'B', 'R', 'G', 'C'];
const SPRITE = tokenDefOf(token('Sprite', 1, 1, { keywords: ['flying'] }));

/** A random fix a seat might type, built from what its view shows. Often refused; never malformed. */
export function randomFix(view: SeatView, seat: Seat, dice: Dice): FixOp {
  const seats = view.players.length;
  const anySeat = (): Seat => dice.int(seats);
  const field = view.battlefield.map((o) => o.id);
  const visible: ObjId[] = [
    ...field, ...view.hand.map((o) => o.id), ...view.graveyards.flat().map((o) => o.id), ...view.exile.map((o) => o.id),
    ...view.command.map((o) => o.id), ...view.revealed.map((o) => o.id), ...view.stack.map((o) => o.id),
  ];
  const obj = (from: readonly ObjId[] = field): ObjId => dice.one(from) ?? 'nothing';
  const target = (): Target => (dice.chance(0.3) ? { player: anySeat() } : { obj: obj() });
  const until = dice.chance(0.5) ? 'endOfTurn' as const : 'permanent' as const;
  const makers: (() => FixOp)[] = [
    () => ({ op: 'move', obj: obj(visible), to: dice.one(ZONE_NAMES) as ZoneName, pos: dice.chance(0.5) ? 'top' : 'bottom', controller: dice.chance(0.3) ? anySeat() : null, tapped: dice.chance(0.3) }),
    () => ({ op: 'move', obj: obj(visible), to: dice.one(['battlefield', 'graveyard', 'hand', 'exile'] as const) as ZoneName, pos: 'top', controller: null, tapped: false }),
    () => ({ op: 'tap', obj: obj(), tapped: dice.chance(0.5) }),
    () => ({ op: 'counters', on: target(), kind: dice.one(['+1/+1', '-1/-1', 'loyalty', 'poison', 'charge']) as string, delta: dice.int(5) - 2 }),
    () => ({ op: 'damage', obj: obj(), set: dice.int(5) }),
    () => ({ op: 'pt', obj: obj(), mode: dice.chance(0.5) ? 'add' : 'set', power: dice.int(7) - 2, toughness: dice.int(7) - 2, until }),
    () => ({ op: 'keyword', obj: obj(), kw: dice.one(STAGE1_KEYWORDS) ?? 'flying', grant: dice.chance(0.7), until }),
    () => ({ op: 'control', obj: obj(), to: anySeat(), until }),
    () => ({ op: 'attach', obj: obj(), to: dice.chance(0.3) ? null : target() }),
    () => ({ op: 'removeFromCombat', obj: obj() }),
    () => ({ op: 'addAttacker', obj: obj(), target: target() }),
    () => ({ op: 'addBlocker', obj: obj(), blocking: obj() }),
    () => ({ op: 'removeStackItem', obj: obj(view.stack.map((o) => o.id)), to: dice.one(['graveyard', 'hand', 'exile'] as const) as ZoneName }),
    () => ({ op: 'addStackItem', source: dice.chance(0.5) ? obj() : null, text: 'Something happens.' }),
    () => ({ op: 'token', def: SPRITE, controller: anySeat(), n: 1 + dice.int(2), tapped: dice.chance(0.2) }),
    () => ({ op: 'life', seat: anySeat(), set: dice.chance(0.1) ? 0 : 1 + dice.int(45) }),
    () => ({ op: 'commanderDamage', seat: anySeat(), card: dice.one(view.command.map((o) => o.card).filter((c): c is string => c !== null)) ?? 'none', set: dice.int(25) }),
    () => ({ op: 'commanderCasts', card: dice.one(view.command.map((o) => o.card).filter((c): c is string => c !== null)) ?? 'none', set: dice.int(3) }),
    () => ({ op: 'addMana', seat: anySeat(), mana: Array.from({ length: 1 + dice.int(3) }, () => dice.one(MANA) as ManaType) }),
    () => ({ op: 'draw', seat: anySeat(), n: 1 + dice.int(2) }),
    () => ({ op: 'mill', seat: anySeat(), n: 1 + dice.int(2) }),
    () => ({ op: 'shuffle', seat: anySeat() }),
    () => ({ op: 'reveal', objs: dice.some(view.hand.map((o) => o.id), 0.3), to: dice.chance(0.5) ? 'all' : [anySeat()] }),
    () => ({ op: 'look', seat, n: 1 + dice.int(3) }),
    () => ({ op: 'setStep', step: dice.one(STEPS) ?? 'main1', active: dice.chance(0.5) ? null : anySeat() }),
    () => ({ op: 'setPriority', seat: dice.chance(0.2) ? null : anySeat() }),
    () => ({ op: 'reaskPrompt' }),
    () => ({ op: 'transform', obj: obj() }),
  ];
  return (dice.one(makers) as () => FixOp)();
}

/**
 * The next move of a random table: someone the game waits for answers their prompt or uses
 * their priority, or, now and then, anyone at all types a fix. null when the game is over.
 */
export function randomMove(t: Table, dice: Dice, opts: PlayerOptions): Move | null {
  const waiting = waitingOn(t.state);
  if (waiting.length === 0) return null;
  if (dice.chance(opts.fixes)) {
    const seat = dice.int(t.state.seats);
    return { seat, action: { t: 'fix', op: randomFix(viewFor(t.state, t.lib, seat), seat, dice) }, kind: 'fix' };
  }
  const seat = (dice.one(waiting) as { seat: Seat }).seat;
  const fallback = defaultAnswer(t.state, t.lib, seat);
  // The prompt and the legal actions are what a view carries as myPrompt and myActions
  // (view.test.ts); read directly they cost a fraction of building the whole view.
  const p = openPrompts(t.state, seat)[0];
  if (p) {
    if (p.body.k === 'pay' && dice.chance(0.08)) return { seat, action: { t: 'cancel' }, kind: 'other' };
    const fights = opts.brawl === true && (p.body.k === 'attackers' || p.body.k === 'blockers');
    if (fights || dice.chance(opts.wild)) return { seat, action: { t: 'answer', prompt: p.id, answer: randomAnswer(p, dice, opts.brawl === true) }, kind: 'answer' };
  } else if (dice.chance(opts.eager)) {
    const hints = legalActions(t.state, t.lib, seat).filter((h) => h.action.t !== 'pass');
    // Lands and spells before mana abilities, most of the time: games should develop.
    const plays = hints.filter((h) => h.action.t !== 'manaAbility');
    const pick = dice.one(plays.length > 0 && dice.chance(0.85) ? plays : hints);
    if (pick) return { seat, action: pick.action, kind: 'hint' };
  }
  if (!fallback) throw new Error('the game waits for seat ' + seat + ' but offers no default');
  return { seat, action: fallback, kind: 'default' };
}
