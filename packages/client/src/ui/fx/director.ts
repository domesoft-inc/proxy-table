// Ties the effects to the live table: which effects each game event calls for (`plan`, no DOM), and
// finding the cards on screen to play them on.
import { motionLevel } from '../motion.js';
import * as act from './actions.js';
import { decorate, plain } from './idle.js';
import { keywordsFromText, type FxCard, type FxId } from './spec.js';

export type Ref = { obj: string } | { player: number };

export interface Known {
  fx: FxCard;
  colors: readonly string[];
  controller: number;
  toughness: number | null;
  damage: number;
}

export interface Board {
  get(id: string): Known | undefined;
  /** The cards of a seat that could block. */
  creatures(seat: number): string[];
  /** The attackers already declared. */
  attackers(): string[];
}

export type Step =
  | { fx: 'attack'; src: string; target: Ref; ids: FxId[]; ineligible: string[] }
  | { fx: 'reach'; src: string; flyer: string }
  | { fx: 'strike'; src: string; target: Ref; ids: FxId[]; hit: 1 | 2 }
  | { fx: 'trample'; src: string; blocker: string; seat: number }
  | { fx: 'lifelink'; target: Ref; seat: number }
  | { fx: 'siphon'; src: string; target: Ref }
  | { fx: 'indestructible'; obj: string }
  | { fx: 'ward'; obj: string; from: string; kind: 'hexproof' | 'shroud' | 'protection' }
  | { fx: 'enchant'; src: string; host: string }
  | { fx: 'snap'; host: string; aura: string };

interface EventBody {
  k: string;
  [key: string]: unknown;
}

/** What the game has been told so far this combat, so events in separate messages add up. */
export interface CombatMemory {
  blocks: Map<string, string[]>;
  hits: Map<string, number>;
  attachments: Map<string, string>;
}

export function newMemory(): CombatMemory {
  return { blocks: new Map(), hits: new Map(), attachments: new Map() };
}

const has = (k: Known | undefined, id: FxId): boolean => k?.fx.ids.includes(id) === true;

/** Who fear or intimidate keeps from blocking. The colors of artifacts are not known here: no color blocks fear only when black. */
function ineligible(attacker: Known, seat: number, board: Board): string[] {
  if (!has(attacker, 'fear') && !has(attacker, 'intimidate')) return [];
  return board.creatures(seat).filter((id) => {
    const colors = board.get(id)?.colors ?? [];
    if (has(attacker, 'fear') && colors.includes('B')) return false;
    if (has(attacker, 'intimidate') && colors.some((c) => attacker.colors.includes(c))) return false;
    return true;
  });
}

export function plan(events: readonly EventBody[], board: Board, memory: CombatMemory): Step[] {
  const steps: Step[] = [];
  for (const e of events) {
    if (e.k === 'attack') {
      const src = String(e.obj);
      const who = board.get(src);
      if (!who) continue;
      const target = e.target as Ref;
      const seat = 'player' in target ? target.player : board.get(target.obj)?.controller;
      memory.blocks.delete(src);
      memory.hits.delete(src);
      const ids = (['vigilance', 'flying', 'haste', 'menace', 'fear', 'intimidate', 'landwalk', 'banding'] as const).filter((id) => has(who, id));
      if (ids.length > 0) steps.push({ fx: 'attack', src, target, ids, ineligible: seat === undefined ? [] : ineligible(who, seat, board) });
    } else if (e.k === 'block') {
      const blocker = String(e.obj);
      const attacker = String(e.attacker);
      memory.blocks.set(attacker, [...(memory.blocks.get(attacker) ?? []), blocker]);
      if (has(board.get(blocker), 'reach') && has(board.get(attacker), 'flying')) steps.push({ fx: 'reach', src: blocker, flyer: attacker });
    } else if (e.k === 'damage') {
      const src = String(e.src);
      const who = board.get(src);
      const target = e.to as Ref;
      const hurt = 'obj' in target ? board.get(target.obj) : undefined;
      if (who) {
        const ids = (['firstStrike', 'doubleStrike', 'deathtouch'] as const).filter((id) => has(who, id));
        const hit: 1 | 2 = memory.hits.has(src) ? 2 : 1;
        if (e.combat === true) memory.hits.set(src, hit);
        const blockers = memory.blocks.get(src) ?? [];
        if (e.combat === true && 'player' in target && has(who, 'trample') && blockers.length > 0) {
          steps.push({ fx: 'trample', src, blocker: blockers[0]!, seat: target.player });
        } else if (ids.length > 0) steps.push({ fx: 'strike', src, target, ids, hit });
        if (e.combat === true && has(who, 'siphon')) steps.push({ fx: 'siphon', src, target });
        if (has(who, 'lifelink')) steps.push({ fx: 'lifelink', target, seat: who.controller });
      }
      if (hurt && 'obj' in target && has(hurt, 'indestructible')) {
        const lethal = has(who, 'deathtouch') || (hurt.toughness !== null && hurt.damage + Number(e.n) >= hurt.toughness);
        if (lethal) steps.push({ fx: 'indestructible', obj: target.obj });
      }
    } else if (e.k === 'attach') {
      const src = String(e.obj);
      const to = e.to as Ref | null;
      if (to && 'obj' in to && has(board.get(src), 'enchant')) {
        memory.attachments.set(src, to.obj);
        steps.push({ fx: 'enchant', src, host: to.obj });
      }
    } else if (e.k === 'zone' && e.from === 'battlefield') {
      const gone = String(e.old);
      for (const [aura, host] of memory.attachments) {
        if (host === gone) steps.push({ fx: 'snap', host, aura });
        if (host === gone || aura === gone) memory.attachments.delete(aura);
      }
    } else if (e.k === 'target') {
      const from = String(e.obj);
      for (const t of e.targets as Ref[]) {
        if (!('obj' in t)) continue;
        const who = board.get(t.obj);
        if (who && who.controller === e.controller) continue;
        // The engine refuses these targets; a card corrected by hand can still produce one.
        for (const kind of ['shroud', 'hexproof', 'protection'] as const) if (has(who, kind)) steps.push({ fx: 'ward', obj: t.obj, from, kind });
      }
    }
  }
  return steps;
}

// ---- on screen --------------------------------------------------------------------------------

const cardEl = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`main .card[data-iid="${CSS.escape(id)}"]`);
const lifeEl = (seat: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-life-seat="${seat}"]`);
const refEl = (ref: Ref): HTMLElement | null => ('obj' in ref ? cardEl(ref.obj) : lifeEl(ref.player));

async function play(step: Step, board: Board): Promise<void> {
  switch (step.fx) {
    case 'attack': {
      const card = cardEl(step.src);
      const target = refEl(step.target);
      const who = board.get(step.src);
      if (!card || !target) return;
      const blockers = step.ineligible.map(cardEl).filter((el): el is HTMLElement => el !== null);
      if (step.ids.includes('fear')) void act.fear(card, blockers);
      if (step.ids.includes('intimidate')) void act.intimidate(card, blockers, who?.colors[0]);
      if (step.ids.includes('menace')) void act.menace(card);
      if (step.ids.includes('banding')) {
        const band = board.attackers().filter((id) => has(board.get(id), 'banding')).map(cardEl).filter((el): el is HTMLElement => el !== null);
        if (band.length > 1) return act.banding(band, target);
      }
      // One movement only: the most telling.
      if (step.ids.includes('landwalk')) return act.landwalk(card, target, who?.fx.land ?? null);
      if (step.ids.includes('flying')) return act.flying(card, target);
      if (step.ids.includes('vigilance')) return act.vigilance(card, target);
      if (step.ids.includes('haste')) return act.hasteAttack(card, target);
      return;
    }
    case 'reach': {
      const a = cardEl(step.src);
      const b = cardEl(step.flyer);
      return a && b ? act.reach(a, b) : undefined;
    }
    case 'strike': {
      const a = cardEl(step.src);
      const b = refEl(step.target);
      if (!a || !b) return;
      if (step.ids.includes('doubleStrike')) return act.doubleStrike(a, b, step.hit === 1 ? 'first' : 'second');
      if (step.ids.includes('firstStrike')) return act.firstStrike(a, b, false);
      return 'obj' in step.target ? act.deathtouch(a, b) : act.lunge(a, b);
    }
    case 'trample': {
      const a = cardEl(step.src);
      const life = lifeEl(step.seat);
      return a && life ? act.trample(a, cardEl(step.blocker), life) : undefined;
    }
    case 'lifelink': {
      const from = refEl(step.target);
      const life = lifeEl(step.seat);
      return from && life ? act.lifelink(from, life) : undefined;
    }
    case 'siphon': {
      const a = cardEl(step.src);
      const b = refEl(step.target);
      return a && b ? act.siphon(a, b, 'obj' in step.target) : undefined;
    }
    case 'indestructible': {
      const el = cardEl(step.obj);
      return el ? act.indestructible(el) : undefined;
    }
    case 'ward': {
      const el = cardEl(step.obj);
      const from = cardEl(step.from) ?? document.querySelector<HTMLElement>('.stack-panel') ?? document.querySelector<HTMLElement>('main');
      if (!el || !from) return;
      if (step.kind === 'shroud') return act.shroud(el, from);
      if (step.kind === 'hexproof') return act.hexproof(el, from);
      return act.protection(el, from, board.get(step.obj)?.fx.protection[0]);
    }
    case 'enchant': {
      const a = cardEl(step.src);
      const b = cardEl(step.host);
      return a && b ? act.enchantAttach(a, b) : undefined;
    }
    case 'snap': {
      const el = cardEl(step.host) ?? cardEl(step.aura);
      return el ? act.enchantSnap(el) : undefined;
    }
  }
}

/** How long after one step starts the next one does: short enough that a wide combat keeps up with the game, long enough to see the order. */
export const STAGGER_MS = 120;

/**
 * Starts the steps in order, each a little after the one before, and ends when the last blow has
 * landed. Blows overlap, except those of one card: its lunges move the same element, so each waits
 * for the one before it.
 */
export async function stagger(steps: readonly Step[], start: (step: Step) => Promise<void>, wait: (ms: number) => Promise<void>): Promise<void> {
  const lunging = new Map<string, Promise<void>>();
  const blows: Promise<void>[] = [];
  const go = (step: Step): Promise<void> => Promise.resolve().then(() => start(step)).catch(() => undefined);
  for (const [i, step] of steps.entries()) {
    if (i > 0) await wait(STAGGER_MS);
    if (step.fx !== 'strike' && step.fx !== 'trample') {
      void go(step);
      continue;
    }
    const before = lunging.get(step.src);
    const done = before ? before.then(() => go(step)) : go(step);
    lunging.set(step.src, done);
    blows.push(done);
  }
  await Promise.all(blows);
}

/** Plays the steps of a combat overlapping, first strikes first. */
export async function perform(steps: readonly Step[], board: Board): Promise<void> {
  if (motionLevel() !== 'full') return;
  const first = (s: Step): boolean => s.fx === 'strike' && s.ids.includes('firstStrike');
  await stagger([...steps].sort((a, b) => Number(first(b)) - Number(first(a))), (step) => play(step, board), act.wait);
}

/** A card has just arrived on the battlefield. Call after it is in the page. */
export function arrive(card: HTMLElement, fx: FxCard): void {
  if (motionLevel() !== 'full') return;
  // After the redraw that made the card has put it in the page.
  setTimeout(() => {
    if (!card.isConnected) return;
    if (fx.ids.includes('flash')) void act.flash(card);
    else if (fx.ids.includes('haste')) void act.hasteEnter(card);
  });
}

/** The keywords printed on a card, remembered by its text. */
const readings = new Map<string, FxCard>();
export function printedKeywords(text: string): FxCard {
  let found = readings.get(text);
  if (!found) readings.set(text, (found = keywordsFromText(text)));
  return found;
}

export { decorate, plain };
