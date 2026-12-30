// The ability IR back to canonical English (docs/RULES-ENGINE.md section 3.2, step 7), for confirm
// prompts, the "Engine reads:" panel and the round-trip tests: compile(explain(ir)) gives ir back
// (spans aside) for everything the compiler produces. "~" stands for the card.
import { enterChoiceText } from './enterChoice.js';
import type { ReplaceWords } from './explainReplace.js';
import { replaceStep, replacementMore } from './explainReplace.js';
import type { Color, CostSymbol, ManaChoice } from '@proxytable/shared';
import { triggerWords } from './explainTrigger.js';
import { happenedMoreAmount, happenedMoreText, limitSentence, statCompareText, turnFactText } from './explainTurn.js';
import type {
  AbilityIR, ConditionIR, CostIR, CostPart, EffectIR, ObjectFilter, PlayerRef, Quantity, Ref, ReplacementIR, RuleModIR, StaticIR, StepIR, TokenSpec, TriggerIR,
} from '../ir.js';
import { KEYWORDS } from '../keywords.js';
import { moreAdjectives, moreSuffixes } from './explainMore.js';
import { chanceCondition, chanceEach, chanceQuantity, chanceStep } from './explainChance.js';
import { chosenVerbText, lookText, revealUntilText, wideChoiceText, wideSearchText } from './explainLibrary.js';
import { bareVerb, becomeModText, becomeText } from './explainBecome.js';
import { skipRuleText, turnStepText } from './explainTurns.js';
import type { Step } from '../state.js';
import { DURATION_WORDS } from './grammar/duration.js';
import { duringText } from './grammar/activateOnly.js';
import { PLAYER_WORDS } from './grammar/player.js';
import { COLOR_NAMES } from './grammar/vocab.js';
import { copySpellText, exceptText } from './explainCopies.js';

const NUMBER_NAMES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const article = (w: string): string => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;

const PLURALS: Readonly<Record<string, string>> = {
  Elf: 'Elves', Dwarf: 'Dwarves', Wolf: 'Wolves', Werewolf: 'Werewolves', Ally: 'Allies', Mouse: 'Mice', Ox: 'Oxen', Sphinx: 'Sphinxes', Fox: 'Foxes',
  Fish: 'Fish', Merfolk: 'Merfolk', Treefolk: 'Treefolk', Plains: 'Plains', sorcery: 'sorceries', Djinn: 'Djinn',
};
const plural = (w: string): string => PLURALS[w] ?? (/(?:s|x|ch|sh)$/.test(w) ? w + 'es' : w + 's');

/** A cost symbol as written: {2}, {G}, {W/U}, {G/P}, {X}. */
export function symbolText(s: CostSymbol): string {
  switch (s.kind) {
    case 'generic': return '{' + s.n + '}';
    case 'color': return '{' + s.c + '}';
    case 'colorless': return '{C}';
    case 'snow': return '{S}';
    case 'x': return '{X}';
    case 'hybrid': return '{' + s.options.join('/') + '}';
    case 'phyrexian': return s.c ? '{' + s.c + '/P}' : s.options ? '{' + [...s.options, 'P'].join('/') + '}' : '{P}';
  }
}

function list(items: readonly string[], joiner: 'or' | 'and'): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return items[0] + ' ' + joiner + ' ' + items[1];
  return items.slice(0, -1).join(', ') + ', ' + joiner + ' ' + items[items.length - 1];
}

// ---------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------

function nounOf(f: ObjectFilter, many: boolean): string {
  if (f.allTypes || f.allSubtypes) {
    // Both at once: "artifact creature", "Human Soldier".
    const words = [...(f.allSubtypes ?? []), ...(f.subtypes ?? []), ...(f.allTypes ?? []), ...(f.types ?? [])];
    const last = words.length - 1;
    const tail = f.zone === 'stack' ? ' spell' + (many ? 's' : '') : f.token === true ? ' token' + (many ? 's' : '') : '';
    return words.map((w, i) => (i === last && many && tail === '' ? plural(w) : w)).join(' ') + tail;
  }
  const types = f.types ?? [];
  const subs = f.subtypes ?? [];
  if (permanentCard(f) && f.zone !== 'stack' && f.token !== true) {
    const words = types.length > 0 || subs.length > 0 ? nounOf({ types, subtypes: subs, zone: 'hand' }, false).replace(/ cards?$/, '') + ' ' : '';
    return words + 'permanent ' + (many ? 'cards' : 'card');
  }
  const kind = f.zone === 'stack' ? 'spell' : f.token === true ? 'token' : null;
  const pl = (w: string): string => (many ? plural(w) : w);
  let head: string;
  if (types.length > 0 && subs.length === 1) head = subs[0] + ' ' + (kind ? list(types, 'or') : list(types.map(pl), many ? 'and' : 'or'));
  else if (types.length > 0) head = kind ? list(types, 'or') : list(types.map(pl), many ? 'and' : 'or');
  else if (subs.length > 0) head = kind ? list(subs, 'or') : list(subs.map(pl), many ? 'and' : 'or');
  else head = kind ? '' : f.zone === 'battlefield' || (f.zone === undefined && f.controller !== undefined) ? pl('permanent') : pl('card');
  if (types.length > 0 && subs.length > 1) head = list(subs.map(pl), 'or') + ' ' + head;
  if (kind) head = (head === '' ? '' : head + ' ') + pl(kind);
  else if (f.zone === 'battlefield' && (types.length > 0 || subs.length > 0)) head += ' ' + pl('permanent');
  return head.trim();
}

/** "Permanent card": no instant and no sorcery (grammar/filter.ts). */
const permanentCard = (f: ObjectFilter): boolean => f.not?.types !== undefined && f.not.types.includes('instant') && f.not.types.includes('sorcery');

function adjectives(f: ObjectFilter): string[] {
  const out: string[] = [];
  if (f.tapped === true) out.push('tapped');
  if (f.tapped === false) out.push('untapped');
  if (f.blocked === false) out.push('unblocked');
  if (f.attacking) out.push('attacking');
  if (f.blocking) out.push('blocking');
  if (f.token === false) out.push('nontoken');
  if (f.commander) out.push('commander');
  // CR 700.6: the three kinds together are called historic.
  if (f.anyOf && JSON.stringify(f.anyOf) === HISTORIC) out.push('historic');
  for (const s of f.supertypes ?? []) out.push(s);
  for (const c of f.colors ?? []) out.push(COLOR_NAMES[c]);
  if (f.colorless) out.push('colorless');
  out.push(...moreAdjectives(f.anyOf && JSON.stringify(f.anyOf) === HISTORIC ? { ...f, anyOf: undefined } : f));
  // "Nonartifact, nonblack": exclusions of two kinds are kept as anyOf inside not (filter.ts addNot).
  for (const n of f.not ? [f.not, ...(f.not.anyOf ?? [])] : []) {
    // ("Permanent card" says both for a card or a permanent, nounOf; a spell keeps them: "noninstant, nonsorcery spells".)
    for (const t of n.types ?? []) if (!(permanentCard(f) && f.zone !== 'stack' && (t === 'instant' || t === 'sorcery'))) out.push('non' + t);
    for (const s of n.supertypes ?? []) out.push('non' + s);
    for (const c of n.colors ?? []) out.push('non' + COLOR_NAMES[c]);
    for (const s of n.subtypes ?? []) out.push('non-' + s);
  }
  return out;
}

const CMP_WORDS: Readonly<Record<string, string>> = { '>=': ' or greater', '<=': ' or less', '=': '' };

function suffixes(f: ObjectFilter, many: boolean): string[] {
  const out: string[] = [];
  if (f.controller === 'you' && f.zone !== 'graveyard' && f.zone !== 'hand') out.push(f.zone === 'exile' && !f.linkedTo ? 'you own in exile' : 'you control');
  if (f.owner === 'you' && f.controller === undefined && !f.commander) out.push('you own');
  if (f.not?.attached === 'enchanted') out.push("that aren't enchanted");
  if (f.onSource) out.push('attached to ~');
  if (f.attackingYou) out.push('attacking you');
  if (f.onCreature) out.push("that's attached to a creature");
  if (f.targetsYou) out.push('that targets you');
  if (f.pairedWithSource) out.push('paired by ~');
  if (f.crewedSource) out.push('that crewed ~ this turn');
  if (f.unpaired) out.push("that isn't paired");
  if (f.noManaSpent) out.push('that no mana was spent to cast');
  if (f.notFromHand) out.push("that wasn't cast from its owner's hand");
  if (f.controller === 'opponent') out.push(many ? 'your opponents control' : 'an opponent controls');
  if (f.controller === 'defendingPlayer') out.push('defending player controls');
  if (f.controller === 'thatPlayer' || f.controller === 'controllerOfIt') out.push('that player controls');
  if (f.power) out.push('with power ' + f.power[1] + (CMP_WORDS[f.power[0]] ?? ''));
  if (f.toughness) out.push('with toughness ' + f.toughness[1] + (CMP_WORDS[f.toughness[0]] ?? ''));
  if (f.mvWithinIt) out.push('with mana value no more than the entering permanent');
  if (f.unlikeYourAuras) out.push('with a name unlike each Aura you control');
  if (f.typeOfExiled) out.push('that share a card type with the exiled card');
  if (f.mvWithinSourcePower) out.push("with mana value no more than its own power");
  if (f.manaValue) out.push('with mana value ' + f.manaValue[1] + (CMP_WORDS[f.manaValue[0]] ?? ''));
  if (f.keyword) out.push('with ' + KEYWORDS[f.keyword].name.toLowerCase());
  if (f.not?.keyword) out.push('without ' + KEYWORDS[f.not.keyword].name.toLowerCase());
  if (f.not?.counters) out.push('without ' + article(f.not.counters.kind) + ' counter on ' + (many ? 'them' : 'it'));
  if (f.zone === 'graveyard') out.push(f.controller === 'you' ? 'in your graveyard' : 'in a graveyard');
  if (f.zone === 'hand' && f.controller === 'you') out.push('in your hand');
  if (f.name !== undefined) out.push('named ' + f.name);
  out.push(...moreSuffixes(f, many, refText));
  return out;
}

const HISTORIC = JSON.stringify([{ supertypes: ['legendary'] }, { types: ['artifact'] }, { subtypes: ['Saga'] }]);

/** "nontoken creature an opponent controls"; with many, "nontoken creatures your opponents control". */
export function filterText(f: ObjectFilter, many = false): string {
  if (f.nameIsSelf) return '~';
  return [...(f.other ? [many ? 'other' : 'another'] : []), ...adjectives(f), nounOf(f, many), ...suffixes(f.anyOf && JSON.stringify(f.anyOf) === HISTORIC ? { ...f, anyOf: undefined } : f, many)].join(' ');
}

/** "a creature", "another Soldier you control", "an artifact". */
function aFilter(f: ObjectFilter): string {
  const t = filterText(f, false);
  return f.other || f.nameIsSelf ? t : article(t);
}

// ---------------------------------------------------------------------------------------------
// Quantities, references, players
// ---------------------------------------------------------------------------------------------

function refText(r: Ref): string {
  switch (r.t) {
    case 'self': return '~';
    case 'it': return r.noun ? 'that ' + r.noun : r.itself ? 'itself' : 'it';
    case 'target': return r.req.text;
    // A whole graveyard (grammar/zoneMove.ts).
    case 'each': return r.by?.t === 'target' ? 'each ' + filterText(r.filter) + ' ' + r.by.req.text + ' controls' : r.of?.t === 'target' ? r.of.req.text + "'s graveyard" : 'each ' + filterText(r.filter).replace(/^another /, 'other ');
    case 'enchanted': return 'enchanted ' + (r.noun ?? 'creature');
    case 'equipped': return 'equipped creature';
    case 'player': return PLAYER_WORDS[r.p];
    case 'attackedBySelf': return "the player or planeswalker it's attacking";
    case 'bound': return r.name === 'player' ? 'that player' : r.name === 'targeter' ? 'that spell or ability' : r.name === 'tapped' ? 'the tapped creature' : r.name === 'setOff' ? 'that ability' : 'it';
    case 'oneOf': return 'one of them';
    case 'result': return 'each ' + resultNoun(r.of, r.only, false) + ' this way' + (r.yours ? ' from your graveyard' : '');
    // "the exiled card", "a creature card with mana value X or less exiled with ~", "the chosen creature" (CR 607.2).
    case 'linked':
      if (r.key === 'chosen') return 'the chosen creature';
      if (r.only === undefined && r.mvX === undefined) return 'the exiled card';
      return article(r.only ? filterText({ ...r.only, zone: 'exile' }, false) : 'card') + (r.mvX ? ' with mana value X' + (r.mvX === '<=' ? ' or less' : r.mvX === '>=' ? ' or greater' : '') : '') + ' exiled with ~';
  }
}

const isNum = (q: Quantity): q is number => typeof q === 'number';

const RESULT_WORDS: Readonly<Record<string, string>> = {
  destroyed: 'destroyed', sacrificed: 'sacrificed', discarded: 'discarded', countered: 'countered', exiled: 'exiled', milled: 'milled',
  returned: "returned to its owner's hand", tapped: 'tapped', untapped: 'untapped', died: 'that died',
};
/** "creature sacrificed", "cards discarded": what "this way" is said of. */
function resultNoun(of: string, f: ObjectFilter | undefined, many: boolean): string {
  const bare = of === 'discarded' || of === 'milled' ? 'card' : of === 'countered' ? 'spell' : 'permanent';
  const { zone: _z, ...rest } = f ?? {};
  const noun = Object.keys(rest).length === 0 ? bare + (many ? 's' : '') : filterText(rest as ObjectFilter, many) + (bare === 'card' && !/\bcards?$/.test(filterText(rest as ObjectFilter, many)) ? (many ? ' cards' : ' card') : '');
  return noun + ' ' + (RESULT_WORDS[of] ?? of);
}
/** A result that is an amount, in words; null for one that counts objects. */
function resultAmountText(of: string): string | null {
  return of === 'lifeGained' ? 'the life gained this way' : of === 'lifeLost' ? 'the life lost this way' : of === 'countersRemoved' ? 'the number of counters removed this way'
    : of === 'damage' ? 'the damage dealt this way' : of === 'excess' ? 'the excess damage dealt this way' : null;
}

/** A quantity that an instruction writes as X and defines afterwards (", where X is ..."); set by amountText and ptText. */
let pendingX: Quantity | null = null;

/** A quantity in words, as "where X is ..." and "equal to ..." name it. */
function quantityText(q: Quantity): string {
  if (isNum(q)) return String(q);
  if ('x' in q) return 'X';
  if ('bound' in q) return chanceQuantity(q) ?? 'that many';
  if ('count' in q) return 'the number of ' + (q.distinct ? 'differently named ' : '') + filterText(q.count, true) + (q.of ? (q.of.t === 'target' && q.of.req.max > 1 ? ' controlled by any number of target opponents' : ' target player controls') : '');
  if ('stat' in q) {
    if (q.of.t === 'result' && q.of.of === 'exiled') return 'the ' + (q.stat === 'manaValue' ? 'mana value' : q.stat) + ' of the exiled card';
    const owner = q.of.t === 'self' ? "~'s" : q.of.t === 'enchanted' ? 'enchanted ' + (q.of.noun ?? 'creature') + "'s" : q.of.t === 'equipped' ? "equipped creature's" : q.of.t === 'bound' && q.of.name === 'sacrificed' ? "the sacrificed permanent's"
      // An earlier target named again ("that creature's power", settleThat.ts): by its noun, so that it is not taken for the thing before.
      : q.of.t === 'target' && q.of.req.what === 'object' && q.of.req.filter?.types?.length === 1 ? 'that ' + q.of.req.filter.types[0] + "'s" : 'its';
    return owner + ' ' + (q.stat === 'manaValue' ? 'mana value' : q.stat);
  }
  if ('commanderValue' in q) return 'the greatest mana value among your commanders';
  if ('total' in q) return (q.greatest ? 'the greatest ' : 'the total ') + (q.total === 'manaValue' ? 'mana value' : q.total) + (q.greatest ? ' among ' : ' of ') + filterText(q.of, true);
  if ('lifeOf' in q) return q.lifeOf === 'you' ? 'your life total' : "that player's life total";
  if ('colorsOf' in q) return 'the number of ' + (q.colorsOf.t === 'self' ? "~'s" : 'its') + ' colors';
  if ('stillExiled' in q) return 'the number of those cards that are still exiled';
  if ('countersAmong' in q) return 'the number of ' + q.kind + ' counters on ' + filterText(q.countersAmong, true);
  if ('countersOn' in q) return 'the number of ' + (q.kind === '*' ? '' : q.kind + ' ') + 'counters on ' + (q.countersOn.t === 'self' ? '~' : 'it');
  if ('devotion' in q) return 'your devotion to ' + COLOR_NAMES[q.devotion];
  if ('artifactManaSpent' in q) return 'the amount of mana from artifact sources spent to cast it';
  if ('timesPaid' in q) return 'the number of times it was kicked';
  if ('commanderCasts' in q) return "the number of times you've cast your commander from the command zone this game";
  if ('half' in q) return 'half ' + quantityText(q.half) + ', rounded ' + (q.up ? 'up' : 'down');
  if ('minus' in q && !isNum(q.minus[1]) && 'times' in q.minus[1] && q.minus[1].times === -1) return quantityText(q.minus[0]) + ' plus ' + quantityText(q.minus[1].of);
  if ('minus' in q) return quantityText(q.minus[0]) + (isNum(q.minus[1]) && q.minus[1] < 0 ? ' plus ' + (0 - q.minus[1]) : ' minus ' + quantityText(q.minus[1]));
  if ('opponentsWhoCouldNot' in q) return 'the number of opponents who could not';
  if ('commanderColors' in q) return "the number of colors in your commanders' color identity";
  if ('playersShortHanded' in q) return 'the number of opponents who have ' + q.playersShortHanded + ' or fewer cards in hand';
  if ('aurasItHad' in q) return 'the number of Auras you controlled that were attached to it';
  if ('playersPoisoned' in q) return 'the number of opponents who have ' + q.playersPoisoned + ' or more poison counters';
  if ('poisonOf' in q) return 'the number of poison counters that player has';
  if ('poisonShortOf' in q) return 'as many as that player is short of ' + q.poisonShortOf;
  if ('poisonOnOpponents' in q) return 'the number of poison counters your opponents have';
  if ('distinctNames' in q) return 'the number of different names among ' + filterText(q.distinctNames, true);
  if ('cardTypesIn' in q) return 'the number of card types among cards in ' + (q.cardTypesIn === 'you' ? 'your graveyard' : q.cardTypesIn === 'opponents' ? "your opponents' graveyards" : 'all graveyards');
  if ('players' in q) return q.players === 'opponents' ? 'the number of opponents you have' : 'the number of players being attacked';
  if ('spent' in q) return 'the amount of ' + (q.spent === 'any' ? 'mana' : '{' + q.spent + '}') + spentOn(q.of);
  if ('cards' in q) return 'the number of cards in your ' + q.cards;
  if ('result' in q) return resultAmountText(q.result) ?? 'the number of ' + resultNoun(q.result, q.filter, true) + ' this way';
  if ('happened' in q) {
    if (q.who === 'opponents') return 'life your opponents have lost this turn';
    const moreWords = happenedMoreAmount(q);
    if (moreWords !== null) return moreWords;
    if (q.happened === 'toughnessDied') return 'the total toughness of creatures that died this turn';
    if (q.happened === 'toYourYard') return 'the number of creatures put into your graveyard from the battlefield this turn';
    return q.happened === 'creatureDied' ? (q.who === 'you' ? 'the number of creatures you controlled that died this turn' : 'the number of creatures that died this turn')
      : q.happened === 'lifeGained' ? 'the life you gained this turn' : q.happened === 'lifeLost' ? 'the life you lost this turn' : "the number of spells you've cast this turn";
  }
  return 'X';
}

/** " spent to cast it", " spent to activate this ability" (Quantity spent, ConditionIR spentFrom). */
const spentOn = (of: 'this' | 'source'): string => (of === 'this' ? ' spent to activate this ability' : ' spent to cast it');

/** "two", "X"; for a count of things. */
function amountText(q: Quantity): string {
  if (isNum(q)) return String(q);
  if ('x' in q) return 'X';
  const flips = chanceEach(q);
  if (flips) return flips.n;
  if ('bound' in q) return q.bound === 'castWords' ? '1' : 'that many';
  if ('count' in q || 'players' in q || 'poisonOnOpponents' in q || 'poisonOf' in q || 'commanderColors' in q || 'opponentsWhoCouldNot' in q || 'cardTypesIn' in q || 'distinctNames' in q || 'spent' in q || 'colorsOf' in q || 'stillExiled' in q) return '1';
  if ('times' in q && perCastWord(q) && q.times > 0) return String(q.times);
  if ('times' in q && !isNum(q.of) && 'stillExiled' in q.of && q.times > 0) return String(q.times);
  if ('times' in q && !isNum(q.of) && 'count' in q.of && q.times > 0) return String(q.times);
  if ('result' in q && forEachResult(q) !== null) return '1';
  if ('times' in q && !isNum(q.of) && 'result' in q.of && forEachResult(q.of) !== null && q.times > 0) return String(q.times);
  pendingX = q;
  return 'X';
}

/** An amount for each word of power of the spell that was cast, one or several (quantity.ts CAST_WORDS). */
function perCastWord(q: Quantity): boolean {
  const each = !isNum(q) && 'times' in q ? q.of : q;
  return !isNum(each) && 'bound' in each && each.bound === 'castWords';
}

/** What follows the amount: " for each Soldier you control", " equal to ~'s power". */
function amountTail(q: Quantity): string {
  const flips = chanceEach(q);
  if (flips) return flips.tail;
  if (perCastWord(q)) return ' for each word of power used to cast it';
  if (isNum(q) || 'x' in q || 'bound' in q) return '';
  if ('count' in q) return ' for each ' + filterText(q.count) + (q.of ? (q.of.t === 'target' && q.of.req.max > 1 ? ' controlled by any number of target opponents' : ' target player controls') : '');
  if ('poisonOnOpponents' in q) return ' for each poison counter your opponents have';
  if ('poisonOf' in q) return ' for each poison counter that player has';
  if ('opponentsWhoCouldNot' in q) return " for each opponent who can't";
  if ('playersShortHanded' in q) return ' for each opponent who has ' + q.playersShortHanded + ' or fewer cards in hand';
  if ('aurasItHad' in q) return ' for each Aura you controlled that was attached to it';
  if ('players' in q) return q.players === 'opponents' ? ' for each opponent you have' : ' for each player being attacked';
  if ('colorsOf' in q) return ' for each of ' + (q.colorsOf.t === 'self' ? "~'s" : 'its') + ' colors';
  if ('stillExiled' in q || ('times' in q && !isNum(q.of) && 'stillExiled' in q.of)) return ' for each of those cards that are still exiled';
  if ('spent' in q) return ' for each ' + (q.spent === 'any' ? 'mana' : '{' + q.spent + '}') + spentOn(q.of);
  if ('times' in q && !isNum(q.of) && 'count' in q.of && q.times > 0) return ' for each ' + filterText(q.of.count);
  if ('result' in q) return forEachResult(q) ?? '';
  if ('times' in q && !isNum(q.of) && 'result' in q.of && q.times > 0) return forEachResult(q.of) ?? '';
  return '';
}

/** " for each creature sacrificed this way", " for each counter removed this way"; null for an amount that is not counted one by one. */
function forEachResult(q: Extract<Quantity, { result: unknown }>): string | null {
  if (q.result === 'countersRemoved') return ' for each counter removed this way';
  if (resultAmountText(q.result) !== null) return null;
  return ' for each ' + resultNoun(q.result, q.filter, false) + ' this way';
}

function equalTo(q: Quantity): string | null {
  // "equal to the result", "equal to the chosen number" (explainChance.ts).
  const made = chanceEach(q) === null ? chanceQuantity(q) : null;
  if (made !== null) return 'equal to ' + made;
  if (isNum(q) || 'x' in q || 'bound' in q || 'count' in q || 'times' in q || 'players' in q || 'poisonOnOpponents' in q || 'cardTypesIn' in q || 'distinctNames' in q || 'spent' in q || 'colorsOf' in q) return null;
  if ('result' in q && forEachResult(q) !== null) return null;
  return 'equal to ' + quantityText(q);
}

/** A count as card text writes it: "two cards", "three +1/+1 counters" (number words to ten). */
function countText(q: Quantity): string {
  return isNum(q) && q >= 0 && q <= 10 ? (NUMBER_NAMES[q] as string) : amountText(q);
}

/** The number said before "for each ...": 2 of "two cards for each ...", else 1. */
const eachTimes = (q: Quantity): number => (!isNum(q) && 'times' in q && q.times > 1 ? q.times : 1);

function cardsText(q: Quantity): string {
  if (q === 1) return 'a card';
  const tail = amountTail(q);
  if (tail !== '') return (eachTimes(q) === 1 ? 'a card' : countText(eachTimes(q)) + ' cards') + tail;
  return countText(q) + ' cards';
}

function who(p: PlayerRef, verb: string, third: string): string {
  return p === 'you' ? verb : PLAYER_WORDS[p] + ' ' + third;
}

// ---------------------------------------------------------------------------------------------
// Tokens and mana
// ---------------------------------------------------------------------------------------------

function statText(q: Quantity | undefined): string {
  if (q === undefined) return '0';
  if (isNum(q)) return String(q);
  // "an X/X token, where X is ...": what X is follows the instruction (step).
  if (!('x' in q)) pendingX = q;
  return 'X';
}
/** An amount of mana that is worked out: X, defined after the instruction. */
function manaAmount(q: Quantity): string {
  if (isNum(q) || 'x' in q || 'bound' in q) return amountText(q);
  pendingX = q;
  return 'X';
}

function tokenText(spec: TokenSpec, n: Quantity, tapped?: true, attacking?: true): string {
  const each = !isNum(n) && ('count' in n || ('players' in n && n.players === 'opponents') || 'playersShortHanded' in n || 'aurasItHad' in n || ('result' in n && forEachResult(n) !== null));
  const many = isNum(n) ? n !== 1 : !each;
  const count = n === 1 || each ? 'a' : countText(n);
  const tail = amountTail(n);
  const ta = attacking ? (many ? ' that are ' : " that's ") + (tapped ? 'tapped and ' : '') + 'attacking' : '';
  const tappedWord = tapped && !attacking ? 'tapped ' : '';
  if (spec.copyOf) return (n === 1 ? "a token that's a copy of " : countText(n) + ' tokens that are copies of ') + refText(spec.copyOf) + exceptText(spec.except?.mods, n !== 1);
  if (spec.predefined) return count + ' ' + tappedWord + spec.predefined + ' ' + (many ? 'tokens' : 'token') + ta + tail;
  if (spec.power === undefined && spec.name && spec.types.length === 0) return count + ' ' + tappedWord + spec.name + ' ' + (many ? 'tokens' : 'token') + ta + tail;
  const colors = spec.colors.length === 0 ? 'colorless' : list(spec.colors.map((c: Color) => COLOR_NAMES[c]), 'and');
  const words = [...spec.supertypes, ...(spec.power === undefined ? [] : [statText(spec.power) + '/' + statText(spec.toughness)]), colors, ...spec.subtypes, ...spec.types, many ? 'tokens' : 'token'];
  let out = (count + ' ' + tappedWord + words.join(' ')).replace(/^a X\//, 'an X/');
  if (spec.name) out += ' named ' + spec.name;
  if (spec.abilities.length > 0) out += ' with ' + grantedText(spec.abilities);
  return out + ta + tail;
}

/** The instruction that creates it: "create two 1/1 white Soldier tokens", "target opponent creates a Treasure token". */
function createText(s: Extract<StepIR, { op: 'token' }>): string {
  const made = tokenText(s.spec, s.n, s.tapped, s.attacking);
  if (s.eachOpponent) {
    const whom = ' that player' + (s.attackingPlayer ? '' : ' or a planeswalker they control');
    const lead = 'for each ' + (s.otherOpponents ? 'other ' : '') + 'opponent, create ';
    if (!s.spec.copyOf) return lead + made + whom;
    // What a copy attacks is said before what it is except for.
    const attacking = s.attacking ? " that's tapped and attacking" + whom : '';
    return lead + tokenText(s.spec, s.n).replace(/(, except .*)?$/, (rest) => attacking + rest);
  }
  // "For each of them, create a token that's a copy of it": one for each thing chosen before.
  if (s.every && s.spec.copyOf?.t === 'it') return 'create ' + made.replace('a copy of it', 'a copy of each of them');
  const maker = s.under === 'targetPlayer' ? 'target player' : s.under === 'targetOpponent' ? 'target opponent' : s.under ? PLAYER_WORDS[s.under] : null;
  return (maker === null || s.under === 'you' ? 'create ' : maker + ' creates ') + made + (s.attackingPlayer ? ' defending player' : '') + (s.attachTo ? ' attached to ' + refText(s.attachTo) : '');
}

function manaGroup(c: ManaChoice): string {
  return c.map((m) => '{' + m + '}').join('');
}

function addManaText(s: Extract<StepIR, { op: 'addMana' }>): string {
  if (s.toChosen) return 'a player of your choice adds {C}';
  let body: string;
  if (s.choices === 'chosenColor') body = (s.or ? list(s.or.map(manaGroup), 'or') + ' or ' : '') + (s.n === 1 ? 'one' : amountText(s.n)) + ' mana of the chosen color';
  else if (s.choices === 'devotionColor') return 'add an amount of mana of a chosen color equal to your devotion to that color';
  else if (s.choices === 'commanderIdentity') body = "one mana of any color in your commander's color identity";
  else if (!Array.isArray(s.choices) && typeof s.choices === 'object') body = 'one mana of any ' + s.choices.of + ' that a ' + (s.choices.subtype ?? 'land') + ' ' + (s.choices.lands === 'you' ? 'you control' : 'an opponent controls') + ' could produce';
  // Several choices counted "for each" are said as the card says it, and read back as a combination.
  else if (s.combination && !(Array.isArray(s.choices) && amountTail(s.n).startsWith(' for each'))) body = manaAmount(s.n) + ' mana in any combination of ' + (s.choices === 'anyColor' ? 'colors' : s.choices.map(manaGroup).join(' and/or '));
  else if (s.choices === 'anyColor') body = s.n === 1 ? 'one mana of any color' : manaAmount(s.n) + ' mana of any one color';
  else {
    const groups = list(s.choices.map(manaGroup), 'or');
    const eq = equalTo(s.n);
    body = eq ? 'an amount of ' + groups + ' ' + eq : groups + amountTail(s.n);
  }
  let out = 'add ' + body;
  if (s.restriction) {
    const r = s.restriction;
    if (r.k === 'spells') out += '. Spend this mana only to cast ' + (r.filter ? filterText({ ...r.filter, zone: 'stack' }, true) : 'spells') + (r.notOwned ? " you don't own" : '');
    else if (r.k === 'abilities') out += '. Spend this mana only to activate abilities' + (r.filter ? ' of ' + filterText(r.filter, true) : '');
    else if (r.k === 'spellsOrAbilities') out += '. Spend this mana only to cast ' + filterText({ ...r.filter, zone: 'stack' }, true) + ' or activate abilities' + (r.anyAbility ? '' : ' of ' + filterText(r.filter, true));
    else if (r.k === 'manual') out += '. ' + r.text;
  }
  if (s.keep) out += ". You don't lose this mana until " + (s.keep === 'untilEndOfCombat' ? 'end of combat' : 'end of turn');
  if (s.whenSpent) {
    const w = s.whenSpent;
    out += '. When that mana is spent to cast ' + article(w.on ? filterText({ ...w.on, zone: 'stack' }) : 'spell') + (w.sharesCommanderType ? ' that shares a creature type with your commander' : '') + ', ' + ((x: string): string => x.charAt(0).toLowerCase() + x.slice(1))(effectText(w.effect));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------

function grantedText(abilities: readonly AbilityIR[]): string {
  const kws = abilities.filter((a) => a.kind === 'keyword').map((a) => keywordText(a as Extract<AbilityIR, { kind: 'keyword' }>).toLowerCase().replace(/\{[a-z0-9/]+\}/g, (m) => m.toUpperCase()));
  const quoted = abilities.filter((a) => a.kind !== 'keyword').map((a) => '"' + explainAbility(a) + '"');
  if (quoted.length > 1) return [...kws, ...quoted].join(' and ');
  return kws.length > 0 && quoted.length > 0 ? list(kws, 'and') + ' and ' + quoted[0] : quoted.length > 0 ? (quoted[0] as string) : list(kws, 'and');
}

function ptText(q: Quantity): string {
  if (isNum(q)) return (q < 0 ? '-' : '+') + Math.abs(q);
  if ('x' in q) return '+X';
  if ('times' in q && q.times === -1) {
    if (isNum(q.of) || !('x' in q.of)) pendingX = q.of;
    return '-X';
  }
  pendingX = q;
  return '+X';
}

/** "+1/+1 ... for each artifact you control": the change for one, and what is counted; null when it is not of that shape. */
function perEach(p: Quantity, t: Quantity): { p: number; t: number; each: ObjectFilter } | null {
  const part = (q: Quantity): { n: number; f: ObjectFilter | null } | null => {
    if (isNum(q)) return q === 0 ? { n: 0, f: null } : null;
    if ('count' in q) return { n: 1, f: q.count };
    if ('times' in q && !isNum(q.of) && 'count' in q.of) return { n: q.times, f: q.of.count };
    return null;
  };
  const a = part(p);
  const b = part(t);
  if (!a || !b) return null;
  const each = a.f ?? b.f;
  if (!each || (a.f && b.f && JSON.stringify(a.f) !== JSON.stringify(b.f))) return null;
  return { p: a.n, t: b.n, each };
}

/** " at the beginning of the next end step" (CR 603.7): when a delayed instruction happens; '' for a moment the reader has no words for. */
function delayedMoment(w: TriggerIR): string {
  if (w.ev !== 'step') return '';
  // One player's step ("its controller's next end step"): grammar/laterTimes.ts.
  if (w.of !== undefined) {
    const whose = w.of === 'controllerOfIt' ? "its controller's" : w.of === 'ownerOfIt' ? "its owner's" : w.of === 'thatPlayer' ? "that player's" : null;
    return whose !== null && (w.step === 'end' || w.step === 'upkeep') ? ' at the beginning of ' + whose + ' next ' + (w.step === 'end' ? 'end step' : 'upkeep') : '';
  }
  if (w.step === 'end') return w.whose === 'your' ? ' at the beginning of your next end step' : w.whose === 'each' ? ' at the beginning of the next end step' : '';
  if (w.step === 'upkeep') return w.whose === 'your' ? ' at the beginning of your next upkeep' : w.whose === 'each' ? ' at the beginning of the next upkeep' : '';
  if (w.step === 'main1' && w.whose === 'your') return ' at the beginning of your next main phase';
  return w.step === 'endCombat' && w.whose === 'each' ? ' at end of combat' : '';
}

/**
 * "X. If C, Y instead." for an "if C, Y, otherwise X" whose two sides act on the same target, or
 * make the same token in different numbers (instead.ts): said the way cards say it, with "it" for
 * the target. null for any other "if".
 */
function insteadText(s: Extract<StepIR, { op: 'if' }>): string | null {
  if (!s.otherwise) return null;
  const x = s.otherwise.steps;
  const y = s.then.steps;
  const [x0, y0] = [x[0], y[0]];
  if (x.length === 1 && y.length === 1 && x0?.op === 'token' && y0?.op === 'token' && typeof x0.n === 'number' && typeof y0.n === 'number' && JSON.stringify({ ...x0, n: 0 }) === JSON.stringify({ ...y0, n: 0 })) {
    return chainText(x) + '. If ' + conditionText(s.cond) + ', create ' + countText(y0.n) + ' instead';
  }
  if (x.length !== 1) return null;
  const acted: unknown = x0 === undefined ? undefined : x0.op === 'damage' ? x0.to : 'what' in x0 ? x0.what : 'on' in x0 ? x0.on : undefined;
  if (typeof acted !== 'object' || acted === null || (acted as Ref).t !== 'target') return null;
  const key = JSON.stringify(acted);
  let found = false;
  const put = (v: unknown, k?: string): unknown => {
    if (typeof v !== 'object' || v === null || k === 'abilities') return v;
    if (Array.isArray(v)) return v.map((e) => put(e));
    if (k !== 'whoRef' && k !== 'underRef' && JSON.stringify(v) === key) {
      found = true;
      // The target as the source of damage ("that creature deals ..."): by its noun, since "it deals" is the card itself (grammar/instead.ts).
      // A target of two types at once, of either of two, or of any: "that permanent" (CR 110.1), where it is on the battlefield.
      const req = (acted as Extract<Ref, { t: 'target' }>).req;
      const types = req.filter?.allTypes === undefined ? req.filter?.types ?? [] : [];
      const one = types.length === 1 ? (['creature', 'artifact', 'enchantment', 'land', 'planeswalker'] as const).find((n) => n === types[0]) : undefined;
      const noun = k !== 'from' ? undefined : one ?? (req.what === 'object' && req.filter !== undefined && (req.filter.zone ?? 'battlefield') === 'battlefield' ? 'permanent' as const : undefined);
      return noun ? { t: 'it', noun } : { t: 'it' };
    }
    return Object.fromEntries(Object.entries(v).map(([kk, e]) => [kk, put(e, kk)]));
  };
  const cond = put(s.cond) as ConditionIR;
  const then = put(y) as StepIR[];
  if (!found || JSON.stringify([cond, then]).includes('"t":"target"')) return null;
  return chainText(x) + '. If ' + conditionText(cond) + ', ' + chainText(then) + ' instead';
}

/** What a move moves: with a choice among them, "up to three creatures sacrificed this way". */
function movedText(s: Extract<StepIR, { op: 'move' }>): string {
  if (!s.pick || s.what.t !== 'result') return refText(s.what);
  const one = s.pick.n === 1 && !s.pick.upTo;
  const noun = resultNoun(s.what.of, s.what.only, !one) + ' this way' + (s.what.yours ? ' from your graveyard' : '');
  return one ? article(noun) : (s.pick.upTo ? 'up to ' : '') + countText(s.pick.n) + ' ' + noun;
}

function durText(d: string): string {
  const w = DURATION_WORDS[d as keyof typeof DURATION_WORDS];
  return w === '' || w === undefined ? '' : ' ' + w;
}

function stepText(s: StepIR, next?: StepIR): { text: string; used: number } {
  const outer = pendingX;
  pendingX = null;
  const r = stepWords(s, next);
  // An amount written as X is defined after its use (CR 107.3).
  const out = pendingX === null ? r : { text: r.text + ', where X is ' + quantityText(pendingX), used: r.used };
  pendingX = outer;
  return out;
}

/** An instruction that starts with what the player does ("draw ..."), not with who else does it ("that player discards ..."). */
const IMPERATIVE = /^(?:cloak|add|attach|cast|choose|copy|counter|create|destroy|discard|draw|exchange|exile|flip|gain|goad|if|investigate|look|lose|mill|pay|play|prevent|proliferate|put|remove|return|reveal|sacrifice|scry|search|shuffle|surveil|switch|tap|transform|untap|until|you)\b/;

function stepWords(s: StepIR, next?: StepIR): { text: string; used: number } {
  const one = (text: string): { text: string; used: number } => ({ text, used: 1 });
  if (s.op === 'replace') return one(replaceStep(s, REPLACE_WORDS));
  // Dice, coins, random picks, chosen values and divided amounts (explainChance.ts).
  const chance = chanceStep(s, { ref: refText, amount: amountText, dur: durText, who });
  if (chance !== null) return one(chance);
  switch (s.op) {
    case 'roll': case 'chooseValue': return one(s.op);
    case 'damage': {
      const src = s.from ? refText(s.from) + ' deals' : '~ deals';
      const eq = equalTo(s.n);
      const fixed = s.unpreventable ? ". This damage can't be prevented" : '';
      // Several targets of one phrase each get the whole amount unless it is divided (CR 120.1).
      const to = (s.to.t === 'target' && s.to.req.max > 1 && !s.divide && !/^each of /.test(refText(s.to)) ? 'each of ' : '') + refText(s.to);
      if (s.random) return one(src + ' damage ' + (eq ?? 'equal to ' + amountText(s.n)) + ' to another creature chosen at random');
      return one((eq ? src + ' damage ' + eq + ' to ' + to : src + ' ' + amountText(s.n) + ' damage to ' + to + amountTail(s.n)) + fixed);
    }
    case 'regenerate': return one('regenerate ' + refText(s.what));
    case 'loseCounters': return one(PLAYER_WORDS[s.who] + ' loses all counters');
    case 'keepOnly': return one(s.kinds === 'permanentTypes' ? 'each opponent chooses a permanent they control of each permanent type and sacrifices the rest'
      : 'for each player, choose a creature that player controls. Each player sacrifices all creatures they control not chosen this way');
    case 'lifeToCreatures': return one("each player's life total becomes the number of creatures they control");
    case 'wheel': return one(PLAYER_WORDS[s.who] + ' discards all the cards in their hand, then ' + (s.token ? 'creates that many 2/2 black Zombie creature tokens' : 'draws that many cards' + (s.less === 1 ? ' minus one' : '')));
    case 'ownerMayCast': return one('for as long as that card remains exiled, its owner may cast it');
    case 'prepare': return one(refText(s.what) + ' becomes prepared');
    case 'xOfExiled': return one('X is the mana value of that card');
    case 'collectTops': return one("exile the top card of each player's library with a " + s.counter + ' counter on it');
    case 'exiledToGrave': return one('otherwise, you may put a face-up exiled card they own into their graveyard');
    case 'unattach': return one(s.itself ? 'unattach ' + refText(s.from) : 'unattach all Equipment from ' + refText(s.from));
    case 'phaseOut': if (s.until) return one(refText(s.what) + ' phases out until ~ leaves the battlefield, tapped as it phases in');
      return one(refText(s.what) + (s.what.t === 'target' && s.what.req.max === 1 || s.what.t === 'self' ? ' phases out' : ' phase out'));
    case 'destroy': case 'exile': case 'tap': case 'untap': case 'counter': case 'goad': if (s.op === 'counter' && s.ifTopMatches) return one('reveal the top card of your library to counter ' + refText(s.what) + ' if their mana values match'); if (s.op === 'exile' && s.castFor) return one('airbend ' + refText(s.what) + ' (exile it; while it stays exiled, its owner may cast it for ' + costText({ mana: s.castFor, parts: [] }) + ' rather than its mana cost)');
      if (s.op === 'exile' && s.thenDraw) return one(PLAYER_WORDS[s.thenDraw].toLowerCase() + ' exiles that card, then draws a card');
      if (s.op === 'destroy' && s.spareThem) return one('destroy all other creatures');
      return one((s.op === 'tap' && s.orUntap ? 'tap or untap' : s.op) + ' ' + refText(s.what)
      + (s.op === 'destroy' && s.andSameName ? ' and all other permanents with the same name' : '') + (s.op === 'destroy' && s.noRegenerate ? ". It can't be regenerated" : '')
      + (s.op === 'counter' && s.to ? (s.to === 'exile' ? ' and exile it instead' : " and put it on top of its owner's library instead") : '')
      + (s.op === 'exile' && s.faceDown ? ' face down' : '') + (s.op === 'exile' && s.until ? ' until ' + (s.holder ? refText(s.holder) : '~') + ' leaves the battlefield' : '')
      // CR 118.12: the payment is asked for, so it is said.
      + (s.op === 'counter' && s.unless ? ' unless its controller pays ' + costText(s.unless) : ''));
    // What was just chosen is "the chosen creature" for the card's other abilities (CR 607.2d).
    case 'link': return one('it is the chosen creature from now on');
    case 'sacrifice': return one('sacrifice ' + refText(s.what) + (s.byController ? ' by its controller' : ''));
    case 'returnToHand': return one('return ' + refText(s.what) + " to its owner's hand");
    case 'draw': {
      const eq = equalTo(s.n);
      return one(who(s.who, 'draw', 'draws') + ' ' + (s.upTo ? 'up to ' : '') + (eq ? 'cards ' + eq : cardsText(s.n)));
    }
    case 'discard':
      if (s.what) return one(who(s.who, 'discard', 'discards') + ' ' + refText(s.what));
      if (s.unlessControls) return one(who(s.who, 'discard', 'discards') + ' ' + cardsText(s.n) + ' unless they control ' + aFilter(s.unlessControls));
      if (typeof s.n === 'object' && 'cards' in s.n && s.n.cards === 'hand') return one(s.who === 'you' ? 'discard your hand' : PLAYER_WORDS[s.who] + ' discards their hand');
      if (s.n === 999 && !s.filter) return one(who(s.who, 'discard your hand', 'discards their hand').replace(/^discard /, 'discard '));
      if (s.filter) return one(who(s.who, 'discard', 'discards') + ' ' + (s.n === 1 ? aFilter(s.filter) : amountText(s.n) + ' ' + filterText(s.filter, true)) + (/cards?$/.test(filterText(s.filter)) ? '' : s.n === 1 ? ' card' : ' cards'));
      return one(who(s.who, 'discard', 'discards') + ' ' + cardsText(s.n));
    case 'mill': return one(s.to === 'exile' ? who(s.who, 'exile', 'exiles') + ' the top ' + (s.n === 1 ? 'card' : amountText(s.n) + ' cards') + ' of ' + (s.who === 'you' ? 'your' : 'their') + ' library' : who(s.who, 'mill', 'mills') + ' ' + cardsText(s.n));
    case 'scry': return one(who(s.who, 'scry', 'scries') + ' ' + (chanceQuantity(s.n as never) !== null ? amountText(s.n) : manaAmount(s.n)));
    case 'surveil': return one(who(s.who, 'surveil', 'surveils') + ' ' + (chanceQuantity(s.n as never) !== null ? amountText(s.n) : manaAmount(s.n)));
    case 'gainLife': case 'loseLife': {
      // One life for each creature attacking that player (grammar/effect.ts).
      if (s.op === 'loseLife' && s.perAttacker) return one(PLAYER_WORDS[s.who] + ' loses life equal to the number of creatures attacking them');
      const v = s.op === 'gainLife' ? ['gain', 'gains'] : ['lose', 'loses'];
      const eq = equalTo(s.n);
      const several = s.whoRef?.t === 'target' && s.whoRef.req.max > 1 ? s.whoRef.req.text + ' each ' + v[0] : null;
      const base = several ?? (s.who === 'you' ? 'you ' + v[0] : PLAYER_WORDS[s.who] + ' ' + v[1]);
      if (eq) return one(base + ' life ' + eq);
      if (!isNum(s.n) && 'bound' in s.n && !perCastWord(s.n)) return one(base + ' that much life');
      return one(base + ' ' + amountText(s.n) + ' life' + amountTail(s.n));
    }
    case 'counters':
      if (s.remove && s.all) return one('remove all ' + (s.kind === '*' ? '' : s.kind + ' ') + 'counters from ' + refText(s.on));
      if (s.remove) return one('remove ' + (s.n === 1 ? 'a' : amountText(s.n)) + ' ' + s.kind + ' ' + (s.n === 1 ? 'counter' : 'counters') + ' from ' + refText(s.on));
    {
      // "Put two +1/+1 counters on ~ for each ...": the number before "for each" is said too.
      const single = s.n === 1 || (amountTail(s.n) !== '' && eachTimes(s.n) === 1);
      return one('put ' + (single ? 'a' : countText(amountTail(s.n) !== '' ? eachTimes(s.n) : s.n)) + ' ' + s.kind + ' ' + (single ? 'counter' : 'counters') + ' on ' + refText(s.on) + amountTail(s.n));
    }
    case 'token': return one(createText(s));
    case 'pump': {
      const verb = 'gets';
      // "gets -0/-2 until end of turn for each +1/+1 counter on it".
      const perCounter = (q: Quantity): { n: number; kind: string; on: Ref } | null => (isNum(q) ? null : 'countersOn' in q ? { n: 1, kind: q.kind, on: q.countersOn }
        : 'times' in q && !isNum(q.of) && 'countersOn' in q.of ? { n: q.times, kind: q.of.kind, on: q.of.countersOn } : null);
      const cp = perCounter(s.p);
      const ct = perCounter(s.t);
      const cq = cp ?? ct;
      if (cq && (cp || s.p === 0) && (ct || s.t === 0)) {
        const signed = (n: number): string => (n < 0 ? '-' + -n : '+' + n);
        return one(refText(s.what) + ' gets ' + signed(cp?.n ?? 0) + '/' + signed(ct?.n ?? 0) + durText(s.dur) + ' for each ' + cq.kind + ' counter on ' + refText(cq.on));
      }
      const each = perEach(s.p, s.t);
      if (each) return one(refText(s.what) + ' gets ' + ptText(each.p) + '/' + ptText(each.t) + durText(s.dur) + ' for each ' + filterText(each.each));
      if (next && next.op === 'grant' && next.what.t === 'it' && next.dur === s.dur) {
        return { text: refText(s.what) + ' ' + verb + ' ' + ptText(s.p) + '/' + ptText(s.t) + ' and ' + (false ? 'gain' : 'gains') + ' ' + grantedText(next.abilities) + durText(s.dur), used: 2 };
      }
      return one(refText(s.what) + ' ' + verb + ' ' + ptText(s.p) + '/' + ptText(s.t) + durText(s.dur) + (s.perPoison ? ' for each poison counter its controller has' : ''));
    }
    case 'grant':
      return one(refText(s.what) + ' gains ' + grantedText(s.abilities) + durText(s.dur));
    case 'control': if (s.toOwner) return one('each player gains control of all creatures they own'); return one((s.who === undefined || s.who === 'you' ? 'gain control of ' : PLAYER_WORDS[s.who] + ' gains control of ') + refText(s.what) + (s.dur === 'permanent' ? '' : durText(s.dur)));
    case 'exchangeControl': return s.b?.t === 'target' && s.b.req.ofItsController ? one('its controller chooses target permanent another player controls that shares a card type with it. Exchange control of those permanents') : one('exchange control of ' + refText(s.a) + (s.b === undefined ? '' : ' and ' + refText(s.b)));
    case 'become': {
      if (s.mods[0]?.modify.k === 'setTypes' && s.mods[0].modify.subtypes?.[0] === 'Treasure' && s.mods[2]?.modify.k === 'addAbilities') return one(refText(s.what) + ' becomes a Treasure artifact with "' + s.mods[2].modify.abilities.map((a) => a.span.text).join(' ') + '" and loses all other card types and abilities');
      const only = s.mods.length === 1 ? s.mods[0]?.modify : undefined;
      if (only && only.k === 'switchPT') return one('switch ' + (s.what.t === 'it' ? 'its' : refText(s.what) + "'s") + ' power and toughness' + (s.dur === 'permanent' ? '' : durText(s.dur)));
      return one(refText(s.what) + ' ' + becomeText(s.mods, quantityText) + (s.dur === 'permanent' ? '' : durText(s.dur)));
    }
    case 'fight': return one(refText(s.a) + ' fights ' + refText(s.b));
    case 'search': {
      if (s.who === 'controllerOfEach') return one('for each creature exiled this way, its controller searches their library for a basic land card. Those players put those cards onto the battlefield tapped, then shuffle');
      if (s.attachTo) return one('search your library for ' + article(filterText(s.filter).replace(/ card$/, '').replace(/^(.*?)( with .*)?$/, '$1 card$2')) + ', put it onto the battlefield attached to ~');
      const wide = wideSearchText(s, { filterText, amountText, article });
      if (wide !== null) return one(wide);
      const many = s.n !== 1;
      // "A Forest card and a Plains card": one of each description (StepIR search oneOf).
      const each = s.oneOf ? s.oneOf.map((f) => article(filterText(f)).replace(/( card)?$/, ' card')) : null;
      // More than one is always "up to": the searcher may find fewer (CR 701.23b).
      const what = (each ? (each.length === 2 ? each.join(' and ') : each.slice(0, -1).join(', ') + ', and ' + each[each.length - 1]) : s.n === 1 ? article(filterText(s.filter)) : 'up to ' + amountText(s.n) + ' ' + filterText(s.filter).replace(/ card$/, '') + ' cards')
        + (s.notSelfName ? (s.n === 1 && !/cards?$/.test(filterText(s.filter)) ? ' card' : '') + ' not named ~' : '') + (s.differentNames ? ' that each have different names' : s.shareLandType ? ' that share a land type' : '');
      const card = /cards?( not named ~)?( that each have different names| that share a land type)?$/.test(what) ? '' : ' card';
      const me = s.who === 'you';
      return one((me ? 'search your' : PLAYER_WORDS[s.who] + ' searches their') + ' library for ' + what + card + (s.reveal ? (me ? ', reveal ' : ', reveals ') + (many ? 'them' : 'it') : '') + (me ? ', put ' : ', puts ') + (many ? 'them' : 'it') + (s.to === 'battlefield' ? ' onto the battlefield' + (s.tapped ? ' tapped' : '') : s.to === 'graveyard' ? (me ? ' into your graveyard' : ' into their graveyard') : me ? ' into your hand' : ' into their hand'));
    }
    case 'shuffle': return one(s.who === 'you' ? 'shuffle your library' : PLAYER_WORDS[s.who] + ' shuffles their library');
    case 'myriad': return one("for each opponent other than defending player, you may create a token that's a copy of ~, tapped and attacking that player or a planeswalker they control, then exile those tokens at end of combat");
    case 'becomeCopy': {
      const also = [...(s.keepName ? ['its name is ~'] : []), ...(s.except ? [exceptText(s.except.mods, false).replace(/^, except /, '')] : []), ...(s.keepAbility ? ['it has this ability'] : [])];
      return one((s.ifFound ? 'if you do, ' : '') + refText(s.what) + ' becomes a copy of ' + refText(s.of) + (s.dur === 'untilEOT' ? ' until end of turn' : '') + (also.length > 0 ? ', except ' + also.join(' and ') : ''));
    }
    case 'shuffleInto': return s.what.t === 'each' && s.what.filter.zone === 'graveyard' ? one('shuffle your graveyard into your library') : one('the owner of ' + refText(s.what) + ' shuffles it into their library');
    case 'move':
      if (s.to === 'hand') return one('return ' + movedText(s) + (s.from === 'graveyard' ? ' from your graveyard to your hand' : " to its owner's hand"));
      if (s.creatureHostsOnly) return one('return ' + movedText(s) + ' to the battlefield on creatures only');
      if (s.to === 'battlefield') return one('return ' + movedText(s) + (s.from === 'graveyard' ? ' from your graveyard' : '') + ' to the battlefield' + (s.transformed ? ' transformed' : '') + (s.under === 'owner' ? " under its owner's control" : s.under === 'you' ? ' under your control' : s.under === 'thatPlayer' ? " under that player's control" : '') + (s.attachTo ? ' attached to that creature' : '') + (s.tapped && s.attacking ? ' tapped and attacking' : s.tapped ? ' tapped' : s.attacking ? ' attacking' : '')
        + (s.counters ? ' with ' + (s.counters.n === 1 ? article(s.counters.kind) : amountText(s.counters.n) + ' ' + s.counters.kind) + (s.counters.n === 1 ? ' counter' : ' counters') + ' on it' + (s.counters.ifCreature ? " if it's a creature" : '') : ''));
      if (s.to === 'library' && s.pos === 'rolled') return one('put ' + refText(s.what) + " into its owner's library beneath the rolled number of cards");
      if (s.to === 'library') return one('put ' + refText(s.what) + (s.pos === 2 ? " into its owner's library third from the top" : s.pos === 'bottom' ? " on the bottom of its owner's library" : " on top of its owner's library"));
      if (s.to === 'graveyard') return one('put ' + refText(s.what) + " into its owner's graveyard");
      return one('move ' + refText(s.what));
    case 'addMana': return one(addManaText(s));
    case 'attach': return one('attach ' + refText(s.what) + ' to ' + refText(s.to));
    case 'manual': return one(s.text);
    case 'may':
      if (s.must) return one(chainText(s.body.steps) + (s.whenYouDo ? '. When you do, ' + chainText(s.whenYouDo.steps) : ''));
      // "Its controller may search their library ...": orders to that player, in the card's own form (grammar/otherMay.ts).
      if (s.who === 'you' && s.ifYouDont && !s.ifYouDo && !s.whenYouDo && !s.once && s.again === undefined) {
        // "Create a Food token or a Treasure token" (grammar/token.ts eitherToken): said as the card says it. Not when more is said of a token ("tapped").
        const plain = (t: StepIR | undefined): string | null => (t?.op === 'token' && t.n === 1 && Object.keys(t).every((k) => k === 'op' || k === 'spec' || k === 'n') ? t.spec.predefined ?? null : null);
        const [a, b] = [s.body, s.ifYouDont].map((e) => (e.steps.length === 1 ? plain(e.steps[0]) : null));
        if (a && b) return one('create ' + article(a + ' token') + ' or ' + article(b + ' token'));
      }
      if (s.who !== 'you' && s.body.steps.every((b) => 'who' in b && b.who === s.who) && !s.ifYouDo && !s.whenYouDo && !s.ifYouDont) {
        const asYou = s.body.steps.map((b) => ({ ...b, who: 'you' }) as StepIR);
        return one(PLAYER_WORDS[s.who] + ' may ' + bareVerb(chainText(asYou)).replace(/^you /, '').replace(/\byour\b/g, 'their'));
      }
      return one(((s.who !== 'you' ? PLAYER_WORDS[s.who] + ' may ' : IMPERATIVE.test(chainText(s.body.steps)) ? 'you may ' : 'you may have ') + (s.who === 'you' ? bareVerb(chainText(s.body.steps)) : chainText(s.body.steps)) + (s.ifYouDo ? '. If you do, ' + chainText(s.ifYouDo.steps) : '') + (s.whenYouDo ? '. When you do, ' + chainText(s.whenYouDo.steps) : '') + (s.ifYouDont ? ". If you don't, " + chainText(s.ifYouDont.steps) : '') + (s.once ? '. Do this only once each turn' : '') + (s.again !== undefined ? '. Then repeat this process' : '')).replace(/^you may have (it|~|that creature) fights /, 'you may have $1 fight '));
    case 'modal': return one(modalHead(s) + '\n' + s.modes.map((m, i) => '• ' + (s.costs ? (s.names?.[i] ? s.names[i] + ' — ' : '') + (s.costs[i] ? costText(s.costs[i] as CostIR) : '{0}') + ' — ' : '') + cap(effectText(m)) + '.').filter((_, i) => i % (s.repeat ?? 1) === 0).join('\n')
      + (s.repeat ? '\nYou may choose the same mode more than once' : '')
      + (s.maxIf ? '\nIf ' + conditionText(s.maxIf.cond) + ', you may choose ' + (s.maxIf.max === 2 ? 'both' : 'up to ' + s.maxIf.max) : ''));
    case 'delayed':
      if (s.once && s.body.steps[0]?.op === 'grantRebound') return one('when you next cast an instant or sorcery spell from your hand this turn, it gains rebound');
      
      // In the card's own words (CR 603.7): the engine waits for it, for the turn or until state-based actions are next checked.
      if (s.watch === 'object' && s.on) return one('when ' + (s.when.ev === 'dies' ? 'that permanent dies' + (s.when.or?.[0]?.ev === 'exiled' ? ' or is exiled' : '') : 'it becomes tapped') + (s.dur === 'untilEOT' ? ' this turn, ' : ', ') + chainText(s.body.steps));
      if (s.watch === 'shield') return one('when damage is prevented this way, ' + chainText(s.body.steps));
      if (s.watch === 'damaged' && s.dur === 'untilEOT') return one('if a ' + (s.when.filter ? 'creature' : 'permanent') + ' dealt damage this way dies this turn, ' + chainText(s.body.steps));
      if (s.watch === 'damaged') return one('if ' + (s.when.filter ? article(filterText(s.when.filter)) + (s.when.ev === 'dies' ? ' dies' : ' was destroyed') : s.when.ev === 'dies' ? 'it dies' : 'it is destroyed') + ' this way, ' + chainText(s.body.steps));
      if (s.dur === 'untilEOT') return one(triggerText(s.when).replace(/^When(?:ever)? /, 'when ') + ' this turn, ' + chainText(s.body.steps));
      return one(chainText(s.body.steps) + (s.body.steps.length === 1 && !s.watch ? delayedMoment(s.when) : ''));
    case 'proliferate': return one('proliferate');
    case 'rebound': return one('~ rebounds');
    case 'flip': return one('flip a coin' + (s.win ? '. If you win the flip, ' + chainText(s.win.steps) : '') + (s.lose ? '. If you lose the flip, ' + chainText(s.lose.steps) : ''));
    case 'prevent': if (s.avenge) return one("prevent all damage sources you don't control would deal to you and your planeswalkers this turn and send it back");
      else if (s.n !== undefined) {
      // A shield that is used up (CR 615.7).
      const whom = s.player ? (s.player === 'you' ? 'you' : PLAYER_WORDS[s.player]) + (s.andPermanents ? ' and/or permanents you control' : '') : s.what ? refText(s.what) : 'you';
      const amount = isNum(s.n) ? String(s.n) : 'X';
      if (!isNum(s.n)) pendingX = s.n;
      return one('prevent the next ' + amount + ' ' + (s.combat ? 'combat ' : '') + 'damage that would be dealt to ' + whom + ' this turn');
    }
    if (s.player || s.sources || s.thisCombat) {
      const side = s.side === 'to' ? ' to ' : s.side === 'by' ? ' by ' : ' to and dealt by ';
      const from = !s.sources ? '' : Object.keys(s.sources).join() === 'controller' ? " by sources you don't control" : ' by ' + filterText(s.sources, true);
      return one('prevent all ' + (s.combat ? 'combat ' : '') + 'damage that would be dealt' + (s.player ? ' to you' : s.what ? side + refText(s.what) : '') + (s.thisCombat ? ' this combat' : ' this turn') + from);
    }
    return one('prevent all ' + (s.combat ? 'combat ' : '') + 'damage that would be dealt this turn'
      + (s.what ? (s.side === 'to' ? ' to ' : s.side === 'by' ? ' by ' : ' to and dealt by ') + refText(s.what) : ''));
    case 'tapByControl': return one('choose ' + s.each.map((r, i) => (i === s.each.length - 1 ? 'and ' : '') + refText(r)).join(', ') + ". Untap the chosen permanents you control. Tap the chosen permanents you don't control");
    case 'keepOnePerColor': return one('each player reveals their hand, chooses one card of each color from it, then discards all other nonland cards');
    case 'opponentSplits': return one('search your library for up to four land cards with different names and reveal them. An opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest onto the battlefield tapped, then shuffle');
    case 'temptingLands': return one('search your library for a land card and put it onto the battlefield. Each opponent may search their library for a land card and put it onto the battlefield. For each opponent who searches a library this way, search your library for a land card and put it onto the battlefield. Then each player who searched a library this way shuffles');
    case '_setPlayer': return one('name the next player');
    case 'threeGifts': return one('choose a player. They put two +1/+1 counters on a creature they control. Choose a second player to draw a card. Then choose a third player to create two Treasure tokens');
    case 'threeOffers': return one('each opponent chooses money, friends, or secrets. For each player who chose money, you and that player each create a Treasure token. For each player who chose friends, you and that player each create a 1/1 green and white Citizen creature token. For each player who chose secrets, you and that player each draw a card');
    case 'spreadCounters': return one('distribute ' + amountText(s.n) + ' ' + s.kind + ' counters among any number of tapped creatures your opponents control');
    case 'changeTarget': return one('change the target of ' + refText(s.what));
    case 'choosePlayer': return one((s.from === 'opponent' ? 'choose an opponent' : 'choose a player') + (s.mostLife ? ' with the most life or tied for most life' : ''));
    case 'look': return one(lookText(s, { filterText, amountText, article }));
    case 'revealUntil': return one(revealUntilText(s, { filterText, amountText, article }));
    // Suspend (CR 702.62; effects/suspend.ts).
    case 'suspend': return one('exile ' + refText(s.what) + ' with ' + (s.n === 1 ? 'a time counter' : amountText(s.n) + ' time counters') + ' on it' + (s.gain ? ". If it doesn't have suspend, it gains suspend" : ''));
    case 'castSuspended': return one('cast it without paying its mana cost');
    case 'extraTurn': case 'extraPhase': case 'endTurn': case 'endCombat': case 'skip': case 'removeFromCombat':
      return one(turnStepText(s, { ref: refText, player: (p) => PLAYER_WORDS[p], chain: (e) => chainText(e.steps) }));
    case 'chooses': {
      if (s.who === 'you' && s.filter.zone === 'hand' && Object.keys(s.filter).length === 1 && next?.op === 'move' && next.to === 'library' && (next.pos === 'top' || next.pos === 'bottom') && next.what.t === 'it') {
        return { text: 'put ' + (s.n === 1 ? 'a card' : amountText(s.n) + ' cards') + ' from your hand on ' + (next.pos === 'top' ? 'top of' : 'the bottom of') + ' your library' + (s.n === 1 ? '' : ' in any order'), used: 2 };
      }
      // As many as there are is any number of them.
      const unlimited = s.upTo && (s.n === 99 || (typeof s.n === 'object' && 'count' in s.n));
      if (unlimited && next?.op === 'sacrifice' && next.what.t === 'it') return { text: 'sacrifice any number of ' + filterText(s.filter, true), used: 2 };
      if (unlimited && s.who === 'you') {
        if (s.filter.zone === 'hand' && next?.op === 'move' && next.to === 'battlefield') return { text: 'put any number of ' + filterText({ ...s.filter, zone: undefined }, false) + ' cards from your hand onto the battlefield', used: 2 };
        if (next && (next.op === 'tap' || next.op === 'untap') && next.what.t === 'it') return { text: 'you may ' + next.op + ' any number of ' + filterText(s.filter, true) + ' you control', used: 2 };
        return one('choose any number of ' + filterText(s.filter, true) + (s.differentNames ? ' with different names' : ''));
      }
      if (s.among) {
        const what = aFilter({ ...s.filter, zone: 'hand' }) + ' from it';
        const exiled = next?.op === 'exile' && next.what.t === 'it' && !next.thenDraw;
        return { text: (s.upTo ? 'you may ' : '') + (exiled ? 'exile ' : 'choose ') + what, used: exiled ? 2 : 1 };
      }
      if (s.any && (s.filter.zone === 'graveyard' || s.filter.zone === 'exile') && next?.op === 'move' && next.to === 'battlefield' && next.what.t === 'it' && !next.from && !next.pick) {
        const lead = 'return it to the battlefield';
        const moved = stepWords(next).text;
        const put = s.n === 1 ? aFilter(s.filter) : amountText(s.n) + ' ' + filterText(s.filter, true);
        if (moved.startsWith(lead)) return { text: 'put ' + put + ' onto the battlefield' + moved.slice(lead.length), used: 2 };
      }
      const acted = chosenVerbText(s, next, { filterText, amountText, article });
      if (acted !== null) return { text: acted, used: 2 };
      const wide = wideChoiceText(s, { filterText, amountText, article });
      if (wide !== null) return one(wide);
      // "put a land card from your hand onto the battlefield": the step after says where it goes.
      if (s.filter.zone === 'hand') {
        const { zone: _z, ...f } = s.filter;
        const what = Object.keys(f).length === 0 ? '' : filterText(f, s.n !== 1).replace(/ cards?$/, '') + ' ';
        const chosen = (s.n === 1 ? article(what + 'card') : amountText(s.n) + ' ' + what + 'cards') + ' from your hand';
        // Chosen and put there are one instruction on the card (CR 608.2d), said as the card says it.
        const lead = 'return it to the battlefield';
        const moved = next?.op === 'move' && next.to === 'battlefield' && next.what.t === 'it' && !next.from && !next.pick ? stepWords(next).text : '';
        if (moved.startsWith(lead)) return { text: 'put ' + chosen + ' onto the battlefield' + moved.slice(lead.length), used: 2 };
        return one('choose ' + chosen);
      }
      return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' choose ' : ' chooses ') + (s.upTo ? 'up to ' + countText(s.n) + ' ' + filterText(s.filter, s.n !== 1) : s.n === 1 ? aFilter(s.filter) : amountText(s.n) + ' ' + filterText(s.filter, true)) + (s.who === 'you' ? ' you control' : ' they control'));
    }
    case 'playerSacrifices': return one(who(s.who, 'sacrifice', 'sacrifices') + ' ' + (s.all ? 'all ' + filterText(s.filter, true) + ' they control' : s.n === 1 ? aFilter(s.filter) : amountText(s.n) + ' ' + filterText(s.filter, true))
      + (s.greatest === 'manaValue' ? ' with the greatest mana value among creatures and planeswalkers they control' : s.greatest ? ' with the greatest ' + s.greatest + ' among those they control' : '')
      + (s.elseDiscard ? ". Each player who can't discards " + (s.elseDiscard === 1 ? 'a card' : s.elseDiscard + ' cards') : ''));
    case 'doubleCounters': return one('double the number of ' + (s.kind ? s.kind + ' counters' : 'each kind of counter') + ' on ' + refText(s.on));
    case 'pay': {
      const free = (s.cost.mana ?? []).length === 0 && s.cost.parts.length === 0 && !s.cost.tap && !s.cost.untap;
      const one1 = s.who === 'eachOpponent' ? 'each opponent' : 'each player';
      if (s.together) {
        // "... unless all players pay a combined cost of {5}".
        return one('all players may pay a combined cost of ' + costText(s.cost) + (s.then ? '. If they do, ' + chainText(s.then.steps) : '') + (s.otherwise ? ". If they don't, " + chainText(s.otherwise.steps) : ''));
      }
      if (s.each) {
        const head = free ? one1 + ' may have this happen: ' + (s.then ? chainText(s.then.steps) : 'nothing') : one1 + ' may pay ' + costText(s.cost);
        const then = !free && s.then ? '. For ' + one1 + ' who does, ' + chainText(s.then.steps) : '';
        const otherwise = s.otherwise ? '. For ' + one1 + " who doesn't, " + chainText(s.otherwise.steps) : '';
        return one(head + then + otherwise);
      }
      const many = s.per !== undefined && typeof s.per === 'object' && 'countersOn' in s.per ? ' for each ' + s.per.kind + ' counter on it' : '';
      const act = s.cost.parts.length === 1 && s.cost.parts[0]?.k === 'discard' && (s.cost.mana ?? []).length === 0 ? 'discard a card' : 'pay ' + costText(s.cost);
      const head = (s.who === 'you' ? 'you may ' + act : PLAYER_WORDS[s.who] + ' may ' + act) + many;
      const then = s.then ? '. If ' + (s.who === 'you' ? 'you do' : 'they do') + ', ' + chainText(s.then.steps) : '';
      const otherwise = s.otherwise ? '. If ' + (s.who === 'you' ? "you don't" : "they don't") + ', ' + chainText(s.otherwise.steps) : '';
      if (s.x !== undefined && !(then + otherwise).includes('where X is')) pendingX = s.x;
      return one(head + then + otherwise);
    }
    case 'dig': {
      // One card looked at and taken only if it fits (grammar/effect.ts dig).
      if (s.n === 1 && s.take === 1 && s.filter && s.revealTaken && s.rest === 'top' && s.to === 'hand') {
        const what = aFilter(s.filter).replace(/ ?card$/, '');
        return one("look at the top card of your library. If it's " + (/ of the chosen /.test(what) ? what.replace(' of the chosen ', ' card of the chosen ') : what + ' card') + ', you may reveal it and put it into your hand');
      }
      const top = (s.reveal ? 'reveal the top ' : 'look at the top ') + cardsText(s.n) + ' of your library';
      const where = s.to === 'hand' ? ' into your hand' : ' onto the battlefield';
      const any = s.filter !== undefined && Object.keys(s.filter).length === 0;
      const pick = any && s.take === 1 && !s.revealTaken ? 'you may put one of them' + where
        : any ? (s.take === 1 ? 'you may reveal a card from among them and put it' : 'reveal any number of cards from among them and put them') + where
        : !s.filter ? 'put ' + (s.take === 1 ? 'one of them' : amountText(s.take) + ' of them') + where
        : s.take !== 1 ? (s.revealTaken && typeof s.take === 'number' && typeof s.n === 'number' && s.take < s.n && s.n >= 20 ? 'you may reveal up to ' + amountText(s.take) + ' ' : 'reveal any number of ') + filterText(s.filter).replace(/ ?card$/, '') + ' cards from among them and put them' + where
        : s.reveal || s.revealTaken ? 'you may reveal ' + aFilter(s.filter) + ' card from among them and put it' + where
        : 'you may put ' + aFilter(s.filter) + ' card from among them' + where;
      const rest = s.rest === 'bottom' ? 'the rest on the bottom of your library' + (s.random ? ' in a random order' : '') : s.rest === 'graveyard' ? 'the rest into your graveyard' : 'the rest on top of your library';
      if (s.to === 'battlefield' && s.filter && typeof s.take === 'number' && s.take > 1 && !s.reveal && !s.revealTaken) {
        return one(top + ', put up to ' + s.take + ' ' + filterText(s.filter).replace(/ ?card$/, '') + ' cards from among them onto the battlefield' + (s.tapped ? ' tapped' : '') + ' and ' + rest
          + (s.shortProliferates ? '. If you put fewer than ' + s.take + ' cards onto the battlefield this way, proliferate a number of times equal to the difference' : ''));
      }
      return one(top + ', ' + pick + ' and ' + rest);
    }
    case 'impulse':
      if (s.of) {
        const whose = s.of.t === 'target' ? "target opponent's" : "that player's";
        if (s.faceDown) {
          if (s.poisoned !== undefined) return one('each opponent who has ' + s.poisoned + ' or more poison counters exiles the top card of their library face down. You may play those cards for as long as they remain exiled, and mana of any type can be spent to cast them');
          const by = s.who === 'controllerOfIt';
          return one((by ? 'its controller exiles' : 'exile') + ' the top card of ' + whose + ' library face down. ' + (by ? 'They' : 'You') + ' may play that card for as long as it remains exiled, and mana of any type can be spent to cast it');
        }
        if (s.of.t === 'player' && s.of.p === 'eachOpponent') return one("exile the top card of each opponent's library. You may play those cards for as long as they remain exiled. If you cast a spell this way, you may spend mana as though it were mana of any color to cast it");
        const top = 'exile the top ' + (s.n === 1 ? 'card' : 'X cards') + ' of ' + whose + ' library';
        if (s.now) return one(top);
        if (s.dur === 'untilEndOfYourNextTurn') return one('exile the top ' + (typeof s.n === 'number' ? s.n : 'X') + ' cards of ' + whose + ' library. Until the end of your next turn, you may play those cards. If you cast a spell this way, mana of any type can be spent to cast it');
        return one(s.dur === 'permanent' ? top + '. You may ' + (s.castOnly ? 'cast' : 'play') + ' that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast it'
          : top + '. Until end of turn, you may cast that card and you may spend mana as though it were mana of any color to cast that spell');
      }
      // "During any turn you attacked with a commander, you may play those cards": the permission stays, for those turns.
      if (s.commanderTurns) return one('exile the top ' + (isNum(s.n) ? cardsText(s.n) : ((pendingX = s.n), 'X cards')) + ' of your library, during any turn you attacked with a commander, you may play those cards');
      return one('exile the top ' + (s.n === 1 ? 'card' : isNum(s.n) || 'x' in s.n ? cardsText(s.n) : ((pendingX = s.n), 'X cards')) + ' of your library, you may play ' + (s.n === 1 ? 'it' : 'them') + (s.dur === 'untilEOT' ? ' this turn' : s.dur === 'untilYourNextTurn' ? ' until your next turn' : s.dur === 'untilYourNextEndStep' ? ' until your next end step' : ' until the end of your next turn')
      + (s.free ? ' without paying ' + (s.n === 1 ? 'its mana cost' : 'their mana costs') : '') + (s.less ? ', and spells you cast this way cost ' + s.less.map(symbolText).join('') + ' less to cast' : ''));
    case 'mayCast': return one('you may ' + (s.play ? 'play ' : 'cast ') + refText(s.what) + (s.dur === 'untilEOT' ? ' this turn' : s.dur === 'untilYourNextTurn' ? ' until your next turn' : s.dur === 'untilEndOfYourNextTurn' ? ' until the end of your next turn' : ' for as long as it remains exiled') + (s.free ? ' without paying its mana cost' : '') + (s.anyMana ? ', and mana of any type can be spent to cast it' : ''));
    case 'hideaway': return one('look at the top ' + cardsText(s.n) + ' of your library, exile one face down, then put the rest on the bottom of your library in a random order');
    case 'colorShield': return one('choose a color. Another target creature you control gains toxic 1 and hexproof from that color until end of turn. It can\'t be blocked by creatures of that color this turn');
    case 'grantRebound': return one('it gains rebound');
    case 'splitCopy': return one("if it had two or more +1/+1 counters on it, create a token that's a copy of it at the beginning of the next end step. The token enters with half that many +1/+1 counters on it, rounded down");
    case 'blightToll': return one('for each blight counter on ~, each opponent loses 4 life unless that player sacrifices a nonland permanent of their choice or discards a card');
    case 'transformIfAllBent': return one("if you've done all four this turn, transform ~");
    case 'returnPaidWith': return one("when that token leaves the battlefield, return all cards exiled with ~ except ~ to the battlefield tapped under their owners' control");
    case 'warpExile': return one('exile ' + refText(s.what) + ' until it is cast again');
    case 'pair': return one('you may pair ~ with ' + (s.withIt ? 'it' : 'another unpaired creature you control'));
    case 'stationCharge': return one('put charge counters equal to the tapped creature\'s power on ~');
    case 'animate': return one('return enchanted creature card to the battlefield under your control and attach ~ to it');
    case 'vault': return one('look at the top five cards of your library. As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order, then look at the top five cards of your library. Then shuffle and put the last cards you looked at this way on top in any order');
    case 'castNow': return s.once ? one('you may cast ' + refText(s.what) + ' without paying its mana cost. Do this only once each turn') : s.copy ? one('you may copy the exiled card. If you do, you may cast the copy without paying its mana cost') : one((s.optional ? 'you may ' : '') + (s.play ? 'play ' : 'cast ') + refText(s.what) + (s.transformed ? ' transformed' : '') + (s.free ? ' without paying its mana cost' : ''));
    case 'copySpell': return one(copySpellText(s, refText, s.by === undefined ? null : PLAYER_WORDS[s.by]));
    case 'cascade': return one(s.of ? 'cascade for ' + refText(s.of) + ' (exile cards from the top of your library until you exile a nonland card with lesser mana value, you may cast it without paying its mana cost, and put the rest on the bottom in a random order)' : 'cascade');
    case 'rule': {
      const words = { cantBlock: "can't block", cantAttack: "can't attack", cantBeBlocked: "can't be blocked", mustAttack: 'attacks if able', doesntUntap: "doesn't untap", cantActivate: "can't have its activated abilities activated" }[s.rule];
      return one(refText(s.what) + ' ' + words + (s.dur === 'nextUntap' ? " during its controller's next untap step" : s.dur === 'untilEOT' ? ' this turn' : durText(s.dur)));
    }
    case 'transform': return one('transform ' + refText(s.what));
    case 'designate': return one(refText(s.what) + ' becomes ' + s.as);
    case 'becomeMonarch': return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' become' : ' becomes') + ' the monarch');
    case 'cloak': return one('cloak the top card of ' + (s.who === 'you' ? 'your' : (s.who === 'targetOpponent' ? 'target opponent' : 'target player') + "'s") + ' library');
    case 'meld': return one('exile them, then meld them into ~');
    case 'emblem': return one('you get an emblem with "' + (s.abilities.length === 2 ? s.abilities.map((a) => a.span.text).join('" and "') : s.abilities.map((a) => a.span.text).join(' ')) + '"');
    case 'loseGame': return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' lose' : ' loses') + ' the game');
    case 'winGame': return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' win' : ' wins') + ' the game');
    case 'playerRule': {
      const r = s.rule;
      if (r.k === 'extraLandDrops') return one(r.n === 1 ? 'you may play an additional land this turn' : 'you may play ' + r.n + ' additional lands this turn');
      if (r.k === 'costChange') return one(costChangeText(r, true).replace(/^[A-Z]/, (ch) => ch.toLowerCase()));
      if (s.dur === 'theirNextTurn') return one("each opponent can't cast instant or sorcery spells during that player's next turn");
      const when = s.dur === 'untilEOT' ? ' this turn' : durText(s.dur);
      if (r.k === 'maxHandSize') return one('you have no maximum hand size' + when);
      if (r.k === 'playerCant' && r.what === 'ignoreHexproof') return one('until end of turn, ' + HEXPROOF_SEEN);
      if (r.k === 'playerCant') {
        const group = GROUP_WORDS[s.who];
        return one((s.who === 'you' ? 'you' : s.who === 'eachOpponent' ? 'your opponents' : group !== undefined ? 'players' : PLAYER_WORDS[s.who]) + ' ' + playerCantText(r, group === undefined) + when);
      }
      if (r.k === 'objectCant') return one('until end of turn, ' + affectedText(r.affected).text.replace(/^[A-Z]/, (ch) => ch.toLowerCase()) + ' ' + objectCantText(r));
      return one(ruleText(r).replace(/^[A-Z]/, (ch) => ch.toLowerCase()) + when);
    }
    case 'combatRule': return one(combatRuleText(s));
    case 'becomeBlocked': return one(refText(s.what) + ' becomes blocked');
    case 'if': {
      // "If excess damage was dealt this way, create that many ...": that many is the amount the condition speaks of.
      const c = s.cond;
      const then = c.c === 'compare' && typeof c.a === 'object' && 'result' in c.a && !s.otherwise
        ? (JSON.parse(JSON.stringify(s.then.steps).split(JSON.stringify(c.a)).join('{"bound":"amount"}')) as StepIR[]) : s.then.steps;
      const instead = insteadText(s);
      if (instead !== null) return one(instead);
      if (c.c === 'targeted' && s.otherwise) return one(chainText(s.then.steps).replace('up to one ', '') + ', or ' + chainText(s.otherwise.steps));
      // "Sacrifice it. When you do, ..." of a state trigger (settleDesignations.ts).
      if (c.c === 'couldNot' && s.then.steps.length === 0 && s.otherwise) return one('if you do, ' + chainText(s.otherwise.steps));
      return one('if ' + conditionText(s.cond) + ', ' + chainText(then) + (s.otherwise ? '. Otherwise, ' + chainText(s.otherwise.steps) : ''));
    }
  }
}

function modalHead(s: Extract<StepIR, { op: 'modal' }>): string {
  const n = s.modes.length;
  const how = s.min === 1 && s.max === 1 ? 'one' : s.min === 2 && s.max === 2 ? 'two' : s.min === 3 && s.max === 3 ? 'three'
    : s.min === 1 && s.max === 2 && n === 2 ? 'one or both' : s.min === 1 && s.max === n ? 'one or more'
      : s.min === 0 && s.max < n ? 'up to ' + (['one', 'two', 'three'][s.max - 1] ?? s.max) : 'any number';
  if (s.costs) return 'choose ' + how + ' and pay the additional cost.' + (s.freeIf ? ' If ' + conditionText(s.freeIf) + ', cast it without paying the additional cost.' : '');
  return 'choose ' + how + (s.random ? ' at random' : '') + (s.unchosenThisTurn ? " that hasn't been chosen this turn" : '') + ' —';
}

/** The rules whose reader (grammar/playerRules.ts) takes "during your turn" after them. */
const DURING_YOUR_TURN: ReadonlySet<string> = new Set(['playerCant', 'objectCant', 'lifeCantChange', 'damageAsInfect']);

/**
 * When a static ability holds, after what it does. A rule about what players can do, what a life
 * total can do or what can be done to an object says "during your turn" as cards do (CR 101.2).
 * Everything else holds "as long as it's your turn": a permanent's own characteristics, and the
 * rules read elsewhere (combat, CR 508.1c and 509.1b; a skipped step, CR 614.10), whose readers
 * take only those words, so that what is said here always reads back to the same thing.
 */
/** "~'s power is equal to ...": a characteristic-defining ability (CR 613.4a). */
function definedSizeText(mods: readonly StaticIR[]): string | null {
  const m = mods.length === 1 ? mods[0] : undefined;
  if (!m || 'rule' in m || m.layer !== '7a' || m.modify.k !== 'setPT') return null;
  const { power, toughness } = m.modify;
  const q = power ?? toughness;
  if (q === null || isNum(q)) return null;
  const what = power !== null && toughness !== null ? "~'s power and toughness are each" : power !== null ? "~'s power is" : "~'s toughness is";
  return what + ' equal to ' + quantityText(q);
}

function whileText(a: Extract<AbilityIR, { kind: 'static' }>): string {
  if (!a.cond) return '';
  if (a.cond.c === 'yourTurn' && a.mods.length > 0 && a.mods.every((m) => 'rule' in m && DURING_YOUR_TURN.has(m.rule.k))) return ' during your turn';
  return ' as long as ' + conditionText(a.cond);
}

/** Steps in one sentence, joined by ", then", without a capital or a full stop. */
export function chainText(steps: readonly StepIR[]): string {
  const parts: string[] = [];
  for (let i = 0; i < steps.length;) {
    const r = stepText(steps[i] as StepIR, steps[i + 1]);
    parts.push(r.text);
    i += r.used;
  }
  return parts.join(', then ');
}

/** An effect: one sentence per step, "If you do" after a may. */
export function effectText(e: EffectIR): string {
  const sentences: string[] = [];
  for (let i = 0; i < e.steps.length;) {
    const s = e.steps[i] as StepIR;
    const r = stepText(s, e.steps[i + 1]);
    // Unread words are kept exactly as written, capitals included.
    let text = s.op === 'manual' ? r.text : cap(r.text);
    sentences.push(text);
    i += r.used;
  }
  return sentences.map((x) => (x.endsWith('—') || x.includes('\n•') ? x : x + '.')).join(' ').replace(/\.\./g, '.');
}

// ---------------------------------------------------------------------------------------------
// Costs, triggers, conditions, statics
// ---------------------------------------------------------------------------------------------

function costPartText(p: CostPart): string {
  switch (p.k) {
    case 'sacrifice':
      if (p.what.t !== 'self' && p.what.filter.anyOf?.some((f) => f.token === true) && p.what.filter.anyOf.some((f) => f.types?.includes('enchantment'))) return 'sacrifice an artifact, enchantment, or token';
      return 'sacrifice ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n));
    case 'discard': return p.what.t === 'self' ? 'discard ~' : 'discard ' + (p.n === 1 ? article(filterText({ ...p.what.t === 'choose' ? p.what.filter : {}, zone: undefined } as ObjectFilter)) : amountText(p.n) + ' ' + filterText({ ...(p.what.t === 'choose' ? p.what.filter : {}), zone: undefined } as ObjectFilter, true));
    case 'exile':
      if (p.what.t !== 'self' && p.what.filter.anyOf?.some((f) => f.allTypes)) return 'exile ' + amountText(p.n as number) + (p.what.filter.other ? ' other' : '') + ' artifact creatures and/or Vehicles you control';
      return 'exile ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n));
    case 'returnToHand': return 'return ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n)) + " to its owner's hand";
    case 'untapOther': return 'untap ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n));
    case 'tapOther':
      // Crew (CR 702.122a).
      if (p.totalPower !== undefined) return 'tap any number of untapped creatures you control with total power ' + p.totalPower + ' or more';
      return 'tap ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n));
    case 'life': return typeof p.n === 'object' && 'commanderColors' in p.n ? "pay life equal to the number of colors in your commanders' color identity" : 'pay ' + amountText(p.n) + ' life';
    case 'mill': return 'mill ' + (p.n === 1 ? 'a card' : amountText(p.n) + ' cards');
    case 'countersFrom': return 'remove ' + amountText(p.n) + ' counters from among other artifacts, creatures, and planeswalkers you control';
    case 'removeCounters': return 'remove ' + (p.n === 1 ? 'a' : amountText(p.n)) + ' ' + p.kind + ' ' + (p.n === 1 ? 'counter' : 'counters') + ' from ~';
    case 'unread': return p.text;
  }
}

function choose(f: ObjectFilter, n: Quantity): string {
  if (f.other && n === 1) return filterText(f);
  return n === 1 ? article(filterText(f)) : amountText(n) + ' ' + filterText(f, true);
}

export function costText(c: CostIR): string {
  const parts: string[] = [];
  if (c.mana && c.mana.length > 0) parts.push((c.waterbend ? 'Waterbend ' : '') + c.mana.map(symbolText).join(''));
  else if (c.mana) parts.push('{0}');
  if (c.tap) parts.push('{T}');
  if (c.untap) parts.push('{Q}');
  for (const p of c.parts) parts.push(cap(costPartText(p)));
  return parts.join(', ');
}

const STEP_WORDS: Partial<Record<Step, string>> = { upkeep: 'upkeep', draw: 'draw step', end: 'end step', main1: 'precombat main phase', main2: 'postcombat main phase' };

/** A trigger in words: lists of events and the events of grammar/triggerEvents.ts are worded in explainTrigger.ts. */
function triggerText(w: TriggerIR): string {
  // "At the beginning of each of your main phases" (grammar/trigger.ts stepEvent).
  const second = w.or?.length === 1 ? w.or[0] : undefined;
  if (w.ev === 'step' && w.step === 'main1' && w.whose === 'your' && second && second.ev === 'step' && second.step === 'main2' && second.whose === 'your') return 'At the beginning of each of your main phases';
  // "Whenever ~ or another Dragon you control enters" (grammar/trigger.ts selfOrAnother).
  if (second && second.ev === w.ev && second.filter?.other === true && JSON.stringify(w.filter) === '{"nameIsSelf":true}' && JSON.stringify({ ...w, filter: undefined, or: undefined }) === JSON.stringify({ ...second, filter: undefined })) {
    const other = triggerText(second);
    if (/\banother\b/.test(other)) return other.replace(/\banother\b/, '~ or another');
  }
  if (w.made && w.filter) {
    const { controller: _mine, ...made } = w.filter;
    return 'Whenever you create ' + (w.or?.[0]?.ev === 'sacrificed' ? 'or sacrifice ' : '') + aFilter(made);
  }
  const words = triggerWords(w, plainTriggerText, { filterText, aFilter, article });
  // "enchanted player", "the monarch" in place of "a player" (TriggerIR.player).
  if (w.player === undefined) return words;
  const name = w.player === 'monarch' ? 'the monarch' : w.player === 'attachedController' ? "the enchanted permanent's controller" : 'enchanted player';
  return w.ev === 'step' ? words.replace(' of each ', ' of ' + name + "'s ") : words.replace(/\ba player\b/, name);
}

/** Who is attacked (TriggerIR.defender), in words. */
const ATTACKED: Record<NonNullable<TriggerIR['defender']>, string> = {
  you: 'you', notYou: 'one of your opponents', player: 'a player', youOrYours: 'you or a planeswalker you control',
  notYouOrTheirs: 'one of your opponents or a planeswalker an opponent controls', enchanted: 'enchanted player',
};

function plainTriggerText(w: TriggerIR): string {
  const f = w.filter;
  const subject = w.subject === 'attached' ? 'the permanent this is attached to' : w.oneOrMore && f ? 'one or more ' + filterText(f, true) : f ? aFilter(f) : '~';
  const whoseP = w.whose === 'opponent' ? 'an opponent' : w.whose === 'each' ? 'a player' : 'you';
  switch (w.ev) {
    case 'enters': return (f?.nameIsSelf ? 'When ' : 'Whenever ') + subject + ' enters' + (w.untapped ? ' untapped' : w.tapped ? ' tapped' : '');
    case 'chapter': return (w.chapters ?? []).map((n) => ['', 'I', 'II', 'III', 'IV', 'V', 'VI'][n] ?? String(n)).join(', ');
    case 'dies':
      if (w.damagedBy) return 'Whenever ' + subject + (w.damagedInCombat ? ' dealt combat damage by ' : ' dealt damage by ') + (w.damagedBy === 'self' ? '~' : 'equipped creature') + ' this turn dies';
      return (f?.nameIsSelf ? 'When ' : 'Whenever ') + subject + ' dies' + (w.unsacrificed ? ", if it wasn't sacrificed" : '');
    case 'leaves': {
      const where = !w.to ? ' leaves the battlefield' : w.to.includes('graveyard') ? ' dies or is put into exile from the battlefield' : ' is put into exile from the battlefield';
      return (f?.nameIsSelf ? 'When ' : 'Whenever ') + subject + where;
    }
    case 'attacks':
      // "Whenever you attack with ~ and/or your commander" (grammar/trigger.ts).
      if (w.oneOrMore && f?.anyOf?.length === 2 && f.anyOf[0]?.nameIsSelf && f.anyOf[1]?.commander) return 'Whenever you attack with ~ and/or your commander';
      return 'Whenever ' + subject + (w.oneOrMore ? ' attack' : ' attacks') + (w.alone ? ' alone' : '') + (w.defender ? ' ' + ATTACKED[w.defender] : '');
    case 'blocks': return 'Whenever ' + subject + ' blocks' + (w.opposing ? ' ' + aFilter(w.opposing) : '') + (w.alone ? ' alone' : '');
    case 'dealsDamage':
      return 'Whenever ' + subject + ' deals ' + (w.combat ? 'combat damage' : 'damage') + (w.victim ? ' to ' + aFilter(w.victim) : w.whose === 'each' ? ' to a player' : w.whose === 'opponent' ? ' to an opponent' : w.whose === 'your' ? ' to you' : '');
    case 'dealtDamage': return 'Whenever ' + subject + ' is dealt damage';
    case 'becomesTarget': {
      const by = w.whose === 'opponent' ? ' an opponent controls' : w.whose === 'your' ? ' you control' : '';
      // Once for each spell or ability, told from its side.
      if (w.oneOrMore) return 'Whenever a spell or ability' + by + ' targets ' + (f ? aFilter(f) : 'something');
      const nth = w.nth !== undefined ? ' for the ' + (['first', 'second', 'third', 'fourth', 'fifth'][w.nth - 1] ?? w.nth + 'th') + ' time each turn' : '';
      return 'Whenever ' + (w.you === 'only' ? 'you become' : (w.you ? 'you or ' : '') + subject + ' becomes') + ' the target of a spell or ability' + by + nth;
    }
    case 'becomesBlocked': return 'Whenever ' + subject + ' becomes blocked' + (w.opposing ? ' by ' + aFilter(w.opposing) : '');
    case 'untapped': return 'Whenever ' + subject + ' becomes untapped';
    case 'unattached': return 'Whenever ' + subject + ' becomes unattached from a permanent';
    case 'transforms': return 'Whenever ' + subject + ' transforms' + (w.toBack ? ' to its back face' : '');
    case 'chapterResolved': return 'Whenever the final chapter ability of a Saga you control resolves';
    case 'tapped': return 'Whenever ' + subject + ' becomes tapped';
    case 'crewed': return 'Whenever ' + subject + ' becomes crewed';
    case 'unlocks': return 'When you unlock this door';
    case 'attackTriggers': return 'Whenever an attacking ability of a creature you control triggers';
    case 'cast':
      if (f?.nameIsSelf) return 'When you cast ~' + (w.mode === undefined ? '' : ' with its ' + (['first', 'second', 'third', 'fourth'][w.mode] ?? w.mode + 1 + 'th') + ' mode');
      if (w.nth !== undefined) return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'cast your ' : 'casts their ') + (['first', 'second', 'third', 'fourth'][w.nth - 1] ?? 'first') + ' spell each turn';
      return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'cast' : 'casts') + ' ' + (f ? article(filterText({ ...f, zone: 'stack' })) : 'a spell') + (w.targeting ? ' that targets ' + (w.targeting.nameIsSelf ? '~' : article(filterText(w.targeting))) : '') + (w.notOwned ? " they don't own" : '') + (w.notFromHand ? ' from anywhere other than ' + (w.whose === 'your' ? 'your' : 'their') + ' hand' : '');
    case 'mills': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'mill' : 'mills') + (w.oneOrMore ? ' one or more ' + filterText({ ...(f ?? {}), zone: 'library' }, true) : ' ' + article(filterText({ ...(f ?? {}), zone: 'library' })));
    case 'bends': return 'Whenever ' + whoseP + ' waterbend, earthbend, firebend, or airbend';
    case 'scries': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'scry or surveil' : 'scries or surveils');
    case 'proliferates': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'proliferate' : 'proliferates');
    case 'draws': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'draw' : 'draws') + ' a card' + (w.notFirstOfDrawStep ? ' except the first one they draw in each of their draw steps' : '');
    case 'gainsLife': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'gain' : 'gains') + ' life';
    case 'step': {
      if (w.step === 'beginCombat') return w.whose === 'your' ? 'At the beginning of combat on your turn' : 'At the beginning of each combat';
      if (w.step === 'endCombat') return 'At the end of combat';
      const whose = w.whose === 'your' ? 'your' : w.whose === 'opponent' ? "each opponent's" : 'each';
      return 'At the beginning of ' + whose + ' ' + (STEP_WORDS[w.step as Step] ?? String(w.step));
    }
    case 'state': return 'When ' + (w.cond ? conditionText(w.cond) : 'a state is true');
    case 'becomesMonarch': return 'Whenever ' + whoseP + (w.whose === 'your' ? ' become' : ' becomes') + ' the monarch';
    default: return 'Whenever ' + subject + ' ' + w.ev;
  }
}

export function conditionText(c: ConditionIR): string {
  switch (c.c) {
    case 'controls': {
      const theirs = c.filter.controller === 'opponent';
      const f: ObjectFilter = theirs ? (({ controller: _c, ...rest }) => rest)(c.filter) : c.filter;
      const head = theirs ? 'an opponent controls ' : 'you control ';
      if (!theirs && !c.n && Object.keys(f).join() === 'commander') return 'you control a commander';
      if (!theirs && !c.n && f.commander && f.owner === 'you') return 'you control your commander';
      if (c.n) return head + c.n[1] + (c.n[0] === '<=' ? ' or fewer ' : ' or more ') + filterText(f, true);
      return head + aFilter(f);
    }
    case 'turnFact': return turnFactText(c.fact, refText, aFilter);
    case 'happened': {
      const moreWords = happenedMoreText(c);
      if (moreWords !== null) return moreWords;
      const spell = c.what === 'noncreatureSpell' ? 'noncreature spell' : 'spell';
      const more = c.n ? c.n[1] + (c.n[0] === '<=' ? ' or fewer ' : ' or more ') : null;
      switch (c.what) {
        case 'spell': case 'noncreatureSpell':
          return (c.who === 'opponent' ? 'an opponent cast ' : "you've cast ") + (more !== null ? more + spell + 's' : article(spell)) + ' this turn';
        case 'lifeLost': return (c.who === 'opponent' ? 'an opponent' : 'you') + ' lost life this turn';
        case 'lifeGained': return 'you gained ' + (more !== null ? more : '') + 'life this turn';
        case 'landPlayed': return 'you have played a land this turn';
        case 'creatureDied': return c.who === 'you' ? 'a creature you controlled died this turn' : more !== null ? more + 'creatures died this turn' : 'a creature died this turn';
        case 'attack': return c.who === 'anyone' ? 'a creature attacked this turn' : more !== null ? 'you attacked with ' + more + 'creatures this turn' : 'you attacked this turn';
      }
      return 'a condition';
    }
    case 'attacked': return (c.what.t === 'self' ? '~' : refText(c.what)) + ' attacked this turn';
    case 'result': {
      const more = c.n ? c.n[1] + (c.n[0] === '<=' ? ' or fewer ' : c.n[0] === '=' ? ' ' : ' or more ') : null;
      const tail = ' this way';
      if (c.of === 'died') return (more !== null ? more + resultNoun('x', c.filter, true).replace(/ x$/, '') + ' died' : article(resultNoun('x', c.filter, false).replace(/ x$/, '')) + ' died') + tail;
      if (c.of === 'returned') return (more !== null ? more + resultNoun(c.of, c.filter, true).replace(' returned ', ' were returned ') : article(resultNoun(c.of, c.filter, false)).replace(' returned ', ' was returned ')) + tail;
      return more !== null ? more + resultNoun(c.of, c.filter, true).replace(/ (\S+)$/, ' were $1') + tail : article(resultNoun(c.of, c.filter, false)).replace(/ (\S+)$/, ' was $1') + tail;
    }
    case 'dealtThisWay': return (c.who === 'you' ? 'you were' : c.who === 'anOpponent' ? 'an opponent was' : 'a player was') + ' dealt ' + c.n[1] + ' or more damage this way';
    case 'spentFrom': return 'you spent mana from ' + aFilter(c.filter) + (c.of === 'this' ? ' to activate this ability' : ' to cast it');
    case 'kicked': return '~ was kicked';
    case 'paidExtra': return "~'s additional cost was paid";
    case 'gifted': return 'the gift was promised';
    case 'halfLife': return "a player's life total is less than or equal to half their starting life total";
    case 'ownAll': return 'you both own and control ' + c.names.join(', ') + ', and ~';
    case 'designated': return c.as === 'monarch' ? "you're the monarch" : "you have the city's blessing";
    case 'targeted': return 'a target was chosen';
    case 'controllerPoisoned': return 'its controller is poisoned';
    case 'castFromZone': return '~ was cast from a ' + c.zone;
    case 'escaped': return '~ escaped';
    case 'youCast': return c.fromHand ? 'you cast it from your hand' : 'you cast it';
    case 'couldNot': return "you can't";
    case 'unpaid': return "they don't";
    case 'forPlayer': {
      const who = { anOpponent: 'an opponent', eachOpponent: 'each opponent', aPlayer: 'a player', eachPlayer: 'each player', defendingPlayer: 'defending player' }[c.who];
      const k = c.cond;
      if (k.c === 'compare' && typeof k.a === 'object' && typeof k.b === 'number' && (k.cmp === '<=' || k.cmp === '>=')) {
        if ('lifeOf' in k.a && k.a.lifeOf === 'thatPlayer') return who + ' has ' + k.b + (k.cmp === '<=' ? ' or less life' : ' or more life');
        if ('cards' in k.a && k.a.of === 'thatPlayer' && k.a.cards === 'library') return 'a library has ' + k.b + (k.cmp === '<=' ? ' or fewer' : ' or more') + ' cards in it';
        if ('cards' in k.a && k.a.of === 'thatPlayer' && k.a.cards === 'hand' && k.cmp === '<=' && k.b === 0) return who + ' has no cards in hand';
        if ('cards' in k.a && k.a.of === 'thatPlayer') return who + ' has ' + k.b + (k.cmp === '<=' ? ' or fewer' : ' or more') + ' cards in their ' + k.a.cards;
      }
      if (k.c === 'compare' && (k.cmp === '<' || k.cmp === '>') && typeof k.a === 'object' && 'count' in k.a && typeof k.b === 'object' && 'count' in k.b && k.a.count.controller === 'you' && k.b.count.controller === 'thatPlayer') {
        const { controller: _c, ...f } = k.a.count;
        return 'you control ' + (k.cmp === '>' ? 'more ' : 'fewer ') + filterText(f, true) + ' than ' + who;
      }
      // "you have more life than each opponent" (grammar/conditionMore.ts).
      if (k.c === 'compare' && (k.cmp === '<' || k.cmp === '>') && typeof k.a === 'object' && 'lifeOf' in k.a && k.a.lifeOf === 'you' && typeof k.b === 'object' && 'lifeOf' in k.b && k.b.lifeOf === 'thatPlayer') {
        return 'you have ' + (k.cmp === '>' ? 'more' : 'less') + ' life than ' + who;
      }
      return 'for ' + who + ', ' + conditionText(k);
    }
    case 'is': {
      if (c.filter.notPutByMe) return 'this did not put it there';
      const f = c.filter;
      const keys = Object.keys(f);
      if (keys.join() === 'enteredThisTurn') return (c.what.t === 'self' ? '~' : c.what.t === 'it' ? 'it' : refText(c.what)) + ' entered the battlefield this turn';
      const only = (k: keyof ObjectFilter): boolean => keys.length === 1 && keys[0] === k;
      const has = only('keyword') ? KEYWORDS[f.keyword as keyof typeof KEYWORDS].name.toLowerCase()
        : only('power') && f.power ? 'power ' + f.power[1] + (CMP_WORDS[f.power[0]] ?? '')
        : only('toughness') && f.toughness ? 'toughness ' + f.toughness[1] + (CMP_WORDS[f.toughness[0]] ?? '')
        : only('manaValue') && f.manaValue ? 'mana value ' + f.manaValue[1] + (CMP_WORDS[f.manaValue[0]] ?? '') : null;
      const is = only('name') ? 'named ' + f.name : only('designation') ? String(f.designation) : only('tapped') ? (f.tapped ? 'tapped' : 'untapped') : only('attacking') ? 'attacking' : only('blocking') ? 'blocking' : only('token') && f.token ? 'a token' : only('commander') && f.commander ? 'a commander'
        : only('supertypes') && f.supertypes?.length === 1 && f.supertypes[0] === 'legendary' ? 'legendary' : f.nameIsSelf ? '~' : article(filterText(f));
      const w = c.what;
      if (w.t === 'it') return has !== null ? 'it has ' + has : "it's " + is;
      const subject = w.t === 'self' ? '~' : refText(w);
      return subject + (has !== null ? ' has ' + has : ' is ' + is);
    }
    case 'not':
      if (c.cond.c === 'happened' && c.cond.what === 'landPlayed') return "you haven't played a land this turn";
      if (c.cond.c === 'happened' && c.cond.what === 'attack' && c.cond.who === 'anyone') return 'no creatures attacked this turn';
      if (c.cond.c === 'happened' && (c.cond.what === 'spell' || c.cond.what === 'noncreatureSpell') && c.cond.who === 'you' && !c.cond.n) return "you haven't cast " + article(c.cond.what === 'spell' ? 'spell' : 'noncreature spell') + ' this turn';
      if (c.cond.c === 'attacked') return (c.cond.what.t === 'self' ? '~' : refText(c.cond.what)) + " didn't attack this turn";
      if (c.cond.c === 'controls' && !c.cond.n) return 'you control no ' + filterText(c.cond.filter, true);
      if (c.cond.c === 'yourTurn') return "it's not your turn";
      if (c.cond.c === 'compare' && typeof c.cond.a === 'object' && 'countersOn' in c.cond.a && c.cond.cmp === '>=' && c.cond.b === 1) return (c.cond.a.countersOn.t === 'self' ? '~' : 'it') + " doesn't have " + article(c.cond.a.kind + ' counter') + ' on it';
      return 'not ' + conditionText(c.cond);
    case 'yourTurn': return "it's your turn";
    case 'somePlayerHand': return 'a player has ' + c.atMost + ' or fewer cards in hand';
    case 'opponentPoisoned': return 'an opponent has ' + c.poison + ' or more poison counters';
    case 'newSinceUpkeep': return '~ came under your control since the beginning of your last upkeep';
    case 'mainPhase': return c.whose === 'your' ? "it's your main phase" : "it's a main phase";
    case 'compare':
      if (typeof c.a === 'object' && 'x' in c.a && c.cmp === '>=' && typeof c.b === 'number') return 'X is ' + c.b + ' or more';
      if (typeof c.a === 'object' && 'sameName' in c.a && typeof c.b === 'number') return 'you control ' + c.b + (c.cmp === '>=' ? ' or more ' : ' or fewer ') + filterText({ ...c.a.sameName, controller: undefined, zone: undefined } as ObjectFilter, true) + ' with the same name as one another';
      if (typeof c.a === 'object' && 'distinctNames' in c.a && typeof c.b === 'number') return 'you control ' + c.b + (c.cmp === '>=' ? ' or more ' : ' or fewer ') + filterText({ ...c.a.distinctNames, controller: undefined, zone: undefined } as ObjectFilter, true) + ' with different names';
      if (typeof c.a === 'object' && 'count' in c.a && c.a.count.controller === 'opponent' && c.a.count.types?.[0] === 'land' && typeof c.b === 'number') return 'your opponents control ' + c.b + ' or more lands';
      { const chance = chanceCondition(c); if (chance !== null) return chance; }
      if (typeof c.a === 'object' && 'bound' in c.a && c.a.bound === 'castNth' && c.cmp === '=' && typeof c.b === 'number') return "it's the " + (['first', 'second', 'third', 'fourth'][c.b - 1] ?? c.b + 'th') + " spell you've cast this turn";
      if (typeof c.a === 'object' && 'spent' in c.a && c.cmp === '>=' && c.b === 1) return (c.a.spent === 'any' ? 'mana' : '{' + c.a.spent + '}') + ' was' + spentOn(c.a.of);
      if (typeof c.a === 'object' && 'result' in c.a && c.cmp === '>=' && c.b === 1) return c.a.result === 'excess' ? 'excess damage was dealt this way' : quantityText(c.a) + ' is 1 or more';
      if (typeof c.a === 'object' && 'bound' in c.a && c.a.bound === 'amount' && typeof c.b === 'number') return 'you gained ' + c.b + (c.cmp === '<=' ? ' or less life' : ' or more life');
      if (typeof c.a === 'object' && 'lifeOf' in c.a && typeof c.b === 'number') return 'you have ' + c.b + (c.cmp === '<=' ? ' or less life' : ' or more life');
      if (typeof c.a === 'object' && 'countersOn' in c.a && c.cmp === '=' && c.b === 0) return (c.a.countersOn.t === 'self' ? '~' : 'it') + ' has no ' + c.a.kind + ' counters on it';
      if (typeof c.a === 'object' && 'countersOn' in c.a && typeof c.b === 'number') return (c.a.countersOn.t === 'self' ? '~' : 'it') + ' has ' + (c.cmp === '<' ? 'fewer than ' + c.b + ' ' : c.b + (c.cmp === '<=' ? ' or fewer ' : ' or more ')) + c.a.kind + ' counters on it';
      if (typeof c.a === 'object' && 'cards' in c.a && typeof c.b === 'number') {
        const n = c.b + (c.cmp === '<=' ? ' or fewer' : ' or more');
        return c.a.cards === 'hand' ? 'you have ' + n + ' cards in hand' : 'there are ' + n + ' cards in your graveyard';
      }
      if (typeof c.a === 'object' && 'total' in c.a && c.a.total === 'power' && !c.a.greatest && c.a.of.controller === 'you' && typeof c.b === 'number' && c.cmp === '>=') {
        const { controller: _c, ...f } = c.a.of;
        return filterText(f, true) + ' you control have total power ' + c.b + ' or greater';
      }
      if (typeof c.a === 'object' && 'players' in c.a && typeof c.b === 'number' && c.cmp === '>=') return 'you have ' + c.b + ' or more opponents';
      if (typeof c.a === 'object' && 'devotion' in c.a && typeof c.b === 'number' && c.cmp === '<') return quantityText(c.a) + ' is less than ' + c.b;
      if (typeof c.a === 'object' && 'count' in c.a && c.a.count.zone === 'graveyard' && c.a.count.controller === 'you' && typeof c.b === 'number' && c.cmp === '>=') {
        const { zone: _z, controller: _c, ...f } = c.a.count;
        return 'you have ' + c.b + ' or more ' + filterText(f, true).replace(/ cards$/, '') + ' cards in your graveyard';
      }
      if (typeof c.a === 'object' && 'total' in c.a && c.a.greatest && c.a.total === 'power' && typeof c.b === 'object' && 'total' in c.b && c.b.greatest && c.cmp === '>=') {
        return 'you control a creature with the greatest power among creatures on the battlefield';
      }
      if (JSON.stringify(c.a).startsWith('{"minus":[{"count":{"subtypes":["Cave"]')) return 'the number of other Caves you control plus the number of Cave cards in your graveyard is three or greater';
      return statCompareText(c, quantityText) ?? 'a condition';
    case 'all':
      // The count beside it only says that there is one to be the greatest.
      if (c.conds.length === 2 && JSON.stringify(c.conds[1]).includes('"total":"manaValue","of":{"types":["artifact"]},"greatest":true')) return 'you control the artifact with the greatest mana value or tied for the greatest mana value';
      return c.conds.map(conditionText).join(' and ');
    case 'any': {
      // "it's a commander or legendary creature".
      const [x, y] = c.conds;
      if (c.conds.length === 2 && x?.c === 'is' && y?.c === 'is' && x.what.t === 'it' && y.what.t === 'it' && Object.keys(x.filter).join() === 'commander' && x.filter.commander) {
        return "it's a commander or " + filterText(y.filter);
      }
      // "you control a Forest or an Island".
      if (c.conds.length === 2 && c.conds.every((x) => x.c === 'controls' && x.filter.controller !== 'opponent')) {
        return conditionText(c.conds[0] as ConditionIR) + ' or ' + conditionText(c.conds[1] as ConditionIR).replace(/^you control /, '');
      }
      return c.conds.map(conditionText).join(' or ');
    }
    case 'manual': return c.text;
  }
}

function affectedText(a: Extract<StaticIR, { layer: unknown }>['affected']): { text: string; many: boolean } {
  // "Creatures you control other than legendary Knights": a group without another.
  if ('filter' in a && a.filter.not && Object.keys(a.filter.not).length > 1) {
    const { not, ...rest } = a.filter;
    return { text: cap(filterText(rest, true)) + ' other than ' + filterText(not, true), many: true };
  }
  // "Skeletons you control and other Zombies you control": each group by its own words.
  if ('filter' in a && a.filter.anyOf && Object.keys(a.filter).every((k) => k === 'anyOf' || k === 'other' || k === 'controller')) {
    const { anyOf, ...shared } = a.filter;
    return { text: cap(list(anyOf.map((g) => filterText({ ...shared, ...g }, true)), 'and')), many: true };
  }
  if ('filter' in a) return { text: cap(filterText(a.filter, true)), many: true };
  return { text: cap(refText(a)), many: false };
}

function staticText(mods: readonly StaticIR[]): string {
  const sentences: string[] = [];
  let i = 0;
  while (i < mods.length) {
    const m = mods[i] as StaticIR;
    if ('rule' in m) {
      const r = m.rule;
      // CR 509.1c: said of the creatures that could block, not of the one they must block.
      if (r.k === 'lure') { sentences.push('All creatures able to block ' + ('filter' in r.affected ? filterText(r.affected.filter, true) : refText(r.affected)) + ' do so'); i++; continue; }
      if (r.k === 'attackLimit') { sentences.push('No more than ' + (r.n === 1 ? 'one creature' : r.n + ' creatures') + ' can attack ~ each combat'); i++; continue; }
      if ('affected' in r) {
        const who = affectedText(r.affected);
        const parts: string[] = [];
        let j = i;
        while (j < mods.length) {
          const n = mods[j] as StaticIR;
          const same = 'rule' in n ? 'affected' in n.rule && JSON.stringify(n.rule.affected) === JSON.stringify(r.affected) : JSON.stringify(n.affected) === JSON.stringify(r.affected);
          if (!same) break;
          parts.push(changeText(n, who.many));
          j++;
        }
        sentences.push(who.text + ' ' + parts.join(' and '));
        i = j;
        continue;
      }
      if (r.k === 'playerCant') {
        // "Your opponents can't cast spells or activate abilities"; "You can't lose the game, and your opponents can't win the game".
        let text = ruleText(r);
        let j = i + 1;
        for (; j < mods.length; j++) {
          const n = mods[j] as StaticIR;
          if (!('rule' in n) || n.rule.k !== 'playerCant') break;
          const more = playerCantText(n.rule, false);
          if (n.rule.who === r.who && more.startsWith("can't ")) text += ' or ' + more.slice(6);
          else text += ', and ' + ruleText(n.rule).replace(/^[A-Z]/, (ch) => ch.toLowerCase());
        }
        sentences.push(text);
        i = j;
        continue;
      }
      sentences.push(ruleText(r));
      i++;
      continue;
    }
    const who = affectedText(m.affected);
    const parts: string[] = [];
    let j = i;
    while (j < mods.length) {
      const n = mods[j] as StaticIR;
      const aff = 'rule' in n ? ('affected' in n.rule ? n.rule.affected : null) : n.affected;
      if (JSON.stringify(aff) !== JSON.stringify(m.affected)) break;
      parts.push(changeText(n, who.many));
      j++;
    }
    sentences.push(who.text + ' ' + parts.join(' and '));
    i = j;
  }
  return sentences.join('. ');
}

function changeText(m: StaticIR, many: boolean): string {
  if ('rule' in m) {
    const r = m.rule;
    switch (r.k) {
      case 'cantAttack': return r.defender ? "can't attack you" + (r.planeswalkers ? ' or planeswalkers you control' : '') : "can't attack";
      case 'cantBlock': return "can't block";
      case 'cantBeBlocked': return "can't be blocked";
      case 'cantBeBlockedBy':
        if (r.byPower || r.unlessBy) return "can't be blocked " + blockedByText(r);
        if (r.by.not && Object.keys(r.by).length === 1 && Object.keys(r.by.not).length > 1) return "can't be blocked except by " + filterText(r.by.not, true);
        return "can't be blocked by " + filterText(r.by, true);
      case 'mustAttack': return r.goad ? (many ? 'are goaded' : 'is goaded') : many ? 'attack each combat if able' : 'attacks each combat if able';
      case 'mustBlock': return many ? 'block each combat if able' : 'blocks each combat if able';
      case 'cantActivate': return (many ? "can't have their activated abilities activated" : "can't have its activated abilities activated") + (r.exceptMana ? " unless they're mana abilities" : '');
      case 'crewBonus': return (many ? 'crew as though their power were ' : 'crews as though its power were ') + r.n + ' greater';
      case 'winOnEmptyDraw': return 'if you would draw a card from an empty library, you win the game instead';
      case 'drawInOthers': return "you draw a card during each opponent's draw step";
      case 'noLegendRule': return "aren't subject to the legend rule";
      case 'doesntUntap': {
        // Whose untap step: the controller's of the thing itself, which is you only for your own permanent (CR 502.3).
        const own = !('filter' in r.affected) && r.affected.t === 'self';
        return many ? "don't untap during their controllers' untap steps" : own ? "doesn't untap during your untap step" : "doesn't untap during its controller's untap step";
      }
      case 'damageByToughness': return many ? 'assign combat damage equal to their toughness rather than their power' : 'assigns combat damage equal to its toughness rather than its power';
      case 'maxBlockers': return "can't be blocked by more than " + (r.n === 1 ? 'one creature' : r.n + ' creatures');
      case 'staysExiled': return "can't be put into the command zone from exile";
      case 'extraBlocks': return r.n === null ? 'can block any number of creatures' : 'can block an additional creature each combat';
      case 'cantAttackUnless': return "can't attack unless " + (r.cond.c === 'controls' ? article(filterText({ ...r.cond.filter, attacking: undefined } as ObjectFilter)) + ' is also attacking' : conditionText(r.cond));
      case 'attackCost': case 'blockCost': {
        if (r.k === 'attackCost' && r.perCounter) return "can't attack you or planeswalkers you control unless its controller pays {X}, where X is the number of counters on that creature";
        const paid = ' unless ' + (many ? 'their' : 'its') + ' controller pays ' + costText(r.cost) + (many ? ' for each of those creatures' : '');
        return (r.k === 'blockCost' ? "can't block" : r.defender ? "can't attack you" : "can't attack") + paid;
      }
      default: return ruleText(r);
    }
  }
  if (m.modify.k === 'addPT') {
    const { power, toughness } = m.modify;
    if (typeof power === 'object' && 'count' in power && JSON.stringify(power) === JSON.stringify(toughness)) return (many ? 'get' : 'gets') + ' +1/+1 for each ' + filterText(power.count);
    return (many ? 'get ' : 'gets ') + ptText(power) + '/' + ptText(toughness);
  }
  if (m.modify.k === 'addAbilities') return (many ? 'have ' : 'has ') + grantedText(m.modify.abilities);
  // CR 205.1b: "is a Wizard in addition to its other types".
  if (m.modify.k === 'addTypes' && m.modify.types.length === 0) {
    const words = [...m.modify.types.map((t) => t.charAt(0).toUpperCase() + t.slice(1)), ...m.modify.subtypes].join(' ');
    return (many ? 'are ' : 'is ' + (/^[AEIOU]/.test(words) ? 'an ' : 'a ')) + words + (many ? 's' : '') + ' in addition to ' + (many ? 'their' : 'its') + ' other types';
  }
  if (m.modify.k === 'addColors') return (many ? 'are ' : 'is ') + list(m.modify.colors.map((c) => COLOR_NAMES[c]), 'and') + ' in addition to ' + (many ? 'their' : 'its') + ' other colors';
  // CR 613.1b: "You control enchanted creature".
  if (m.modify.k === 'control') return (many ? 'are' : 'is') + ' under your control';
  if (m.modify.k === 'everyCreatureType') return (many ? 'are' : 'is') + ' every creature type' + (m.modify.elsewhere ? ', and so are your creature spells and cards in other zones' : '');
  return becomeModText(m.modify, 'is', many, quantityText) ?? 'change';
}

/** Who can't block it: "by creatures with greater power", "except by creatures with flying or Dragons". */
function blockedByText(r: { by: ObjectFilter; unlessBy?: ObjectFilter[]; byPower?: string }): string {
  if (r.byPower) return r.byPower === '<=' ? 'except by creatures with greater power' : 'by creatures with greater power';
  if (r.unlessBy) return 'except by ' + r.unlessBy.map((f) => filterText(f, true)).join(' or ');
  if (r.by.not && Object.keys(r.by).length === 1 && Object.keys(r.by.not).length > 1) return 'except by ' + filterText(r.by.not, true);
  return 'by ' + filterText(r.by, true);
}

/** A combat rule a resolving effect makes: "~ can't be blocked by creatures with power 3 or greater this turn". */
function combatRuleText(s: Extract<StepIR, { op: 'combatRule' }>): string {
  const who = refText(s.what);
  const when = s.thisCombat ? ' this combat' : s.dur === 'untilEOT' ? ' this turn' : durText(s.dur);
  const r = s.rule;
  switch (r.k) {
    case 'cantBeBlockedBy': return who + " can't be blocked " + blockedByText(r) + when;
    case 'mustBlock': return who + ' blocks' + (r.whom ? ' ' + refText(r.whom) : '') + when + ' if able';
    case 'extraBlocks': return who + (r.n === null ? ' can block any number of creatures' : ' can block an additional creature') + when;
    case 'cantAttackYou': return who + " can't attack you" + when;
    case 'maxBlockers': return who + " can't be blocked by more than " + (r.n === 1 ? 'one creature' : r.n + ' creatures') + when;
    case 'mustAttackYou': return who + ' attacks you' + when + ' if able';
    case 'lure': return 'all creatures able to block ' + who + when + ' do so';
    default: {
      const one = s.what.t === 'self' || s.what.t === 'enchanted' || s.what.t === 'equipped' || (s.what.t === 'target' && s.what.req.max === 1);
      return who + (r.k === 'blockCost' ? " can't block" : r.alsoBlock ? " can't attack or block" : " can't attack") + when + ' unless ' + (one ? 'its controller pays ' + costText(r.cost) : 'their controller pays ' + costText(r.cost) + ' for each of those creatures');
    }
  }
}

function ruleText(r: Extract<StaticIR, { rule: unknown }>['rule']): string {
  switch (r.k) {
    case 'extraLandDrops': return r.n === 1 ? 'You may play an additional land on each of your turns' : 'You may play ' + (NUMBER_NAMES[r.n] ?? r.n) + ' additional lands on each of your turns';
    case 'maxHandSize': return r.n === null ? 'You have no maximum hand size' : 'Your maximum hand size is ' + r.n;
    case 'skip': return skipRuleText(r);
    case 'costChange': return costChangeText(r, false);
    case 'playerCant': if (r.what === 'ignoreHexproof') return HEXPROOF_SEEN; if (r.overLands) return "Each opponent can't cast noncreature spells with mana value greater than the number of lands that player controls"; return GROUP_WORDS[r.who as 'you'] === undefined ? PLAYER_WORDS[r.who] + ' ' + playerCantText(r, true) : GROUP_WORDS[r.who as 'you'] + ' ' + playerCantText(r, false);
    case 'objectCant': return objectCantText(r);
    case 'damageAsInfect': return 'All damage is dealt to ' + (r.who === 'you' ? 'you' : 'players') + ' as though its source had infect';
    case 'lifeCantChange':
      if (r.who !== 'you') return "Players' life totals can't change";
      if (r.damageOnly) return "Damage doesn't cause you to lose life";
      return r.exceptCombatDamage ? "Your life total can't be reduced by sources other than combat damage" : "Your life total can't change";
    case 'revealTop': return 'Play with the top card of your library revealed';
    case 'tapBonus': return r.add === 'produced' ? 'Whenever you tap a land for mana, add one mana of any type that land produced'
      : (r.of ? 'Whenever you tap ' + article(r.of) + ' for mana, add an additional ' : 'Whenever enchanted land is tapped for mana, its controller adds an additional ') + r.add.map((t) => '{' + t + '}').join('');
    case 'castFrom':
      if (r.counter === 'stash') return "During your turn, you may play cards you don't own with stash counters on them from exile, and mana of any type can be spent to cast those spells";
      if (r.counter === 'collection') return 'Once each turn, you may play a card from exile with a collection counter on it if it was exiled by an ability you controlled, and you may spend mana as though it were mana of any color to cast it';
      if (r.payLife) return 'Once during each of your turns, you may cast ' + article(filterText({ ...r.cards, zone: 'stack' })) + ' by paying life equal to its mana value rather than paying its mana cost';
      if (r.cards.nameIsSelf) return 'You may cast ~ from your ' + r.zone;
      if (r.zone === 'library') return 'You may ' + (r.play ? 'play ' + filterText(r.cards, true) : 'cast ' + filterText({ ...r.cards, zone: 'stack' }, true)) + ' from the top of your library';
      // "Once during each of your turns, you may cast a Dragon creature spell from your graveyard" (grammar/casts.ts).
      if (r.oncePerTurn && r.yourTurn) return 'Once during each of your turns, you may cast ' + article(filterText({ ...r.cards, zone: 'stack' })) + ' from your ' + r.zone;
      if (!r.play && !(r.cards.types ?? []).includes('land') && Object.keys(r.cards).length > 0) return 'You may cast ' + filterText({ ...r.cards, zone: 'stack' }, true) + ' from your ' + r.zone;
      return 'You may play ' + filterText(r.cards, true) + ' from your ' + r.zone;
    case 'manual': return r.text;
    case 'flashIfTargets': return 'You may cast ~ as though it had flash if it targets a commander';
    case 'companion': return r.text;
    case 'copyEquippedTokens': return 'as long as ~ is attached to a creature, the first time you would create one or more tokens each turn, you may instead create that many tokens that are copies of equipped creature';
    case 'sacrificeForLess': return 'As an additional cost to cast ~, you may sacrifice any number of nonland permanents, each taking {1} off';
    case 'manaLifeCost': return 'mana abilities of ~ cost an additional ' + r.n + ' life to activate';
    case 'cantBeAttacked': return "can't be attacked";
    case 'cantBeCountered': return "~ can't be countered";
    case 'additionalCost': return 'As an additional cost to cast ~, ' + (r.optional ? 'you may ' : '') + costText(r.cost).replace(/^[A-Z]/, (ch) => ch.toLowerCase()) + (r.or ? (r.or.parts.length === 0 ? ' or pay ' : ' or ') + costText(r.or).replace(/^[A-Z]/, (ch) => ch.toLowerCase()) : '');
    case 'flashFor': return 'You may cast ' + filterText({ ...r.spells, zone: 'stack' }, true) + ' as though they had flash';
    case 'lookAtTop': return 'You may look at the top card of your library any time';
    case 'altCost': return 'You may cast ~ ' + (r.from ? 'from your ' + r.from + ' ' : '') + (r.cost.parts.length === 0 && !r.cost.mana ? 'without paying its mana cost' : 'for ' + costText(r.cost)) + (r.cond ? ' if ' + conditionText(r.cond) : '');
    case 'castOnlyIf': return 'Cast ~ only ' + [...(r.during ? ['during ' + duringText(r.during)] : []), ...(r.cond ? [onlyIfText(r.cond)] : [])].join(' and only ');
    default: return r.k;
  }
}

/** The players a static rule is about, as a sentence starts. */
const GROUP_WORDS: Readonly<Partial<Record<PlayerRef, string>>> = { you: 'You', eachOpponent: 'Your opponents', eachPlayer: 'Players' };

/** "can't gain life", "can't cast more than one spell each turn"; one: said of a single player ("has hexproof"). */
const HEXPROOF_SEEN = "your opponents and creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof";

function playerCantText(r: Extract<RuleModIR, { k: 'playerCant' }>, one: boolean): string {
  const { during, exceptMana, ...rest } = r;
  if (during || exceptMana) return playerCantText(rest, one) + (during ? ' during their main phases' : '') + (exceptMana ? " unless they're mana abilities" : '');
  switch (r.what) {
    case 'ignoreHexproof': return HEXPROOF_SEEN;
    case 'startOver': return 'start over instead of losing the game';
    case 'protected': return r.filter?.types ? 'have protection from ' + r.filter.types.map((type) => (type === 'sorcery' ? 'sorceries' : type + 's')).join(' and from ') : 'gain protection from everything';
    case 'gainLife': return "can't gain life";
    case 'becomeMonarch': return "can't become the monarch";
    case 'drawCards': return r.limitPerTurn === undefined ? "can't draw cards" : "can't draw more than " + r.limitPerTurn + (r.limitPerTurn === 1 ? ' card' : ' cards') + ' each turn';
    case 'search': return "can't search libraries";
    case 'getCounters': return "can't get " + (r.counterKind ?? 'any') + ' counters';
    case 'cast':
      if (r.limitPerTurn !== undefined) return "can't cast more than " + r.limitPerTurn + (r.limitPerTurn === 1 ? ' spell' : ' spells') + ' each turn';
      return "can't cast " + filterText({ ...r.filter, zone: 'stack' }, true) + (r.from && !r.from.includes('hand') ? ' from anywhere other than hands' : '');
    case 'activate': return "can't activate abilities" + (r.filter ? ' of ' + filterText(r.filter, true) : '');
    case 'playLand': return r.from ? "can't play lands from graveyards" : "can't play lands";
    case 'loseGame': return "can't lose the game";
    case 'loseToLife': return "don't lose the game for having 0 or less life";
    case 'winGame': return "can't win the game";
    case 'gainControl': return "can't gain control of permanents you own";
    case 'beTargeted': return (one ? 'has ' : 'have ') + (r.by === 'opponents' ? 'hexproof' : 'shroud');
  }
}

/** What follows the objects a rule is about: "can't be sacrificed". */
function objectCantText(r: Extract<RuleModIR, { k: 'objectCant' }>): string {
  switch (r.what) {
    case 'beSacrificed': return "can't be sacrificed";
    case 'enter': return "can't enter the battlefield from " + (r.from ?? []).map((z) => ({ library: 'libraries', hand: 'hands', graveyard: 'graveyards' } as Record<string, string>)[z] ?? z).join(' or ');
    case 'becomeUnattached': return "can't become unattached unless equipped creature leaves the battlefield";
    case 'getCounters': return r.counterKind === undefined ? "can't have counters put on them" : "can't get " + r.counterKind + ' counters';
    case 'beCountered': return "can't be countered";
    case 'beTargeted': {
      const theirs = r.by?.who !== 'anyone';
      if (r.by?.spells === undefined) return "can't be the target of spells or abilities" + (theirs ? ' your opponents control' : '');
      const { colors, ...rest } = r.by.spells;
      if (colors && colors.length > 1 && Object.keys(rest).length === 0) return "can't be the target of " + colors.map((c) => COLOR_NAMES[c]).join(' or ') + ' spells' + (theirs ? ' your opponents control' : '');
      return "can't be the target of " + filterText({ ...r.by.spells, zone: 'stack', ...(theirs ? { controller: 'opponent' as const } : {}) }, true);
    }
  }
}

/** A cost change (CR 601.2f); turn: one made by an effect for the turn. */
function costChangeText(r: Extract<RuleModIR, { k: 'costChange' }>, turn: boolean): string {
  const spells = filterText({ ...r.spells, zone: 'stack' }, r.nth === undefined);
  const cast = (r.who === 'you' ? ' you cast' : r.who === 'eachOpponent' ? ' your opponents cast' : r.who === 'eachPlayer' ? '' : ' ' + PLAYER_WORDS[r.who] + ' casts') + (r.targetsChosenPlayer ? ' that target the chosen player' : '') + (r.targetsSelf ? ' that target ~' : '') + (r.targetsA ? ' that target ' + article(filterText(r.targetsA)) : '');
  const subject = r.self ? '~ costs' : r.nth !== undefined ? 'The first ' + spells + ' you cast each turn costs' : cap(spells) + cast + (turn && cast !== '' ? ' this turn' : '') + ' cost';
  const dir = r.reduce ? ' less' : ' more';
  if (r.life !== undefined) return subject + ' an additional ' + r.life + ' life to cast';
  const amount = r.delta.map(symbolText).join('');
  const end = turn && cast === '' ? ' this turn' : '';
  const per = r.per;
  if (per === undefined) return subject + ' ' + amount + dir + ' to cast' + end + (r.coloredOnly ? '. This effect reduces only the amount of colored mana you pay' : '');
  if (typeof per === 'object' && 'targets' in per) return subject + ' ' + amount + dir + ' to cast for each target beyond the first';
  if (typeof per === 'object' && 'happened' in per && per.happened === 'spell') return subject + ' ' + amount + dir + ' to cast for each spell you have already cast this turn';
  if (typeof per === 'object' && 'happened' in per && per.who === 'opponents') return subject + ' ' + amount + dir + ' to cast for each 1 life your opponents have lost this turn';
  if (typeof per === 'object' && 'countersOn' in per) return subject + ' ' + amount + dir + ' to cast for each ' + per.kind + ' counter on ' + (per.countersOn.t === 'self' ? '~' : 'it');
  if (typeof per === 'object' && 'count' in per) return subject + ' ' + amount + dir + ' to cast for each ' + filterText(per.count);
  return subject + ' X' + dir + ' to cast, where X is ' + quantityText(per);
}

const REPLACE_WORDS: ReplaceWords = { a: (f) => aFilter(f), many: (f) => filterText(f, true), ref: (r) => refText(r), dur: (d) => durText(d), token: (spec, n) => tokenText(spec, n) };

function replacementText(r: ReplacementIR): string {
  if (r.apply.k === 'redirect') return 'All damage that would be dealt to you is dealt to enchanted creature instead';
  if (r.event === 'draw' && r.match.notFirstOfDrawStep) return 'If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead';
  if (r.apply.k === 'moveInstead' && r.apply.life && typeof r.match.what === 'object') return 'If a ' + filterText(r.match.what, false) + ' would die, instead exile it and you gain ' + r.apply.life + ' life';
  // "Instead" in general (explainReplace.ts).
  const more = replacementMore(r, REPLACE_WORDS);
  if (more !== null) return more;
  // "Prevent all combat damage that would be dealt to ~" (CR 615).
  if (r.apply.k === 'takesCounters') return 'As ~ enters, remove all counters from all permanents. ~ enters with a +1/+1 counter on it for each counter removed this way';
  if (r.event === 'proliferate') return 'If you would proliferate, proliferate, then proliferate instead';
  if (r.event === 'counters' && r.match.by === 'you') return 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead';
  if (r.event === 'counters' && r.match.by === 'opponent') return 'If an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down';
  if (r.event === 'mill' && r.apply.k === 'change') return 'If an opponent would mill cards, they mill ' + (r.apply.times === 2 ? 'twice' : r.apply.times + ' times') + ' that many cards instead';
  if (r.event === 'damage' && r.apply.k === 'prevent' && r.apply.countersOnIt && typeof r.match.what === 'object') {
    return 'If damage would be dealt to ' + aFilter(r.match.what) + ', prevent that damage. Put a ' + r.apply.countersOnIt + ' counter on that creature for each 1 damage prevented this way';
  }
  if (r.event === 'damage' && r.apply.k === 'prevent') {
    const m = r.match;
    const to = m.what === 'self' ? ' to ~' : m.what !== undefined ? ' to ' + filterText(m.what, true) : m.player !== undefined ? ' to ' + (m.player === 'you' ? 'you' : PLAYER_WORDS[m.player]) : m.recipient === 'player' ? ' to players' : m.recipient === 'permanent' ? ' to permanents' : '';
    const by = m.source === 'self' ? ' by ~' : m.source !== undefined ? ' by ' + filterText(m.source, true) : '';
    return 'Prevent ' + (r.apply.n === 'all' ? 'all ' : 'the next ' + amountText(r.apply.n) + ' ') + (m.combat === true ? 'combat ' : m.combat === false ? 'noncombat ' : '') + 'damage that would be dealt' + to + by;
  }
  const subject = r.match.what === 'self' || r.match.what === undefined ? '~ enters' : cap(filterText(r.match.what, true)) + ' enter';
  switch (r.apply.k) {
    case 'chooseAsEnters': return enterChoiceText(r.apply);
    case 'entersPrepared': return subject + ' prepared';
    case 'entersUntapped': return subject + ' untapped';
    case 'entersTapped': {
      if (r.unlessPayLife !== undefined) return 'As ~ enters, you may pay ' + r.unlessPayLife + " life. If you don't, ~ enters tapped";
      // "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless you revealed ... this way or ..." (grammar/revealLand.ts).
      if (r.unlessReveal) {
        const card = article(filterText({ ...r.unlessReveal, zone: 'hand' }).replace(/ (?:in|from) (?:your|a) hand$/, ''));
        const noun = /\bcard$/.test(card) ? card : card + ' card';
        return 'As ~ enters, you may reveal ' + noun + ' from your hand. ~ enters tapped unless you revealed ' + noun + ' this way' + (r.unless ? ' or ' + conditionText(r.unless) : '');
      }
      return subject + ' tapped' + (r.unless ? ' unless ' + conditionText(r.unless) : '');
    }
    case 'entersWithCounters': if (r.escaped) return '~ escapes with ' + quantityText(r.apply.n) + ' ' + r.apply.kind + ' counters on it';
      if (!isNum(r.apply.n) && !('x' in r.apply.n)) return subject + ' with a number of ' + r.apply.kind + ' counters on it equal to ' + quantityText(r.apply.n);
      return subject + ' with ' + (r.apply.n === 1 ? 'a' : amountText(r.apply.n)) + ' ' + r.apply.kind + ' ' + (r.apply.n === 1 ? 'counter' : 'counters') + ' on it';
    case 'manual': return r.apply.text;
    case 'entersUnder': return 'As ' + subject + ", choose an opponent. It enters under that player's control";
    default: return subject;
  }
}

/** A keyword ability as printed (CR 702): "Ward {2}", "Protection from red", "Equip {1}{W}". */
export function keywordText(a: Extract<AbilityIR, { kind: 'keyword' }>): string {
  const name = KEYWORDS[a.kw].name;
  if (a.kw === 'partnerWith') return 'Partner with ' + (a.arg ?? '');
  if (a.kw === 'crew') return 'Crew ' + (a.n ?? 0);
  if (a.kw === 'suspend') return 'Suspend' + (a.n !== undefined ? ' ' + a.n : '') + (a.cost ? '—' + costText(a.cost) : '');
  if (a.kw === 'warp') return 'Warp ' + (a.cost ? costText(a.cost) : '');
  if (a.kw === 'firebending') return 'Firebending ' + (a.n ?? 'X');
  if ((a.kw === 'rampage' || a.kw === 'renown' || a.kw === 'vanishing' || a.kw === 'mobilize' || a.kw === 'hideaway') && a.n !== undefined) return name + ' ' + a.n;
  if (a.cost) {
    const onlyMana = a.cost.parts.length === 0 && !a.cost.tap && !a.cost.untap;
    const typed = a.kw === 'cycling' && a.arg ? (a.arg === 'basic land' ? 'Basic landcycling' : a.arg.charAt(0).toUpperCase() + a.arg.slice(1) + 'cycling') : name;
    return typed + (onlyMana ? ' ' : '—') + costText(a.cost);
  }
  if (a.filter) {
    if (a.kw === 'protection' && a.sparesSource) return name + ' from the chosen color but not from ~';
    if (a.kw === 'protection') return name + ' from ' + (a.filter.colors && Object.keys(a.filter).length === 1 ? a.filter.colors.map((c) => COLOR_NAMES[c]).join(' and from ') : filterText(a.filter, true));
    return name + ' ' + filterText(a.filter, false);
  }
  return name;
}

/** "if A and only if B": the conditions of a restriction, each said on its own (grammar/activateOnly.ts reads them back). */
function onlyIfText(c: ConditionIR): string {
  return (c.c === 'all' ? c.conds : [c]).map((x) => 'if ' + conditionText(x)).join(' and only ');
}

/** One ability in canonical card English. */
export function explainAbility(a: AbilityIR): string {
  // An anchor word's ability (CR 614.12b): the word, then the ability.
  if (a.onlyIfWord !== undefined) {
    const { onlyIfWord, ...rest } = a;
    return onlyIfWord + ' — ' + explainAbility(rest as AbilityIR);
  }
  // A line left to the players as a whole (compile.ts, the rule in finish): what still happens by
  // itself is said first (the cost is paid, the event triggers it), then the line as the card has it.
  const only = (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered') && a.effect.steps.length === 1 ? a.effect.steps[0] : undefined;
  if (only && only.op === 'manual' && a.conf === 'none') {
    if (a.kind === 'triggered') return triggerText(a.when) + (a.ifCond ? ', if ' + conditionText(a.ifCond) : '') + ': by hand — ' + only.text;
    if (a.kind === 'activated') return (a.loyalty !== undefined ? (a.loyaltyX ? a.loyaltyX + 'X' : a.loyalty > 0 ? '+' + a.loyalty : String(a.loyalty)) : costText(a.cost)) + ': by hand — ' + only.text;
    return 'By hand — ' + only.text;
  }
  switch (a.kind) {
    case 'keyword': return keywordText(a);
    case 'spell': return effectText(a.effect);
    case 'activated': {
      const cost = a.loyalty !== undefined ? (a.loyaltyX ? a.loyaltyX + 'X' : a.loyalty > 0 ? '+' + a.loyalty : String(a.loyalty)) : costText(a.cost);
      let out = (a.exhaust ? 'Exhaust — ' : '') + cost + ': ' + (a.zone === 'hand' ? effectText(a.effect).replace('Return ~ to the battlefield', 'Put ~ from your hand onto the battlefield') : effectText(a.effect)) + (a.xMin ? " X can't be 0." : '');
      if (a.less) {
        const { n, per, cond } = a.less;
        out += ' This ability costs {' + n + '} less to activate' + (per === undefined ? '' : amountTail(per) || ' for each of ' + quantityText(per)) + (cond ? ' if ' + conditionText(cond) : '') + '.';
      }
      if (a.loyalty === undefined && a.timing === 'sorcery') out += ' Activate only as a sorcery.';
      if (a.loyalty === undefined && a.limit === 'oncePerTurn') out += ' Activate only once each turn.';
      if (a.cond) out += ' Activate only ' + onlyIfText(a.cond) + '.';
      if (a.during) out += ' Activate only during ' + duringText(a.during) + '.';
      if (a.perTurn !== undefined) out += ' Activate only ' + (a.perTurn === 2 ? 'twice' : (NUMBER_NAMES[a.perTurn] ?? a.perTurn) + ' times') + ' each turn.';
      if (a.who) out += a.who === 'anyPlayer' ? ' Any player may activate this ability.' : ' Only your opponents may activate this ability.';
      return out;
    }
    case 'triggered': {
      // The first postcombat main phase of a turn is the second main phase (TriggerIR.firstPostcombat; compile.ts reads it back).
      if (a.when.ev === 'step' && a.when.step === 'main2' && a.when.firstPostcombat) {
        const { firstPostcombat: _first, ...when } = a.when;
        return explainAbility({ ...a, when }).replace('postcombat main phase', 'second main phase');
      }
      if (a.when.ev === 'chapter') return triggerText(a.when) + ' — ' + effectText(a.effect);
      const head = triggerText(a.when) + ', ' + (a.zone === 'command' && a.alsoIn?.includes('battlefield') ? 'if ~ is in the command zone or on the battlefield, ' : '') + (a.ifCond ? 'if ' + conditionText(a.ifCond) + ', ' : '');
      // A condition that opens the effect is written after its instruction, since "When ..., if ..." at
      // the front is an intervening "if" (CR 603.4), which is also checked when the event happens.
      const first = a.effect.steps[0];
      const plain = (s: StepIR): boolean => !['if', 'may', 'pay', 'modal', 'delayed', 'manual'].includes(s.op);
      if (!a.ifCond && first && first.op === 'if' && !first.otherwise && first.then.steps.every(plain)) {
        const rest = a.effect.steps.slice(1);
        return head + chainText(first.then.steps) + ' if ' + conditionText(first.cond) + '.' + (rest.length > 0 ? ' ' + effectText({ steps: rest }) : '') + limitSentence(a.limit);
      }
      // After "blocks a creature" the first "it" is the creature on the other side: said outright.
      const said = a.when.opposing ? effectText(a.effect).replace(/\b[Ii]t\b(?!')/, (m) => (m === 'It' ? 'That creature' : 'that creature')) : effectText(a.effect);
      // After a spell was cast, "its colors" are that spell's, said outright beside "~".
      const body = a.when.ev === 'cast' ? said.replace(/\bfor each of its colors\b/g, "for each of that spell's colors") : said;
      return head + (a.effect.steps[0]?.op === 'manual' ? body : body.charAt(0).toLowerCase() + body.slice(1)) + limitSentence(a.limit);
    }
    case 'static': {
      // "+X/+0, where X is ...": what X is follows the sentence (ptText leaves it in pendingX).
      const outer = pendingX;
      pendingX = null;
      const only = a.mods.length === 1 ? a.mods[0] : undefined;
      if (only && !('rule' in only) && only.modify.k === 'removeTypes' && only.modify.types.length === 1 && only.modify.types[0] === 'creature' && 't' in only.affected && only.affected.t === 'self') return "~ isn't a creature" + whileText(a) + '.';
      const size = definedSizeText(a.mods);
      if (size !== null) return size + whileText(a) + '.';
      const said = staticText(a.mods);
      const x = pendingX as Quantity | null;
      pendingX = outer;
      const body = x === null ? said : said + ', where X is ' + quantityText(x);
      if (a.zone === 'stack') return 'As long as ~ is on the stack, ' + body.charAt(0).toLowerCase() + body.slice(1) + '.';
      if (a.zone === 'command' && a.alsoIn?.includes('battlefield')) return 'As long as ~ is in the command zone or on the battlefield, ' + body.charAt(0).toLowerCase() + body.slice(1) + whileText(a) + '.';
      return body + whileText(a) + '.';
    }
    case 'replacement': return replacementText(a.rep) + '.';
    case 'deckRule': return a.rule === 'partner' && a.arg ? 'Partner—' + a.arg.charAt(0).toUpperCase() + a.arg.slice(1) : a.rule === 'partnerWith' ? 'Partner with ' + (a.arg ?? '') : a.rule === 'chooseBackground' ? 'Choose a Background' : a.rule;
    case 'unread': return a.text;
  }
}

/** Every ability of a face, one per line. */
export function explainAbilities(abilities: readonly AbilityIR[]): string {
  return abilities.map(explainAbility).join('\n');
}
