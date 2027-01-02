// The replacement effects of grammar/replacementMore.ts in words.
import type { CauseEv, EffectIR, ObjectFilter, ReplacementIR } from '../ir.js';
import type { ReplaceWords } from './explainReplace.js';
import { damageTo, sourceText } from './explainReplace.js';

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const num = (n: number): string => NUMBERS[n] ?? String(n);
const counters = (c: { kind: string; n: number }): string => ' with ' + (c.n === 1 ? 'a' : num(c.n)) + ' ' + c.kind + ' counter' + (c.n === 1 ? '' : 's') + ' on it';
const HAPPENED: Record<CauseEv, string> = { enters: 'entering', leaves: 'leaving the battlefield', attacks: 'attacking', dies: 'dying', cast: 'being cast', combatDamage: 'dealing combat damage to a player', youGainLife: 'gaining life', turnedFaceUp: 'being turned face up' };

/** Instructions within a sentence: no capital, no full stop. */
const low = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1).replace(/\.$/, '');

/** In words, or null when it is one of the older forms (explainReplace.ts). */
export function replacementNewer(r: ReplacementIR, w: ReplaceWords, effect: (e: EffectIR) => string): string | null {
  const a = r.apply;
  const m = r.match;
  const thing = (f: ObjectFilter | 'self'): string => {
    if (f === 'self') return '~';
    if (Object.keys(f).length === 0) return 'a permanent';
    if (f.anyOf && Object.keys(f).length === 1) return f.anyOf.map((x, i) => { const { controller, ...rest } = x; return thing(i === (f.anyOf ?? []).length - 1 || !controller ? x : rest); }).join(' or ');
    const { other, damagedBySource, ...rest } = f;
    return (other ? 'another ' + w.a(rest).replace(/^an? /, '') : w.a(rest)) + (damagedBySource ? ' dealt damage by ' + (damagedBySource === 'host' ? 'the creature ~ is attached to' : '~') + ' this turn' : '');
  };
  // Something in the place of damage or of a draw, or besides damage that is prevented (grammar/insteadDo.ts).
  if (r.event === 'damage' && (a.k === 'prevent' || a.k === 'change') && a.then) {
    const does = low(effect(a.then));
    const event = 'If ' + (m.source === undefined ? '' : sourceText(m.source, w) + ' would deal ') + (m.combat === true ? 'combat ' : m.combat === false ? 'noncombat ' : '') + 'damage' + (m.source === undefined ? ' would be dealt' : '') + damageTo(r, w);
    return event + (a.k === 'change' ? ', instead ' : ', prevent that damage and ') + does + (a.k === 'prevent' && a.ofPrevented ? ' (as many as the damage prevented this way)' : '');
  }
  if (r.event === 'lose' && a.k === 'instead') return 'If you would lose the game, instead ' + a.effect.steps.map((s) => low(effect({ steps: [s] }))).join(' and ');
  if (r.event === 'draw' && a.k === 'instead') {
    if (m.drawer !== undefined) return 'The next time that player would draw a card this turn, instead ' + low(effect(a.effect));
    const whom = m.player === 'you' ? 'you' : m.player === 'eachOpponent' ? 'an opponent' : 'a player';
    const first = a.effect.steps[0];
    const event = 'If ' + whom + ' would draw a card' + (m.notStepDraw ? ' except the first one they draw in each of their draw steps' : '') + ', ';
    if (first?.op === 'may') return event + 'you may ' + (first.body.steps.length === 0 ? 'skip that draw' : low(effect(first.body))) + ' instead';
    return event + (first === undefined ? (whom === 'you' ? 'skip that draw instead' : 'that player skips that draw instead') : 'instead ' + low(effect(a.effect)));
  }
  if (r.event === 'counters' && a.k === 'change' && m.what !== undefined && typeof a.by === 'number' && (m.counter === undefined || m.by !== undefined || a.by < 0)) {
    const n = (a.times ?? 1) === 2 ? 'twice that many' : 'that many ' + (a.by < 0 ? 'minus ' : 'plus ') + num(Math.abs(a.by));
    // "That many -1/-1 counters minus one": what is taken off comes after the kind.
    const fewer = a.by < 0 && m.counter !== undefined && m.by === undefined ? 'that many ' + m.counter + ' counters minus ' + num(-a.by) : null;
    const kinds = m.counter === undefined ? 'of each of those kinds of counters' : m.counter + ' counters';
    const what = (m.counter === undefined ? '' : m.counter + ' ') + 'counters';
    if (m.effect) return 'If an effect would put one or more ' + what + ' on ' + thing(m.what) + ', it puts twice that many of those counters on that permanent instead';
    return m.by === 'you' ? 'If you would put one or more ' + what + ' on ' + thing(m.what) + ', put ' + n + ' ' + kinds + ' on it instead' : 'If one or more ' + what + ' would be put on ' + thing(m.what) + ', ' + (fewer ?? n + ' ' + kinds) + ' are put on it instead';
  }
  if (r.event === 'token' && a.k === 'change' && a.times === 3) return 'If one or more ' + (m.what !== undefined && m.what !== 'self' ? w.many(m.what) : 'tokens') + ' would be created under your control, three times that many of those tokens are created instead';
  if (r.event === 'triggerFires' && m.ward && m.source !== undefined && m.source !== 'self') return 'Ward abilities of ' + w.many(m.source) + " don't trigger";
  if (r.event === 'triggerFires' && m.sourceHost) return 'If a triggered ability of the permanent ~ is attached to triggers, that ability triggers an additional time';
  if (r.event === 'triggerFires' && a.k === 'change' && a.times !== 0 && !m.cause && !m.sourceSpell && typeof m.source === 'object' && m.source.anyOf?.length === 2 && m.source.anyOf[0]?.nameIsSelf && m.source.anyOf[1]?.attachedTo === 'self') return 'If a triggered ability of ~ or ' + thing(m.source.anyOf[1]) + ' triggers, that ability triggers an additional time';
  if (r.event === 'triggerFires' && m.sourceSpell && m.source !== undefined) return 'If a triggered ability of ' + thing({ ...m.sourceSpell, zone: 'stack' }) + ' or ' + thing(m.source) + ' triggers, that ability triggers an additional time';
  if (r.event === 'triggerFires' && a.k === 'change' && a.times !== 0 && m.cause && m.source !== undefined && (m.sourceEmblem || m.cause.orEv || m.cause.ev === 'dies' || m.cause.ev === 'combatDamage' || m.cause.ev === 'youGainLife' || m.cause.ev === 'turnedFaceUp')) {
    const who = m.cause.ev === 'turnedFaceUp' ? 'turning a face-down permanent face up' : m.cause.ev === 'youGainLife' ? 'you gaining life' : thing(m.cause.what) + ' ' + (m.cause.orEv ? HAPPENED[m.cause.ev] + ' or ' + HAPPENED[m.cause.orEv] : HAPPENED[m.cause.ev]);
    return 'If ' + who + ' causes a triggered ability of ' + thing(m.source) + (m.sourceEmblem ? ' or an emblem you own' : '') + ' to trigger, that ability triggers an additional time';
  }
  if (r.event === 'zoneChange' && a.k === 'moveInstead' && m.anywhere === 'any' && m.what !== undefined) return 'If ' + thing(m.what) + ' card would be put into a graveyard from anywhere, exile it instead';
  if (r.event === 'zoneChange' && a.k === 'moveInstead' && !r.optional && m.anywhere === undefined && m.what !== undefined && !a.token && !a.life && !a.linked && !a.shuffle && (a.to !== 'exile' || a.counters || a.then || Object.keys(m.what).length === 0 || (m.what !== 'self' && m.what.damagedBySource))) {
    const goes = a.to === 'exile' ? 'exile it' + (a.counters ? counters(a.counters) : '') : a.to === 'hand' ? "return it to its owner's hand" : 'put it on ' + (a.pos === 'bottom' ? 'the bottom of' : 'top of') + " its owner's library";
    return 'If ' + thing(m.what) + (Object.keys(m.what).length === 0 ? ' would be put into a graveyard, ' : ' would die, ') + goes + ' instead' + (a.then ? '. When you do, ' + effect(a.then).replace(/\.$/, '').replace(/^[A-Z]/, (l) => l.toLowerCase()) : '');
  }
  if (r.event === 'life' && a.k === 'change' && (a.times === 0 || m.player === 'eachPlayer')) return a.times === 0 ? 'If a player would gain life, that player gains no life instead' : null;
  if (r.event === 'mill' && a.k === 'change' && a.by !== 0 && typeof a.by === 'number') return 'If an opponent would mill one or more cards, they mill that many cards plus ' + num(a.by) + ' instead';
  if (r.event === 'enter' && a.k === 'moveInstead' && m.what !== undefined) return 'If ' + thing(m.what) + ' would enter and it wasn\'t cast, exile it instead';
  if (a.k === 'payToEnter') {
    const what = a.act === 'discard' ? w.a(a.filter) + ' card' : a.n === 1 ? w.a(a.filter) : num(a.n) + ' ' + w.many(a.filter);
    return 'If ~ would enter, ' + (a.may ? 'you may ' : '') + a.act + ' ' + what + " instead. If you do, put ~ onto the battlefield. If you don't, put it into its owner's graveyard";
  }
  return null;
}
