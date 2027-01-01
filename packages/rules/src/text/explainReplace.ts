// Replacement effects in words (grammar/replacement.ts reads them back): "If a creature you
// control would die, exile it instead", "If one or more tokens would be created under your
// control, twice that many of those tokens are created instead".
import type { Duration, ObjectFilter, Quantity, Ref, ReplacementIR, StepIR, TokenSpec } from '../ir.js';
import { COLOR_NAMES } from './grammar/vocab.js';
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What explain.ts lends: its own words for descriptions, references, durations and tokens. */
export interface ReplaceWords {
  a: (f: ObjectFilter) => string;
  many: (f: ObjectFilter) => string;
  ref: (r: Ref) => string;
  dur: (d: Duration) => string;
  token: (spec: TokenSpec, n: Quantity) => string;
  quantity: (q: Quantity) => string;
}

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const num = (n: number): string => NUMBERS[n] ?? String(n);

/** "a red source you control": a description that has nothing but a colour, a controller and "another" is a source. */
export function sourceText(f: ObjectFilter | 'self', w: ReplaceWords): string {
  if (f === 'self') return '~';
  // "a Shaman or another Wizard you control".
  if (f.anyOf && Object.keys(f).length === 1) return f.anyOf.map((x, i) => { const { controller, ...rest } = x; return sourceText(i === (f.anyOf ?? []).length - 1 ? x : controller ? rest : x, w); }).join(' or ');
  // What a permanent, a spell or anything else may have: "a source you control of the chosen type", "... with an odd mana value".
  const { chosenType, manaValueIs, ...plain } = f;
  if ((chosenType || manaValueIs) && Object.keys(plain).every((k) => k === 'controller')) return sourceText(plain, w) + (chosenType ? ' of the chosen type' : '') + (manaValueIs ? ' with an ' + manaValueIs + ' mana value' : '');
  const keys = Object.keys(f).filter((k) => k !== 'colors' && k !== 'controller' && k !== 'other' && k !== 'anyOf');
  if (keys.length > 0) return f.other ? 'another ' + w.a({ ...f, other: undefined } as ObjectFilter).replace(/^an? /, '') : w.a(f);
  if (f.anyOf) return (f.other ? 'another ' : 'a ') + f.anyOf.map((x) => sourceText(x, w).replace(/^an? /, '').replace(/ source$/, '')).join(' or ') + ' source' + (f.controller === 'you' ? ' you control' : f.controller === 'opponent' ? ' an opponent controls' : '');
  const color = f.colors && f.colors[0] ? COLOR_NAMES[f.colors[0]] + ' ' : '';
  return (f.other ? 'another ' : color ? 'a ' : 'a ') + color + 'source' + (f.controller === 'you' ? ' you control' : f.controller === 'opponent' ? ' an opponent controls' : '');
}

/** Whom damage of a fixed amount is dealt to, said again after that amount. */
const toThem = (m: ReplacementIR['match']): string => (m.player === 'you' ? 'you' : m.what === 'self' ? '~' : m.player !== undefined || m.recipient === 'player' ? 'that player'
  : m.toAttached || m.recipient === 'permanent' || (m.what !== undefined && !m.orYou && !m.orThem) ? 'that permanent' : 'that permanent or player');

const thing = (what: ObjectFilter | 'self', w: ReplaceWords): string => {
  if (what === 'self') return '~';
  if (what.anyOf && Object.keys(what).length === 1) return sourceText(what, w);
  return what.other ? 'another ' + w.a({ ...what, other: undefined } as ObjectFilter).replace(/^an? /, '') : w.a(what);
};

/** " to an opponent or a permanent an opponent controls": whom the damage would be dealt to. */
export function damageTo(r: ReplacementIR, w: ReplaceWords): string {
  const m = r.match;
  return m.toAttached ? ' to the permanent ~ is attached to' : m.chosenSide ? ' to the chosen player or a permanent they control' : m.sideOf !== undefined ? ' to that player or a permanent that player controls' : m.theirSide ? ' to an opponent or a permanent an opponent controls' : m.recipient === 'player' ? ' to a player' : m.recipient === 'permanent' ? ' to a permanent' : m.player === 'eachOpponent' ? ' to an opponent' : m.player === 'enchantedPlayer' ? ' to enchanted player' : m.player === 'you' ? ' to you'
    : m.what !== undefined ? ' to ' + (m.orYou ? 'you or ' : '') + thing(m.what, w) + (m.orThem ? ' or an opponent' : '') : ' to a permanent or player';
}

function damageWords(r: ReplacementIR, source: string, when: string, w: ReplaceWords): string | null {
  const m = r.match;
  if (r.apply.k !== 'change') return null;
  const { by } = r.apply;
  const times = r.apply.times ?? 1;
  const how = times === 0 && typeof by === 'number' ? by + ' damage to ' + toThem(m) : times === 2 ? 'double that damage' : times === 3 ? 'triple that damage' : times === 0.5 ? 'half that damage, rounded down,'
    : typeof by !== 'number' ? 'that much damage plus an amount of damage equal to ' + w.quantity(by) : by < 0 ? 'that much damage minus ' + -by : 'that much damage plus ' + by;
  return 'if ' + source + ' would deal ' + (m.least !== undefined ? m.least + ' or more ' : '') + (m.combat === true ? 'combat ' : m.combat === false ? 'noncombat ' : '') + 'damage' + damageTo(r, w) + when + ', it deals ' + how + ' instead';
}

/** A replacement ability in words, or null when it is none of this file's. */
export function replacementMore(r: ReplacementIR, w: ReplaceWords): string | null {
  const a = r.apply;
  const m = r.match;
  const once = r.limit === 'oncePerTurn' ? 'Once each turn, if ' : 'If ';
  const whose = { self: '~ would be put into a graveyard', yours: 'a card would be put into your graveyard', yoursAll: 'a card or token would be put into your graveyard' } as const;
  if (r.event === 'zoneChange' && r.optional && (m.anywhere === 'self' || (m.anywhere === undefined && m.what === 'self'))) return 'If ~ would be put into a graveyard' + (m.anywhere ? ' from anywhere' : '') + ", you may put it on top of its owner's library instead";
  if (r.event === 'zoneChange' && r.optional && m.discardedBy === 'opponent') return 'If a spell or ability an opponent controls causes you to discard a card, you may ' + (a.k === 'moveInstead' && a.reveal ? 'reveal that card and put it on top of your library instead of putting it anywhere else' : 'put it on top of your library instead of into your graveyard');
  if (r.event === 'zoneChange' && m.anywhere === 'enchanted' && a.k === 'moveInstead' && a.to === 'library') return "If a card would be put into enchanted player's graveyard from anywhere, it is revealed and put on the bottom of that player's library instead";
  if (r.event === 'zoneChange' && m.discardedBy === 'effect') return 'If an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard';
  if (r.event === 'zoneChange' && m.discardedBy && a.k === 'moveInstead')
    return 'If a spell or ability an opponent controls causes you to discard ~, put it onto the battlefield' + (a.counters ? ' with ' + (a.counters.n === 1 ? 'a' : num(a.counters.n)) + ' ' + a.counters.kind + ' counter' + (a.counters.n === 1 ? '' : 's') + ' on it' : '') + ' instead of putting it into your graveyard';
  if (r.event === 'zoneChange' && m.anywhere !== undefined && m.anywhere in whose) return 'If ' + whose[m.anywhere as keyof typeof whose] + ' from anywhere, ' + (a.k === 'moveInstead' && a.shuffle ? "reveal it and shuffle it into its owner's library instead" : 'exile it instead');
  if (r.event === 'zoneChange' && m.anywhere === 'opponent' && m.what !== undefined && m.what !== 'self') return 'If ' + thing(m.what, w) + " card not on the battlefield would be put into an opponent's graveyard, exile it instead";
  if (r.event === 'zoneChange' && m.anywhere !== undefined && a.k === 'moveInstead')
    return 'If a card' + (m.anywhere === 'any' ? ' or token would be put into a graveyard' : " would be put into an opponent's graveyard") + ' from anywhere, ' + (a.counters ? 'instead exile it with ' + (a.counters.n === 1 ? 'a' : num(a.counters.n)) + ' ' + a.counters.kind + ' counter' + (a.counters.n === 1 ? '' : 's') + ' on it' : 'exile it instead');
  if (a.k === 'loseInstead' && a.draws) return 'If you would gain life, draw that many cards instead';
  if (a.k === 'loseInstead') return 'If an opponent would gain life, that player loses that much life instead';
  if (r.event === 'zoneChange' && m.what !== undefined && (a.k === 'moveInstead' || a.k === 'returnInstead')) {
    if (a.k === 'moveInstead' && a.to === 'exile' && m.what === 'self' && m.to === undefined && !a.token) return once + '~ would leave the battlefield, exile it instead of putting it anywhere else';
    const head = once + thing(m.what, w) + ' would die, ';
    // "... instead exile that card and create a 2/2 black Zombie creature token": the token is part of what happens instead.
    if (a.k === 'moveInstead') return a.to !== 'exile' ? null : a.token ? head + 'instead exile that card and create ' + w.token(a.token, 1) : head + 'exile it instead' + (a.back ? ". Return it to the battlefield under its owner's control at the beginning of the next end step" : '');
    return head + 'instead return it to the battlefield' + (a.tapped ? ' tapped' : '') + (a.counters ? ' with ' + (a.counters.n === 1 ? 'a' : num(a.counters.n)) + ' ' + a.counters.kind + ' counter' + (a.counters.n === 1 ? '' : 's') + ' on it' : '');
  }
  if (r.event === 'token' && (a.k === 'change' || a.k === 'also')) {
    const head = 'If one or more ' + (m.what !== undefined && m.what !== 'self' ? w.many(m.what) : 'tokens') + ' would be created under your control, ';
    if (a.k === 'change') return head + 'twice that many of those tokens are created instead';
    return head + 'those tokens plus ' + w.token(a.token, a.n).replace(/^an? /, 'an additional ') + ' are created instead';
  }
  // "If one or more tokens would be created under your control, that many 3/3 ... tokens are created instead."
  if (r.event === 'token' && a.k === 'otherTokens' && m.what === undefined && m.player === 'you' && a.tokens.length === 1) {
    return 'If one or more tokens would be created under your control, ' + w.token(a.tokens[0]!, { bound: 'amount' }) + ' are created instead';
  }
  // "If you would create a Clue, Food, or Treasure token, instead create one of each."
  if (r.event === 'token' && a.k === 'otherTokens' && m.what !== undefined && m.what !== 'self') {
    const made = a.tokens.map((t) => w.token(t, 1));
    const kinds = m.what.subtypes ?? [];
    if (made.length === 1 && kinds.length < 2) return 'If you would create ' + w.a(m.what) + ', create ' + made[0]! + ' instead';
    const oneOfEach = kinds.length === a.tokens.length && a.tokens.every((t, i) => t.predefined === kinds[i]);
    return 'If you would create ' + w.a(m.what) + ', instead create ' + (oneOfEach ? 'one of each' : made.length <= 2 ? made.join(' and ') : made.slice(0, -1).join(', ') + ', and ' + made[made.length - 1]);
  }
  if (r.event === 'counters' && a.k === 'change' && m.player === 'you' && m.counter === 'energy') return 'If you would get one or more {E}, you get ' + ((a.times ?? 1) === 2 ? 'twice that many' : 'that many plus ' + num(a.by as number)) + ' {E} instead';
  if (r.event === 'counters' && a.k === 'change' && m.player === 'you') return 'If you would get one or more counters, you get ' + ((a.times ?? 1) === 2 ? 'twice that many' : 'that many plus ' + num(a.by as number)) + ' of each of those kinds of counters instead';
  if (r.event === 'counters' && a.k === 'change' && m.what !== undefined && m.counter !== undefined) {
    const n = (a.times ?? 1) === 2 ? 'twice that many' : 'that many plus ' + num(typeof a.by === 'number' ? a.by : 0);
    return 'If one or more ' + m.counter + ' counters would be put on ' + thing(m.what, w) + ', ' + n + ' ' + m.counter + ' counters are put on it instead';
  }
  if (r.event === 'damage' && a.k === 'change') {
    const s = damageWords(r, m.byAttached ? 'the permanent ~ is attached to' : m.source === undefined ? 'a source' : sourceText(m.source, w), '', w);
    return s === null ? null : 'I' + s.slice(1);
  }
  if (r.event === 'life' && a.k === 'change' && m.life === 'gain') {
    return 'If you would gain life, you gain ' + ((a.times ?? 1) === 2 ? 'twice that much life' : 'that much life plus ' + (typeof a.by === 'number' ? a.by : 0)) + ' instead';
  }
  if (r.event === 'draw' && a.k === 'revealKindInstead') return 'If you would draw a card, you may instead choose land or nonland, reveal cards until you reveal one of that kind, and put it into your hand and the rest on the bottom';
  if (r.event === 'draw' && a.k === 'drawInstead') return 'If an opponent would draw a card' + (m.notStepDraw ? ' except the first one they draw in each of their draw steps' : '') + ', instead that player skips that draw and you draw a card';
  if (r.event === 'draw' && a.k === 'untapInstead') return 'If you would draw a card, you may untap ' + thing(a.filter, w) + ' instead';
  if (r.event === 'drawing') return a.k === 'eachDrawsOne' ? 'If an opponent would draw two or more cards, instead you and that player each draw a card' : 'If you would draw one or more cards, you draw that many cards plus ' + num(a.k === 'change' ? a.by as number : 0) + ' instead';
  if (r.event === 'draw' && a.k === 'change') return 'If you would draw a card' + (m.notStepDraw ? ' except the first one you draw in each of your draw steps' : '') + ', draw ' + num(a.times ?? 1) + ' cards instead';
  if (r.event === 'proliferate' && a.k === 'change') return 'If you would proliferate, proliferate twice instead';
  if (r.event === 'scry' && a.k === 'change') return 'If you would scry a number of cards, scry that many cards plus ' + num(a.by as number) + ' instead';
  if (r.event === 'surveil' && a.k === 'change') return 'You may look at an additional ' + num(a.by as number) + ' cards each time you surveil';
  if (r.event === 'explore') return 'If a creature you control would explore, instead ' + (a.k === 'change' ? 'it explores, then it explores again' : 'you scry 1, then that creature explores');
  if (r.event === 'scry' && a.k === 'instead' && a.effect.steps[0]?.op === 'draw') return 'If you would scry a number of cards, draw that many cards instead';
  if (r.event === 'scry' && a.k === 'instead') {
    const s = a.effect.steps[0];
    if (!s || s.op !== 'loseLife' || typeof s.n !== 'number') return null;
    return m.attachedController ? "If enchanted creature's controller would scry, that player loses " + s.n + ' life instead' : 'If you would scry, you lose ' + s.n + ' life instead';
  }
  if (r.event === 'triggerFires' && m.rooms) return 'Room abilities of dungeons you own trigger an additional time';
  if (r.event === 'triggerFires' && m.cause && a.k === 'change' && a.times === 0) {
    const how = [m.cause.ev, ...(m.cause.orEv ? [m.cause.orEv] : [])].map((e) => (e === 'enters' ? 'entering' : 'dying')).join(' or ');
    const what = Object.keys(m.cause.what).length === 0 ? 'a permanent' : thing(m.cause.what, w);
    return cap(what) + ' ' + how + " doesn't cause abilities" + (m.source !== undefined ? ' of ' + thing(m.source, w) : '') + ' to trigger';
  }
  if (r.event === 'triggerFires' && m.drawn && m.source !== undefined) return 'If a player drawing a card causes a triggered ability of ' + thing(m.source, w) + ' to trigger, that ability triggers an additional time';
  if (r.event === 'triggerFires' && m.cause && m.source !== undefined) return 'If ' + (m.cause.ev === 'cast' ? 'you' : thing(m.cause.what, w)) + (m.cause.ev === 'cast' ? ' casting or copying ' + thing({ ...m.cause.what, controller: 'any' }, w) : m.cause.ev === 'enters' ? ' entering' : m.cause.ev === 'attacks' ? ' attacking' : ' dying') + ' causes a triggered ability of ' + thing(m.source, w) + ' to trigger, that ability triggers an additional time';
  if (r.event === 'triggerFires' && m.source !== undefined) return 'If a triggered ability of ' + thing(m.source, w) + ' triggers, that ability triggers an additional time';
  return null;
}

/** A 'replace' instruction in words. */
export function replaceStep(s: Extract<StepIR, { op: 'replace' }>, w: ReplaceWords): string {
  const r = s.rep;
  if (r.event === 'zoneChange' && s.what) return 'if ' + w.ref(s.what) + (s.dur === 'untilEOT' ? ' would die this turn, exile it instead' : ' would leave the battlefield, exile it instead of putting it anywhere else');
  if (r.event === 'zoneChange' && s.dur === 'untilEOT' && r.match.what !== undefined && r.match.what !== 'self') return 'if ' + thing(r.match.what, w) + ' would be put into a graveyard from the battlefield this turn, exile it instead' + (r.apply.k === 'moveInstead' && r.apply.back ? ". Return it to the battlefield under its owner's control at the beginning of the next end step" : '');
  if (r.event === 'enter' && r.apply.k === 'entersTapped' && typeof r.match.what === 'object') return s.dur === 'untilEOT' ? w.many(r.match.what) + ' enter tapped this turn' : w.dur(s.dur).trim() + ', ' + w.many(r.match.what) + ' enter tapped';
  if (r.event === 'enter' && r.apply.k === 'entersWithCounters' && typeof r.match.what === 'object' && typeof r.apply.n === 'number') return (s.dur === 'untilEOT' ? 'this turn' : w.dur(s.dur).trim()) + ', each ' + w.a(r.match.what).replace(/^an? /, '') + ' enters with ' + (r.apply.n === 1 ? 'an additional ' + r.apply.kind + ' counter' : r.apply.n + ' additional ' + r.apply.kind + ' counters') + ' on it';
  if (r.event === 'damage') {
    if (s.from) { const said = damageWords(r, w.ref(s.from), s.dur === 'untilEOT' ? ' this turn' : '', w) ?? 'a replacement effect'; return s.dur === 'untilEOT' ? said : w.dur(s.dur).trim() + ', ' + said; }
    // "If any source would deal 1 or more damage ... this turn, it deals 2 damage to ... instead": that much, whatever it was.
    const fixed = r.apply.k === 'change' && r.apply.times === 0 && r.match.least === undefined;
    const body = damageWords(fixed ? { ...r, match: { ...r.match, least: 1 } } : r, r.match.source === undefined ? 'a source' : sourceText(r.match.source, w).replace(/^a source$/, fixed ? 'any source' : 'a source'), s.dur === 'untilEOT' ? ' this turn' : '', w) ?? 'a replacement effect';
    return s.dur === 'untilEOT' ? body : w.dur(s.dur).trim() + ', ' + body;
  }
  // Any other replacement, in the words it has as an ability, with how long it lasts before it.
  const said = replacementMore(r, w);
  if (said !== null) return w.dur(s.dur).trim() + ', ' + said.charAt(0).toLowerCase() + said.slice(1);
  return 'a replacement effect applies ' + w.dur(s.dur).trim();
}
