// How a rules game's things are named on screen: objects, players, targets, costs, mana, steps.
// Pure; everything comes from the SeatView and the room's player names.
import { bigNumber } from '../bigNumber.js';
import type { CostSymbol } from '@proxytable/shared';
import type { Answer, CostIR, ObjectView, PassStop, PaymentPlan, SeatView, Step, Target } from '@proxytable/rules';
import { shownName } from './adapter.js';

export interface Names {
  /** Player names by seat. */
  players: readonly string[];
  /** Objects the view shows, by id. */
  objects: ReadonlyMap<string, ObjectView>;
  /** The stack, top first. */
  stack: SeatView['stack'];
}

export const STEP_LABEL: Readonly<Record<Step, string>> = {
  untap: 'Untap',
  upkeep: 'Upkeep',
  draw: 'Draw',
  main1: 'Main 1',
  beginCombat: 'Begin combat',
  declareAttackers: 'Attackers',
  declareBlockers: 'Blockers',
  firstStrikeDamage: 'First strike',
  combatDamage: 'Damage',
  endCombat: 'End combat',
  main2: 'Main 2',
  end: 'End step',
  cleanup: 'Cleanup',
};

/**
 * What a player's seat plate says of their designations and emblems (all public: CR 726.1,
 * 702.131c, 114.1): a short word each, and the whole of it for the tooltip.
 */
export function designationTags(p: SeatView['players'][number] | undefined): { kind: 'monarch' | 'initiative' | 'dungeon' | 'blessing' | 'story' | 'speed' | 'emblem'; text: string; title: string }[] {
  if (!p) return [];
  const out: { kind: 'monarch' | 'initiative' | 'dungeon' | 'blessing' | 'story' | 'speed' | 'emblem'; text: string; title: string }[] = [];
  if (p.monarch) out.push({ kind: 'monarch', text: '♛ monarch', title: 'The monarch: draws a card at their end step. A creature that deals combat damage to them makes its controller the monarch.' });
  if (p.initiative) out.push({ kind: 'initiative', text: 'initiative', title: 'Has the initiative: ventures into Undercity as they take it and in each of their upkeeps. Creatures that deal combat damage to them take it for their controller.' });
  if (p.dungeon) out.push({ kind: 'dungeon', text: p.dungeon.room, title: 'In a dungeon: ' + p.dungeon.name + '.\n' + p.dungeon.room + ': ' + p.dungeon.text + (p.dungeon.next.length > 0 ? '\nNext: ' + p.dungeon.next.map((r) => r.name + ' (' + r.text.replace(/\.$/, '') + ')').join(' or ') + '.' : '\nThe last room.') });
  if (p.dungeonsDone) out.push({ kind: 'dungeon', text: p.dungeonsDone.length === 1 ? 'dungeon done' : p.dungeonsDone.length + ' dungeons done', title: 'Completed: ' + p.dungeonsDone.join(', ') + '.' });
  if (p.blessing) out.push({ kind: 'blessing', text: "city's blessing", title: "Has the city's blessing for the rest of the game." });
  if (p.story) out.push({ kind: 'story', text: 'enduring story', title: 'Has an enduring story for the rest of the game.' });
  if (p.speed) out.push({ kind: 'speed', text: p.speed >= 4 ? 'max speed' : 'speed ' + p.speed, title: 'Speed: goes up by 1 the first time an opponent loses life in each of their own turns, up to 4, which is max speed.' });
  const emblems = p.emblems ?? [];
  if (emblems.length > 0) out.push({ kind: 'emblem', text: emblems.length === 1 ? 'emblem' : emblems.length + ' emblems', title: emblems.map((e) => 'Emblem: ' + e.text.join(' ')).join('\n') });
  return out;
}

/** Text the engine words about a player ("keep their opening hand"), said to that player. */
export function forYou(text: string): string {
  return text.replace(/\btheir\b/g, 'your').replace(/\bthemselves\b/g, 'yourself');
}

const STACK_KIND: Readonly<Record<string, string>> = { spell: 'Spell', triggered: 'Trigger', activated: 'Ability', manual: 'By hand' };

/** The tag of a thing on the stack: what it is. A copy of a spell says so (it is no card and was not cast). */
export function stackKindWord(item: { kind: string; copy?: true }): string {
  return item.copy ? 'Copy' : STACK_KIND[item.kind] ?? 'Ability';
}

export function seatName(names: Names, seat: number): string {
  return names.players[seat] ?? 'Seat ' + (seat + 1);
}

/** Why "pass until" stopped, in a few words. The players only, never a card: the stack shows what may be seen of it. */
export function passStopText(names: Names, why: PassStop, atMe = true): string {
  switch (why.k) {
    case 'spell':
      return 'Stopped: ' + seatName(names, why.by) + ' cast a spell';
    case 'copy':
      return 'Stopped: ' + seatName(names, why.by) + ' copied a spell';
    case 'ability':
      return 'Stopped: ' + seatName(names, why.by) + ' activated an ability';
    case 'trigger':
      return 'Stopped: an ability of ' + seatName(names, why.by) + ' triggered';
    case 'mine':
      return 'Stopped: an ability of yours triggered';
    case 'attack':
      return 'Stopped: ' + seatName(names, why.by) + (atMe ? ' is attacking you' : ' is attacking something of yours');
    case 'question':
      return 'Stopped: the game needs an answer from you';
    case 'myTurn':
      return 'Stopped: your turn has begun';
    case 'moved':
      return 'Stopped: the step was changed by hand';
  }
}

/**
 * What the engine says in a question, with the players by name: it knows a player only as "Seat 2", as in the notes of
 * the log (packages/rules log.ts). Ids and everything else in it are as they were,
 * also the options of a choice whose answer is the very word (a card may be named "Seat 2").
 */
export function withNames<T>(names: Names, said: T): T {
  if (typeof said === 'string') return said.replace(/\bSeat (\d+)\b/g, (_seat, n: string) => seatName(names, Number(n) - 1)) as T;
  if (Array.isArray(said)) return said.map((x: unknown) => withNames(names, x)) as T;
  if (typeof said !== 'object' || said === null) return said;
  const answers = 'k' in said && said.k === 'chooseType';
  return Object.fromEntries(Object.entries(said).map(([k, v]) => [k, answers && k === 'options' ? v : withNames(names, v)])) as T;
}

/** An object's name as the viewer may know it. */
export function objName(names: Names, id: string | null | undefined): string {
  if (id === null || id === undefined) return 'nothing';
  const obj = names.objects.get(id);
  if (obj?.many !== undefined) return (shownName(obj) ?? 'a face-down card') + ' ×' + bigNumber(obj.many);
  if (obj) return shownName(obj) ?? (obj.zone === 'hand' || obj.zone === 'library' ? 'a hidden card' : 'a face-down card');
  const item = names.stack.find((s) => s.id === id);
  if (item) return item.source ? (item.kind === 'spell' ? '' : 'ability of ') + (item.source.part ?? item.source.name) : item.kind === 'spell' ? 'a face-down spell' : 'an ability';
  return 'a card no longer there';
}

export function targetName(names: Names, t: Target | null | undefined): string {
  if (!t) return 'nothing';
  return 'player' in t ? seatName(names, t.player) : objName(names, t.obj);
}

export function sameTarget(a: Target, b: Target): boolean {
  return 'player' in a ? 'player' in b && a.player === b.player : 'obj' in b && a.obj === b.obj;
}

export function symbolText(s: CostSymbol): string {
  switch (s.kind) {
    case 'generic':
      // (One that only carries the least mana the cost takes says nothing.)
      return s.n === 0 && s.least !== undefined ? '' : '{' + s.n + '}';
    case 'color':
      return '{' + s.c + '}';
    case 'colorless':
      return '{C}';
    case 'hybrid':
      return '{' + s.options.join('/') + '}';
    case 'phyrexian':
      return '{' + (s.c ?? (s.options ? s.options.join('/') : '')) + (s.c || s.options ? '/' : '') + 'P}';
    case 'snow':
      return '{S}';
    case 'x':
      return '{X}';
    default:
      return '{?}';
  }
}

/** A cost in words: "{2}{G}, {T}, sacrifice a creature". */
export function costText(cost: CostIR | null | undefined): string {
  if (!cost) return '';
  const parts: string[] = [];
  if (cost.mana && cost.mana.length > 0) parts.push(cost.mana.map(symbolText).join(''));
  if (cost.tap) parts.push('{T}');
  if (cost.untap) parts.push('{Q}');
  for (const p of cost.parts ?? []) {
    if (p.k === 'unread') parts.push(p.text);
    else if (p.k === 'life') parts.push('pay life');
    else if (p.k === 'energy') parts.push('pay energy');
    else if (p.k === 'givesLife') parts.push('have others gain life');
    else if (p.k === 'removeCounters') parts.push('remove ' + p.kind + ' counters' + (p.among ? ' from among your permanents' : ''));
    else parts.push(p.k.replace(/([A-Z])/g, ' $1').toLowerCase());
  }
  return parts.join(', ') || 'nothing';
}

/** Mana as pips text: ["G","G","C"] -> "{G}{G}{C}". */
export function manaText(units: readonly string[]): string {
  return units.map((u) => '{' + u + '}').join('');
}

/** A payment plan in words, for the pay prompt. */
export function planText(names: Names, plan: PaymentPlan | null): string {
  if (!plan) return 'No way to pay it as things stand.';
  const bits: string[] = [];
  if (plan.taps.length > 0) bits.push('tap ' + plan.taps.map((t) => objName(names, t.source) + (t.produce.length ? ' for ' + manaText(t.produce) : '')).join(', '));
  if (plan.fromPool.length > 0) bits.push('spend ' + plan.fromPool.length + ' mana from your pool');
  if (plan.life > 0) bits.push('pay ' + plan.life + ' life');
  if (plan.x !== null) bits.push('X = ' + plan.x);
  return bits.length > 0 ? bits.join('; ') + '.' : 'Nothing to pay.';
}

/** A default answer in a few words, for the OK button. */
export function answerText(names: Names, a: Answer | null | undefined): string {
  if (!a) return '';
  switch (a.k) {
    case 'mulligan':
      return a.keep ? 'Keep' : 'Mulligan';
    case 'yesNo':
      return a.yes ? 'Yes' : 'No';
    case 'commanderToCommand':
      return a.move ? 'To the command zone' : 'Leave it';
    case 'resolveByHand':
      return 'Done';
    case 'confirmReading':
      return a.apply ? 'Apply' : 'By hand';
    case 'pay':
      return a.plan ? 'Pay' : (a as { back?: boolean }).back ? "Don't pay" : 'Pay from pool';
    case 'attackers':
      return a.attacks.length === 0 ? 'No attack' : 'Attack with ' + a.attacks.length;
    case 'blockers':
      return a.blocks.length === 0 ? 'No blocks' : 'Block with ' + a.blocks.length;
    case 'choosePlayer':
      return seatName(names, a.seat);
    case 'chooseColor':
      return a.color;
    case 'chooseNumber':
      return String(a.n);
    case 'x':
      return 'X = ' + a.x;
    case 'chooseType':
      return a.type;
    case 'legend':
      return 'Keep ' + objName(names, a.keep);
    case 'outside':
      return a.defs.length + a.objs.length === 0 ? 'Choose none' : 'Choose ' + [...a.defs, ...a.objs.map((id) => objName(names, id))].join(', ');
    default:
      return 'OK';
  }
}
