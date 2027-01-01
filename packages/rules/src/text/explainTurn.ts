// Words for what the turn's log and the counts of a turn add to the IR (turnFacts.ts): conditions
// about this turn, limits on a triggered ability, the nth card drawn and loss of life, a mode list
// that leaves out what was chosen. explain.ts and explainTrigger.ts ask here; the words are the
// ones grammar/turnFacts.ts and grammar/triggerLimits.ts read back.
import type { AbilityOf, ConditionIR, ObjectFilter, Quantity, Ref, TriggerIR, TurnFactIR } from '../ir.js';
import { COLOR_NAMES, ORDINAL_WORDS } from './grammar/vocab.js';

const more = (n: [string, number] | undefined, one: string, many: string): string =>
  (n ? n[1] + (n[0] === '<=' ? ' or fewer ' : ' or more ') + many : one);

const ORDINALS = ORDINAL_WORDS;
export const ordinalWord = (n: number): string => ORDINALS[n - 1] ?? n + 'th';

/** Numbers of permanents on the battlefield, exact numbers of yours, and the mana a spell was cast with (grammar/conditionBoard.ts); null for any other comparison. */
export function boardFactText(c: Extract<ConditionIR, { c: 'compare' }>, filterText: (f: ObjectFilter, plural?: boolean) => string): string | null {
  const { a, b, cmp } = c;
  if (typeof a !== 'object' || typeof b !== 'number') return null;
  if ('count' in a && a.count.zone === 'battlefield' && a.count.controller === undefined && !a.of) {
    const { zone: _z, ...f } = a.count;
    if (cmp === '=' && b === 0) return 'there are no ' + filterText(f, true) + ' on the battlefield';
    if (cmp === '>=') return 'there are ' + b + ' or more ' + filterText(f, true) + ' on the battlefield';
  }
  if ('lifeOf' in a && a.lifeOf === 'you' && cmp === '=') return 'you have exactly ' + b + ' life';
  if ('cards' in a && a.cards === 'hand' && a.of === 'you' && cmp === '=') return 'you have exactly ' + b + (b === 1 ? ' card' : ' cards') + ' in hand';
  if ('bound' in a && a.bound === 'castMana') return cmp === '=' && b === 0 ? 'no mana was spent to cast it' : cmp === '>=' ? b + ' or more mana was spent to cast it' : null;
  if ('spent' in a && a.spent === 'any' && a.of === 'source' && !a.from) return cmp === '=' && b === 0 ? 'no mana was spent to cast it' : cmp === '>=' && b > 1 ? b + ' or more mana was spent to cast it' : null;
  return null;
}

/** What a player did not do this turn: "that player didn't cast a spell this turn"; null for what explain.ts words itself. */
export function notDoneText(c: Extract<ConditionIR, { c: 'happened' }>): string | null {
  if (c.n || (c.who !== 'thatPlayer' && c.who !== 'you')) return null;
  const did = c.what === 'spell' && c.who === 'thatPlayer' ? 'cast a spell' : c.what === 'noncreatureSpell' && c.who === 'thatPlayer' ? 'cast a noncreature spell' : c.what === 'instantSorcerySpell' ? 'cast an instant or sorcery spell'
    : c.what === 'lifeLost' ? 'lose life' : c.what === 'lifeGained' ? 'gain life' : c.what === 'attack' ? 'attack' : null;
  if (c.who === 'you' && (c.what === 'spellFromHand' || c.what === 'spellFromExile' || c.what === 'spellFromElsewhere')) return "you haven't cast a spell " + CAST_FROM[c.what] + ' this turn';
  return did === null ? null : (c.who === 'you' ? 'you' : 'that player') + " didn't " + did + ' this turn';
}

/** "a player cast two or more spells last turn". */
export function lastTurnText(c: Extract<ConditionIR, { c: 'lastTurn' }>): string {
  const n = c.n === undefined ? null : c.n + ' or more ';
  if (c.what === 'creatureEntered') return 'you had ' + (n === null ? 'another creature' : n + 'other creatures') + ' enter under your control last turn';
  return (c.who === 'you' ? 'you' : c.who === 'opponent' ? 'an opponent' : 'a player')
    + (c.what === 'noncombatDamage' ? ' was dealt ' + (n ?? '') + 'noncombat damage' : c.what === 'lifeLost' ? ' lost ' + (n ?? '') + 'life' : c.what === 'spell' ? ' cast ' + (n === null ? 'a spell' : n + 'spells') : ' drew ' + (n === null ? 'a card' : n + 'cards')) + ' last turn';
}

const CAST_FROM = { spellFromHand: 'from your hand', spellFromExile: 'from exile', spellFromElsewhere: 'from anywhere other than your hand' } as const;
/** The 'happened' conditions this package added, or null for the ones explain.ts words itself. */
export function happenedMoreText(c: Extract<ConditionIR, { c: 'happened' }>): string | null {
  const who = c.who === 'opponent' ? 'an opponent' : c.who === 'anyone' ? 'a player' : 'you';
  switch (c.what) {
    case 'cardDrawn': return (c.who === 'you' ? "you've drawn " : who + ' has drawn ') + more(c.n, 'a card', 'cards') + ' this turn';
    case 'sacrificed': {
      const noun = c.of === 'nontoken' ? 'nontoken permanent' : c.of ?? 'permanent';
      return who + ' sacrificed ' + more(c.n, (/^[aeiou]/.test(noun) ? 'an ' : 'a ') + noun, noun + 's') + ' this turn';
    }
    case 'cardExiled': return 'one or more cards were put into exile this turn';
    case 'creatureAttacked': return more(c.n, 'a creature', 'creatures') + ' attacked this turn';
    case 'dieRolled': return "you've rolled " + more(c.n, 'a die', 'dice') + ' this turn';
    case 'sixRolled': return "you've rolled " + more(c.n, 'a 6', '6s') + ' this turn';
    case 'cardBuried': return (c.who === 'you' ? 'you' : c.who === 'opponent' ? 'an opponent' : 'a player') + ' had ' + (c.n?.[1] ?? 1) + ' or more cards put into ' + (c.who === 'you' ? 'your' : 'their') + ' graveyard from anywhere this turn';
    case 'hurtByCreatures': return (c.who === 'you' ? "you've" : 'a player has') + ' been dealt damage by ' + (c.n?.[1] ?? 1) + ' or more creatures this turn';
    case 'creatureCardBuried': return more(c.n, 'a creature card was', 'creature cards were') + ' put into ' + (c.who === 'you' ? 'your graveyard' : c.n ? 'graveyards' : 'a graveyard') + ' from anywhere this turn';
    case 'spellFromHand': case 'spellFromExile': case 'spellFromElsewhere': return (c.who === 'you' ? "you've" : who + ' has') + ' cast ' + more(c.n, 'a spell', 'spells') + ' ' + CAST_FROM[c.what] + ' this turn';
    case 'descended': return 'a permanent card was put into your graveyard this turn';
    case 'landFromExile': return 'you have played a land from exile this turn';
    case 'landFromElsewhere': return 'you have played a land this turn from anywhere other than your hand';
    case 'plusOnYours': return 'a +1/+1 counter was put on a permanent under your control this turn';
    case 'leftBattlefield': return 'a permanent ' + (c.who === 'you' ? 'you controlled ' : '') + 'left the battlefield this turn';
    case 'surveilled': case 'scriedOrSurveilled': return (c.who === 'you' ? "you've " : who + ' has ') + (c.what === 'surveilled' ? '' : 'scried or ') + 'surveilled ' + more(c.n, '', 'times ').trim() + (c.n ? ' ' : '') + 'this turn';
    case 'loyaltyActivated': return (c.who === 'you' ? "you've" : who + ' has') + ' activated ' + more(c.n, 'a loyalty ability', 'loyalty abilities') + ' of a planeswalker this turn';
    case 'crime': return (c.who === 'you' ? "you've" : who + ' has') + ' committed ' + more(c.n, 'a crime', 'crimes') + ' this turn';
    case 'artifactOrCreatureSacrificed': return who + ' sacrificed ' + more(c.n, 'an artifact or creature', 'artifacts or creatures') + ' this turn';
    case 'tokenCreated': return who + ' created ' + more(c.n, 'a token', 'tokens') + ' this turn';
    case 'damageToOpponents': return who + ' dealt ' + (c.n ? c.n[1] + (c.n[0] === '<=' ? ' or less ' : ' or more ') : '') + 'damage to opponents this turn';
    case 'noncombatTaken': return who + (c.who === 'you' ? ' were' : ' was') + ' dealt noncombat damage this turn';
    case 'damageTaken': return who + (c.who === 'you' ? ' were' : ' was') + ' dealt ' + (c.n ? c.n[1] + (c.n[0] === '<=' ? ' or less ' : ' or more ') : '') + 'damage this turn';
    case 'cardLeftGraveyard': return more(c.n, 'a card', 'cards') + ' left ' + (c.who === 'you' ? 'your' : 'a') + ' graveyard this turn';
    case 'energySpent': return "you've paid or lost " + (c.n?.[1] ?? 1) + ' or more {E} this turn';
    case 'plusOnCreatures': return who + (c.who === 'you' ? '\'ve' : ' has') + ' put one or more +1/+1 counters on a creature this turn';
    case 'counterOnCreature': return who + ' put a counter on a creature this turn';
    case 'lifeLossTimes': return who + ' lost life ' + more(c.n, 'this turn', 'times this turn');
    default: return null;
  }
}

/** The amounts this package added, or null. */
export function happenedMoreAmount(q: Extract<Quantity, { happened: unknown }>): string | null {
  if ((q.happened === 'spell' || q.happened === 'noncreatureSpell') && q.who === 'thatPlayer') return 'the number of ' + (q.happened === 'spell' ? 'spells' : 'noncreature spells') + ' that player has cast this turn';
  if ((q.happened === 'spellFromHand' || q.happened === 'spellFromExile' || q.happened === 'spellFromElsewhere') && q.who === 'you') return "the number of spells you've cast " + CAST_FROM[q.happened] + ' this turn';
  if (q.happened === 'noncreatureSpell' && q.who === 'you') return "the number of noncreature spells you've cast this turn";
  return q.happened === 'instantSorcerySpell' ? "the number of instant and sorcery spells you've cast this turn" : q.happened === 'playersAttacked' ? 'the number of opponents you attacked this turn'
    : q.happened === 'creatureCardBuried' ? 'the number of creature cards put into ' + (q.who === 'you' ? 'your graveyard' : 'graveyards') + ' from anywhere this turn'
    : q.happened === 'cardBuried' ? 'the number of cards put into ' + (q.who === 'you' ? 'your' : q.who === 'enchantedPlayer' ? "enchanted player's" : "that player's") + ' graveyard from anywhere this turn'
    : q.happened === 'buriedUnplayed' ? 'the number of cards put into your graveyard from your hand or library this turn'
    : q.happened === 'cardLeftGraveyard' ? 'the number of cards that left your graveyard this turn'
    : q.happened === 'counterOnCreature' ? 'the number of times you put counters on a creature this turn'
    : q.happened === 'surveilled' || q.happened === 'scriedOrSurveilled' ? 'the number of times you ' + (q.happened === 'surveilled' ? '' : 'scried or ') + 'surveilled this turn'
    : q.happened === 'crime' ? 'the number of crimes you committed this turn'
    : q.happened === 'artifactOrCreatureSacrificed' ? 'the number of artifacts and creatures ' + (q.who === 'you' ? 'you' : q.who === 'thatPlayer' ? 'that player' : 'players') + ' sacrificed this turn'
    : q.happened === 'energySpent' ? "the amount of {E} you've paid or lost this turn"
    : q.happened === 'tokenCreated' ? 'the number of tokens you created this turn'
    : q.happened === 'cardDiscarded' ? q.who === 'thatPlayer' ? 'the number of cards that player discarded this turn' : "the number of cards you've discarded this turn"
    : q.happened === 'cardDrawn' ? 'the number of cards ' + (q.who === 'thatPlayer' ? 'that player' : 'you') + ' drew this turn'
    : q.happened === 'sacrificed' ? 'the number of permanents ' + (q.who === 'anyone' ? '' : 'you ') + 'sacrificed this turn'
    : q.happened === 'damageToOpponents' ? 'the damage you dealt to opponents this turn'
    : q.happened === 'noncombatTaken' ? 'the total amount of noncombat damage dealt to ' + (q.who === 'opponents' ? 'your opponents' : 'you') + ' this turn'
    : q.happened === 'damageTaken' ? 'the damage you were dealt this turn'
    : q.happened === 'lifeLossTimes' ? 'the number of times you lost life this turn' : null;
}

/** "combat damage by ~ or a Dragon this turn". */
export const dealtByText = (fact: Extract<TurnFactIR, { k: 'wasDealtBy' }>, aFilter: (f: ObjectFilter) => string): string =>
  (fact.combat ? 'combat ' : '') + 'damage' + (fact.by.some((f) => Object.keys(f).length === 0) ? '' : ' by ' + fact.by.map((f) => (f.nameIsSelf ? '~' : aFilter(f))).join(' or ')) + ' this turn';

export function turnFactText(fact: TurnFactIR, refText: (r: Ref) => string, aFilter: (f: ObjectFilter) => string): string {
  const name = (r: Ref): string => (r.t === 'self' ? '~' : refText(r));
  switch (fact.k) {
    case 'dealtDamage':
      return ('filter' in fact.by ? aFilter(fact.by.filter) : name(fact.by)) + ' dealt ' + (fact.combat ? 'combat ' : '') + 'damage'
        + (fact.to === 'player' ? ' to a player' : fact.to === 'opponent' ? ' to an opponent' : '') + ' this turn';
    case 'wasDealtBy': return 'that player was dealt ' + dealtByText(fact, aFilter);
    case 'dealtEver': return name(fact.by) + ' has dealt ' + (fact.combat ? 'combat ' : '') + 'damage since it entered';
    case 'gotCounter': return fact.plusByYou ? "you've put one or more +1/+1 counters on " + name(fact.what) + ' this turn' : 'a counter was put on ' + name(fact.what) + ' this turn';
    case 'inCombat':
      return name(fact.what) + (fact.as === 'blocker' ? ' blocked' : fact.as === 'blocked' ? ' was blocked' : ' was blocking or blocked') + ' this turn';
    case 'fought': return name(fact.what) + (fact.as === 'attacker' ? ' attacked' : ' attacked or blocked') + ' this combat';
    case 'damagedIt': return name(fact.by) + ' dealt damage to ' + name(fact.what) + ' this turn';
    case 'enlisted': return name(fact.what) + ' enlisted a creature this combat';
    case 'sourceDealt': return 'a source you controlled dealt ' + fact.n + ' or more damage this turn';
    case 'began': return fact.was === 'untapped' ? name(fact.what) + ' started the turn untapped' : fact.was === 'monarch' ? 'you were the monarch as the turn began' : 'you had no cards in hand at the beginning of this turn';
    case 'foughtSince': return name(fact.what) + (fact.as === 'any' ? ' attacked or blocked' : ' has blocked or been blocked') + ' since your last upkeep';
    case 'hurtSince': return "you've been dealt combat damage since your last turn";
    case 'hitCreature': return fact.combat ? name(fact.by) + ' dealt combat damage to a creature this turn' : name(fact.by) + ' dealt damage to another creature this turn';
    case 'attackedOrBlocked': return name(fact.what) + ' attacked or blocked this turn';
    case 'attackedLastTurn': return name(fact.what) + " attacked during its controller's last turn";
    case 'wasHurt': return name(fact.what) + ' was dealt damage this turn';
    case 'colorDealt': return COLOR_NAMES[fact.color] + ' sources you controlled dealt ' + fact.n + ' or more noncombat damage this turn';
    case 'addedMana': return 'you added mana with this ability this turn';
    case 'exerted': return name(fact.what) + ' has been exerted this turn';
    case 'activated': return 'this ability has been activated ' + fact.n + ' or more times this turn';
    case 'resolved': return 'this is the ' + ordinalWord(fact.nth) + (fact.also === undefined ? '' : ' or ' + ordinalWord(fact.also)) + ' time this ability has resolved this turn';
    case 'excessDamage':
      if (fact.of) return name(fact.of) + ' was dealt excess damage this turn';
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

/** What happened this turn, of an amount or a condition that counts events (ir.ts turnEvents): "you cycled a card". */
export function turnEventsText(w: TriggerIR, filterText: (f: ObjectFilter, many?: boolean) => string): string {
  switch (w.ev) {
    case 'discards': return 'you cycled a card';
    case 'countersPut': return 'you put a counter on ~';
    case 'facesDilemma': return 'you faced a dilemma';
    case 'leavesGraveyard': return 'a ' + filterText(w.filter ?? {}) + ' card left your graveyard';
    case 'dealsDamage': return 'the permanent this is attached to dealt combat damage to a creature';
    default: return 'that happened';
  }
}
