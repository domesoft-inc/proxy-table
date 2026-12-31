// Words for what the turn's log and the counts of a turn add to the IR (turnFacts.ts): conditions
// about this turn, limits on a triggered ability, the nth card drawn and loss of life, a mode list
// that leaves out what was chosen. explain.ts and explainTrigger.ts ask here; the words are the
// ones grammar/turnFacts.ts and grammar/triggerLimits.ts read back.
import type { AbilityOf, ConditionIR, ObjectFilter, Quantity, Ref, TriggerIR, TurnFactIR } from '../ir.js';
import { ORDINAL_WORDS } from './grammar/vocab.js';

const more = (n: [string, number] | undefined, one: string, many: string): string =>
  (n ? n[1] + (n[0] === '<=' ? ' or fewer ' : ' or more ') + many : one);

const ORDINALS = ORDINAL_WORDS;
export const ordinalWord = (n: number): string => ORDINALS[n - 1] ?? n + 'th';

/** "a player cast two or more spells last turn". */
export function lastTurnText(c: Extract<ConditionIR, { c: 'lastTurn' }>): string {
  const n = c.n === undefined ? null : c.n + ' or more ';
  return (c.who === 'you' ? 'you' : c.who === 'opponent' ? 'an opponent' : 'a player')
    + (c.what === 'lifeLost' ? ' lost ' + (n ?? '') + 'life' : c.what === 'spell' ? ' cast ' + (n === null ? 'a spell' : n + 'spells') : ' drew ' + (n === null ? 'a card' : n + 'cards')) + ' last turn';
}

/** The 'happened' conditions this package added, or null for the ones explain.ts words itself. */
export function happenedMoreText(c: Extract<ConditionIR, { c: 'happened' }>): string | null {
  const who = c.who === 'opponent' ? 'an opponent' : c.who === 'anyone' ? 'a player' : 'you';
  switch (c.what) {
    case 'cardDrawn': return (c.who === 'you' ? "you've drawn " : who + ' has drawn ') + more(c.n, 'a card', 'cards') + ' this turn';
    case 'sacrificed': {
      const noun = c.of === 'nontoken' ? 'nontoken permanent' : c.of ?? 'permanent';
      return who + ' sacrificed ' + more(c.n, (/^[aeiou]/.test(noun) ? 'an ' : 'a ') + noun, noun + 's') + ' this turn';
    }
    case 'tokenCreated': return who + ' created ' + more(c.n, 'a token', 'tokens') + ' this turn';
    case 'damageToOpponents': return who + ' dealt ' + (c.n ? c.n[1] + (c.n[0] === '<=' ? ' or less ' : ' or more ') : '') + 'damage to opponents this turn';
    case 'damageTaken': return who + (c.who === 'you' ? ' were' : ' was') + ' dealt ' + (c.n ? c.n[1] + (c.n[0] === '<=' ? ' or less ' : ' or more ') : '') + 'damage this turn';
    case 'cardLeftGraveyard': return more(c.n, 'a card', 'cards') + ' left ' + (c.who === 'you' ? 'your' : 'a') + ' graveyard this turn';
    case 'counterOnCreature': return who + ' put a counter on a creature this turn';
    case 'lifeLossTimes': return who + ' lost life ' + more(c.n, 'this turn', 'times this turn');
    default: return null;
  }
}

/** The amounts this package added, or null. */
export function happenedMoreAmount(q: Extract<Quantity, { happened: unknown }>): string | null {
  return q.happened === 'instantSorcerySpell' ? "the number of instant and sorcery spells you've cast this turn" : q.happened === 'playersAttacked' ? 'the number of opponents you attacked this turn'
    : q.happened === 'buriedUnplayed' ? 'the number of cards put into your graveyard from your hand or library this turn'
    : q.happened === 'cardLeftGraveyard' ? 'the number of cards that left your graveyard this turn'
    : q.happened === 'counterOnCreature' ? 'the number of times you put counters on a creature this turn'
    : q.happened === 'tokenCreated' ? 'the number of tokens you created this turn'
    : q.happened === 'cardDiscarded' ? "the number of cards you've discarded this turn"
    : q.happened === 'cardDrawn' ? 'the number of cards you drew this turn'
    : q.happened === 'sacrificed' ? 'the number of permanents you sacrificed this turn'
    : q.happened === 'damageToOpponents' ? 'the damage you dealt to opponents this turn'
    : q.happened === 'damageTaken' ? 'the damage you were dealt this turn'
    : q.happened === 'lifeLossTimes' ? 'the number of times you lost life this turn' : null;
}

/** "combat damage by ~ or a Dragon this turn". */
export const dealtByText = (fact: Extract<TurnFactIR, { k: 'wasDealtBy' }>, aFilter: (f: ObjectFilter) => string): string =>
  (fact.combat ? 'combat ' : '') + 'damage by ' + fact.by.map((f) => (f.nameIsSelf ? '~' : aFilter(f))).join(' or ') + ' this turn';

export function turnFactText(fact: TurnFactIR, refText: (r: Ref) => string, aFilter: (f: ObjectFilter) => string): string {
  const name = (r: Ref): string => (r.t === 'self' ? '~' : refText(r));
  switch (fact.k) {
    case 'dealtDamage':
      return ('filter' in fact.by ? aFilter(fact.by.filter) : name(fact.by)) + ' dealt ' + (fact.combat ? 'combat ' : '') + 'damage'
        + (fact.to === 'player' ? ' to a player' : fact.to === 'opponent' ? ' to an opponent' : '') + ' this turn';
    case 'wasDealtBy': return 'that player was dealt ' + dealtByText(fact, aFilter);
    case 'gotCounter': return 'a counter was put on ' + name(fact.what) + ' this turn';
    case 'inCombat':
      return name(fact.what) + (fact.as === 'blocker' ? ' blocked' : fact.as === 'blocked' ? ' was blocked' : ' was blocking or blocked') + ' this turn';
    case 'damagedIt': return name(fact.by) + ' dealt damage to ' + name(fact.what) + ' this turn';
    case 'enlisted': return name(fact.what) + ' enlisted a creature this combat';
    case 'exerted': return name(fact.what) + ' has been exerted this turn';
    case 'resolved': return 'this is the ' + ordinalWord(fact.nth) + (fact.also === undefined ? '' : ' or ' + ordinalWord(fact.also)) + ' time this ability has resolved this turn';
    case 'excessDamage':
      return aFilter(fact.types ? { types: fact.types } : {}) + (fact.controller === 'opponent' ? ' an opponent controlled' : fact.controller === 'you' ? ' you controlled' : '') + ' was dealt excess damage this turn';
  }
}

/** "This ability triggers only twice each turn." after the effect of a limited triggered ability (CR 603.2h); '' without a limit. */
export function limitSentence(limit: AbilityOf<'triggered'>['limit']): string {
  if (limit === undefined) return '';
  if (limit === 'oncePerTurn') return ' This ability triggers only once each turn.';
  const times = limit.perTurn === 1 ? 'once' : limit.perTurn === 2 ? 'twice' : limit.perTurn + ' times';
  return (limit.perOpponent ? ' For each opponent, this ability triggers only ' : ' This ability triggers only ') + times + ' each turn.';
}

/** The nth card drawn and the nth loss of life of a turn, or null for any other trigger. */
export function nthEventText(w: TriggerIR): string | null {
  if (w.nth === undefined) return null;
  const who = w.whose === 'opponent' ? 'an opponent' : w.whose === 'each' ? 'a player' : 'you';
  const s = w.whose === 'your' || w.whose === undefined ? '' : 's';
  if (w.ev === 'draws') return 'Whenever ' + who + ' draw' + s + (s === '' ? ' your ' : ' their ') + ordinalWord(w.nth) + ' card each turn';
  if (w.ev === 'losesLife') {
    return 'Whenever ' + who + ' lose' + s + ' life for the ' + ordinalWord(w.nth) + ' time '
      + (w.turn === 'theirs' ? 'during each of their turns' : w.turn === 'your' ? 'during each of your turns' : 'each turn');
  }
  if (w.ev === 'gainsLife' && w.nth === 1) return 'Whenever ' + who + ' gain' + s + ' life for the first time each turn';
  return null;
}

const THAN: Readonly<Record<string, string>> = { '>': 'greater than', '<': 'less than', '>=': 'greater than or equal to', '<=': 'less than or equal to' };

/** "its mana value is less than equipped creature's toughness": a stat of "it" against another amount; null for any other comparison. */
export function statCompareText(c: Extract<ConditionIR, { c: 'compare' }>, quantityText: (q: Quantity) => string): string | null {
  const a = c.a;
  const than = THAN[c.cmp];
  if (typeof a !== 'object' || !('stat' in a) || a.of.t !== 'it' || than === undefined) return null;
  return 'its ' + (a.stat === 'manaValue' ? 'mana value' : a.stat) + ' is ' + than + ' ' + quantityText(c.b);
}
