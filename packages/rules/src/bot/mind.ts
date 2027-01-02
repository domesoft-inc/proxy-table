// The computer player's decisions: one SeatView in, one Action out. It is a player like any other:
// it is shown what its seat may see, it chooses among what the engine offers that seat, and the
// engine checks what it sends. It never types a fix, and it keeps no secret the view did not give it.
//
// decide() is pure except for the memory it is handed, which is plain JSON the caller keeps for it
// (what it tried this turn, what was refused). Chance comes from the caller's dice.
import { withinNames } from '../sameNames.js';
import type { Action } from '../actions.js';
import type { ActionHint, ObjectView, SeatView } from '../contracts.js';
import type { Answer, Prompt } from '../prompts.js';
import { LAND_SUBTYPES } from '../ir.js';
import { isAnswerShape } from '../prompts.js';
import type { ObjId, Seat, StopPrefs, Target } from '../state.js';
import type { Color } from '@proxytable/shared';
import { chooseAttacks, chooseBlocks, swing, type Nerve } from './combat.js';
import { boardOf, boardWorth, creaturesOf, find, has, is, isObj, left, lifeOf, manaValue, name, type OwnCard, plain, power, type Table, tableOf, threat, wordsOn, worthOf } from './table.js';
import { CIPHER_TITLE, ENLIST_TITLE, FRIEND_TITLE, NO_TARGET_NOTE, PICK_TITLE, PILE_TITLE, RESELECT_TITLE, ASSIST_AMOUNT_TITLE, ASSIST_TITLE, COIN_TITLE, COINS_TITLE, FLIP_ON_TITLE, SEPARATE_TITLE, SHOW_FOR_COUNTERS_TITLE, SOURCE_TITLE, SPLICE_TITLE, STAY_TAPPED_TITLE, TIME_LESS_TITLE, TIME_MORE_TITLE, MUTATE_TITLE, TRIBUTE_TITLE, UNTAP_FEW_TITLE, VILLAINOUS_TITLE, PILE_ORDER_TITLE } from '../promptTitles.js';
import { halvesOf } from '../halves.js';
import type { TargetReq } from '../ir.js';
import { apartProblem } from '../targetChoice.js';
import { seatWord } from '../turnOrder.js';
import { PRICE_TITLE } from '../enterInstead.js';
import { aimOf, askedOf, counters, damageIn, drawsIn, endsGame, gainIn, isTrick, modesIn, ramps, sparesMe, sweeps } from './words.js';

/** gentle overlooks things, steady plays the best it can. */
export type BotLevel = 'gentle' | 'steady';
export const BOT_LEVELS: readonly BotLevel[] = ['gentle', 'steady'];

export interface BotOptions {
  level: BotLevel;
  /** The printed card of this name in the computer player's own deck. */
  own(name: string): OwnCard | undefined;
  /** Uniform [0, 1). */
  dice(): number;
}

/** What it remembers between decisions. Plain JSON; start with newMemory(). */
export interface BotMemory {
  turn: number;
  /** Moves the engine refused, or it thought better of, this turn. */
  shelved: string[];
  /** How often each ability was used this turn. */
  used: Record<string, number>;
  /** Decisions this turn; past MAX_PER_TURN it only passes and takes defaults. */
  moves: number;
  stopsSet: boolean;
  /** It has cast something this turn; it means to do no more in its main phases. */
  cast: boolean;
  resting: boolean;
  /** The move it is in the middle of: a cast or an activation, for a refusal or a cancel to shelve. */
  doing: string | null;
  last: Action | null;
  /** How many creatures he declared as attackers this turn (CR 508.1): the view says so only while the combat lasts. */
  attacked: number;
}

export const newMemory = (): BotMemory => ({ turn: -1, shelved: [], used: {}, moves: 0, stopsSet: false, cast: false, resting: false, doing: null, last: null, attacked: 0 });

const MAX_PER_TURN = 220;
/** The least an opponent's permanent must matter before a removal spell is spent on it. */
const WORTH_REMOVAL = 2.4;

/**
 * What sets the levels apart. Only what was measured to matter over many games is here: bolder attacks,
 * holding answers back and saving removal each came out no better than steady, so there is no third level.
 */
interface Style extends Nerve {
  /** How often it overlooks a play, an attack or an answer. */
  lapse: number;
  /** How often it is content with one play in a turn. */
  rest: number;
}
export const STYLES: Record<BotLevel, Style> = {
  gentle: { boldness: 0.6, safety: 12, lapse: 0.5, rest: 0.85 },
  steady: { boldness: 1, safety: 9, lapse: 0, rest: 0 },
};
const STOPS: Omit<StopPrefs, 'passUntil'> = {
  own: ['main1', 'declareBlockers', 'main2'], opponents: ['end'], onOpponentStack: true, whenAttacked: true, skipWhenNothingToDo: false, autoCommanderToCommand: true,
};

const libraryOf = (t: Table): number => t.view.players.find((p) => p.seat === t.me)?.libraryCount ?? 0;

/**
 * How many cards these words would have him draw. "Its controller" is he unless he has something of
 * an opponent's to point them at, and "target player" is he when being chosen is good (aimAt).
 */
function drawsFor(t: Table, text: string): number {
  if (drawsIn(text, ['holder', 'player']) === drawsIn(text)) return drawsIn(text);
  const s = plain(text);
  const harm = aimOf(text) === 'harm';
  const mine = /\btarget [^.]*\byou (?:control|own)\b/.test(s);
  const theirs = /\btarget [^.]*(?:\bopponents? controls?|\byou don't control)\b/.test(s) || (harm && canHit(t, text));
  return drawsIn(text, [...(mine || !theirs ? ['holder' as const] : []), ...(/\btarget player\b/.test(s) && !harm ? ['player' as const] : [])]);
}

/**
 * Whether an opponent has anything these words could target (CR 601.2c), as far as he can tell. What
 * that would be worth is another question (prey): damage may be dealt to a creature that survives it.
 */
function canHit(t: Table, text: string): boolean {
  const s = plain(text);
  if (!/\btarget\b/.test(s) || /\bany target\b|\btarget (?:player|opponent)\b/.test(s)) return true;
  const fits = (o: ObjectView): boolean =>
    /\btarget [^.]*\bpermanent/.test(s) ? !(is(o, 'land') && /\bnonland\b/.test(s))
      : (['creature', 'artifact', 'enchantment', 'planeswalker', 'land'] as const).some((kind) => is(o, kind) && new RegExp('\\btarget [^.]*\\b' + kind).test(s));
  return t.foes.some((seat) => boardOf(t, seat).some((o) => !has(o, 'hexproof') && !has(o, 'shroud') && fits(o)));
}

/** Whether a mode has something for him to point it at, as far as he can tell. */
const canPoint = (t: Table, mode: string): boolean => {
  const aim = aimOf(mode);
  return aim === 'harm' ? canHit(t, mode) : aim !== 'help' || creaturesOf(t, t.me).length > 0 || /\btarget player\b/.test(plain(mode));
};

/** The fewest cards that n of these modes draw together; Infinity when there are not so many. */
const fewest = (draws: readonly number[], n: number): number => (draws.length < n ? Infinity : [...draws].sort((a, b) => a - b).slice(0, n).reduce((sum, d) => sum + d, 0));

/**
 * Whether these words must have him draw more cards than his library holds, which loses the game
 * (CR 704.5b). Of modes still to be chosen (CR 700.2) he takes ones that together leave him enough,
 * if there are such; of modes picked at random the worst is expected.
 */
function decksMe(t: Table, text: string): boolean {
  const choice = modesIn(text);
  if (!choice) return drawsFor(t, text) > libraryOf(t);
  const left = libraryOf(t) - drawsFor(t, choice.rest);
  const draws = choice.modes.map((m) => drawsFor(t, m));
  if (draws.reduce((sum, d) => sum + d, 0) <= left) return false;
  if (choice.random) return -fewest(draws.map((d) => -d), Math.min(draws.length, Math.max(1, choice.least))) > left;
  return fewest(draws.filter((_d, i) => canPoint(t, choice.modes[i] as string)), choice.least) > left;
}

/** The words without the modes that draw more than he has left: what they offer him is nothing he can take, so it adds no worth. */
function withinReach(t: Table, text: string): string {
  const choice = modesIn(text);
  if (!choice || choice.random) return text;
  const left = libraryOf(t) - drawsFor(t, choice.rest);
  const open = choice.modes.filter((m) => drawsFor(t, m) <= left);
  return open.length === choice.modes.length ? text : [choice.rest, ...open].join('\n');
}

/** The mana his untapped lands make, one each. */
const landsFor = (t: Table): number => boardOf(t, t.me).filter((x) => is(x, 'land') && !x.tapped).length;
/** The mana value of the spell he is casting; more than he has when he does not know the card. */
function spellCost(t: Table): number {
  const item = t.view.stack.find((s) => s.inProgress && s.controller === t.me);
  const own = item?.source ? t.own(item.source.name) : undefined;
  return own ? manaValue(own.manaCost) : Infinity;
}

/** The modes he takes, best first, as long as all of them together do not draw him out of the game and the least number can still be reached. */
function chooseModes(t: Table, b: Extract<Prompt['body'], { k: 'modes' }>, scores: readonly { i: number; score: number }[], rest: string): number[] {
  const draws = b.texts.map((text) => drawsFor(t, text));
  const usable = b.texts.map((text) => canPoint(t, text));
  // Entwine (CR 702.42a): every mode, when each has something to point at and does him good, and his lands pay for it.
  const all = b.texts.map((text) => /\(with every other mode, additional cost: (\{[^)]*\})\)/.exec(text)?.[1]);
  if (all[0] !== undefined && usable.every(Boolean) && scores.length === b.texts.length && scores.every((s) => s.score > 0.3) && draws.reduce((n, d) => n + d, 0) + drawsFor(t, rest) <= libraryOf(t) && landsFor(t) >= spellCost(t) + manaValue(all[0])) return b.texts.map((_x, i) => i);
  // Escalate: he pays for one mode, and does not reckon what more of them would cost.
  const most = b.texts.some((text) => /each mode beyond the first|with every other mode, additional cost/.test(text)) ? Math.max(1, b.min) : b.max;
  // First counting only on modes he has something to point at, then on any: he may be wrong about those.
  for (const sure of [true, false]) {
    let left = libraryOf(t) - drawsFor(t, rest);
    let worth = b.worth ? b.max : Infinity;   // (CR 700.2i)
    const taken: number[] = [];
    for (const { i, score } of scores) {
      if (taken.length >= most || (taken.length >= b.min && score <= 0.3)) break;
      const others = draws.filter((_d, j) => j !== i && (usable[j] || !sure) && !taken.includes(j));
      if ((b.worth?.[i] ?? 0) > worth || (sure && !usable[i]) || (draws[i] ?? 0) + fewest(others, Math.max(0, b.min - taken.length - 1)) > left) continue;
      taken.push(i);
      worth -= b.worth?.[i] ?? 0;
      left -= draws[i] ?? 0;
    }
    if (taken.length >= b.min) return taken;
  }
  // No choice leaves him enough cards: the best ones, as they come.
  return scores.slice(0, b.min).map((s) => s.i);
}

const key = (a: Action): string => (a.t === 'cast' || a.t === 'playLand' ? a.t + ' ' + a.obj + ' ' + a.face : a.t === 'activate' ? a.t + ' ' + a.obj + ' ' + a.ability : a.t);

/**
 * The engine refused the last action: do not try it again this turn. A refused answer is marked as
 * that answer, also in the middle of a cast or an activation, so that the next try is the default
 * and not the same answer again; refused twice, the question is marked as one to back out of.
 */
export function refused(memory: BotMemory): void {
  const last = memory.last;
  if (last?.t === 'answer' && last.answer.k === 'attackers') memory.attacked = Math.max(0, (memory.attacked ?? 0) - last.answer.attacks.length);
  if (last?.t === 'answer') {
    const once = 'answer ' + last.prompt;
    memory.shelved.push(memory.shelved.includes(once) ? 'again ' + last.prompt : once);
  } else if (memory.doing) memory.shelved.push(memory.doing);
  else if (last) memory.shelved.push(key(last));
}

/** What to do now, or null when nothing is asked of this seat. */
export function decide(view: SeatView, memory: BotMemory, options: BotOptions): Action | null {
  if (view.viewer === null || view.stage === 'over') return null;
  const t = tableOf(view, view.viewer, options.own);
  if (memory.turn !== view.turn.number) Object.assign(memory, { turn: view.turn.number, shelved: [], used: {}, moves: 0, doing: null, cast: false, resting: false, attacked: 0 });
  const action = view.myPrompt ? answerTo(t, view.myPrompt, memory, options) : view.turn.priority === t.me && view.waiting.some((w) => w.seat === t.me) ? play(t, memory, options) : null;
  if (action) {
    memory.moves += 1;
    memory.last = action;
    if (action.t === 'cast') memory.cast = true;
    // His own declaration, as he sends it; one the engine refuses is taken back (refused).
    if (action.t === 'answer' && action.answer.k === 'attackers') memory.attacked = (memory.attacked ?? 0) + action.answer.attacks.length;
    if (action.t === 'cast' || action.t === 'activate') memory.doing = key(action);
    else if (action.t === 'pass' || action.t === 'cancel') memory.doing = null;
  }
  return action;
}

// ---- with priority -------------------------------------------------------------------------------

interface Idea { action: Action; score: number }

function play(t: Table, memory: BotMemory, o: BotOptions): Action {
  const v = t.view;
  const pass: Action = { t: 'pass' };
  memory.doing = null;
  if (!memory.stopsSet) {
    memory.stopsSet = true;
    return { t: 'setStops', stops: { ...STOPS, passUntil: null } };
  }
  if (memory.moves > MAX_PER_TURN) return pass;
  const mine = v.turn.active === t.me;
  const main = mine && (v.turn.step === 'main1' || v.turn.step === 'main2') && v.stack.length === 0;
  const hints = v.myActions.filter((h) => !memory.shelved.includes(key(h.action)));

  if (main) {
    const land = bestLand(t, hints);
    if (land) return land;
  }
  const ideas: Idea[] = [];
  for (const h of hints) {
    const obj = h.obj === null ? undefined : find(t, h.obj);
    if (!obj) continue;
    let score = 0;
    if (h.action.t === 'cast') score = castScore(t, obj, h.action.face, main, o);
    else if (h.action.t === 'activate') score = abilityScore(t, obj, h, main, memory, o);
    if (score > 0) ideas.push({ action: h.action, score });
  }
  const best = ideas.sort((a, b) => b.score - a.score)[0];
  if (!best) return pass;
  if (main && memory.cast && o.dice() < STYLES[o.level].rest) memory.resting = true;
  if (main && memory.resting) return pass;
  // A gentle opponent now and then overlooks a play, for the rest of the turn.
  if (best.score < 50 && o.dice() < STYLES[o.level].lapse) {
    memory.shelved.push(key(best.action));
    return play(t, memory, o);
  }
  if (best.action.t === 'activate') memory.used[key(best.action)] = (memory.used[key(best.action)] ?? 0) + 1;
  return best.action;
}

const BASIC: Record<string, Color> = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' };

/** The colours a land's words or types can make. */
function colorsFrom(text: string, types: string): Set<Color> {
  const out = new Set<Color>();
  for (const [word, c] of Object.entries(BASIC)) if (types.toLowerCase().includes(word)) out.add(c);
  for (const line of plain(text).split('\n')) {
    if (!/add/.test(line)) continue;
    if (/any (?:one )?color/.test(line)) return new Set<Color>(['W', 'U', 'B', 'R', 'G']);
    for (const [, c] of line.matchAll(/\{([wubrg])\}/g)) out.add(c!.toUpperCase() as Color);
  }
  return out;
}

function bestLand(t: Table, hints: ActionHint[]): Action | null {
  const have = new Set<Color>();
  for (const l of boardOf(t, t.me).filter((x) => is(x, 'land'))) for (const c of colorsFrom(wordsOn(t, l), l.rules?.subtypes.join(' ') ?? '')) have.add(c);
  const wants = new Map<Color, number>();
  for (const c of [...t.view.hand, ...t.view.command.filter((x) => x.owner === t.me)]) {
    for (const [, s] of (c.def ? t.own(c.def.name)?.manaCost ?? '' : '').matchAll(/([WUBRG])/g)) wants.set(s as Color, (wants.get(s as Color) ?? 0) + 1);
  }
  let best: Idea | null = null;
  for (const h of hints) {
    if (h.action.t !== 'playLand' || h.obj === null) continue;
    const card = find(t, h.obj);
    if (!card) continue;
    const own = card.def ? t.own(card.def.name) : undefined;
    const text = plain(own?.text ?? '');
    let score = 1 - (h.action.face === 'back' || !/land/i.test(own?.typeLine ?? 'land') ? 0.8 : 0);
    for (const c of colorsFrom(text, own?.typeLine ?? '')) if (wants.has(c)) score += have.has(c) ? 0.3 : 2.5;
    if (/enters (?:the battlefield )?tapped(?! unless)/.test(text)) score -= 1.2;
    if (/search your library for [^.]*land/.test(text)) score += wants.size > have.size ? 1.8 : 0.2;
    if (!best || score > best.score) best = { action: h.action, score };
  }
  return best?.action ?? null;
}

/** The best thing of an opponent's these words could deal with, and what dealing with it is worth. */
function prey(t: Table, text: string, phrase = text): number {
  const damage = damageIn(text);
  const wide = /target (?:nonland )?permanent|any target/.test(plain(phrase));
  const wants = (o: ObjectView): boolean => {
    const s = plain(phrase);
    if (has(o, 'hexproof') || has(o, 'shroud')) return false;
    return wide ? !is(o, 'land') : (/creature/.test(s) && is(o, 'creature')) || (/artifact/.test(s) && is(o, 'artifact')) || (/enchantment/.test(s) && is(o, 'enchantment')) || (/planeswalker/.test(s) && is(o, 'planeswalker'));
  };
  let best = 0;
  for (const s of t.foes) {
    for (const o of boardOf(t, s)) if (wants(o) && (damage === null || damage === Infinity || !is(o, 'creature') || left(o) <= damage)) best = Math.max(best, worthOf(o));
    if (damage !== null && damage !== Infinity && /any target|target player|target opponent/.test(plain(phrase)) && damage >= lifeOf(t, s)) return 100;
  }
  return best;
}

function castScore(t: Table, card: ObjectView, face: 'front' | 'back', main: boolean, o: BotOptions): number {
  const v = t.view;
  const printed = card.def ? t.own(card.def.name) : undefined;
  // Of a card written in two parts, the one it would be cast as (halves.ts).
  const two = printed ? halvesOf({ mainType: '', colors: [], layout: 'normal', ...printed, name: '' }) : null;
  const own = two ? two.halves[face === 'back' ? 1 : 0] : printed;
  // The prepare spell of something that is not his own card: he cannot tell what it does.
  if (card.zone === 'battlefield' && !two) return 0;
  let text = own?.text ?? card.rules?.abilities.map((a) => a.text).join('\n') ?? '';
  const line = (own?.typeLine ?? card.rules?.types.join(' ') ?? '').toLowerCase();
  const cost = manaValue(own?.manaCost ?? '');
  const creature = line.includes('creature');
  const lasting = creature || /artifact|enchantment|planeswalker|battle/.test(line);
  const quick = line.includes('instant') || /\bflash\b/.test(plain(text));
  const top = v.stack[0];

  // In answer to somebody.
  if (top) {
    if (top.controller === t.me) return 0;
    if (counters(text)) {
      if (top.kind !== 'spell' && /target [^.]*spell/.test(plain(text)) && !/ability/.test(plain(text))) return 0;
      const matters = gainIn(top.text) + (aimOf(top.text) === 'harm' ? 3 : 0) + (sweeps(top.text) ? 5 : 0) + (top.targets.flat().some((x) => (isObj(x) ? find(t, x.obj)?.controller === t.me : x.player === t.me)) ? 2 : 0) + 1.5;
      return matters > 1.6 && o.dice() >= STYLES[o.level].lapse ? matters + 5 : 0;
    }
    return 0;
  }
  if (counters(text) && !lasting) return 0;

  const mine = v.turn.active === t.me;
  const fighting = v.combat?.blockersDeclared === true && v.turn.step === 'declareBlockers';
  if (isTrick(text) && !lasting) return fighting ? trickScore(t, text) : 0;
  if (!main && !quick) return 0;

  // The engine could not read it: a spell like that would ask the table to do everything by hand.
  if (!lasting && card.rules?.conf === 'none') return 0;

  // Not a spell that draws him out of the game, nor a permanent that does so as it enters.
  if (decksMe(t, lasting ? plain(text).split(/[.\n]/).filter((s) => /^\s*when [^,]*\benters\b/.test(s) && !/you may/.test(s)).join('. ') : text)) return 0;
  if (!lasting) text = withinReach(t, text);

  const aim = aimOf(text);
  let score = 0;
  if (sweeps(text) && !lasting) {
    const theirs = t.foes.reduce((n, s) => n + boardWorth(t, s), 0);
    score = theirs / Math.max(1, t.foes.length) - (sparesMe(text) ? 0 : boardWorth(t, t.me)) - 3;
    return score > 0 ? score + 3 : 0;
  }
  if (lasting) {
    const aura = line.includes('aura');
    if (aura) {
      score = aim === 'harm' ? prey(t, text, /enchant [^\n]*/.exec(plain(text))?.[0] ?? 'creature') * 0.8 : creaturesOf(t, t.me).some((c) => worthOf(c) > 2) ? 2 + cost * 0.6 : 0;
      if (score <= 1) return 0;
    } else {
      score = 1.5 + cost * 1.1 + Math.max(0, gainIn(text)) * 0.4;
      if (creature) score += 1;
      if (line.includes('equipment') && creaturesOf(t, t.me).length === 0) score -= 2;
      if (line.includes('planeswalker')) score += 2;
      if (/when(?:ever)? [^.]*enters/.test(plain(text)) && aim === 'harm') score += Math.min(4, prey(t, text) * 0.5);
      if (card.zone === 'command') score += 2;
    }
    if (ramps(text) && t.view.turn.number <= 7 * v.players.length) score += 2.5;
    // A second copy of a legend only dies.
    if (line.includes('legendary') && boardOf(t, t.me).some((x) => x.def?.name === card.def?.name)) return 0;
    if (card.zone !== 'command' && face === 'back' && !two) score -= 0.5;
  } else {
    if (aim === 'harm') {
      const got = prey(t, text);
      if (got >= WORTH_REMOVAL) score = got + 1;
      const face = damageIn(text);
      if (face !== null && face !== Infinity && t.foes.some((s) => lifeOf(t, s) <= face) && /any target|player|opponent/.test(plain(text))) score = 100;
    } else if (aim === 'help' && creaturesOf(t, t.me).length > 0) score = 1.5;
    score += Math.max(0, gainIn(text));
    if (score <= 0.8) return 0;
    score += cost * 0.35;
    if (ramps(text)) score += t.view.turn.number <= 6 * v.players.length ? 3 : -1.5;
    if (quick && !main && !mine) score += 0.5;
  }
  if (/\{x\}/i.test(own?.manaCost ?? '')) {
    // X is worth casting only with something left to put in it.
    const spare = boardOf(t, t.me).filter((l) => is(l, 'land') && !l.tapped).length - cost;
    if (spare < 3) return 0;
    score += spare * 0.4;
  }
  // Creatures that cannot attack yet can wait until after combat, if there is going to be any.
  if (main && v.turn.step === 'main1' && creature && !/\bhaste\b/.test(plain(text)) && !ramps(text) && !/creatures you control get|other [^.]* you control/.test(plain(text)) && creaturesOf(t, t.me).some((c) => !c.tapped && !c.rules?.sick && power(c) > 0)) return 0;
  return score;
}

/** A pump spell in combat: worth it when it changes a fight, or finishes somebody. */
function trickScore(t: Table, text: string): number {
  const up = /gets? \+(\d+)\/\+(\d+)/.exec(plain(text));
  const [p, q] = [Number(up?.[1] ?? 0), Number(up?.[2] ?? 0)];
  const c = t.view.combat;
  if (!c) return 0;
  for (const a of c.attackers) {
    const it = find(t, a.id);
    if (!it) continue;
    const other = a.blockedBy.flatMap((b) => find(t, b) ?? []);
    if (it.controller === t.me) {
      if (!a.blocked && a.target && !isObj(a.target) && swing(it) < lifeOf(t, a.target.player) && swing(it) + p >= lifeOf(t, a.target.player)) return 90;
      if (other.some((b) => power(b) >= left(it) && power(b) < left(it) + q) || other.some((b) => power(it) < left(b) && power(it) + p >= left(b))) return 5;
    } else if (other.some((b) => b.controller === t.me && ((power(it) >= left(b) && power(it) < left(b) + q) || (power(b) < left(it) && power(b) + p >= left(it))))) return 5;
  }
  return 0;
}

const COUNT_WORDS: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4, five: 5, six: 6 };

function abilityScore(t: Table, obj: ObjectView, h: ActionHint, main: boolean, memory: BotMemory, o: BotOptions): number {
  const v = t.view;
  const times = memory.used[key(h.action)] ?? 0;
  const words = plain(h.label);
  const at = words.indexOf(':');
  const cost = at > 0 ? words.slice(0, at) : words;
  let effect = at > 0 ? words.slice(at + 1) : words;
  const conf = h.action.t === 'activate' ? obj.rules?.abilities.find((a) => h.action.t === 'activate' && a.i === h.action.ability)?.conf : undefined;
  if (conf === 'none' || v.stack.length > 0) return 0;

  if (/^equip\b/.test(words)) {
    if (!main || times > 0) return 0;
    const on = obj.rules?.attachedTo;
    const now = on && isObj(on) ? find(t, on.obj) : undefined;
    const best = creaturesOf(t, t.me).filter((c) => !has(c, 'defender')).sort((a, b) => carrier(b) - carrier(a))[0];
    return best && best.id !== now?.id && (!now || carrier(best) > carrier(now) + 1.5) ? 2.5 : 0;
  }
  const crew = Number(/^crew (\d+)/.exec(words)?.[1] ?? 0);
  if (crew > creaturesOf(t, t.me).filter((c) => !c.tapped && c.id !== obj.id).reduce((n, c) => n + power(c), 0)) return 0;
  // Saddle (CR 702.171): before a Mount that can attack does, once, with creatures it does not need for that.
  const saddle = Number(/^saddle (\d+)/.exec(words)?.[1] ?? 0);
  if (saddle > 0) return main && v.turn.step === 'main1' && times === 0 && !obj.tapped && !obj.rules?.sick && is(obj, 'creature') && saddle <= creaturesOf(t, t.me).filter((c) => !c.tapped && c.id !== obj.id).reduce((n, c) => n + power(c), 0) ? 2 : 0;
  if (/^crew\b/.test(words)) return main && v.turn.step === 'main1' && times === 0 && !obj.tapped && !is(obj, 'creature') ? 2 : 0;
  // Level up (CR 702.87): until the last level its text names is reached.
  if (/^level up\b/.test(words)) {
    const steps = [...(obj.def ? t.own(obj.def.name)?.text ?? '' : '').matchAll(/^level (\d+)/gim)].map((m) => Number(m[1]));
    return main && (obj.counters.level ?? 0) < Math.max(0, ...steps) ? 2.2 : 0;
  }
  // Plotting (CR 702.170): with the mana nothing else of the turn wanted; the card is cast for nothing on a later one.
  if (/^plot\b/.test(words)) return main && v.turn.step === 'main2' ? 1.4 : 0;
  if (/^cycling\b|cycling \{/.test(words)) return !main && v.turn.step === 'end' ? (boardOf(t, t.me).filter((l) => is(l, 'land')).length < 5 ? 1.2 : 0.6) : 0;

  // The card a hideaway permanent hid (CR 702.75a): free, so worth nearly anything, once what it waits for has happened.
  if (/play the exiled card without paying its mana cost/.test(effect)) {
    if (times > 0 || v.turn.active !== t.me) return 0;
    const need = /attacked with (\w+) or more creatures/.exec(effect)?.[1];
    if (need !== undefined) {
      // What he declared, remembered: the combat and its attackers are gone from the view after it, and a
      // creature put onto the battlefield attacking was not attacked with (CR 508.1, 506.4).
      return (memory.attacked ?? 0) >= (COUNT_WORDS[need] ?? Number(need)) ? 8 : 0;
    }
    return !main ? 0 : /\bif\b/.test(effect) ? (v.turn.step === 'main2' ? 2 : 0) : 8;
  }

  if (decksMe(t, effect)) return 0;
  effect = withinReach(t, effect);
  const loyal = /^\s*\[?([+-]?\d+|0)\]?$/.exec(cost);
  let score = Math.max(0, gainIn(effect));
  const aim = aimOf(effect);
  if (aim === 'harm') score += prey(t, effect) * 0.8;
  else if (aim === 'help' && creaturesOf(t, t.me).length > 0) score += 1.2;
  if (sweeps(effect)) score += t.foes.reduce((n, s) => n + boardWorth(t, s), 0) / Math.max(1, t.foes.length) - (sparesMe(effect) ? 0 : boardWorth(t, t.me));
  if (is(obj, 'planeswalker') || loyal) {
    if (!main || times > 0) return 0;
    const n = Number(loyal?.[1] ?? 0);
    const has = obj.rules?.loyalty ?? obj.counters.loyalty ?? 0;
    return Math.max(0.2, score + 0.4 + n * (n > 0 ? 0.5 : 0.35) - (n < 0 && has + n <= 0 && score < 5 ? 4 : 0));
  }

  if (/sacrifice (?:~|this|it\b)|sacrifice [^,:]*\bthis\b/.test(cost) || (obj.def && cost.includes('sacrifice ' + obj.def.name.toLowerCase()))) score -= is(obj, 'creature') || is(obj, 'planeswalker') ? worthOf(obj) : Math.min(1.8, worthOf(obj) * 0.6);
  else if (/sacrifice/.test(cost)) {
    const what = /creature/.test(cost) ? creaturesOf(t, t.me) : boardOf(t, t.me).filter((x) => !is(x, 'land') || /land|permanent/.test(cost));
    const least = what.filter((x) => x.id !== obj.id).map(worthOf).sort((a, b) => a - b)[0];
    if (least === undefined) return 0;
    score -= least + 0.8;
  }
  if (/discard/.test(cost)) score -= 1.6;
  const life = /pay (\d+) life/.exec(cost);
  if (life) score -= lifeOf(t, t.me) < 12 ? 9 : Number(life[1]) * 0.35;
  if (/exile [^,]*from your graveyard/.test(cost)) score -= 0.4;
  if (/until end of turn/.test(effect) && !/draw|each opponent/.test(effect)) {
    // Pumping and land creatures only while there is a fight it matters in.
    if (v.turn.step !== 'declareBlockers') return 0;
    score = Math.min(score, trickScore(t, effect));
  }
  // A creature that taps for its ability does not attack or block: use it after combat.
  if (/\{t\}/.test(cost) && is(obj, 'creature') && power(obj) >= 2 && v.turn.active === t.me && v.turn.step === 'main1') return 0;
  // Untap-as-it-goes engines stop somewhere.
  if (times >= (/\{t\}/.test(cost) ? 3 : /\{[\dwubrgx]/.test(cost) ? 5 : 1)) return 0;
  // At instant speed it waits for the end of the turn before mine, unless it answers something.
  if (!main && v.turn.active === t.me) return 0;
  return score > 0.9 ? score : 0;
}

/** Who should wear the Equipment: something that will attack and live. */
const carrier = (c: ObjectView): number => power(c) + left(c) * 0.5 + (has(c, 'flying') || has(c, 'menace') ? 2 : 0) + (has(c, 'trample') ? 1 : 0) + (has(c, 'doubleStrike') ? 3 : 0) + (c.rules?.commander ? 1.5 : 0) - (c.rules?.sick ? 1 : 0) - (c.tapped ? 1 : 0);

// ---- answering a question -----------------------------------------------------------------------

function answerTo(t: Table, p: Prompt, memory: BotMemory, o: BotOptions): Action {
  const give = (answer: Answer): Action => ({ t: 'answer', prompt: p.id, answer });
  const canCancel = t.view.myActions.some((h) => h.action.t === 'cancel');
  const back = (): Action => {
    if (memory.doing) memory.shelved.push(memory.doing);
    return { t: 'cancel' };
  };
  // Never on a default: a reading the engine doubts is declined however long the turn has been (think has the why).
  if (p.body.k === 'confirmReading') return give({ k: 'confirmReading', apply: false });
  // Nor is a spell with nothing to pay X with cast for nothing because the turn has been long (think, 'x').
  if (memory.moves > MAX_PER_TURN && p.body.k === 'x' && !(p.body.max !== null && p.body.max > 0) && canCancel) return back();
  // The default was refused too: take the spell or ability back, when that can be done.
  if (memory.shelved.includes('again ' + p.id) && canCancel) return back();
  // Refused once, or too long about it: take the answer that is always legal.
  if (memory.shelved.includes('answer ' + p.id) || memory.moves > MAX_PER_TURN) {
    return p.body.k === 'pay' && p.body.plan === null && canCancel ? back() : give(p.default);
  }
  const answer = think(t, p, o);
  if (answer === 'back') return canCancel ? back() : give(p.default);
  return give(answer && isAnswerShape(p.body, answer) ? answer : p.default);
}

/** The words the question is about: the spell or ability on the stack, else the object's own. */
function subject(t: Table, p: Prompt): string {
  const item = (p.for === null ? undefined : t.view.stack.find((s) => s.id === p.for)) ?? t.view.stack.find((s) => s.inProgress && s.controller === t.me);
  if (item?.text) return item.text;
  const obj = p.for === null ? undefined : find(t, p.for);
  return obj ? wordsOn(t, obj) : '';
}

/** How much I like this card in my hand right now. */
function keepWorth(t: Table, o: ObjectView): number {
  const own = o.def ? t.own(o.def.name) : undefined;
  const lands = boardOf(t, t.me).filter((x) => is(x, 'land')).length;
  if (is(o, 'land')) return (lands + t.view.hand.filter((x) => is(x, 'land')).length > 6 ? 0.5 : lands < 4 ? 5 : 2.5) + (own && colorsFrom(own.text, own.typeLine).size > 1 ? 0.5 : 0);
  const cost = manaValue(own?.manaCost ?? '');
  return 2 + (o.rules ? worthOf({ ...o, zone: 'battlefield' }) * 0.4 : 1) + Math.max(0, gainIn(own?.text ?? '')) * 0.3 - Math.max(0, cost - lands - 2) * 0.8;
}

const top = <T>(xs: readonly T[], n: number, worth: (x: T) => number): T[] => [...xs].sort((a, b) => worth(b) - worth(a)).slice(0, n);

/** The life a payment's plan takes, by its own words ("Test Staff: pay 2 life"). */
const lifeIn = (takes: readonly string[] = []): number => takes.reduce((n, s) => n + Number(/pay (\d+) life/.exec(s)?.[1] ?? 0), 0);

function think(t: Table, p: Prompt, o: BotOptions): Answer | 'back' | null {
  const b = p.body;
  const v = t.view;
  const nerve = STYLES[o.level];
  switch (b.k) {
    case 'mulligan': {
      const lands = v.hand.filter((c) => is(c, 'land')).length;
      const cheap = v.hand.filter((c) => !is(c, 'land') && manaValue(c.def ? t.own(c.def.name)?.manaCost ?? '{9}' : '{9}') <= 3).length;
      const taken = v.players.find((x) => x.seat === t.me)?.mulligans ?? 0;
      const good = lands >= 3 && lands <= 5 ? true : lands === 2 ? cheap >= 3 : false;
      return { k: 'mulligan', keep: good || taken >= 3 || (taken >= 2 && lands >= 2 && lands <= 6) };
    }
    case 'bottom': {
      const lands = b.from.filter((id) => { const c = find(t, id); return c !== undefined && is(c, 'land'); }).length;
      const worst = [...b.from].sort((x, y) => bottomWorth(t, x, lands) - bottomWorth(t, y, lands)).slice(0, b.n);
      return { k: 'bottom', objs: worst };
    }
    case 'targets': return aimAt(t, p, b);
    case 'modes': {
      // He asks nobody for mana.
      if (p.title === ASSIST_TITLE) return { k: 'modes', modes: [] };
      // The won flip stays (the first of the two); and it stops while it is ahead.
      if (p.title === COIN_TITLE) return { k: 'modes', modes: [0] };
      if (p.title === FLIP_ON_TITLE) return { k: 'modes', modes: [1] };
      // What the computer player does, and what the player who set the choice does: the option that gives that player least (CR 701.55).
      if (p.title === VILLAINOUS_TITLE) {
        const cost = (s: string): number => gainIn(s) + (/sacrifices? /.test(s) && /creature/.test(s) && creaturesOf(t, t.me).length === 0 ? -3 : 0);
        return { k: 'modes', modes: [top(b.texts.map((s, i) => ({ s, i })), 1, (x) => -cost(plain(x.s)))[0]?.i ?? 0] };
      }
      // Mutate too: a creature more is better than a bigger one, when there is mana for it. Emerge, prototype: the engine proposes the least it could sacrifice for the spell to be paid, and the whole card when that can be paid.
      if (b.texts.some((s) => /its emerge cost|prototyped, as a|its mutate cost/.test(s))) return null;
      // Creatures go on attacking what they attack, unless that is the computer player (CR 508.7).
      if (p.title === RESELECT_TITLE) return { k: 'modes', modes: [/\(you\)/.test(b.texts[0] ?? '') ? Math.max(0, b.texts.findIndex((s) => !/\(you\)/.test(s))) : 0] };
      // The engine proposes the pile with more in it (effects/piles.ts).
      if (p.title === PILE_TITLE) return null;
      // Himself alone is a friend, as the engine proposes.
      if (p.title === FRIEND_TITLE) return null;
      const scores = b.texts.map((text, i) => ({ i, score: gainIn(text) + (aimOf(text) === 'harm' ? prey(t, text) || -4 : aimOf(text) === 'help' ? (creaturesOf(t, t.me).length > 0 ? 1 : -4) : 0.2) - (sweeps(text) ? boardWorth(t, t.me) - Math.max(0, ...t.foes.map((s) => boardWorth(t, s))) : 0) })).filter((x) => !b.texts[x.i]?.endsWith(NO_TARGET_NOTE)).sort((x, y) => y.score - x.score);
      const taken = chooseModes(t, b, scores, modesIn(subject(t, p))?.rest ?? '').sort((x, y) => x - y);
      // "You may choose two": none, when what he would have to take together does him no good, or draws him out of the game.
      if (b.orNone && (taken.reduce((n, i) => n + (scores.find((x) => x.i === i)?.score ?? 0), 0) <= 0 || taken.reduce((n, i) => n + drawsFor(t, b.texts[i] ?? ''), 0) > libraryOf(t))) return { k: 'modes', modes: [] };
      return { k: 'modes', modes: taken };
    }
    // All he can pay (the engine says how much that is). An X of nothing is not worth the card: think again.
    case 'x': if (b.only) return { k: 'x', x: b.only[0] as number };   // The cheapest thing it can give.
      return b.max !== null && b.max > 0 ? { k: 'x', x: b.max } : 'back';
    // Not for a quarter of the life he has left ("Pay 1 life: Add {C}", over and over).
    case 'pay': return b.plan === null || lifeIn(b.takes) * 4 > Math.max(16, v.players.find((x) => x.seat === t.me)?.life ?? 0) ? 'back' : { k: 'pay', plan: b.plan };
    case 'attackers': {
      const a = chooseAttacks(t, b, nerve);
      return nerve.lapse > 0 && !b.together ? { ...a, attacks: a.attacks.filter((x) => b.must.includes(x.id) || o.dice() >= nerve.lapse) } : a;
    }
    case 'blockers': return chooseBlocks(t, b);
    case 'yesNo': {
      // Another player's loop: he has had three rounds to answer it.
      if (b.loop) return { k: 'yesNo', yes: true };
      // What comes of a no ("Pay {2}? If you do not: sacrifice it.") is a reason to say yes, not part of the price.
      const s = plain(askedOf(b.text)).replace(/ if you do not: .*$/s, '');
      // Tribute (CR 702.104): a few counters are better than what comes when he refuses, many are not.
      if (p.title === TRIBUTE_TITLE) return { k: 'yesNo', yes: Number(/tribute (\d+)/i.exec(b.text)?.[1] ?? 9) <= 3 };
      // Mutate (CR 702.140c): the bigger of the two goes on top, since the creature has the abilities of both.
      if (p.title === MUTATE_TITLE) {
        const [a, b2, c, d] = [...b.text.matchAll(/\((-?\d+)\/(-?\d+)\)/g)].slice(0, 2).flatMap((m) => [Number(m[1]), Number(m[2])]);
        return { k: 'yesNo', yes: (a ?? 0) + (b2 ?? 0) >= (c ?? 0) + (d ?? 0) };
      }
      if (endsGame(s)) return null;
      // Going on is worth something only from a good place: life, a library and a hand to spare (each round costs one of them).
      if (/^repeat this process/.test(s)) return { k: 'yesNo', yes: lifeOf(t, t.me) > 15 && libraryOf(t) > 10 && v.hand.length > 1 && v.hand.length < 12 };
      // "You may draw a card" with nothing to draw is a way to lose the game; asked whether a creature's controller draws, he is that controller.
      if (drawsIn(s, ['holder', 'player']) > libraryOf(t)) return { k: 'yesNo', yes: false };
      // Nor is what comes of a yes ("Pay {1}? If you do: each opponent sacrifices a creature.").
      const price = s.replace(/ if you do: .*$/s, '');
      const life = /pay (\d+) life|lose (\d+) life/.exec(price);
      if (life && lifeOf(t, t.me) - Number(life[1] ?? life[2]) < 8) return { k: 'yesNo', yes: false };
      // ("The sacrificed creature", "the discarded card" are what was given up before.)
      if (/\bsacrifices?\b/.test(price)) return { k: 'yesNo', yes: gainIn(s) > 3 };
      // His hand, when there is nothing in it, costs him nothing.
      if (/\bdiscard your hand\b/.test(price) && v.hand.length === 0) return { k: 'yesNo', yes: true };
      if (/\bdiscards?\b/.test(price) && !/opponent|that player/.test(price)) return { k: 'yesNo', yes: v.hand.length > 0 && Math.min(...v.hand.map((c) => keepWorth(t, c))) < 3 };
      return { k: 'yesNo', yes: true };
    }
    case 'chooseObjects': return pick(t, p, b);
    // The computer player owns no cards outside the game.
    case 'outside': return { k: 'outside', defs: [], objs: b.exile?.slice(0, b.max) ?? [] };
    case 'choosePlayer': {
      const aim = aimOf(b.text + ' ' + subject(t, p), 'player');
      const foe = threat(t);
      if (aim === 'help' && b.options.includes(t.me)) return { k: 'choosePlayer', seat: t.me };
      return foe !== null && b.options.includes(foe) ? { k: 'choosePlayer', seat: foe } : { k: 'choosePlayer', seat: b.options.find((s) => s !== t.me) ?? b.options[0] ?? t.me };
    }
    case 'chooseColor': {
      const seen = new Map<Color, number>();
      for (const c of [...v.hand, ...boardOf(t, t.me), ...v.command.filter((x) => x.owner === t.me)]) for (const k of c.rules?.colors ?? []) seen.set(k, (seen.get(k) ?? 0) + 1);
      const foe = threat(t);
      if (/protection|prevent/.test(plain(b.text)) && foe !== null) for (const c of [...seen.keys()]) seen.set(c, creaturesOf(t, foe).filter((x) => x.rules?.colors.includes(c)).length);
      return { k: 'chooseColor', color: top(b.options, 1, (c) => seen.get(c) ?? 0)[0] ?? b.options[0] ?? 'W' };
    }
    case 'chooseNumber': {
      // Nor does he pay for another player's spell.
      if (p.title === ASSIST_AMOUNT_TITLE) return { k: 'chooseNumber', n: 0 };
      const s = plain(askedOf(b.text));
      // A payment the players share (effects/counterspells.ts): all he can when what is at stake is his own,
      // nothing for somebody else's. Nobody pays anything unless it is paid in full.
      if (/between them/.test(s) && /how much of it do you pay/.test(s)) return { k: 'chooseNumber', n: stakeIsMine(t, p) ? b.max : b.min };
      // Counters taken off permanents (effects/takeCounters.ts): the answer proposed looks at whose they are and what they do.
      if (/^remove how many/.test(s) && p.default?.k === 'chooseNumber') return p.default;
      // Life to gain is taken, before the bare word "life" is read as a price.
      if (/\byou gain\b|life to gain/.test(s) && !/\bpay|\blose/.test(s)) return { k: 'chooseNumber', n: b.max };
      return { k: 'chooseNumber', n: /pay|lose|life|damage to you/.test(s) ? b.min : b.max > b.min + 20 ? b.min : b.max };
    }
    case 'chooseType': {
      // One more vote for a player, or none (effects/vote.ts): as he would choose a player.
      const seats = b.options.flatMap((x) => { const n = /^Seat (\d+)$/.exec(x)?.[1]; return n === undefined ? [] : [Number(n) - 1]; });
      if (seats.length > 0 && b.options.length === seats.length + 1) {
        const foe = threat(t);
        const to = aimOf(b.text + ' ' + subject(t, p), 'player') === 'help' && seats.includes(t.me) ? t.me : foe !== null && seats.includes(foe) ? foe : seats.find((s) => s !== t.me);
        return { k: 'chooseType', type: to === undefined ? b.options[b.options.length - 1] as string : seatWord(to) };
      }
      const seen = new Map<string, number>();
      for (const c of [...v.hand, ...boardOf(t, t.me), ...v.command.filter((x) => x.owner === t.me)]) for (const s of is(c, 'creature') ? c.rules?.subtypes ?? [] : []) seen.set(s.toLowerCase(), (seen.get(s.toLowerCase()) ?? 0) + 1);
      const best = top(b.options, 1, (x) => seen.get(x.toLowerCase()) ?? 0)[0];
      return best === undefined ? null : { k: 'chooseType', type: best };
    }
    case 'legend': return { k: 'legend', keep: top(b.objs, 1, (id) => { const x = find(t, id); return x ? worthOf(x) - (x.tapped ? 0.2 : 0) : 0; })[0] ?? b.objs[0] ?? '' };
    case 'commanderToCommand': return { k: 'commanderToCommand', move: b.to !== 'hand' };
    // A reading the engine itself doubts is not applied on his say-so: he declines, the card is then
    // asked by hand as a whole, and he says at the table what was not carried out (notDoneRemark).
    case 'confirmReading': return { k: 'confirmReading', apply: false };
    // He never types a fix: "done" without doing it, and whoever seats him says so by name (server bot.ts).
    case 'resolveByHand': return { k: 'resolveByHand', done: true };
    default: return null;
  }
}

/**
 * Whether the spell or ability that asks is another player's and points at something of his: his spell
 * on the stack, his permanent, or himself. All of it is on the table for everyone to see.
 */
function stakeIsMine(t: Table, p: Prompt): boolean {
  const item = p.for === null ? undefined : t.view.stack.find((s) => s.id === p.for);
  if (!item || item.controller === t.me) return false;
  return item.targets.flat().some((x) => (isObj(x) ? (t.view.stack.find((s) => s.id === x.obj)?.controller ?? find(t, x.obj)?.controller) === t.me : x.player === t.me));
}

function bottomWorth(t: Table, id: ObjId, lands: number): number {
  const c = find(t, id);
  if (!c) return 0;
  if (is(c, 'land')) return lands > 4 ? 0.5 : 6;
  return 5 - manaValue(c.def ? t.own(c.def.name)?.manaCost ?? '' : '') * 0.7;
}

function aimAt(t: Table, p: Prompt, b: Extract<Prompt['body'], { k: 'targets' }>): Answer | 'back' | null {
  const text = subject(t, p);
  const used = new Set<string>();
  const id = (x: Target): string => (isObj(x) ? x.obj : 'p' + x.player);
  let worth = 0;
  const chosen = b.reqs.map((req, i) => {
    const legal = (b.legal[i] ?? []).filter((x) => !used.has(id(x)));
    let aim = aimOf(text, req.text);
    if (aim === 'either') aim = legal.some((x) => isObj(x) && find(t, x.obj)?.controller !== t.me && find(t, x.obj)?.zone === 'battlefield') && !/ you control|your /.test(plain(req.text)) ? 'harm' : 'help';
    const damage = damageIn(text);
    const score = (x: Target): number => {
      if (!isObj(x)) {
        const foe = x.player !== t.me;
        if (aim === 'help') return foe ? -5 : 3;
        const hit = damage !== null && damage !== Infinity ? (damage >= lifeOf(t, x.player) ? 100 : damage * 0.35) : 1.5;
        return foe ? hit + (x.player === threat(t) ? 0.5 : 0) : -hit - 4;
      }
      const item = t.view.stack.find((s) => s.id === x.obj);
      if (item) return (item.controller === t.me) === (aim === 'help') ? 4 : -8;
      const o = find(t, x.obj);
      if (!o) return 0;
      let w = worthOf(o);
      if (aim === 'harm' && damage !== null && damage !== Infinity && is(o, 'creature') && (left(o) > damage || has(o, 'indestructible'))) w = 0.3;
      if (aim === 'help' && o.zone === 'battlefield') w = isTrick(text) ? trickWorth(t, o) : /equip|attach|enchant/.test(plain(text)) ? carrier(o) : w;
      if (/untap/.test(plain(req.text + text)) && aim === 'help' && !o.tapped) w -= 1;
      // Cards in graveyards: mine come back, theirs go away.
      const side = o.zone === 'battlefield' ? o.controller : o.owner;
      return (side === t.me) === (aim === 'help') ? w : -w;
    };
    const ranked = [...legal].map((x) => ({ x, s: score(x) })).sort((a, z) => z.s - a.s);
    const n = Math.max(req.min, Math.min(req.max, ranked.filter((r) => r.s > 0).length));
    // A limit on them together ("with total power 10 or less", "with equal toughness", one per player): the best first, each that still goes with those before it.
    const together = req.atMost || req.equal || req.groups;
    const got = !together ? ranked.slice(0, n) : ranked.filter((r) => r.s > 0 || req.min > 0).reduce<typeof ranked>((some, r) => (some.length < n && apartProblem([{ ...req, apart: undefined } as TargetReq], [[...some, r].map((g) => g.x)]) === null ? [...some, r] : some), []);
    for (const g of got) {
      used.add(id(g.x));
      worth += g.s;
    }
    return got.map((g) => g.x);
  });
  // New targets for something that has some (CR 115.7d): where no full set of better ones is there, they stay.
  if (b.now && b.reqs.some((req, i) => (chosen[i] ?? []).length < req.min)) return { k: 'targets', chosen: b.now };
  // Nothing worth pointing it at: think again, if this is still being cast.
  if (worth < -0.5 && t.view.stack.some((s) => s.inProgress && s.controller === t.me)) return 'back';
  return { k: 'targets', chosen };
}

const trickWorth = (t: Table, o: ObjectView): number => {
  const c = t.view.combat;
  const a = c?.attackers.find((x) => x.id === o.id);
  const fighting = a ? (a.blocked ? 3 : 2) : c?.blockers.some((x) => x.id === o.id) ? 3 : 0;
  return fighting * 4 + worthOf(o) * 0.3;
};

function pick(t: Table, p: Prompt, b: Extract<Prompt['body'], { k: 'chooseObjects' }>): Answer | null {
  // What helps to pay for a spell: the engine proposes the fewest with which it can be paid (convoke.ts). And he draws his cards rather than dredge.
  if (/to (?:convoke|improvise|delve|harmonize)\b|\bdredging\b/.test(p.title)) return null;
  // Splice (CR 702.47): the cheapest first, as many as his lands pay for besides the spell. One whose cost is more than mana he keeps for itself.
  if (p.title === SPLICE_TITLE) {
    let left = landsFor(t) - spellCost(t);
    const said = [...b.text.matchAll(/\((\{[^)]*\})\)/g)].map((m) => (m[1] as string));
    if (said.length !== b.from.length) return { k: 'chooseObjects', objs: [] };
    const cheap = b.from.map((id, i) => ({ id, n: manaValue(said[i] as string) })).sort((x, y) => x.n - y.n);
    return { k: 'chooseObjects', objs: cheap.flatMap((c) => { if (c.n > left) return []; left -= c.n; return [c.id]; }) };
  }
  // Which source's damage to stop: the engine proposes theirs, on the stack or attacking (effects/damage.ts).
  if (p.title === SOURCE_TITLE) return null;
  // Whose coins stay heads: the engine proposes his own.
  if (p.title === COINS_TITLE) return null;
  // What it costs for a card to enter: the engine proposes that he pays (enterInstead.ts).
  if (p.title === PRICE_TITLE) return null;
  // Amplify: a counter for each card shown.
  if (p.title === SHOW_FOR_COUNTERS_TITLE) return { k: 'chooseObjects', objs: [...b.from] };
  // What stays tapped: the engine proposes what holds an effect by it (untapStep.ts).
  if (p.title === STAY_TAPPED_TITLE || p.title === UNTAP_FEW_TITLE || p.title === PILE_ORDER_TITLE) return null;
  // What he gives another player, or takes from them: the engine proposes the least and the most (effects/piles.ts).
  if (p.title === PICK_TITLE) return null;
  if (p.title === SEPARATE_TITLE) {
    // Two piles as even as he can make them, the dearest cards first (CR 701.33): the other player takes the better one.
    const sums = [0, 0];
    const first: ObjId[] = [];
    const cost = (id: ObjId): number => { const o = find(t, id); return o?.rules ? 1 + worthOf({ ...o, zone: 'battlefield' }) : 1; };
    for (const id of [...b.from].sort((x, y) => cost(y) - cost(x))) {
      const k = (sums[0] as number) <= (sums[1] as number) ? 0 : 1;
      sums[k] = (sums[k] as number) + cost(id);
      if (k === 0) first.push(id);
    }
    return { k: 'chooseObjects', objs: first };
  }
  // What becomes of the others ("The rest go into your graveyard.") is not what is done with those chosen.
  const s = plain(askedOf(b.text)).replace(/ the rest go .*$/s, '');
  const seen = b.from.flatMap((id) => find(t, id) ?? []);
  // A vote (CR 701.38): for the best of the others' when it is lost to them, the best of his own when that is good for it, else for none or the least.
  if (p.title === 'voting') {
    const harm = /exile|destroy|sacrifice|return|damage|tap/.test(s);
    const good = (o: ObjectView): number => (((o.zone === 'battlefield' ? o.controller : o.owner) === t.me) === harm ? -1 : 1) * worthOf(o);
    const best = top(seen, 1, good)[0];
    return { k: 'chooseObjects', objs: best === undefined || (b.min === 0 && good(best) < 0) ? [] : [best.id] };
  }
  // Time travel (CR 701.56): his suspended cards sooner, and what waits to become a creature; what is on the battlefield for as long as the counters last, longer.
  if (p.title === TIME_MORE_TITLE || p.title === TIME_LESS_TITLE) {
    const sooner = (o: ObjectView): boolean => o.zone !== 'battlefield' || (o.rules?.keywords ?? []).includes('impending');
    return { k: 'chooseObjects', objs: seen.filter((o) => sooner(o) === (p.title === TIME_LESS_TITLE)).map((o) => o.id) };
  }
  // Cipher (CR 702.99a): on whoever is most likely to get through; the card would go to the graveyard otherwise.
  if (p.title === CIPHER_TITLE) {
    const through = (o: ObjectView): number => ((o.rules?.keywords ?? []).some((k) => ['flying', 'menace', 'shadow', 'fear', 'intimidate', 'skulk', 'horsemanship'].includes(k)) ? 10 : 0) + power(o);
    return { k: 'chooseObjects', objs: top(seen.filter((o) => power(o) > 0), 1, through).map((o) => o.id) };
  }
  // Enlist: the strongest of those that stayed home, when it adds anything.
  if (p.title === ENLIST_TITLE) return { k: 'chooseObjects', objs: top(seen.filter((c) => power(c) > 0), 1, power).map((c) => c.id) };
  if (b.totalPower !== undefined) {
    // Crew with whoever would do the least in this fight (CR 702.122a).
    const crew: ObjId[] = [];
    let n = 0;
    for (const c of [...seen].sort((x, y) => Number(y.rules?.sick ?? false) - Number(x.rules?.sick ?? false) || power(x) - power(y))) {
      if (n >= b.totalPower) break;
      crew.push(c.id);
      n += power(c);
    }
    return n >= b.totalPower ? { k: 'chooseObjects', objs: crew } : null;
  }
  // Hideaway: the card that costs the most is the one to get for free; a land saves nothing.
  const hiding = /hide away/.test(plain(p.title));
  // Put onto the battlefield, a card costs nothing: what it does there counts, not whether he could cast it.
  const placing = !hiding && /onto the battlefield/.test(s + ' ' + plain(subject(t, p)));
  const worth = (id: ObjId): number => {
    const o = find(t, id);
    if (!o) return 0;
    if (placing && o.owner === t.me && (o.zone === 'hand' || o.zone === 'library') && !is(o, 'land') && o.rules) return 1 + worthOf({ ...o, zone: 'battlefield' });
    if (hiding) return is(o, 'land') ? 0 : 1 + manaValue((o.def && t.own(o.def.name)?.manaCost) ?? '');
    if (o.zone === 'hand' && o.owner === t.me) return keepWorth(t, o);
    if (o.zone === 'battlefield') return worthOf(o) + (o.tapped ? -0.1 : 0);
    // Another player's card he is shown (a revealed hand): what it would be worth on the table.
    if (o.owner !== t.me) return o.rules ? worthOf({ ...o, zone: 'battlefield' }) : 1;
    // Searching or looking at cards: land while I need it, else the best card.
    const lands = boardOf(t, t.me).filter((x) => is(x, 'land')).length;
    return is(o, 'land') ? (lands < 5 ? 4 : 1) + (o.def ? colorsFrom(t.own(o.def.name)?.text ?? '', t.own(o.def.name)?.typeLine ?? '').size * 0.2 : 0) : keepWorth(t, o) + 1;
  };
  const about = s + ' ' + plain(p.title);
  // ("The rest go on the bottom" is of the others: the one chosen is kept.)
  // Cards of his own hand put back on top of the library are given up too.
  const giving = !hiding && ((/on top of your library/.test(about) && seen.length > 0 && seen.every((o) => o.owner === t.me && o.zone === 'hand')) || /sacrifice|discard|(?:on|to) the bottom|into (?:your|their) graveyard|return [^.]* you control|tap (?:an|two|any)/.test(about) || (/exile/.test(about) && seen.every((o) => o.owner === t.me && o.zone !== 'library')));
  // Everything offered is another player's, wherever it is: their permanents, or the cards of a hand they reveal.
  const theirs = seen.length > 0 && seen.every((o) => (o.zone === 'battlefield' ? o.controller : o.owner) !== t.me);
  const n = giving && !theirs ? b.min : b.max;
  const ranked = [...b.from].sort((x, y) => (giving && !theirs ? worth(x) - worth(y) : worth(y) - worth(x)));
  // "that each have different names" (CR 201.2a): the best card of each name, or the answer is refused.
  const named = new Set<string>();
  const order = b.perName ? withinNames(ranked, b.perName, (id) => find(t, id)?.def?.name ?? '') : !b.differentNames ? ranked : ranked.filter((id) => {
    const called = find(t, id)?.def?.name.toLowerCase();
    if (called === undefined) return false;
    if (b.differentNames !== true) {
      const o = find(t, id);
      const worthOne = b.differentNames === 'manaValue' ? String(manaValue((o?.def ? t.own(o.def.name)?.manaCost : undefined) ?? '')) : String(o ? power(o) : 0);
      if (named.has(worthOne)) return false;
      named.add(worthOne);
      return true;
    }
    if (named.has(called)) return false;
    named.add(called);
    return true;
  });
  if (b.atLeast) {
    // Evidence (CR 701.59a): the cards it misses the least, until they add up; then whatever they reach the total without is left out.
    const { values, n: need } = b.atLeast;
    const sum = (ids: readonly ObjId[]): number => ids.reduce((s, id) => s + (values[id] ?? 0), 0);
    const cheap = seen.filter((o) => (values[o.id] ?? 0) > 0).sort((x, y) => worthOf(x) - worthOf(y)).map((o) => o.id);
    let given: ObjId[] = [];
    for (const id of cheap) if (sum(given) < need) given.push(id);
    for (const id of [...given]) if (sum(given.filter((x) => x !== id)) >= need) given = given.filter((x) => x !== id);
    return sum(given) >= need ? { k: 'chooseObjects', objs: given } : null;
  }
  // "Two that share a card type": those the question suggests.
  if (b.alike) return null;
  if (b.atMost) {
    // "With total mana value 4 or less" (CR 608.2d): the best first, as long as it still fits under the limit.
    // What costs the most is what is most worth getting without paying for it.
    const { values, n: most, stat } = b.atMost;
    if (stat === 'manaValue' && !(giving && !theirs)) order.sort((x, y) => (values[y] ?? 0) - (values[x] ?? 0));
    let total = 0;
    const under = order.filter((id) => { const v = values[id] ?? 0; if ((giving && !theirs) || total + v > most) return false; total += v; return true; });
    return { k: 'chooseObjects', objs: under.slice(0, n) };
  }
  // "That share a land type": those with a type of the best card's, or the answer is refused.
  if (b.shareLandType) {
    const typesOf = (id: ObjId): string[] => plain((o => (o?.def ? t.own(o.def.name)?.typeLine : undefined) ?? '')(find(t, id))).split(/[^a-z' -]+|--?| /).filter((w) => LAND_SUBTYPES.has(w));
    for (const kind of typesOf(order[0] ?? '')) return { k: 'chooseObjects', objs: order.filter((id) => typesOf(id).includes(kind)).slice(0, b.max) };
    return { k: 'chooseObjects', objs: order.slice(0, Math.min(1, b.max)) };
  }
  return { k: 'chooseObjects', objs: order.slice(0, Math.max(b.min, Math.min(n, b.from.length))) };
}

/** A few words on what a card is, for whoever writes its lines. */
export const nameOf = name;
export type { Seat };
