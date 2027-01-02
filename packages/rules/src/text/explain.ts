// The ability IR back to canonical English (docs/RULES-ENGINE.md section 3.2, step 7), for confirm
// prompts, the "Engine reads:" panel and the round-trip tests: compile(explain(ir)) gives ir back
// (spans aside) for everything the compiler produces. "~" stands for the card.
import { ORDINAL_WORDS } from './grammar/vocab.js';
import type { Comparison, MadeOnly, Selection } from '../ir.js';
import { enterChoiceText } from './enterChoice.js';
import type { ReplaceWords } from './explainReplace.js';
import { replacementNewer } from './explainReplaceMore.js';
import { replaceStep, damageTo, replacementMore, sourceText } from './explainReplace.js';
import type { Color, CostSymbol, ManaChoice } from '@proxytable/shared';
import { triggerWords } from './explainTrigger.js';
import { dealtByText, happenedMoreAmount, happenedMoreText, lastTurnText, boardFactText, notDoneText, limitSentence, ordinalWord, statCompareText, turnEventsText, turnFactText } from './explainTurn.js';
import type {
  OwnCost, SpendRestrictionIR,
  AbilityIR, ConditionIR, CostIR, CostPart, EffectIR, ObjectFilter, PlayerRef, Quantity, Ref, ReplacementIR, RuleModIR, StaticIR, StepIR, TokenSpec, TriggerIR, TargetReq,
} from '../ir.js';
import { EXILED_FOR_COST, GIFTS } from '../ir.js';
import { KEYWORDS } from '../keywords.js';
import { keywordActionWords } from './grammar/keywordsMore.js';
import { endureWords, secondOffer } from './grammar/offers.js';
import { eitherWord, moreAdjectives, moreSuffixes } from './explainMore.js';
import { choiceNamed, saidText, secretCondition, chanceCondition, chanceEach, chanceQuantity, chanceStep } from './explainChance.js';
import { ROLLED_OTHER } from './grammar/chanceWords.js';
import { castAsideText, keptX, pilesText, putRestText, takeAsideText } from './explainAside.js';
import { chosenVerbText, lookText, revealUntilText, wideChoiceText, wideSearchText } from './explainLibrary.js';
import { bareVerb, becomeModText, becomeText } from './explainBecome.js';
import { skipRuleText, turnStepText } from './explainTurns.js';
import type { Step } from '../state.js';
import { DURATION_WORDS } from './grammar/duration.js';
import { duringText, whenTogether } from './grammar/activateOnly.js';
import { PLAYER_WORDS } from './grammar/player.js';
import { COLOR_NAMES } from './grammar/vocab.js';
import { copySpellText, exceptText } from './explainCopies.js';
import { withItself } from '../withItself.js';

const NUMBER_NAMES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const article = (w: string): string => (w.startsWith('another ') ? '' : /^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;

const PLURALS: Readonly<Record<string, string>> = {
  Elf: 'Elves', Dwarf: 'Dwarves', Wolf: 'Wolves', Werewolf: 'Werewolves', Ally: 'Allies', Mouse: 'Mice', Ox: 'Oxen', Sphinx: 'Sphinxes', Fox: 'Foxes',
  Equipment: 'Equipment', Fish: 'Fish', Merfolk: 'Merfolk', Spacecraft: 'Spacecraft', Eldrazi: 'Eldrazi', Kithkin: 'Kithkin', Samurai: 'Samurai', Moonfolk: 'Moonfolk', Treefolk: 'Treefolk', Plains: 'Plains', Astartes: 'Astartes', Custodes: 'Custodes', sorcery: 'sorceries', Djinn: 'Djinn',
};
const plural = (w: string): string => PLURALS[w] ?? (/(?:s|x|ch|sh|ero)$/.test(w) ? w + 'es' : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's');

/** A cost symbol as written: {2}, {G}, {W/U}, {G/P}, {X}. */
export function symbolText(s: CostSymbol): string {
  switch (s.kind) {
    // (One that only carries the least mana the cost takes says nothing.)
    case 'generic': return s.n === 0 && s.least !== undefined ? '' : '{' + s.n + '}';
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
  const kind = f.zone === 'stack' ? (f.onStack?.length === 3 ? 'spell and ability' : f.onStack?.length === 2 && !f.onStack.includes('spell') ? 'ability' : 'spell') : f.token === true ? 'token' : null;
  const pl = (w: string): string => (many ? plural(w) : w);
  let head: string;
  if (f.commander && types.length === 0 && subs.length === 0 && !kind) return pl('commander');
  if (types.length > 0 && subs.length === 1) head = subs[0] + ' ' + (kind ? list(types, 'or') : list(types.map(pl), many ? 'and' : 'or'));
  else if (types.length > 0) head = kind ? list(types, 'or') : list(types.map(pl), many ? 'and' : 'or');
  else if (subs.length > 0) head = kind ? list(subs, 'or') : list(subs.map(pl), many ? 'and' : 'or');
  else head = kind ? '' : f.zone === 'battlefield' || (f.zone === undefined && f.controller !== undefined) ? pl('permanent') : pl('card');
  if (types.length > 0 && subs.length > 1) head = list(subs, 'or') + ' ' + head;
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
  if (f.attacking && !f.inCombatWith && !f.trait?.alone) out.push('attacking');
  if (f.blocked) out.push('blocked');
  if (f.blocking && !f.inCombatWith && !f.trait?.blocksYours) out.push('blocking');
  if (f.token === false) out.push('nontoken');
  for (const s of f.supertypes ?? []) out.push(s);
  if (f.colors && f.colors.length > 0) out.push(list(f.colors.map((c) => COLOR_NAMES[c]), 'or'));
  if (f.colorless) out.push('colorless');
  out.push(...moreAdjectives(f));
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
/** "3 or greater", "less than 0". */
const sizeWords = ([cmp, n]: readonly [Comparison, number]): string => (cmp === '<' ? 'less than ' + n : cmp === '>' ? 'greater than ' + n : n + (CMP_WORDS[cmp] ?? ''));

function suffixes(f: ObjectFilter, many: boolean): string[] {
  const out: string[] = [];
  if (f.controller === 'you' && f.zone !== 'graveyard' && f.zone !== 'hand') out.push(f.zone === 'exile' && !f.linkedTo ? 'you own in exile' : 'you control');
  if (f.onSource) out.push('attached to ~');
  if (f.targetsYou) out.push('that targets you');
  if (f.targets) out.push('that targets ' + (f.trait?.oneTarget ? 'only ' : '') + (f.targets.nameIsSelf ? '~' : article(filterText(f.targets))));
  if (f.pairedWithSource) out.push('paired by ~');
  if (f.crewedSource) out.push('that crewed ~ this turn');
  if (f.unpaired) out.push("that isn't paired");
  if (f.loneName) out.push("that doesn't have the same name as another permanent you control");
  if (f.noManaSpent) out.push('that no mana was spent to cast');
  if (f.notFromHand) out.push("that wasn't cast from its owner's hand");
  if (f.controller === 'opponent') out.push(f.zone === 'exile' && !f.linkedTo ? (many ? 'your opponents own in exile' : 'an opponent owns in exile') : many ? 'your opponents control' : 'an opponent controls');
  if (f.controller === 'defendingPlayer') out.push('defending player controls');
  const theirs = f.controller === 'thatPlayer' || f.controller === 'controllerOfIt';
  if (theirs && f.zone !== 'graveyard') out.push(f.zone === 'hand' ? "card in that player's hand" : f.zone === 'exile' ? 'that player owns in exile' : 'that player controls');
  if (f.power) out.push('with power ' + sizeWords(f.power));
  if (f.toughness) out.push('with toughness ' + sizeWords(f.toughness));
  if (f.mvWithinIt) out.push('with mana value no more than the entering permanent');
  if (f.unlikeYourAuras) out.push('with a name unlike each Aura you control');
  if (f.nameOfExiled) out.push('with the same name as a card exiled with ~');
  if (f.typeOfExiled) out.push('that share a card type with the exiled card');
  if (f.mvWithinSourcePower) out.push("with mana value no more than its own power");
  if (f.manaValue) out.push('with mana value ' + f.manaValue[1] + (CMP_WORDS[f.manaValue[0]] ?? ''));
  if (f.keyword) out.push('with ' + KEYWORDS[f.keyword].name.toLowerCase());
  if (f.not?.keyword) out.push('without ' + KEYWORDS[f.not.keyword].name.toLowerCase());
  if (f.not?.anyOf?.length && f.not.anyOf.every((n) => Object.keys(n).join() === 'keyword')) out.push('without ' + list(f.not.anyOf.map((n) => KEYWORDS[n.keyword as keyof typeof KEYWORDS].name.toLowerCase()), 'or'));
  else if (f.not?.anyOf) for (const n of f.not.anyOf) if (n.keyword && Object.keys(n).length === 1) out.push('without ' + KEYWORDS[n.keyword].name.toLowerCase());
  if (f.not?.owner === 'you') out.push("you don't own");
  for (const x of f.not?.anyOf ?? []) if (x.counters && Object.keys(x).length === 1) out.push('without ' + article(x.counters.kind) + ' counter on ' + (many ? 'them' : 'it'));
  if (f.not?.counters) out.push('without ' + article(f.not.counters.kind) + ' counter on ' + (many ? 'them' : 'it'));
  if (f.zone === 'graveyard') out.push(f.controller === 'you' ? 'in your graveyard' : theirs ? "in that player's graveyard" : 'in a graveyard');
  if (f.zone === 'hand' && f.controller === 'you') out.push('in your hand');
  if (f.name !== undefined) out.push('named ' + f.name);
  out.push(...moreSuffixes(f, many, refText));
  return out;
}

/** "nontoken creature an opponent controls"; with many, "nontoken creatures your opponents control". */
/** "another creature or an artifact" (filter.ts anotherOr): each half with an article of its own. */
const ownWords = (f: ObjectFilter): boolean => Object.keys(f).join() === 'anyOf' && f.anyOf?.length === 2
  && ((f.anyOf[0]?.other === true && f.anyOf[1]?.other !== true) || f.anyOf[0]?.nameIsSelf === true || f.anyOf.every((g) => g.controller !== undefined && Object.keys(g).length > 1));

export function filterText(f: ObjectFilter, many = false): string {
  if (f.nameIsSelf) return '~';
  // "With mana value 4 or 5".
  // "Except for lands and tokens", "except for creatures you control with flying": more than "non" before a word says.
  if (f.not !== undefined && [f.not, ...(f.not.anyOf ?? [])].some((n) => n.token !== undefined || n.commander !== undefined || (Object.keys(n).length > 1 && n.controller !== undefined))) {
    const { not, ...rest } = f;
    return filterText(rest, many) + ' except for ' + list((not.anyOf ?? [not]).map((n) => filterText(n, true)), 'and');
  }
  for (const [stat, name] of [['manaValue', 'mana value'], ['power', 'power'], ['toughness', 'toughness']] as const) {
    const values = (f.anyOf ?? []).map((g) => (Object.keys(g).join() === stat && g[stat]?.[0] === '=' ? g[stat][1] : null));
    if (values.length > 1 && values.every((v) => v !== null)) { const { anyOf: _anyOf, ...rest } = f; return filterText(rest, many) + ' with ' + name + ' ' + list(values.map(String), 'or'); }
  }
  // "A card named A or B": what is looked for by either name.
  if (Object.keys(f).join() === 'anyOf' && f.anyOf?.every((g) => Object.keys(g).join() === 'name')) return (many ? 'cards' : 'card') + ' named ' + list(f.anyOf.map((g) => g.name ?? ''), 'or');
  // "Creatures you control that are Zombies or tokens": two sorts of things, one of them tokens (grammar/filter.ts twoSorts).
  if (f.anyOf?.length === 2 && Object.keys(f).length > 1 && f.anyOf.some((g) => g.token === true && Object.keys(g).length === 1)) {
    const { anyOf, ...rest } = f;
    const said = anyOf.map((g) => (g.token ? (many ? 'tokens' : 'a token') : many ? filterText(g, true) : aFilter(g)));
    return filterText(rest, many) + (many ? ' that are ' : " that's ") + list(said, 'or');
  }
  if (ownWords(f)) return list((f.anyOf ?? []).map((g) => aFilter(g)), 'or');
  if (f.designation === 'ringBearer' && Object.keys(f).every((k) => k === 'designation' || (k === 'controller' && f.controller === 'you'))) return (many ? 'Ring-bearers' : 'Ring-bearer') + (f.controller ? ' you control' : '');
  // "Auras, Equipment, and modified creatures you control": kinds side by side, one of them described further.
  if (f.anyOf && !f.types && !f.subtypes && (JSON.stringify(f.anyOf).includes('"itsController"') || ((f.zone ?? 'battlefield') === 'battlefield' && f.anyOf.some((g) => g.allTypes))) && !f.anyOf.every((g) => !g.types && !g.subtypes)) {
    const { anyOf, ...rest } = f;
    return [...(f.other ? [many ? 'other' : 'another'] : []), ...adjectives(rest), list(anyOf.map((g) => filterText(g, many)), many ? 'and' : 'or'), ...suffixes(rest, many)].join(' ');
  }
  const other = f.other || (f.sharesTypeWith !== undefined && f.notRef !== undefined && JSON.stringify(f.notRef) === JSON.stringify(f.sharesTypeWith));
  const text = [...(other ? [many ? 'other' : 'another'] : []), ...adjectives(f), nounOf(f, many), ...suffixes(f, many)].join(' ');
  if (!f.anyOf || !/ {2}/.test(text)) return text;
  // "Colorless spells and artifact spells", "basic land cards and/or Gate cards": kinds that have no words of their own beside one noun are each said whole.
  const { anyOf, ...shared } = f;
  return list(anyOf.map((g) => filterText({ ...shared, ...g }, many)), many ? 'and' : 'or');
}

/** "land cards", "instant or sorcery cards", "creature cards with mana value 3 or less": cards of a kind, several of them. */
function cardsOfKind(f: ObjectFilter): string {
  const [, kind = '', rest = ''] = /^(.*?)( (?:with|without|named|of|that|you) .*)?$/.exec(filterText(f, false)) ?? [];
  return (kind.replace(/ ?cards?$/, '') + ' cards').trim() + rest;
}

/** "a creature", "another Soldier you control", "an artifact". */
/** "a red source of your choice", "a creature of your choice": the source a shield is against (CR 609.7a). */
function chosenSourceText(f: ObjectFilter): string {
  const plain = Object.keys(f).every((k) => k === 'colors' || k === 'chosenColor');
  if (!plain) return aFilter(f) + ' of your choice';
  const colors = (f.colors ?? []).map((c) => COLOR_NAMES[c]).join(' or ');
  return 'a ' + (colors ? colors + ' ' : '') + 'source of your choice' + (f.chosenColor ? ' of the chosen color' : '');
}

function aFilter(f: ObjectFilter): string {
  if (f.commander && f.owner === 'you' && Object.keys(f).every((k) => k === 'commander' || k === 'owner')) return 'your commander';
  const t = filterText(f, false);
  return f.other || f.nameIsSelf || ownWords(f) ? t : article(t);
}

// ---------------------------------------------------------------------------------------------
// Quantities, references, players
// ---------------------------------------------------------------------------------------------

/** The words of a target, with an X in them said as one, or as what it is ("mana value X or less, where X is ~'s power"). */
function targetText(req: TargetReq): string {
  const vs = req.filter?.manaValueVs;
  const text = req.text.replace(/\bup to x\b/, 'up to X').replace(/\bmana value x\b/, 'mana value X');
  // "Up to X target cards, where X is the number of ...": a number that is counted, said at the end of the sentence.
  if (req.upTo !== undefined && !isNum(req.upTo) && !('x' in req.upTo) && /\bup to X\b/.test(text)) pendingX = req.upTo;
  return vs === undefined || !/mana value X/.test(text) ? text : text.replace(/mana value X(?: or (?:less|greater))?/, 'mana value ' + (vs.cmp === '<=' ? 'less than or equal to ' : vs.cmp === '>=' ? 'greater than or equal to ' : 'equal to ') + quantityText(vs.n).replace('that many', 'that amount'));
}

function refText(r: Ref): string {
  switch (r.t) {
    case 'self': return '~';
    case 'giver': return 'the permanent that gives this ability';
    case 'it': return r.noun ? 'that ' + r.noun : r.itself ? 'itself' : 'it';
    case 'target': if (r.unpicked) return 'the other';
      return targetText(r.req) + (r.alike && r.share === 'color' ? ' and each other ' + filterText(r.alike) + ' that shares a color with it' : r.alike?.zone === 'graveyard' ? ' and all other cards with the same name as that card from your graveyard' : r.alike ? ' and all other ' + filterText(r.alike, true) + (r.theirs ? ' its controller controls' : '') + ' with the same ' + (r.share === 'manaValue' ? 'mana value' : 'name') + ' as that ' + (r.req.filter?.types?.length === 1 ? r.req.filter.types[0] : 'permanent') : '');
    // A whole graveyard (grammar/zoneMove.ts).
    case 'each': if (r.filter.trait?.topmost) return 'the top ' + aFilter({ ...r.filter.trait.topmost, zone: undefined } as ObjectFilter).replace(/^an? /, '').replace(/( cards?)?$/, ' card') + (r.filter.controller === 'defendingPlayer' ? " of defending player's graveyard" : ' of your graveyard');
      if (r.on) return 'each ' + filterText(r.filter) + ' attached to ' + refText(r.on);
      if (r.of?.t === 'player' && (r.filter.zone === 'hand' || r.filter.zone === 'graveyard') && Object.keys(r.filter).length === 1) return PLAYER_WORDS[r.of.p] + (r.of.p === 'you' ? "r " : "'s ") + r.filter.zone;
      if (r.of?.t === 'player' && (r.filter.zone ?? 'battlefield') === 'battlefield') return 'each ' + filterText(r.filter) + ' ' + PLAYER_WORDS[r.of.p] + (r.owned ? ' owns' : ' controls');
      if (r.of?.t === 'target' && (r.filter.zone ?? 'battlefield') === 'battlefield') return 'each ' + filterText(r.filter) + ' ' + r.of.req.text + (r.owned ? ' owns' : ' controls');
      if (r.of?.t === 'target' && r.filter.zone === 'graveyard' && Object.keys(r.filter).length > 1) return 'each ' + filterText({ ...r.filter, zone: undefined } as ObjectFilter) + ' card in ' + r.of.req.text + "'s graveyard";
      return r.of?.t === 'target' ? r.of.req.text + (r.filter.zone === 'library' ? "'s library" : r.filter.zone === 'hand' ? "'s hand" : "'s graveyard") :
        r.of?.t === 'bound' && r.of.name === 'player' && Object.keys(r.filter).length === 1 && (r.filter.zone === 'hand' || r.filter.zone === 'graveyard') ? "that player's " + r.filter.zone :
        r.of === undefined && r.filter.zone === 'hand' && Object.keys(r.filter).every((k) => k === 'zone' || k === 'controller') && r.filter.controller !== 'you' ? (r.filter.controller === 'opponent' ? "your opponents' hands" : 'all hands') : 'each ' + filterText(r.filter).replace(/^another /, 'other ');
    case 'enchanted': return 'enchanted ' + (r.noun ?? 'creature');
    case 'equipped': return 'equipped ' + (r.noun ?? 'creature');
    case 'player': return r.of ? "that " + (r.of.req.filter?.types?.length === 1 ? r.of.req.filter.types[0] : 'permanent') + "'s controller" : PLAYER_WORDS[r.p];
    case 'attackedBySelf': return "the player or planeswalker it's attacking";
    case 'bound': return r.name === 'aimed' ? 'that creature' : r.name === 'attacked' ? "the player or planeswalker it's attacking" : r.name === 'sacrificed' ? 'the sacrificed permanent' : r.name === EXILED_FOR_COST ? 'the exiled card' : r.name === 'player' ? 'that player' : r.name === 'dealtTo' || r.name === 'aimedAt' ? 'that permanent or player' : r.name === 'targeter' ? 'that spell or ability' : r.name === 'tapped' || r.name === 'tappedForCost' || r.name === 'enlisted' ? 'the tapped creature' : r.name === 'setOff' ? 'that ability' : 'it';
    case 'oneOf':
      if (r.of.t === 'each' && r.only === undefined && r.of.of === undefined) return aFilter(r.of.filter);
      if (r.of.t === 'linked') return aFilter({ ...r.of.only, zone: undefined } as ObjectFilter).replace(/( cards?)?$/, ' card').replace(/^a permanent card$/, 'a card') + ' exiled with ~';
      return r.only && Object.keys(r.only).some((k) => k !== 'zone') ? aFilter({ ...r.only, zone: undefined } as ObjectFilter).replace(/( cards?)?$/, ' card') + ' from among those cards' : r.only?.zone === 'graveyard' ? 'one of them from your graveyard' : 'one of them';
    case 'top': if (r.end || r.zone) return 'the ' + (r.end ? 'bottom ' : 'top ') + (r.n === 1 ? 'card' : cardsText(r.n)) + ' of ' + (r.who === 'you' ? 'your' : (PLAYER_WORDS[r.who] ?? '') + "'s") + ' ' + (r.zone ?? 'library');
      return r.n === 1 ? 'the top card of ' + (r.who === 'you' ? 'your' : (PLAYER_WORDS[r.who] ?? '') + "'s") + ' library' : 'the top ' + cardsText(r.n) + ' of ' + (r.who === 'you' ? 'your' : (PLAYER_WORDS[r.who] ?? '') + "'s") + ' library';
    case 'aside': return 'one of them';
    case 'encoded': return 'the encoded card';
    case 'wasAttached': return r.noted ? 'all ' + filterText(r.filter, true) + ' that were attached to it' : article(filterText(r.filter)) + ' that was attached to ~';
    case 'convoked': return 'each creature that convoked ~';
    case 'voted': if (r.any) return (r.only ? 'each ' + filterText(r.only) : 'each of those') + ' with one or more votes';
      return 'each ' + (r.only ? filterText(r.only) : 'of those') + ' with the most votes or tied for most votes';
    case 'several': {
      // A hand and a graveyard at once (grammar/zoneMove.ts).
      const [a, b] = r.of;
      if (r.of.length === 2 && a?.t === 'each' && b?.t === 'each' && b.filter.zone === 'graveyard' && Object.keys(b.filter).every((k) => k === 'zone' || k === 'controller')) {
        if (a.filter.zone === 'hand' && a.of?.t === 'target') return refText(a) + ' and graveyard';
        if (a.filter.zone === 'hand' && !a.of) return refText(a) + ' and graveyards';
        if (a.filter.zone === undefined && !a.of && !a.on && b.filter.controller === undefined) return 'all ' + filterText(a.filter, true) + ' and graveyards';
      }
      return list(r.of.map(refText), 'and');
    }
    case 'dealt': return (r.creature ? 'a creature' : 'a permanent') + ' dealt damage this way';
    case 'result': return 'each ' + (r.counter === undefined ? resultNoun(r.of, r.only, false, r.card) : filterText(r.only ?? {}) + ' that had ' + article(r.counter) + ' counter put on it') + ' this way' + (r.yours === 'not' ? ' that another player owns' : r.yours ? ' from your graveyard' : '');
    // "the exiled card", "a creature card with mana value X or less exiled with ~", "the chosen creature" (CR 607.2).
    case 'linked':
      if (r.key === 'chosen') return 'the chosen creature';
      if (r.key === 'crafted') return r.only === undefined ? 'the exiled card used to craft ~' : article(filterText({ ...r.only, zone: 'exile' }, false)) + ' used to craft ~';
      if (r.all) return 'cards exiled with ~';
      if (r.only === undefined && r.mvX === undefined) return 'the exiled card';
      // ("All other cards exiled with ~", links.ts.)
      if (r.only?.notRef?.t === 'it') { const { notRef: _n, ...rest } = r.only; return 'each other ' + (Object.keys(rest).length > 0 ? filterText({ ...rest, zone: 'exile' }, false) : 'card') + ' exiled with ~'; }
      return article(r.only ? filterText({ ...r.only, zone: 'exile' }, false) : 'card') + (r.mvX ? ' with mana value X' + (r.mvX === '<=' ? ' or less' : r.mvX === '>=' ? ' or greater' : '') : '') + ' exiled with ~';
  }
}

const isNum = (q: Quantity): q is number => typeof q === 'number';

const RESULT_WORDS: Readonly<Record<string, string>> = {
  destroyed: 'destroyed', sacrificed: 'sacrificed', discarded: 'discarded', countered: 'countered', exiled: 'exiled', milled: 'milled',
  returned: "returned to its owner's hand", tapped: 'tapped', untapped: 'untapped', goaded: 'goaded', died: 'that died', cast: 'cast', beheld: 'beheld', revealed: 'revealed', tucked: 'put into your library', buried: 'put into a graveyard', entered: 'put onto the battlefield',
  gotCounter: 'that had a counter put on it', becameCreature: 'that became a creature',
};
/** "creature sacrificed", "cards discarded": what "this way" is said of. */
function resultNoun(of: string, f: ObjectFilter | undefined, many: boolean, card = false): string {
  const bare = card || of === 'discarded' || of === 'milled' || of === 'revealed' || of === 'tucked' || of === 'buried' || (of === 'exiled' && (exiledCards || f?.zone === 'graveyard')) ? 'card' : of === 'countered' || of === 'cast' ? 'spell' : 'permanent';
  const { zone: _z, ...rest } = f ?? {};
  if (rest.name?.startsWith(' ')) delete rest.name;   // (A note of the reader's, thisWay.ts.)
  const noun = Object.keys(rest).length === 0 ? bare + (many ? 's' : '') : bare === 'card' ? cardWords(rest, many) : filterText(rest as ObjectFilter, many).replace(/^suspected suspected /, 'suspected ').replace(/\bcard(s?)$/, 'permanent$1');
  return noun + ' ' + (RESULT_WORDS[of] ?? of);
}
/** The same for a count: "creature card put into your graveyard" where the cards of several players were moved. */
const countedNoun = (q: Extract<Quantity, { result: unknown }>, many: boolean): string =>
  (q.inYard === 'yours' ? cardWords({ ...q.filter, zone: undefined } as ObjectFilter, many) + ' put into your graveyard' : resultNoun(q.result, q.filter, many));
/** A result that is an amount, in words; null for one that counts objects. */
function resultAmountText(of: string): string | null {
  return of === 'lifeGained' ? 'the life gained this way' : of === 'lifeLost' ? 'the life lost this way' : of === 'countersRemoved' ? 'the number of counters removed this way'
    : of === 'damage' ? 'the damage dealt this way' : of === 'excess' ? 'the excess damage dealt this way' : of === 'countersPut' ? 'the number of +1/+1 counters put on creatures this way' : of === 'drew' ? 'the number of players who drew a card this way' : of === 'drawn' ? 'the number of cards drawn this way' : null;
}

/** A quantity that an instruction writes as X and defines afterwards (", where X is ..."); set by amountText and ptText. */
let pendingX: Quantity | null = null;
/** Whether the last exile spoken of was of cards in a graveyard: what was exiled "this way" is then cards, not permanents. */
let exiledCards = false;

/** A quantity in words, as "where X is ..." and "equal to ..." name it. */
export function quantityText(q: Quantity): string {
  if (typeof q === 'object' && 'result' in q && q.result === 'beheld' && q.by) return 'the ' + (q.by === 'manaValue' ? 'mana value' : q.by) + ' of what was beheld';
  if (isNum(q)) return String(q);
  if ('x' in q) return 'X';
  if ('bound' in q) return chanceQuantity(q) ?? (q.bound === 'beforeRoll' ? 'the damage dealt' : q.bound === 'lookedAt' ? 'the number of cards looked at while scrying this way' : q.bound === 'castMana' ? 'the amount of mana spent to cast that spell' : q.bound === 'players' ? 'the number of opponents dealt damage this way' : q.bound === 'timesMutated' ? 'the number of times ~ has mutated' : q.bound === 'timesPaid' ? 'the number of times it was kicked' : 'that many');
  if ('count' in q && q.counters) return 'the number of counters among ' + filterText(q.count, true) + (q.of ? controlledText(q.of) : '');
  if ('count' in q && q.sameName) return 'the most ' + filterText(q.count, true) + ' with the same name';
  if ('count' in q && Object.keys(q).length === 1 && Object.keys(q.count).join() === 'zone' && q.count.zone === 'hand') return "the total number of cards in all players' hands";
  if ('count' in q) return 'the number of ' + (q.distinct ? 'differently named ' : '') + countedText(q.of ? theirsOnly(q.count) : q.count, true) + (q.of ? controlledText(q.of, q.count) : '');
  if ('wore' in q) return 'the number of ' + (/ment$/.test(q.wore) ? q.wore : q.wore + 's') + (q.by ? ' you controlled' : '') + ' that were attached to it';
  if ('basePowerOf' in q) return 'its base power';
  if ('rolledRow' in q) return list(q.rolledRow.map(([least, n]) => n + ' for a roll of ' + least + ' or more'), 'or');
  if ('stat' in q) {
    if (q.of.t === 'linked' && q.of.key === 'crafted') return 'the ' + (q.stat === 'manaValue' ? 'mana value' : q.stat) + ' of ' + refText(q.of);
    if ((q.of.t === 'bound' && q.of.name === EXILED_FOR_COST) || (q.of.t === 'result' && q.of.of === 'exiled') || (q.of.t === 'linked' && q.of.key === 'exiled' && q.of.only === undefined && q.of.mvX === undefined)) return 'the ' + (q.stat === 'manaValue' ? 'mana value' : q.stat) + ' of the exiled card';
    const owner = q.of.t === 'self' ? "~'s" : q.of.t === 'enchanted' ? 'enchanted ' + (q.of.noun ?? 'creature') + "'s" : q.of.t === 'equipped' ? "equipped creature's" : q.of.t === 'bound' && q.of.name === 'sacrificed' ? "the sacrificed permanent's"
      // An earlier target named again ("that creature's power", settleThat.ts): by its noun, so that it is not taken for the thing before.
      : q.of.t === 'target' && q.of.req.what === 'object' && q.of.req.filter?.types?.length === 1 ? 'that ' + q.of.req.filter.types[0] + "'s" : 'its';
    return owner + ' ' + (q.stat === 'manaValue' ? 'mana value' : q.stat);
  }
  if ('mostOfOpponent' in q && q.fewest) return 'the number of ' + filterText(q.mostOfOpponent, true) + (q.mostOfOpponent.zone === 'hand' ? ' of the player with the fewest' : ' controlled by the player who controls the fewest');
  if ('mostOfOpponent' in q) return 'the greatest number of ' + filterText(q.mostOfOpponent, true) + (q.all ? ' a player controls' : ' an opponent controls');
  if ('mostHappened' in q) return 'the greatest number of ' + (q.mostHappened === 'cardDrawn' ? 'cards an opponent has drawn' : q.mostHappened === 'cardDiscarded' ? 'cards an opponent has discarded' : 'spells an opponent has cast') + ' this turn';
  if ('total' in q && q.total === 'counters') return 'the number of counters among ' + filterText(q.of, true);
  if ('total' in q && q.greatest && q.of.zone === 'exile' && q.of.faceDown === false) return 'the greatest mana value among cards in exile';
  if ('total' in q) return (q.greatest ? 'the greatest ' : 'the total ') + (q.total === 'manaValue' ? 'mana value' : q.total) + (q.greatest ? ' among ' : ' of ') + filterText(q.of, true) + (q.also ? ' and ' + filterText(q.also, true) : '');
  if ('said' in q) return saidText(q);
  if ('poison' in q) return q.poison === 'you' ? 'the number of poison counters you have' : 'the number of poison counters that player has';
  if ('unspentMana' in q) return 'the number of unspent mana you have';
  if ('began' in q) return q.began === 'life' ? (q.of === 'you' ? 'your' : "that player's") + ' life total as the turn began' : 'the number of untapped lands ' + (q.of === 'you' ? 'you' : 'they') + ' controlled at the beginning of this turn';
  if ('lifeOf' in q) return q.lifeOf === 'you' ? 'your life total' : "that player's life total";
  if ('colorsAmong' in q) return 'the number of colors among ' + filterText(q.colorsAmong, true) + (q.cast ? " and spells you've cast this turn" : '');
  if ('symbols' in q) return 'the number of ' + COLOR_NAMES[q.symbols] + ' mana symbols in ' + (q.of.t === 'it' ? "those cards'" : q.of.t === 'bound' ? "the sacrificed creature's" : "the revealed cards'") + (q.of.t === 'bound' ? ' mana cost' : ' mana costs');
  if ('colorsOf' in q) return 'the number of ' + (q.colorsOf.t === 'self' ? "~'s" : 'its') + ' colors';
  if ('damageOn' in q) return 'the amount of damage dealt to ' + (q.damageOn.t === 'self' ? '~' : refText(q.damageOn)) + ' this turn';
  if ('damageTaken' in q) return 'the damage dealt to ' + refText(q.damageTaken) + ' this turn';
  if ('stillExiled' in q) return 'the number of those cards that are still exiled';
  if ('countersAmong' in q && q.kind === '**') return 'the number of different kinds of counters among ' + filterText(q.countersAmong, true);
  if ('countersAmong' in q) return 'the number of ' + q.kind + ' counters on ' + filterText(q.countersAmong, true);
  if ('countersOn' in q) return 'the number of ' + (q.kind === '**' ? 'kinds of ' : q.kind === '*' ? '' : q.kind + ' ') + 'counters on ' + (q.countersOn.t === 'self' ? '~' : 'it');
  if ('devotion' in q) return 'your devotion to ' + COLOR_NAMES[q.devotion] + (q.also ? ' and ' + COLOR_NAMES[q.also] : '');
  if ('castTypes' in q) return "the number of card types among spells you've cast this turn";
  if ('kindsAmong' in q) return 'the number of ' + KIND_NAMES[q.kind] + 's among ' + filterText(q.kindsAmong, true);
  if ('party' in q) return 'the number of creatures in your party';
  if ('devoured' in q) return 'the number of ' + filterText(q.devoured, true) + ' it devoured';
  if ('convokers' in q) return 'the number of creatures that convoked it';
  if ('allCounters' in q) return 'the number of counters among players and permanents';
  if ('landsMaking' in q) return 'the number of lands your opponents control that could produce {' + q.landsMaking + '}';
  if ('artifactManaSpent' in q) return 'the amount of mana from artifact sources spent to cast it';
  if ('asCast' in q) return quantityText(q.asCast) + ' as you cast ~';
  if ('startingLife' in q) return 'your starting life total' + (q.startingLife > 0 ? ' plus ' + q.startingLife : '');
  if ('playerCounters' in q && q.of === 'all') return 'the number of ' + q.playerCounters + ' counters among players';
  if ('playerCounters' in q) return 'the number of ' + q.playerCounters + ' counters you have';
  if ('yours' in q) return q.yours === 'ringTimes' ? 'the number of times the Ring has tempted you this game' : q.yours === 'dungeons' ? "the number of differently named dungeons you've completed" : q.yours === 'speed' ? 'your speed' : q.yours === 'turnsTaken' ? 'the number of turns you have taken this game' : q.yours === 'attackedPower' ? 'the total power of the creatures you attacked with this combat' : 'the number of players who attacked you during their last turn';
  if ('commandersValue' in q) return q.of ? 'the greatest mana value of a commander that player owns on the battlefield or in the command zone' : q.pick ? "that commander's mana value" : q.here ? 'the greatest mana value of a commander you own on the battlefield or in the command zone' : 'the greatest mana value among your commanders';
  if ('totalOf' in q && q.sum === 'number') return 'the number of ' + (q.totalOf.t === 'it' ? 'those cards' : refText(q.totalOf));
  if ('totalOf' in q) return 'the total ' + (q.sum === 'manaValue' ? 'mana value' : q.sum) + ' of ' + (q.totalOf.t === 'it' ? 'those cards' : refText(q.totalOf));
  if ('commanderColors' in q) return "the number of colors in your commanders' color identity";
  if ('commanderCasts' in q && q.commanderCasts === 'it') return "the number of times it's been cast from the command zone this game";
  if ('commanderCasts' in q && q.commanderCasts === 'targetPlayer') return "the number of times they've cast a commander from the command zone this game";
  if ('commanderCasts' in q) return "the number of times you've cast your commander from the command zone this game";
  if ('twoToX' in q) return '2 to the power of X';
  if ('xFrom' in q) return quantityText(q.otherwise) + ' (if X is ' + q.xFrom + ' or more, ' + quantityText(q.then) + ' instead)';
  if ('times' in q && q.times > 1) return (q.times === 2 ? 'twice ' : q.times + ' times ') + quantityText(q.of);
  if ('half' in q) return (q.parts === undefined ? 'half ' : q.parts === 3 ? 'a third of ' : 'one for every ' + q.parts + ' of ') + quantityText(q.half) + ', rounded ' + (q.up ? 'up' : 'down');
  if ('minus' in q && q.greater) return quantityText(q.minus[0]) + ' or ' + quantityText(q.minus[1]) + ', whichever is greater';
  if ('minus' in q && !isNum(q.minus[1]) && 'times' in q.minus[1] && q.minus[1].times === -1) return quantityText(q.minus[0]) + ' plus ' + quantityText(q.minus[1].of);
  if ('minus' in q && q.abs) return 'the difference between ' + quantityText(q.minus[0]) + ' and ' + quantityText(q.minus[1]);
  if ('minus' in q) return quantityText(q.minus[0]) + (isNum(q.minus[1]) && q.minus[1] < 0 ? ' plus ' + (0 - q.minus[1]) : ' minus ' + quantityText(q.minus[1]));
  if ('opponentsWhoCouldNot' in q) return 'the number of opponents who could not';
  if ('commanderColors' in q) return "the number of colors in your commanders' color identity";
  if ('playersPoisoned' in q) return 'the number of opponents who have ' + q.playersPoisoned + ' or more poison counters';
  if ('poisonShortOf' in q) return 'as many as that player is short of ' + q.poisonShortOf;
  if ('poisonOf' in q) return 'the number of poison counters that player has';
  if ('lifeGap' in q) return "the difference between those players' life totals";
  if ('poisonOnOpponents' in q) return 'the number of poison counters your opponents have';
  if ('mostOfOneType' in q) return 'the greatest number of ' + filterText(q.mostOfOneType, true) + ' that have a creature type in common';
  if ('distinctNames' in q) return 'the number of different names among ' + filterText(q.distinctNames, true);
  if ('cardTypesIn' in q) return 'the number of ' + (q.permanent ? 'permanent' : 'card') + ' types among cards in ' + (q.cardTypesIn === 'you' ? 'your graveyard' : q.cardTypesIn === 'opponents' ? "your opponents' graveyards" : 'all graveyards');
  if ('players' in q) return q.players === 'votedApart' ? "the number of opponents who voted for a choice you didn't vote for" : q.players === 'opponents' ? 'the number of opponents you have' : q.players === 'attackedThisCombat' ? 'the number of players you attacked this combat' : 'the number of players being attacked';
  if ('othersMost' in q) return 'the most any other player has of ' + quantityText(q.othersMost);
  if ('playersWho' in q) return 'the number of ' + (q.among === 'opponents' ? 'opponents ' : 'players ') + whoText(q.playersWho, true);
  if ('spent' in q && q.spent === 'colors') return 'the number of colors of mana' + spentOn(q.of);
  if ('spent' in q) return 'the amount of ' + (q.from ? 'mana from ' + filterText(q.from, true) : q.spent === 'any' ? 'mana' : q.spent === 'snow' ? 'snow mana' : '{' + q.spent + '}') + spentOn(q.of);
  if ('cards' in q) return 'the number of cards in ' + (q.of === 'you' ? 'your ' : q.of === 'thatPlayer' ? "that player's " : PLAYER_WORDS[q.of] + "'s ") + q.cards;
  if ('result' in q && q.mostOfOne) return 'the greatest number of cards a player discarded this way';
  if ('result' in q && q.types) return 'the number of card types among ' + resultNoun(q.result, q.filter, true) + ' this way';
  if ('result' in q && q.by !== undefined && q.paid && q.result === 'revealed') return "the revealed card's " + (q.by === 'manaValue' ? 'mana value' : q.by);
  if ('result' in q && q.by !== undefined) return 'the ' + (q.greatest ? 'greatest ' : 'total ') + (q.by === 'manaValue' ? 'mana value' : q.by) + (q.greatest ? ' among ' : ' of ') + resultNoun(q.result, q.filter, true) + ' this way';
  if ('result' in q && q.result === 'drawn' && q.filter?.controller === 'you') return 'the number of cards you drew this way';
  if ('result' in q) return resultAmountText(q.result) ?? 'the number of ' + countedNoun(q, true) + ' this way';
  if ('timesAttacked' in q) return 'the number of times it has attacked this turn';
  if ('ofSpell' in q) return 'what that spell counts';
  if ('ofEach' in q && q.ofEach === 'manaValue') return 'its mana value';
  if ('ofEach' in q) return 'the number of ' + eachOwnText(q, true);
  if ('opponentsLife' in q && q.hand) return 'the number of cards in the hand of the opponent with the most cards in hand';
  if ('opponentsLife' in q) return 'the ' + q.opponentsLife + ' life total among ' + (q.all ? 'all players' : 'your opponents');
  if ('turned' in q && q.sum) return 'the total mana value of ' + turnedText(q, true);
  if ('turned' in q && q.greatest) return 'the greatest mana value among ' + turnedText(q, true);
  if ('turned' in q) return 'the number of ' + turnedText(q, true);
  if ('turnEvents' in q) return 'the number of times ' + turnEventsText(q.turnEvents, filterText) + ' this turn';
  if ('happened' in q) {
    if (q.who === 'opponents' && q.happened === 'noncombatTaken') return 'the total amount of noncombat damage dealt to your opponents this turn';
    if (q.who === 'opponents') return q.happened === 'damageTaken' ? 'the damage dealt to your opponents this turn' : 'life your opponents have lost this turn';
    const moreWords = happenedMoreAmount(q);
    if (moreWords !== null) return moreWords;
    if (q.happened === 'plusYouPut') return "the number of +1/+1 counters you've put on creatures under your control this turn";
    if (q.happened === 'permanentDied') return 'the number of permanents put into a graveyard from the battlefield this turn';
    if (q.happened === 'toughnessDied') return 'the total toughness of creatures that died this turn';
    if (q.happened === 'toYourYard') return 'the number of creatures put into your graveyard from the battlefield this turn';
    return q.happened === 'creatureDied' ? (q.who === 'you' ? 'the number of creatures you controlled that died this turn' : 'the number of creatures that died this turn')
      : q.happened === 'lifeGained' ? 'the life ' + (q.who === 'thatPlayer' ? 'that player' : 'you') + ' gained this turn' : q.happened === 'lifeLost' ? 'the life ' + (q.who === 'anyone' ? 'all players' : q.who === 'thatPlayer' ? 'that player' : 'you') + ' lost this turn' : "the number of spells you've cast this turn";
  }
  return 'X';
}

/** "Other attacking creatures that share a creature type with it": a count that leaves out the one it is compared with says so. */
function countedText(f: ObjectFilter, many: boolean): string {
  // Cards of the opponents, or of the player being attacked, wherever they are.
  if (f.zone === 'hand' && (f.controller === 'opponent' || f.controller === 'defendingPlayer') && Object.keys(f).length === 2) return (many ? 'cards' : 'card') + ' in ' + (f.controller === 'opponent' ? "your opponents' hands" : "defending player's hand");
  if (f.zone === 'exile' && f.not?.owner === 'you' && Object.keys(f).length === 2) return (many ? 'cards' : 'card') + ' your opponents own in exile';
  if (!f.notRef || JSON.stringify(f.notRef) !== JSON.stringify(f.sharesTypeWith)) return many ? filterText(f, many) : filterText(f, many).replace(/^another /, 'other ');   // "for each other creature"
  const { notRef: _n, ...rest } = f;
  return 'other ' + filterText(rest, many);
}

/** Whose things a count is of. */
/** Whose graveyard it is comes after the cards (controlledText), so the cards are named without a zone. */
const theirsOnly = (f: ObjectFilter): ObjectFilter => { const { zone, ...rest } = f; return zone === 'graveyard' && Object.keys(rest).length > 0 ? rest : f; };
const controlledText = (of: Ref, f?: ObjectFilter): string => {
  const whose = of.t === 'enchanted' ? "enchanted creature's controller" : of.t === 'it' || (of.t === 'target' && of.req.what === 'object') ? 'its controller' : of.t === 'target' ? of.req.text : of.t === 'player' ? PLAYER_WORDS[of.p] : 'target player';
  return f?.zone === 'hand' || f?.zone === 'graveyard' ? ' in ' + whose + "'s " + f.zone : ' ' + whose + ' controls';
};

/** "nontoken creatures that died under your control this turn" (Quantity turned). Of a permanent that is no creature "died" is not said (CR 700.4). */
const turnedText = (q: Extract<Quantity, { turned: unknown }>, many: boolean): string =>
  q.turned === 'died' && !q.filter.types?.every((t) => t === 'creature' || t === 'planeswalker') && !q.filter.subtypes && !q.filter.nameIsSelf
    ? filterText(q.filter, many).replace(/\bcard(s?)\b/, 'permanent$1') + (q.who === 'you' ? ' you controlled' : q.who === 'opponent' ? ' an opponent controlled' : '') + ' put into a graveyard from the battlefield this turn' :
  q.turned === 'attacked' ? filterText(q.filter, many) + (q.who === 'you' ? ' you attacked with' : q.who === 'opponent' ? ' an opponent attacked with' : ' that attacked') + ' this turn' :
  q.turned === 'left' || q.turned === 'exiled' || q.turned === 'bounced' ? filterText((({ owner: _o, ...f }) => f)(q.filter), many).replace(/\bcard(s?)\b/, 'permanent$1') + (q.turned === 'left' ? ' that left the battlefield' : q.turned === 'exiled' ? ' that ' + (many ? 'were' : 'was') + ' exiled' : ' that ' + (many ? 'were' : 'was') + ' put into ' + (q.filter.owner === 'you' ? 'your' : "its owner's") + ' hand from the battlefield') + (q.who === 'you' ? ' under your control' : q.who === 'opponent' ? " under an opponent's control" : '') + ' this turn' :
  q.turned === 'cast' ? (q.butIt === 'self' ? 'other ' : '') + filterText({ ...q.filter, zone: 'stack' }, many) + (q.who === 'you' ? " you've cast" + (q.butIt === 'before' ? ' before it' : '') : q.who === 'opponent' ? ' an opponent cast' : q.who === 'thatPlayer' ? ' that player cast' : ' cast') + ' this turn' : (q.butIt ? 'other ' : '') + filterText(q.filter, many) + (q.turned === 'died' ? ' that died' : ' that entered') + (q.who === 'you' ? ' under your control' : q.who === 'opponent' ? " under an opponent's control" : '') + ' this turn';
/** Said as "for each": how many there are, not the greatest or the total of their mana values. */
const eachTurned = (q: Quantity): q is Extract<Quantity, { turned: unknown }> => typeof q === 'object' && 'turned' in q && !q.greatest && !q.sum;

/** "life", "cards in hand", "creatures": what players are compared by. */
const heldText = (q: Quantity): string => (typeof q === 'number' ? String(q) : 'lifeOf' in q ? 'life' : 'cards' in q ? 'cards in ' + q.cards : 'count' in q ? filterText((({ controller: _c, ...f }) => f)(q.count), true) : quantityText(q));

/** "who control more creatures than you": a condition about "that player" said of each of several (Quantity playersWho). */
function whoText(c: ConditionIR, many: boolean): string {
  const has = many ? 'have' : 'has';
  if (c.c === 'turnFact' && c.fact.k === 'wasDealtBy') return 'who ' + (many ? 'were' : 'was') + ' dealt ' + dealtByText(c.fact, aFilter);
  if (c.c === 'happened' && c.what === 'damageTaken' && !c.n) return 'who ' + (many ? 'were' : 'was') + ' dealt damage this turn';
  if (c.c === 'happened' && c.what === 'cardDrawn') return 'who drew ' + (c.n ? c.n[1] + ' or more cards' : 'a card') + ' this turn';
  if (c.c === 'happened' && c.what === 'cardDiscarded') return 'who discarded a card this turn';
  if (c.c === 'compare' && typeof c.a === 'object' && 'turned' in c.a && c.a.turned === 'cast' && c.cmp === '<=' && c.b === 0) return "who didn't cast " + article(filterText({ ...c.a.filter, zone: 'stack' })) + ' this turn';
  if (c.c === 'compare' && typeof c.a === 'object' && 'turned' in c.a && c.a.turned === 'entered' && typeof c.b === 'number') return 'who had ' + c.b + ' or more ' + filterText(c.a.filter, true) + ' enter under their control this turn';
  if (c.c === 'happened' && c.what === 'lifeLost') return 'who lost ' + (c.n ? c.n[1] + ' or more ' : '') + 'life this turn';
  if (c.c === 'compare' && typeof c.a === 'object' && typeof c.b === 'object' && 'othersMost' in c.b) return 'who ' + ('count' in c.a ? (many ? 'control' : 'controls') : has) + (c.cmp === '>=' ? ' at least as many ' : ' more ') + heldText(c.a) + (c.cmp === '>=' ? ' as' : ' than') + ' each other player';
  if (c.c === 'compare' && typeof c.a === 'object' && typeof c.b === 'object' && (c.cmp === '<' || c.cmp === '>')) {
    // Written of "you": "you control fewer creatures than that player".
    const more = c.cmp === '<' ? 'more ' : 'fewer ';
    if ('count' in c.a) { const { controller: _c, ...f } = c.a.count; return 'who ' + (many ? 'control ' : 'controls ') + more + filterText(f, true) + ' than you'; }
    if ('cards' in c.a) return 'who ' + has + ' ' + more + 'cards in ' + c.a.cards + ' than you';
    // Compared with someone else than you: "opponents who have less life than defending player".
    if ('lifeOf' in c.a && c.a.lifeOf === 'thatPlayer' && 'lifeOf' in c.b && c.b.lifeOf !== 'you') return 'who ' + has + ' ' + (c.cmp === '<' ? 'less' : 'more') + ' life than ' + PLAYER_WORDS[c.b.lifeOf];
    if ('lifeOf' in c.a) return 'who ' + has + ' ' + (c.cmp === '<' ? 'more' : 'less') + ' life than you';
  }
  if (c.c === 'compare' && typeof c.a === 'object' && typeof c.b === 'number' && (c.cmp === '<=' || c.cmp === '>=')) {
    if ('cards' in c.a) return 'who ' + has + ' ' + (c.cmp === '<=' && c.b === 0 ? 'no' : c.b + (c.cmp === '<=' ? ' or fewer' : ' or more')) + ' cards in ' + (c.a.cards === 'hand' ? 'hand' : 'their ' + c.a.cards);
    if ('lifeOf' in c.a) return 'who ' + has + ' ' + c.b + (c.cmp === '<=' ? ' or less' : ' or more') + ' life';
    if ('poison' in c.a) return 'who ' + has + ' ' + c.b + (c.cmp === '<=' ? ' or fewer' : ' or more') + ' poison counters';
  }
  if (c.c === 'controls' && !c.n && c.filter.controller === 'thatPlayer') { const { controller: _c, ...f } = c.filter; return 'who ' + (many ? 'control ' : 'controls ') + aFilter(f); }
  return 'for whom ' + conditionText(c);
}

/** " spent to cast it", " spent to activate this ability" (Quantity spent, ConditionIR spentFrom). */
const KIND_NAMES = { manaCost: 'different mana cost', manaValue: 'mana value', power: 'different power', basicLandType: 'basic land type', creatureType: 'creature type', planeswalkerType: 'planeswalker type', cardType: 'card type', colorPair: 'different color pair' } as const;
const spentOn = (of: 'this' | 'source' | 'spell'): string => (of === 'this' ? ' spent to activate this ability' : ' spent to cast it');

/** "two", "X"; for a count of things. */
function amountText(q: Quantity): string {
  if (isNum(q)) return String(q);
  if ('x' in q) return 'X';
  const flips = chanceEach(q);
  if (flips) return flips.n;
  if ('bound' in q && q.bound === 'timesMutated') { pendingX = q; return 'X'; }
  if ('bound' in q) return q.bound === 'castWords' || q.bound === 'players' ? '1' : q.bound === 'beforeRoll' ? 'the damage dealt' : q.bound === ROLLED_OTHER ? ((pendingX = q), 'X') : 'that many';
  if ('count' in q || 'players' in q || 'playersWho' in q || 'poisonOnOpponents' in q || 'poisonOf' in q || 'commanderColors' in q || 'opponentsWhoCouldNot' in q || 'distinctNames' in q || 'mostOfOneType' in q || 'kindsAmong' in q || 'castTypes' in q || 'party' in q || 'spent' in q || 'colorsOf' in q || 'colorsAmong' in q || 'stillExiled' in q || eachTurned(q)) return '1';
  if (twiceThat(q)) return 'twice that many';
  const times = timesX(q);
  if (times !== null) return times;
  if ('times' in q && perCastWord(q) && q.times > 0) return String(q.times);
  if ('times' in q && !isNum(q.of) && 'stillExiled' in q.of && q.times > 0) return String(q.times);
  if ('times' in q && !isNum(q.of) && 'count' in q.of && q.times > 0) return String(q.times);
  if ('result' in q && forEachResult(q) !== null) return '1';
  if ('times' in q && !isNum(q.of) && 'result' in q.of && forEachResult(q.of) !== null && q.times > 0) return String(q.times);
  pendingX = q;
  return 'X';
}

/** The X of an ability that is how many times a cost was paid, said as the card says it: "that many". */
const thatOften = (steps: readonly StepIR[]): StepIR[] => JSON.parse(JSON.stringify(steps).split('{"x":true}').join('{"bound":"amount"}')) as StepIR[];

/** "Twice that many", of the number the event or the instruction before gave. */
const twiceThat = (q: Quantity): boolean => !isNum(q) && 'times' in q && q.times === 2 && !isNum(q.of) && 'bound' in q.of && q.of.bound === 'amount';

/** An amount for each word of power of the spell that was cast, one or several (quantity.ts CAST_WORDS). */
function perCastWord(q: Quantity): boolean {
  const each = !isNum(q) && 'times' in q ? q.of : q;
  return !isNum(each) && 'bound' in each && each.bound === 'castWords';
}

const eachOwnText = (q: Extract<Quantity, { ofEach: unknown }>, many: boolean): string => (q.ofEach === 'counters' ? (q.kind === '*' ? '' : q.kind + ' ') + (many ? 'counters' : 'counter') + ' on it'
  : q.ofEach === 'symbols' ? COLOR_NAMES[q.color] + ' mana ' + (many ? 'symbols' : 'symbol') + ' in its mana cost' : q.ofEach === 'bushido' ? (many ? 'points' : 'point') + ' of bushido it has' : q.ofEach === 'colors' ? (many ? 'its colors' : 'of its colors') : q.ofEach === 'manaValue' ? 'mana in its mana value'
  : q.ofEach === 'creatureTypes' ? (many ? 'its creature types' : 'of its creature types') + ', to a maximum of ' + q.max
  : q.ofEach === 'attached' ? filterText(q.filter, many) + ' attached to it' : q.ofEach === 'others' ? (q.counters === undefined ? '' : q.counters + (many ? ' counters on ' : ' counter on ')) + 'other ' + filterText(q.filter, many || q.counters !== undefined) : q.ofEach === 'kin' ? 'other ' + filterText(q.filter, many) + ' that ' + (many ? 'share' : 'shares') + ' a creature type with it' : 'other ' + filterText(q.filter, many) + ' with the same name as it');

/** What follows the amount: " for each Soldier you control", " equal to ~'s power". */
function amountTail(q: Quantity): string {
  const flips = chanceEach(q);
  if (flips) return flips.tail;
  if (perCastWord(q)) return ' for each word of power used to cast it';
  if (typeof q === 'object' && 'bound' in q && q.bound === 'players') return ' for each opponent dealt damage this way';
  if (isNum(q) || 'x' in q || 'bound' in q || twiceThat(q)) return '';
  if ('timesAttacked' in q) return ' for each time it has attacked this turn';
  if ('ofEach' in q) return ' for each ' + eachOwnText(q, false);
  if (eachTurned(q)) return ' for each ' + turnedText(q, false);
  if ('count' in q && q.counters) return ' for each counter among ' + filterText(q.count, true) + (q.of ? controlledText(q.of) : '');
  if ('count' in q) return ' for each ' + (q.distinct ? 'differently named ' : '') + countedText(q.of ? theirsOnly(q.count) : q.count, false) + (q.of ? controlledText(q.of, q.count) : '');
  if ('castTypes' in q) return " for each card type among spells you've cast this turn";
  if ('kindsAmong' in q) return ' for each ' + KIND_NAMES[q.kind] + ' among ' + filterText(q.kindsAmong, true);
  if ('party' in q) return ' for each creature in your party';
  if ('playersWho' in q) return ' for each ' + (q.among === 'opponents' ? 'opponent ' : 'player ') + whoText(q.playersWho, false);
  if ('poisonOf' in q) return ' for each poison counter that player has';
  if ('poisonOnOpponents' in q) return ' for each poison counter your opponents have';
  if ('opponentsWhoCouldNot' in q) return " for each opponent who can't";
  if ('players' in q) return q.players === 'votedApart' ? " for each opponent who voted for a choice you didn't vote for" : q.players === 'opponents' ? ' for each opponent you have' : q.players === 'attackedThisCombat' ? ' for each player you attacked this combat' : ' for each player being attacked';
  if ('colorsAmong' in q) return ' for each color among ' + filterText(q.colorsAmong, true) + (q.cast ? " and spells you've cast this turn" : '');
  if ('colorsOf' in q) return ' for each of ' + (q.colorsOf.t === 'self' ? "~'s" : 'its') + ' colors';
  if ('stillExiled' in q || ('times' in q && !isNum(q.of) && 'stillExiled' in q.of)) return ' for each of those cards that are still exiled';
  if ('spent' in q && q.from) return ' for each mana from ' + filterText(q.from, true) + spentOn(q.of);
  if ('spent' in q) return ' for each ' + (q.spent === 'any' ? 'mana' : q.spent === 'snow' ? 'snow mana' : q.spent === 'colors' ? 'color of mana' : '{' + q.spent + '}') + spentOn(q.of);
  if ('times' in q && !isNum(q.of) && 'count' in q.of && q.times > 0) return ' for each ' + countedText(q.of.of ? theirsOnly(q.of.count) : q.of.count, false) + (q.of.of ? controlledText(q.of.of, q.of.count) : '');
  if ('result' in q) return forEachResult(q) ?? '';
  if ('times' in q && !isNum(q.of) && 'result' in q.of && q.times > 0) return forEachResult(q.of) ?? '';
  return '';
}

/** " for each creature sacrificed this way", " for each counter removed this way"; null for an amount that is not counted one by one. */
function forEachResult(q: Extract<Quantity, { result: unknown }>): string | null {
  if (q.by !== undefined || q.types || q.mostOfOne) return null;
  if (q.result === 'drawn') return q.filter?.controller === 'you' ? ' for each card you drew this way' : ' for each card drawn this way';
  if (q.result === 'countersRemoved') return ' for each counter removed this way';
  if (resultAmountText(q.result) !== null) return null;
  return ' for each ' + countedNoun(q, false) + ' this way';
}

function equalTo(q: Quantity): string | null {
  // "equal to the result", "equal to the chosen number" (explainChance.ts).
  const made = chanceEach(q) === null ? chanceQuantity(q) : null;
  if (made !== null) return 'equal to ' + made;
  if (!isNum(q) && 'bound' in q && q.bound === 'castMana') return 'equal to ' + quantityText(q);
  if (isNum(q) || 'x' in q || 'bound' in q || 'count' in q || 'times' in q || 'players' in q || 'playersWho' in q || 'poisonOnOpponents' in q || 'poisonOf' in q || 'distinctNames' in q || 'kindsAmong' in q || 'castTypes' in q || 'party' in q || 'spent' in q || 'colorsOf' in q || 'colorsAmong' in q || eachTurned(q)) return null;
  if ('result' in q && forEachResult(q) !== null) return null;
  return 'equal to ' + quantityText(q);
}

/** A count as card text writes it: "two cards", "three +1/+1 counters" (number words to ten). */
/** The number of times or cards itself, where nothing "for each" can follow: "X", said after the instruction. */
function timesText(q: Quantity): string {
  if (isNum(q) || 'x' in q) return amountText(q);
  pendingX = q;
  return 'X';
}

/** "Bolster X", "the top X cards": an amount that is counted is X, which the end of the sentence says ("where X is ..."). */
const counted = (q: Quantity): string => (timesX(q) !== null ? amountText(q) : timesText(q));
const countedCards = (q: Quantity): string => (isNum(q) || 'x' in q || timesX(q) !== null ? cardsText(q) : timesText(q) + ' cards');

/** "A Hero spell from your hand", of the cards there one of which may be cast. */
function oneFromHand(f: ObjectFilter): string {
  const { zone: _z, controller: _c, ...what } = f;
  return article(filterText({ ...what, zone: 'stack' })) + ' from your hand';
}

/** "Creature card", "artifact cards", "land cards with mana value 2 or less": what a filter says, of cards that are not on the battlefield. */
/** "a creature card and/or a land card" (StepIR dig oneOf). */
export const eachKindText = (kinds: readonly ObjectFilter[]): string => kinds.map((f) => article(cardWords(f, false))).join(', ').replace(/, (?=[^,]*$)/, kinds.length > 2 ? ', and/or ' : ' and/or ');
function cardWords(f: ObjectFilter, many: boolean): string {
  // Kinds that no one word covers ("a land or legendary Turtle card", grammar/digs.ts).
  if (f.anyOf && Object.keys(f).length === 1) return list(f.anyOf.map((g) => cardWords(g, false).replace(/ card$/, '')), 'or') + (many ? ' cards' : ' card');
  // "Artifact cards", not "artifacts cards": of cards only that word is in the plural.
  const one = filterText({ ...f, zone: 'hand' }, false);
  const plain = /\bcard\b/.test(one) ? one : one.replace(/(?= with(?:out)? | that | named |$)/, ' card');
  return many ? plain.replace(/\bcard\b/, 'cards') : plain;
}

/** "A sorcery card", "up to four cards": what may be brought in from outside the game (outside.ts). */
export const outsideCardText = (f: ObjectFilter, n: number): string => cardsOf(f, n, n > 1);
/** As grammar/outside.ts reads it back. */
function outsideText(s: Extract<StepIR, { op: 'outside' }>): string {
  const { name, ...rest } = s.filter;
  const what = outsideCardText(rest, s.n) + ' you own' + (name === undefined ? '' : ' named ' + name);
  if (s.to === 'libraryShuffled') return 'shuffle ' + what + ' from outside the game into your library';
  const to = s.to === 'hand' ? 'into your hand' : 'on top of your library';
  if (s.orExile) return 'you may reveal ' + what + ' from outside the game or choose ' + article('face-up ' + cardWords(rest, false)) + ' you own in exile. Put that card ' + to;
  return s.reveal ? 'you may reveal ' + what + ' from outside the game and put it ' + to : 'you may put ' + what + ' from outside the game ' + to;
}

/** "Up to one creature card", "a land card", "two cards": cards of a zone that is said after them. */
function cardsOf(f: ObjectFilter, n: Quantity, upTo: boolean): string {
  const many = n !== 1;
  const { zone: _z, controller: _c, ...what } = f;
  const words = cardWords(what, many);
  return (upTo ? 'up to ' : '') + (many ? countText(n) + ' ' + words : upTo ? 'one ' + words : article(words));
}

/** "It's that player's turn" denied, where a few words are enough for it. */
function negated(said: string): string {
  for (const [yes, no] of [["it's ", "it's not "], ["you're ", "you're not "], ['it has ', "it doesn't have "], ['~ has ', "~ doesn't have "], ['there is no ', 'there is a '], ['~ was ', "~ wasn't "], ['you were ', "you weren't "], ['it was ', "it wasn't "]] as const) if (said.startsWith(yes)) return no + said.slice(yes.length);
  const fewer = / is greater than or equal to (\S+)$/.exec(said);
  return fewer ? said.slice(0, fewer.index) + ' is less than ' + fewer[1] : 'not ' + said;
}

/** "Target player reveals X cards from their hand": a number that is not fixed, of another player's hand; the number is told after it. */
function othersShown(s: Extract<StepIR, { op: 'chooses' }>, next?: StepIR): { text: string; used: number } | null {
  if (s.who === 'you' || s.kinds || s.among || s.aside || s.by === 'you' || s.random || s.filter.zone !== 'hand' || Object.keys(s.filter).length > 1 || typeof s.n === 'number') return null;
  const shown = next?.op === 'revealCards' && next.what.t === 'it';
  return { text: PLAYER_WORDS[s.who] + (shown ? ' reveals ' : ' chooses ') + (s.upTo ? 'up to ' : '') + cardsText('x' in s.n ? s.n : { x: true }) + ' from their hand' + ('x' in s.n ? '' : ', where X is ' + quantityText(s.n)), used: shown ? 2 : 1 };
}

/**
 * A choice that is not simply yours (CR 608.2d): another player's, of their own things or of yours ("a
 * nonland card in your graveyard"), or one you make, or chance makes, for each of them. null for one said elsewhere.
 */
function othersChoiceText(s: Extract<StepIR, { op: 'chooses' }>, next?: StepIR): { text: string; used: number } | null {
  if (s.orBoard || s.who === 'you' || s.kinds || s.among || s.aside || s.greatest || s.atMost || typeof s.n !== 'number') return null;
  // "Each opponent may put any number of creature cards from their hand onto the battlefield."
  const all = s.n === 99;
  if (all && !(s.upTo && s.filter.zone === 'hand' && next?.op === 'move' && next.to === 'battlefield')) return null;
  const told = s.by === 'you' || s.random === true;
  const inCards = s.filter.zone === 'graveyard' || s.filter.zone === 'hand';
  const what = all ? 'any number of ' + cardsOf(s.filter, 2, false).replace(/^two /, '') : inCards ? cardsOf(s.filter, s.n, s.upTo === true && !s.whole) : (s.upTo && !s.whole ? 'up to ' + countText(s.n) + ' ' : s.n === 1 ? '' : countText(s.n) + ' ') + (s.n === 1 && !s.upTo ? aFilter(s.filter) : filterText(s.filter, s.n !== 1));
  const whose = told ? "that player's" : 'their';
  const where = s.filter.zone === 'graveyard' ? (s.filter.controller === 'you' ? ' in your graveyard' : s.filter.controller === 'any' ? ' in any graveyards' : s.any ? ' in a graveyard' : ' in ' + whose + ' graveyard') : s.filter.zone === 'hand' ? ' from ' + whose + ' hand'
    : s.any || s.filter.controller ? '' : told ? ' that player controls' : ' they control';
  if (told) return { text: 'for ' + PLAYER_WORDS[s.who] + ', choose ' + what + where + (s.random ? ' at random' : ''), used: 1 };
  // "Each other player may put a creature card from their hand onto the battlefield": chosen and put there in one instruction.
  const lead = 'return it to the battlefield';
  const moved = s.filter.zone === 'hand' && next?.op === 'move' && next.to === 'battlefield' && next.what.t === 'it' && !next.from && !next.pick ? stepWords(next).text : '';
  if (moved.startsWith(lead)) return { text: PLAYER_WORDS[s.who] + (s.upTo && s.n === 1 ? ' may put ' + cardsOf(s.filter, 1, false) : (s.upTo ? ' may put ' : ' puts ') + what) + where + ' onto the battlefield' + moved.slice(lead.length), used: 2 };
  return { text: PLAYER_WORDS[s.who] + ' chooses ' + what + where, used: 1 };
}

/** "An instant or sorcery spell with mana value 4 or less from your graveyard": one of the cards there. */
function oneFromYard(f: ObjectFilter): string {
  const { zone: _z, controller: _c, ...what } = f;
  return article(filterText({ ...what, zone: 'stack' })) + ' from your graveyard';
}

export function countText(q: Quantity): string {
  return isNum(q) && q >= 0 && q <= 10 ? (NUMBER_NAMES[q] as string) : amountText(q);
}

/** The number said before "for each ...": 2 of "two cards for each ...", else 1. */
const eachTimes = (q: Quantity): number => (!isNum(q) && 'times' in q && q.times > 1 ? q.times : 1);

/** "twice X", "three times X"; null for any other amount. */
const timesX = (q: Quantity): string | null => (!isNum(q) && 'times' in q && q.times > 1 && !isNum(q.of) && 'x' in q.of ? (q.times === 2 ? 'twice' : countText(q.times) + ' times') + ' X' : null);
function cardsText(q: Quantity): string {
  if (q === 1) return 'a card';
  const times = timesX(q);
  if (times !== null) return times + ' cards';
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
  if (isNum(q) || 'x' in q) return amountText(q);
  if ('bound' in q || twiceThat(q)) return amountText(q).replace(/that many$/, 'that much');
  pendingX = q;
  return 'X';
}

function tokenText(spec: TokenSpec, n: Quantity, tapped?: true, attacking?: true): string {
  const each = !isNum(n) && ('count' in n || eachTurned(n) || 'playersWho' in n || ('players' in n && n.players === 'opponents') || ('bound' in n && n.bound === 'players') || ('result' in n && forEachResult(n) !== null) || chanceEach(n)?.n === '1');
  const many = isNum(n) ? n !== 1 : !each;
  const count = n === 1 || each ? 'a' : countText(n);
  const tail = amountTail(n);
  const ta = attacking ? (many ? ' that are ' : " that's ") + (tapped ? 'tapped and ' : '') + 'attacking' : '';
  const tappedWord = tapped && !attacking ? 'tapped ' : '';
  const how = (tapped ? 'tapped ' : '') + (tapped && attacking ? 'and ' : '') + (attacking ? 'attacking ' : '');
  if (spec.copyOf && chanceEach(n)?.n === '1') return tokenText(spec, 1, tapped, attacking) + tail;
  if (spec.copyOf) return (n === 1 ? (how === '' ? 'a ' : article(how)) + "token that's a copy of " : countText(n) + ' ' + how + 'tokens that are copies of ') + refText(spec.copyOf) + exceptText(spec.except?.mods, n !== 1) + (spec.except?.halve ? (spec.except.mods.length > 0 ? ' and' : ', but') + ' with half its power and half its toughness, rounded up each time' : '');
  if (spec.predefined) return (count === 'a' && !tappedWord ? article(spec.predefined).split(' ')[0] : count) + ' ' + tappedWord + spec.predefined + ' ' + (many ? 'tokens' : 'token') + ta + tail;
  if (spec.power === undefined && spec.name && spec.types.length === 0) return count + ' ' + tappedWord + spec.name + ' ' + (many ? 'tokens' : 'token') + ta + tail;
  const colors = spec.colors.length === 0 ? 'colorless' : list(spec.colors.map((c: Color) => COLOR_NAMES[c]), 'and');
  // Its size is what its own ability says (CR 604.3), so no numbers are given beside it.
  const own = spec.abilities.some((a) => a.kind === 'static' && a.mods.some((m) => 'modify' in m && m.layer === '7a' && m.modify.k === 'setPT'));
  const words = [...spec.supertypes, ...(spec.power === undefined || own ? [] : [statText(spec.power) + '/' + statText(spec.toughness)]), colors, ...spec.subtypes, ...spec.types, many ? 'tokens' : 'token'];
  let out = (count + ' ' + tappedWord + words.join(' ')).replace(/^a X\//, 'an X/');
  if (spec.name) out += ' named ' + spec.name;
  if (spec.abilities.length > 0) out += ' with ' + grantedText(spec.abilities);
  return out + ta + tail;
}

/** The instruction that creates it: "create two 1/1 white Soldier tokens", "target opponent creates a Treasure token". */
function createText(s: Extract<StepIR, { op: 'token' }>): string {
  const lots = [tokenText(s.spec, s.n, s.tapped, s.attacking), ...(s.also ?? []).map((a) => tokenText(a.spec, a.n, s.tapped))];
  const made = lots.length > 2 ? lots.slice(0, -1).join(', ') + ', and ' + (lots[lots.length - 1] as string) : lots.join(' and ');
  if (s.enters) {
    const { kind, n } = s.enters;
    if (s.spec.copyOf && n === 1) return 'create ' + made + (s.spec.except ? ', and' : ', except') + ' it enters with an additional ' + kind + ' counter on it';
    return (s.under === 'controllerOfIt' ? 'its controller creates ' : 'create ') + made + ' that enters with ' + (n === 1 ? 'a ' + kind + ' counter' : (isNum(n) ? n : 'X') + ' ' + kind + ' counters') + ' on it' + (isNum(n) || 'x' in n ? '' : ', where X is ' + quantityText(n));
  }
  if (s.eachOpponent) {
    const whom = ' that player' + (s.attackingPlayer ? '' : ' or a planeswalker they control');
    const lead = 'for each ' + (s.otherOpponents ? 'other ' : '') + 'opponent, create ';
    if (!s.spec.copyOf) return lead + made + whom;
    // What a copy attacks is said before what it is except for.
    const attacking = s.attacking ? " that's tapped and attacking" + whom : '';
    return lead + tokenText(s.spec, s.n).replace(/(, except .*)?$/, (rest) => attacking + rest);
  }
  // "For each of them, create a token that's a copy of it": one for each thing chosen before.
  if (s.every && s.spec.copyOf && s.spec.copyOf.t !== 'it') {
    const of = s.spec.copyOf;
    return 'for ' + (of.t === 'target' ? 'each of ' : '') + refText(of) + ', create ' + tokenText({ ...s.spec, copyOf: { t: 'it' } }, s.n, s.tapped, s.attacking).replace('of it', of.t === 'target' ? 'of that permanent' : 'of that card');
  }
  if (s.every && s.spec.copyOf?.t === 'it') return 'create ' + made.replace('a copy of it', 'a copy of each of them');
  // What a copy attacks is said after what it is except for.
  if (s.spec.copyOf && s.attackingWho === 'thatPlayer' && !s.under) return 'create ' + tokenText(s.spec, s.n) + '. The token enters ' + (s.tapped ? 'tapped and ' : '') + 'attacking that player';
  const maker = s.under === 'targetPlayer' ? 'target player' : s.under === 'targetOpponent' ? 'target opponent' : s.under ? PLAYER_WORDS[s.under] : null;
  const several = s.underRef?.t === 'target' && s.underRef.req.max > 1 ? s.underRef.req.text + ' each create ' : null;
  return (several ?? (maker === null || s.under === 'you' ? 'create ' : maker + ' creates ')) + made + (s.blocking ? " that's blocking " + refText(s.blocking) : '') + (s.attackingPlayer ? ' defending player' : s.attackingWho === 'thatPlayer' ? ' that player' : s.attackingWho ? ', the player who was attacked' : '') + (s.attachTo ? ' attached to ' + refText(s.attachTo) : '');
}

function manaGroup(c: ManaChoice): string {
  return c.map((m) => '{' + m + '}').join('');
}

/** The spells a spending restriction speaks of. */
function spendSpells(r: Extract<SpendRestrictionIR, { k: 'spells' | 'notSpells' }>): string {
  const from = r.from === undefined ? '' : r.from === 'exile' ? ' from exile' : ' from your ' + r.from;
  if (r.k === 'spells' && r.filter?.commander && r.filter.owner === 'you') return 'your commander';
  if (r.filter?.anyOf && Object.keys(r.filter).length === 1) return list(r.filter.anyOf.map((f) => filterText({ ...f, zone: 'stack' }, true)), 'or');
  return (r.k === 'spells' && r.kicked ? 'kicked ' : '') + (r.filter ? filterText({ ...r.filter, zone: 'stack' }, true) : 'spells') + from + (r.k === 'spells' && r.notOwned ? " you don't own" : '');
}
/** How the sorts of ability and special action a restriction can name are said. */
const SPEND_SORTS: Readonly<Record<string, string>> = { equip: 'activate equip abilities', powerUp: 'activate power-up abilities', foretell: 'foretell cards', unlock: 'unlock doors', turnUp: 'turn permanents face up', classLevel: 'gain a Class level' };
/** What the mana may be spent on, after "Spend this mana only to". */
function spendText(r: SpendRestrictionIR): string {
  if (r.k === 'oneOf') return list(r.of.map(spendText), 'or');
  if (r.k === 'spells' && r.disturb) return 'pay disturb costs';
  if (r.k === 'spells' && r.faceDown) return 'cast face-down spells';
  if (r.k === 'spells') return 'cast ' + spendSpells(r) + (r.elsewhere ? ' from anywhere other than your hand' : '');
  const special = r.k === 'abilities' && r.sort !== undefined ? SPEND_SORTS[r.sort] : undefined;
  if (special !== undefined) return r.k === 'abilities' && r.sort === 'turnUp' && r.filter ? 'turn ' + filterText(r.filter, true) + ' face up' : special;
  if (r.k === 'abilities') return 'activate abilities' + (r.filter ? ' of ' + filterText(r.filter, true) : '');
  if (r.k === 'spellsOrAbilities') return 'cast ' + filterText({ ...r.filter, zone: 'stack' }, true) + ' or activate abilities' + (r.anyAbility ? '' : ' of ' + filterText(r.filter, true));
  return '';
}

function addManaText(s: Extract<StepIR, { op: 'addMana' }>): string {
  if (s.toChosen) return 'a player of your choice adds {C}';
  if (s.who) { const { who: _who, whoRef: _ref, ...yours } = s; return (s.who === 'targetPlayer' ? 'target player adds' : 'that player adds') + addManaText(yours).slice(3).replace(". You don't lose this mana", ". They don't lose this mana"); }
  let body: string;
  // How many: said outright, all of the one type chosen (CR 106.7).
  const oneOf = (): string => (s.n === 1 ? 'one mana of any ' : (isNum(s.n) ? countText(s.n) : manaAmount(s.n)) + ' mana of any one ');
  if (typeof s.choices === 'object' && 'eachColorAmong' in s.choices) return 'for each color among ' + filterText(s.choices.eachColorAmong, true) + ', add one mana of that color';
  if (s.choices === 'chosenColor' && s.noted) body = (s.n === 1 ? 'one' : amountText(s.n)) + " mana of ~'s last noted type";
  else if (s.choices === 'chosenColor') body = (s.or ? list(s.or.map(manaGroup), 'or') + ' or ' : '') + (s.n === 1 ? 'one' : amountText(s.n)) + ' mana of the chosen color';
  else if (s.choices === 'devotionColor') return 'add an amount of mana of a chosen color equal to your devotion to that color';
  else if (s.choices === 'commanderIdentity') body = oneOf() + "color in your commander's color identity";
  else if (!Array.isArray(s.choices) && typeof s.choices === 'object' && 'colorsOf' in s.choices) body = s.choices.ofIt ? (s.combination ? manaAmount(s.n) + ' mana in any combination of its colors' : oneOf() + 'of its colors') : oneOf() + 'color among ' + filterText(s.choices.colorsOf, true);
  else if (!Array.isArray(s.choices) && typeof s.choices === 'object') body = oneOf() + s.choices.of + ' that a ' + (s.choices.basic ? 'basic ' : '') + (s.choices.subtype ?? 'land') + ' ' + (s.choices.lands === 'you' ? 'you control' : 'an opponent controls') + ' could produce';
  // Several choices counted "for each" are said as the card says it, and read back as a combination.
  else if (s.combination && !(Array.isArray(s.choices) && amountTail(s.n).startsWith(' for each'))) body = manaAmount(s.n) + ' mana in any combination of ' + (s.choices === 'anyColor' ? 'colors' : s.choices.map(manaGroup).join(' and/or '));
  else if (s.choices === 'anyColor') body = s.n === 1 ? 'one mana of any color' : manaAmount(s.n) + ' mana of any one color';
  // One kind for all of it, however much: "add X {G} or X {W}".
  else if (s.choices.length > 1 && s.choices.every((c) => c.length === 1) && !isNum(s.n)) body = list(s.choices.map((c) => manaAmount(s.n) + ' ' + manaGroup(c)), 'or');
  else {
    const groups = list(s.choices.map(manaGroup), 'or');
    const eq = equalTo(s.n);
    body = eq ? 'an amount of ' + groups + ' ' + eq : (!isNum(s.n) && (('bound' in s.n && s.n.bound === 'amount') || twiceThat(s.n)) ? manaAmount(s.n) + ' ' : '') + groups + amountTail(s.n);
  }
  let out = 'add ' + body;
  if (s.restriction) {
    const r = s.restriction;
    out += r.k === 'manual' ? '. ' + r.text : r.k === 'xCosts' ? '. Spend this mana only on costs that contain {X}' : r.k === 'notGeneric' ? ". This mana can't be spent to pay generic mana costs" : r.k === 'notSpells' ? ". This mana can't be spent to cast " + spendSpells({ ...r, k: 'spells' })
      : r.k === 'spellsOrAbilities' && r.anyCost ? ". This mana can't be spent to cast a spell other than " + filterText({ ...r.filter, zone: 'stack' }, true) : '. Spend this mana only to ' + spendText(r);
  }
  if (s.keep) out += ". You don't lose this mana until " + (s.keep === 'untilEndOfCombat' ? 'end of combat' : 'end of turn');
  if (s.whenSpent) {
    const w = s.whenSpent;
    out += (w.now ? '. If' : '. When') + ' that mana is spent to cast ' + (w.yours ? 'your commander' : article(w.on ? filterText({ ...w.on, zone: 'stack' }) : 'spell')) + (w.orAbility ? ' or activate an ability' : '') + (w.sharesCommanderType ? ' that shares a creature type with your commander' : '') + ', ' + ((x: string): string => x.charAt(0).toLowerCase() + x.slice(1))(effectText(w.effect));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------

function grantedText(abilities: readonly AbilityIR[]): string {
  const kws = abilities.filter((a) => a.kind === 'keyword').map((a) => keywordText(a as Extract<AbilityIR, { kind: 'keyword' }>).toLowerCase().replace(/( x|\{x\}), where x is /, (_all, x: string) => x.toUpperCase() + ', where X is ').replace(/\{[a-z0-9/]+\}/g, (m) => m.toUpperCase()));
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

/** Both parts of a change of size as a card prints them: a 0 beside a minus is "-0" ("-1/-0"). */
function sizesText(p: Quantity, t: Quantity): string {
  const [a, b] = [ptText(p), ptText(t)];
  return (p === 0 && b.startsWith('-') ? '-0' : a) + '/' + (t === 0 && a.startsWith('-') ? '-0' : b);
}

/** "+1/+1 ... for each artifact you control": the change for one, and what is counted; null when it is not of that shape. */
function perEach(p: Quantity, t: Quantity): { p: number; t: number; each: string } | null {
  type Count = Extract<Quantity, { count: unknown }>;
  const part = (q: Quantity): { n: number; of: Count | null } | null => {
    if (isNum(q)) return q === 0 ? { n: 0, of: null } : null;
    if ('count' in q) return { n: 1, of: q };
    if ('times' in q && !isNum(q.of) && 'count' in q.of) return { n: q.times, of: q.of };
    return null;
  };
  const a = part(p);
  const b = part(t);
  if (!a || !b) return null;
  const each = a.of ?? b.of;
  if (!each || (a.of && b.of && JSON.stringify(a.of) !== JSON.stringify(b.of))) return null;
  return { p: a.n, t: b.n, each: amountTail(each) };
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
  if (w.step === 'cleanup') return w.whose === 'each' ? ' at the beginning of the next cleanup step' : '';
  if (w.step === 'upkeep') return w.whose === 'your' ? ' at the beginning of your next upkeep' : w.whose === 'each' ? ' at the beginning of the next upkeep' : '';
  if (w.step === 'main1' && w.whose === 'your') return ' at the beginning of your next ' + (w.or === undefined ? 'first ' : '') + 'main phase';
  if (w.step === 'beginCombat' && w.whose === 'each') return ' at the beginning of the next combat';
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

/** "Cycling abilities you activate cost {2} less to activate". */
function abilitiesLessText(r: Extract<RuleModIR, { k: 'abilitiesLess' }>): string {
  const [sources, aimed] = [r.sources, r.aimed];
  const cost = '{' + (isNum(r.n) ? r.n : 'X') + '} ' + (r.more ? 'more' : 'less') + (isNum(r.n) ? '' : ', where X is ' + quantityText(r.n));
  if (r.sort === 'plot' || r.sort === 'foretell') return (r.sort === 'plot' ? 'Plotting' : 'Foretelling') + ' cards from your hand costs ' + cost;
  if (r.sort === 'unlock') return 'Unlock costs you pay cost ' + cost;
  if (r.sort === 'morph') return (r.everyone ? 'All morph costs cost ' : 'Morph costs you pay cost ') + cost;
  if (r.first) return 'The first activated ability of an artifact you activate each turn costs ' + cost + ' to activate';
  const own = !sources && !r.who && !r.everyone;
  const spared = r.notMana && (r.everyone || r.more);
  const what = r.sort === 'powerUp' ? 'Power-up abilities' : r.sort ? r.sort.charAt(0).toUpperCase() + r.sort.slice(1) + ' abilities' : sources || r.everyone ? 'Activated abilities' : 'Abilities';
  return what + (own || r.who === 'you' ? ' you activate' : r.who === 'opponents' ? ' your opponents activate' : '') + (r.notMana && !spared ? " that aren't mana abilities" : '')
    + (sources === 'self' ? ' of ~' : sources === 'holder' ? ' of enchanted permanent' : sources ? ' of ' + filterText(sources, true) : '')
    + (aimed === undefined ? '' : ' that target ' + (aimed === 'self' ? '~' : aimed === 'holder' ? 'enchanted permanent' : aFilter(aimed)))
    + ' cost {' + (isNum(r.n) ? r.n : 'X') + '} ' + (r.more ? 'more' : 'less') + ' to activate' + (isNum(r.n) ? '' : ', where X is ' + quantityText(r.n)) + (spared ? " unless they're mana abilities" : '')
    + (r.floor ? ". This effect can't reduce the mana in that cost to less than one mana" : '');
}

/** " This ability costs {1} less to activate for each ...", as a sentence of its own. */
function activateLessText({ n, colored, per, cond, targets, of, more }: NonNullable<Extract<AbilityIR, { kind: 'activated' }>['less']>): string {
  const head = ' This ability costs ';
  if (of === 'power') return head + '{X} less to activate, where X is the power of the creature it targets.';
  if (of !== undefined) return head + '{' + n + '} less to activate for each ' + (of === 'colors' ? 'color of' : of.counter + ' counter on') + ' the creature it targets.';
  if (targets) return head + '{' + n + '} less to activate if it targets ' + article(filterText(targets)) + '.';
  // "{X} less, where X is the greatest power ...": an amount "for each" has no words for.
  const whereX = n === 1 && !cond && per !== undefined && typeof per === 'object' && ('count' in per ? per.distinct === true : !amountTail(per));
  const than = more ? ' more' : ' less';
  return whereX ? head + '{X}' + than + ' to activate, where X is ' + quantityText(per) + '.' : head + (n > 0 || !colored ? '{' + n + '}' : '') + (colored ?? []).map(symbolText).join('') + than + ' to activate' + (per === undefined ? '' : amountTail(per) || ' for each of ' + quantityText(per)) + (cond ? ' if ' + conditionText(cond) : '') + '.';
}

/** What a move moves: with a choice among them, "up to three creatures sacrificed this way". */
function movedText(s: Extract<StepIR, { op: 'move' }>): string {
  if (s.pick && s.what.t === 'linked' && s.what.key === 'crafted') return refText(s.what);
  // "A card exiled with it at random": one of them, not all.
  if (s.pick && s.what.t === 'linked' && s.what.key === 'exiled') return (s.pick.n === 1 && !s.pick.upTo ? 'a card' : (s.pick.upTo ? 'up to ' : '') + countText(s.pick.n) + ' cards') + ' exiled with ~' + (s.pick.random ? ' at random' : '');
  if (s.pick?.upTo && s.pick.n === 99 && s.what.t === 'target') return (/^up to /.test(refText(s.what)) ? '' : 'any number of ') + refText(s.what);
  if (!s.pick || s.what.t !== 'result') return refText(s.what);
  const one = s.pick.n === 1 && !s.pick.upTo;
  const noun = resultNoun(s.what.of, s.what.only, !one, s.what.card) + ' this way' + (s.what.yours ? ' from your graveyard' : '');
  return one ? article(noun) : s.pick.upTo && s.pick.n === 99 ? 'any number of ' + noun : (s.pick.upTo ? 'up to ' : '') + countText(s.pick.n) + ' ' + noun;
}

/** How long leave to play a card lasts when it ends with the source (CR 611.2b); undefined for any other time. */
const tiedWords = (d: string): string | undefined => (d === 'whileSource' ? ' for as long as ~ remains on the battlefield' : d === 'whileYouControlSource' ? ' for as long as you control ~' : undefined);

function durText(d: string): string {
  if (d.startsWith('whileCounter:')) return ' for as long as it has ' + article(d.slice('whileCounter:'.length) + ' counter') + ' on it';
  const w = DURATION_WORDS[d as keyof typeof DURATION_WORDS];
  return w === '' || w === undefined ? '' : ' ' + w;
}

function stepText(s: StepIR, next?: StepIR, after?: StepIR): { text: string; used: number } {
  const outer = pendingX;
  pendingX = null;
  // "Each player shuffles their hand, graveyard, and all permanents they own into their library."
  const everything = s.op === 'move' && s.to === 'library' && s.what.t === 'each' && s.what.filter.zone === 'hand' && s.what.filter.controller === undefined && next?.op === 'move' && after?.op === 'move' && after.to === 'library' && after.what.t === 'each' && Object.keys(after.what.filter).length === 0;
  const r = everything ? { text: 'each player shuffles their hand, graveyard, and all permanents they own into their library', used: 4 } : bothFromHand(s, next, after) ?? stepWords(s, next);
  // An amount written as X is defined after its use (CR 107.3).
  const out = pendingX === null ? r : { text: r.text + ', where X is ' + quantityText(pendingX), used: r.used };
  pendingX = outer;
  return out;
}

/** "Put a creature card and/or a land card from your hand onto the battlefield": up to one of each, put there together. */
function bothFromHand(s: StepIR, next?: StepIR, after?: StepIR): { text: string; used: number } | null {
  if (s.op !== 'chooses' || next?.op !== 'chooses' || !next.plus || after?.op !== 'move' || after.to !== 'battlefield' || after.what.t !== 'it') return null;
  if (![s, next].every((c) => c.who === 'you' && c.filter.zone === 'hand' && c.n === 1 && c.upTo && !c.orYard)) return null;
  return { text: 'put ' + cardsOf(s.filter, 1, false) + ' and/or ' + cardsOf(next.filter, 1, false) + ' from your hand onto the battlefield' + stepWords(after).text.slice('return it to the battlefield'.length), used: 3 };
}

/** "If you do, ~ and that creature ...": the target of the offer spoken of again among several, not another one to choose (CR 115.1). */
function sameTarget(s: Extract<StepIR, { op: 'may' }>): Extract<StepIR, { op: 'may' }> {
  if (!s.ifYouDo) return s;
  const offered = JSON.stringify(s.body);
  const again = (r: Ref): Ref => (r.t !== 'target' || r.req.what !== 'object' || !offered.includes(JSON.stringify(r)) ? r
    : { t: 'it', noun: r.req.filter?.types?.length === 1 && r.req.filter.types[0] === 'creature' ? 'creature' : 'permanent' });
  const steps = s.ifYouDo.steps.map((d) => ('what' in d && typeof d.what === 'object' && 't' in d.what && d.what.t === 'several' ? { ...d, what: { ...d.what, of: d.what.of.map(again) } } as StepIR : d));
  return { ...s, ifYouDo: { steps } };
}

/** Whether "it" after this instruction is several things: "each creature you control", "up to two target creatures". asBefore: what it was before, for an instruction that itself says "it". */
function actsOnMany(s: StepIR, asBefore: boolean): boolean {
  if (s.op === 'look') return s.n !== 1 || s.who === 'eachPlayer' || s.who === 'eachOpponent';
  if (s.op === 'token') return s.n !== 1;
  // What only a player does changes nothing about what "it" is.
  if (s.op === 'draw' || s.op === 'gainLife' || s.op === 'loseLife') return asBefore;
  const on = 'what' in s ? s.what : 'on' in s ? s.on : undefined;
  if (typeof on !== 'object' || on === null || !('t' in on)) return false;
  const r = on as Ref;
  return r.t === 'it' ? asBefore : r.t === 'each' || r.t === 'several' || (r.t === 'target' && (r.req.max > 1 || r.req.onePer !== undefined));
}

/** The same instruction said of several: "they gain vigilance", "goad them". */
const saidOfMany = (text: string): string => text.replace(/^it gets\b/, 'they get').replace(/^it gains\b/, 'they gain').replace(/^goad it$/, 'goad them')
  .replace(/^exile it\b/, 'exile them').replace(/^whenever that creature deals /, 'whenever any of those creatures deals ')
  .replace(/^you may (play|cast) it for as long as it remains exiled( without paying) its mana cost/, 'you may $1 them for as long as they remain exiled$2 their mana costs').replace(/^you may (play|cast) it for as long as it remains\b/, 'you may $1 them for as long as they remain')
  .replace(/^it doesn't untap during its controller's/, "they don't untap during their controllers'").replace(/^(they (?:get|gain)\b[^"]*?) and gains\b/, '$1 and gain').replace(/^they get\b([^"]*), then it attacks if able/, 'they get$1, then they attack if able');

/** An instruction that starts with what the player does ("draw ..."), not with who else does it ("that player discards ..."). */
/** "You may have it deal 3 damage": the first verb said of something else, as "have" wants it. */
const doneTo = (words: string): string => (IMPERATIVE.test(words) ? words : words.replace(/^([^,.]*?)\b(deals|gets|gains|loses|becomes|fights|connives|explores|assigns|draws|discards|mills|creates|sacrifices|puts|has)\b/, (_, who: string, verb: string) => who + (verb === 'has' ? 'have' : verb === 'loses' ? 'lose' : verb === 'becomes' ? 'become' : verb.replace(/s$/, ''))));
const IMPERATIVE = /^(?:change|distribute|behold|bolster|cloak|suspect|manifest|adapt|discover|monstrosity|populate|add|attach|cast|choose|copy|counter|create|destroy|discard|draw|exchange|exile|flip|gain|goad|if|investigate|look|lose|mill|move|end|pay|play|prevent|proliferate|put|remove|repeat|return|reveal|sacrifice|scry|search|shuffle|surveil|switch|tap|transform|untap|until|you)\b/;

/** A payment said as something done: "pay {2}", "discard a card". */
const deedText = (c: CostIR): string => ((c.mana ?? []).length > 0 || c.tap || c.untap || c.parts.length === 0 || c.parts.some((p) => p.k === 'life' || p.k === 'energy') ? 'pay ' + costText(c).replace(/^pay /i, '') : c.parts.map(costPartText).join(' and '));

function stepWords(s: StepIR, next?: StepIR): { text: string; used: number } {
  // "Destroy it unless its controller pays 3 life. It can't be regenerated": said after the "unless", not in the middle.
  const one = (text: string): { text: string; used: number } => ({ text: text.replace(/(\. It can't be regenerated)( unless [^.]*)$/, '$2$1'), used: 1 });
  if (s.op === 'replace' && s.once) return one(replacementText(s.rep).replace(/^If you would draw a card/, 'the next time you would draw a card this turn').replace(/^If you would lose the game/, 'the next time you would lose the game this turn'));
  if (s.op === 'replace') return one(replaceStep(s, REPLACE_WORDS));
  // Dice, coins, random picks, chosen values and divided amounts (explainChance.ts).
  const chance = chanceStep(s, { filter: filterText, ref: refText, amount: (q) => (!isNum(q) && 'bound' in q ? amountText(q) : timesText(q)), each: amountTail, dur: durText, who });
  if (chance !== null) return one(chance);
  // "Any number of target players each mill two cards" (grammar/thisWay.ts cardsOfTargets).
  if ((s.op === 'draw' || s.op === 'mill' || s.op === 'discard') && s.whoRef?.t === 'target' && s.whoRef.req.max > 1) return one(s.whoRef.req.text + ' each ' + s.op + ' ' + cardsText(s.n));
  const action = keywordActionWords(s, amountText) ?? endureWords(s, amountText);
  if (action !== null) return one(action);
  switch (s.op) {
    case 'roll': case 'chooseValue': case 'vote': case 'secretly': return one(s.op);
    case 'damage': {
      const many = s.from?.t === 'target' && s.from.req.max > 1;
      const src = s.from ? refText(s.from) + (many ? ' each deal' : ' deals') : '~ deals';
      const eq = equalTo(s.n);
      const fixed = (s.unpreventable ? ". This damage can't be prevented" : s.unpreventableIf ? '. If ' + conditionText(s.unpreventableIf) + ", the damage can't be prevented" : '') + (s.spill ? (s.spill === 'trample' ? '. If the creature you control has trample, excess' : '. Excess') + " damage is dealt to that creature's controller instead" : '');
      // Several targets of one phrase each get the whole amount unless it is divided (CR 120.1).
      const to = (s.to.t === 'target' && s.to.req.max > 1 && !s.divide && !/^each of /.test(refText(s.to)) ? 'each of ' : '') + refText(s.to);
      if (s.random) return one(src + ' damage ' + (eq ?? 'equal to ' + amountText(s.n)) + ' to another creature chosen at random');
      if (s.evenly) return one(src + ' ' + amountText(s.n) + ' damage divided evenly, rounded down, among ' + refText(s.to));
      return one((eq ? src + ' damage ' + eq + ' to ' + to : src + ' ' + amountText(s.n).replace(/that many$/, 'that much') + ' damage to ' + to + amountTail(s.n)) + fixed);
    }
    case 'regenerate': return one(s.cant ? refText(s.what) + " can't be regenerated this turn" : 'regenerate ' + refText(s.what));
    case 'keepOnly': return one(s.kinds === 'permanentTypes' ? 'each opponent chooses a permanent they control of each permanent type and sacrifices the rest'
      : 'for each player, choose a creature that player controls. Each player sacrifices all creatures they control not chosen this way');
    case 'setLife': {
      const them = s.who === 'you' ? 'your' : (s.whoRef?.t === 'target' ? s.whoRef.req.text : PLAYER_WORDS[s.who]) + "'s";
      return one(them + ' life total becomes ' + (equalTo(s.n) ?? (isNum(s.n) || !('count' in s.n) ? amountText(s.n) : quantityText(s.n))));
    }
    case 'lifeToCreatures': return one("each player's life total becomes the number of creatures they control");
    case 'friendOrFoe': return one('for each player, choose friend or foe');
    // What follows is said of each friend or foe in place of each player (effectText).
    case 'side': return one('');
    case 'eachNames': return one('each player chooses a ' + (s.of === 'color' ? 'color' : 'creature type') + '; "it" is then ' + (s.take === 'cardsOfThem' ? 'every creature card in a graveyard that is of a type chosen this way' : s.take === 'creaturesOfNone' ? 'every creature that is not of a type chosen this way' : "every permanent that is not colorless and not only the color its controller chose"));
    case 'wheel': if (s.away) {
      const [verbs, their] = s.who === 'you' ? [['shuffle', 'put', 'draw'], 'your'] : [['shuffles', 'puts', 'draws'], 'their'];
      return one((s.who === 'you' ? '' : PLAYER_WORDS[s.who] + ' ') + (s.away === 'shuffle' ? verbs[0] + ' the cards from ' + their + ' hand into ' + their + ' library' : verbs[1] + ' the cards in ' + their + ' hand on the bottom of ' + their + ' library in any order')
        + ', then ' + verbs[2] + ' that many cards');
    }
    if (s.any) return one((s.whoRef?.t === 'target' ? s.whoRef.req.text : PLAYER_WORDS[s.who]) + ' discards any number of cards, then draws that many cards');
    return one(PLAYER_WORDS[s.who] + ' discards all the cards in their hand, then ' + (s.token ? 'creates that many 2/2 black Zombie creature tokens' : 'draws that many cards' + (s.less === 1 ? ' minus one' : s.less === -1 ? ' plus one' : '')));
    case 'ownerMayCast': return one('for as long as that card remains exiled, its owner may ' + (s.play ? 'play' : 'cast') + ' it' + (s.free ? ' without paying its mana cost' : '') + (s.cost ? ' by paying ' + costText({ mana: s.cost, parts: [] }) + ' rather than paying its mana cost' : '')
      + (s.more ? '. A spell cast ' + (s.more.foes ? 'by an opponent ' : '') + 'this way costs ' + costText({ mana: s.more.mana, parts: [] }) + ' more to cast' : ''));
    case 'xOfExiled': return one('X is the mana value of that card');
    case 'collectTops': return one("exile the top card of each player's library with a " + s.counter + ' counter on it');
    case 'exiledToGrave': return one('otherwise, you may put a face-up exiled card they own into their graveyard');
    case 'unattach': return one(s.itself ? 'unattach ' + refText(s.from) : 'unattach all Equipment from ' + refText(s.from));
    case 'phaseOut':
      if (s.until === 'endOfYourNextTurn') return one(refText(s.what) + " phases out. Until the end of your next turn, they can't phase in");
      if (s.until) return one(refText(s.what) + (s.what.t === 'each' ? ' phase out' : ' phases out') + ' until ~ leaves the battlefield' + (s.untapped ? '' : ', tapped as it phases in'));
      return one(refText(s.what) + (/^(?:~|it|each|target|another target|enchanted|equipped)\b/.test(refText(s.what)) && !(s.what.t === 'target' && s.what.req.max > 1) ? ' phases out' : ' phase out'));
    case 'handOut': return one('for each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen');
    case 'aim':
      // The creature just chosen, not another target (CR 115.1).
      if (next?.op === 'redirect' && JSON.stringify(next.to) === JSON.stringify(s.what)) return { text: 'choose ' + refText(s.what) + '. ' + cap(stepWords({ ...next, to: { t: 'it', noun: 'creature' } }).text), used: 2 };
      return one('choose ' + refText(s.what));
    case 'destroy': case 'exile': case 'tap': case 'untap': case 'counter': case 'goad':
      if (s.op === 'counter' && s.source) return one('counter ' + refText(s.what) + ". If a permanent's ability is countered this way, " + (s.source === 'destroy' ? 'destroy that permanent' : "activated abilities of that permanent can't be activated this turn"));
      if (s.op === 'counter' && s.ifTopMatches) return one('reveal the top card of your library to counter ' + refText(s.what) + ' if their mana values match');
      if (s.op === 'goad' && s.dur === 'permanent' && s.what.t === 'it') return one("it's goaded for the rest of the game");
      if (s.op === 'exile' && s.castFor) return one('airbend ' + refText(s.what) + ' (exile it; while it stays exiled, its owner may cast it for ' + costText({ mana: s.castFor, parts: [] }) + ' rather than its mana cost)');
      if (s.op === 'exile' && s.thenDraw) return one(PLAYER_WORDS[s.thenDraw].toLowerCase() + ' exiles that card, then draws a card');
      if (s.op === 'destroy' && s.spareThem) return one('destroy all other creatures');
      if (s.op === 'exile') exiledCards = s.what.t === 'target' && s.what.req.filter?.zone === 'graveyard';
      return one((s.op === 'tap' && s.orUntap ? 'tap or untap' : s.op) + ' ' + refText(s.what)
      + (s.op === 'destroy' && s.andSameName ? ' and all other permanents with the same name' : '') + (s.op === 'exile' && s.tokensToo ? ' and all tokens that player controls with the same name as that permanent' : '') + (s.op === 'destroy' && s.noRegenerate ? (s.noRegenerate === true ? ". It can't be regenerated" : '. ' + cap(filterText(s.noRegenerate, true)) + " destroyed this way can't be regenerated") : '')
      + (s.op === 'exile' && s.from ? ' from your graveyard' : '') + (s.op === 'exile' && s.faceDown ? ' face down' : '') + (s.op === 'exile' && s.mayLook ? (s.what.t === 'top' && s.what.n !== 1 ? '. You may look at them for as long as they remain exiled' : '. You may look at it for as long as it remains exiled') : '') + (s.op === 'exile' && s.until === 'opponentMonarch' ? ' until an opponent becomes the monarch' : s.op === 'exile' && s.until ? ' until ' + (s.holder ? refText(s.holder) : '~') + ' leaves the battlefield' : '')
      // CR 118.12: the payment is asked for, so it is said.
      + (s.op === 'counter' && s.unless ? (s.unless.mana?.length || s.unlessMore || s.unless.parts.length !== 1 ? ' unless its controller pays ' : ' unless its controller ') + (!s.unless.mana?.length && !s.unlessMore && s.unless.parts.length === 1 ? s.unless.parts.map(costPartText).join('').replace(/^\w+/, (w) => w.toLowerCase() + 's').replace('your hand', 'their hand') : s.unlessMore ? (s.unless.mana?.length ? costText(s.unless) + ' plus an additional ' : '') + costText({ mana: s.unlessMore.mana, parts: [] }) + (typeof s.unlessMore.each === 'object' && 'x' in s.unlessMore.each ? ' for each {E} paid this way' : amountTail(s.unlessMore.each)) : costText(s.unless)) + (s.x !== undefined ? ', where X is ' + quantityText(s.x) : '') : '')
      + (s.op === 'goad' && s.dur ? s.dur === 'permanent' ? ' for the rest of the game' : s.dur === 'whileSource' ? ' for as long as ~ remains on the battlefield' : ' for as long as you control ~' : '')
      + (s.op === 'counter' && (s.exiles || s.to) ? '. If ' + (s.toOnly ? aFilter({ ...s.toOnly, zone: 'stack' }) : 'that spell') + ' is countered this way, ' + (s.exiles ? "exile it instead of putting it into its owner's graveyard" : 'put it ' + (
        { library: "on top of its owner's library", bottom: "on the bottom of its owner's library", either: "on your choice of the top or bottom of its owner's library", hand: "into its owner's hand", battlefield: 'onto the battlefield under your control' } as const)[s.to as 'hand'] + " instead of into its owner's graveyard") : ''));
    // What was just chosen is "the chosen creature" for the card's other abilities (CR 607.2d).
    case 'enterWith': return one(refText(s.what) + ' enters with ' + (typeof s.n === 'object' && 'spent' in s.n && s.n.spent === 'colors' && s.n.of === 'spell' ? 'an additional ' + s.kind + ' counter on it for each color of mana spent to cast it' : quantityText(s.n) + ' additional ' + s.kind + ' counter' + (s.n === 1 ? '' : 's') + ' on it'));
    case 'link': return one('it is the chosen creature from now on');
    case 'sacrifice': return one('sacrifice ' + refText(s.what));
    // (A card in your graveyard is yours, CR 404.2.)
    case 'returnToHand': return one('return ' + refText(s.what) + (s.what.t === 'target' && s.what.req.filter?.zone === 'graveyard' && s.what.req.filter.controller === 'you' ? ' to your hand' : " to its owner's hand"));
    case 'draw': {
      const eq = equalTo(s.n);
      if (s.whoRef?.t === 'target' && s.whoRef.req.max > 1) return one(s.whoRef.req.text + ' each draw ' + cardsText(s.n));
      if (s.upTo) return one(who(s.who, 'may draw', 'may draw') + ' up to ' + cardsText(s.n));
      return one(who(s.who, 'draw', 'draws') + ' ' + (eq ? 'cards ' + eq : cardsText(s.n)));
    }
    case 'discardOrSacrifice': return one((s.andYou ? 'you and ' : '') + PLAYER_WORDS[s.who] + (s.andYou ? ' each discard a card or sacrifice a permanent' : ' discards a card or sacrifices a permanent'));
    case 'discard':
      if (s.all && s.filter) return one(who(s.who, 'discard', 'discards') + ' all ' + cardsOfKind(s.filter));
      if (s.all) return one(PLAYER_WORDS[s.who] + ' discards their hand');
      if (s.filter && s.upTo) return one(who(s.who, 'discard', 'discards') + ' ' + (s.some ? 'one or more ' : s.n === 99 ? 'any number of ' : 'up to ' + amountText(s.n) + ' ') + cardsOfKind(s.filter));
      if (s.upTo) return one(who(s.who, 'discard', 'discards') + ' ' + (s.some ? 'one or more cards' : s.n === 99 ? 'any number of cards' : 'up to ' + cardsText(s.n)));
      if (s.what) return one(who(s.who, 'discard', 'discards') + ' ' + refText(s.what));
      if (s.unlessControls) return one(who(s.who, 'discard', 'discards') + ' ' + cardsText(s.n) + ' unless they control ' + aFilter(s.unlessControls));
      if (s.upTo) return one('discard any number of cards');
      if (typeof s.n === 'object' && 'cards' in s.n && s.n.cards === 'hand') return one(s.who === 'you' ? 'discard your hand' : PLAYER_WORDS[s.who] + ' discards their hand');
      if (s.n === 999 && !s.filter) return one(who(s.who, 'discard your hand', 'discards their hand').replace(/^discard /, 'discard '));
      if (s.random && s.filter && s.n === 1) return one(who(s.who, 'discard', 'discards') + ' ' + article(filterText(s.filter, false).replace(/ ?card$/, '') + ' card') + ' at random');
      if (s.filter) return one(who(s.who, 'discard', 'discards') + ' ' + (s.n === 1 ? aFilter(s.filter) : amountText(s.n) + ' ' + filterText(s.filter, true)) + (/cards?$/.test(filterText(s.filter)) ? '' : s.n === 1 ? ' card' : ' cards'));
      return one((s.whoRef?.t === 'target' && s.whoRef.req.max > 1 ? s.whoRef.req.text + ' each discard' : who(s.who, 'discard', 'discards')) + ' ' + cardsText(s.n));
    case 'mill': return one((s.whoRef?.t === 'target' && s.whoRef.req.max > 1 ? s.whoRef.req.text + ' each mill' : who(s.who, 'mill', 'mills')) + ' ' + cardsText(s.n));
    case 'scry': return one(who(s.who, 'scry', 'scries') + ' ' + (chanceQuantity(s.n as never) !== null ? amountText(s.n) : manaAmount(s.n)));
    case 'surveil': return one(who(s.who, 'surveil', 'surveils') + ' ' + (chanceQuantity(s.n as never) !== null ? amountText(s.n) : manaAmount(s.n)));
    case 'gainLife': case 'loseLife': {
      // One life for each creature attacking that player (grammar/effect.ts).
      if (s.op === 'loseLife' && s.perAttacker) return one(PLAYER_WORDS[s.who] + ' loses life equal to the number of creatures attacking them');
      if (s.op === 'gainLife' && s.doubles) return one('double ' + (s.who === 'you' ? 'your' : PLAYER_WORDS[s.who] + "'s") + ' life total');
      const v = s.op === 'gainLife' ? ['gain', 'gains'] : ['lose', 'loses'];
      const eq = equalTo(s.n);
      const several = s.whoRef?.t === 'target' && s.whoRef.req.max > 1 ? s.whoRef.req.text + ' each ' + v[0] : null;
      const base = several ?? (s.who === 'you' ? 'you ' + v[0] : PLAYER_WORDS[s.who] + ' ' + v[1]);
      if (eq) return one(base + ' life ' + eq);
      if (twiceThat(s.n)) return one(base + ' twice that much life');
      if (!isNum(s.n) && 'bound' in s.n && s.n.bound !== 'timesMutated' && !perCastWord(s.n)) return one(base + ' that much life');
      return one(base + ' ' + amountText(s.n) + ' life' + amountTail(s.n));
    }
    case 'counters':
      if (s.on.t === 'player' || (s.on.t === 'target' && s.on.req.what === 'player')) {
        const them = s.on.t === 'player' ? PLAYER_WORDS[s.on.p] : s.on.req.text;
        const you = s.on.t === 'player' && s.on.p === 'you';
        if (s.remove && s.all) return one((you ? 'you lose' : them + ' loses') + ' all ' + (s.kind === '*' ? '' : s.kind + ' ') + 'counters');
        if (!s.remove && typeof s.n === 'object' && !('x' in s.n)) return one((you ? 'you get' : them + ' gets') + ('bound' in s.n && s.n.bound === 'amount' ? ' that many ' + s.kind + ' counters' : ' a number of ' + s.kind + ' counters equal to ' + quantityText(s.n)));
        if (!s.remove) return one((you ? 'you get' : them + ' gets') + ' ' + (s.n === 1 ? 'a' : countText(s.n)) + ' ' + s.kind + ' ' + (s.n === 1 ? 'counter' : 'counters'));
      }
      if (s.samePut) return one('put the same number and kind of counters on ' + refText(s.on));
      if (s.like) return one('put its ' + (s.kind && s.kind !== '*' ? s.kind + ' ' : '') + 'counters on ' + refText(s.on));
      if (s.remove && s.all) return one('remove all ' + (s.kind === '*' ? '' : s.kind + ' ') + 'counters from ' + refText(s.on));
      if (s.remove) return one('remove ' + (s.n === 1 ? 'a' : amountText(s.n)) + ' ' + s.kind + ' ' + (s.n === 1 ? 'counter' : 'counters') + ' from ' + refText(s.on));
    {
      if (s.byThem && s.on.t === 'each' && s.on.of?.t === 'target') return one(s.on.of.req.text + ' puts ' + (s.n === 1 ? 'a' : amountText(s.n)) + ' ' + s.kind + ' ' + (s.n === 1 ? 'counter' : 'counters') + ' on each ' + filterText(s.on.filter) + ' they control');
      if (s.own) return one('put a number of ' + s.kind + ' counters on ' + refText(s.on) + ' equal to its own ' + s.own);
      // "Put two +1/+1 counters on ~ for each ...": the number before "for each" is said too.
      const single = s.n === 1 || (amountTail(s.n) !== '' && eachTimes(s.n) === 1);
      const put = 'put ' + (single ? article(s.kind) : countText(amountTail(s.n) !== '' ? eachTimes(s.n) : s.n) + ' ' + s.kind) + ' ' + (single ? 'counter' : 'counters');
      // "Put two +1/+1 counters and your choice of a flying or lifelink counter on ...": one instruction (grammar/chance.ts).
      if (next?.op === 'counters' && next.withLast && next.kinds) return { text: put + ' and your choice of ' + article(list(next.kinds, 'or')) + ' counter on ' + refText(s.on) + amountTail(s.n), used: 2 };
      return one(put + ' on ' + refText(s.on) + amountTail(s.n));
    }
    // CR 701.16a.
    case 'token': return one(s.investigate && s.under === undefined && s.also === undefined && s.n === 1 ? 'investigate' : createText(s));
    case 'pump': {
      if (s.double) return one((s.triple ? 'triple' : 'double') + ' the ' + (s.double === 'both' ? 'power and toughness' : s.double) + ' of ' + refText(s.what) + (s.doubleTimes !== undefined ? ' ' + amountText(s.doubleTimes) + ' times' : '') + durText(s.dur));
      const verb = 'gets';
      // "gets -0/-2 until end of turn for each +1/+1 counter on it".
      const perCounter = (q: Quantity): { n: number; kind: string; on: Ref } | null => (isNum(q) ? null : 'countersOn' in q ? { n: 1, kind: q.kind, on: q.countersOn }
        : 'times' in q && !isNum(q.of) && 'countersOn' in q.of ? { n: q.times, kind: q.of.kind, on: q.of.countersOn } : null);
      const cp = perCounter(s.p);
      const ct = perCounter(s.t);
      const cq = cp ?? ct;
      if (cq && (cp || s.p === 0) && (ct || s.t === 0)) {
        return one(refText(s.what) + ' gets ' + sizesText(cp?.n ?? 0, ct?.n ?? 0) + durText(s.dur) + ' for each ' + cq.kind + ' counter on ' + refText(cq.on));
      }
      const each = perEach(s.p, s.t);
      if (each) return one(refText(s.what) + ' gets ' + sizesText(each.p, each.t) + durText(s.dur) + each.each);
      if (next && next.op === 'grant' && next.what.t === 'it' && next.dur === s.dur && !next.oneOf) {
        return { text: refText(s.what) + ' ' + verb + ' ' + sizesText(s.p, s.t) + ' and ' + (false ? 'gain' : 'gains') + ' ' + grantedText(next.abilities) + durText(s.dur), used: 2 };
      }
      return one(refText(s.what) + ' ' + verb + ' ' + sizesText(s.p, s.t) + durText(s.dur) + (s.perPoison ? ' for each poison counter its controller has' : ''));
    }
    case 'revealSwap': if (s.both) return one("two target players each reveal the top card of their library. They each lose life equal to the mana value of the card revealed by the other player. They each put the card they revealed into their hand");
      return one('you and ' + PLAYER_WORDS[s.who] + " each reveal the top card of your library, each lose life equal to the mana value of the other player's card, and each put the card you revealed into your hand");
    case 'clash': return one('clash with ' + PLAYER_WORDS[s.who]);
    case 'process': if (typeof s.times === 'object' && 'said' in s.times) return one('for each ' + (s.times.option ?? '') + ' vote ' + (s.times.said === 'you' ? 'you' : 'that player') + ' cast, ' + chainText(s.body.steps));
      if (typeof s.times === 'object' && 'countersOn' in s.times) return one('for each ' + quantityText(s.times).replace(/^the number of /, '').replace(/ counters on /, ' counter on ') + ', ' + chainText(s.body.steps));
      if (s.times !== undefined) return one('repeat the following ' + (typeof s.times === 'number' ? s.times : 'x' in s.times ? 'X' : 'result' in s.times ? 'as many times as there were ' + quantityText(s.times).replace(/^the number of /, '') + ':' : 'X plus one') + (typeof s.times === 'object' && 'result' in s.times ? ' ' : ' times: ') + chainText(s.body.steps));
      return one(chainText(s.body.steps));
    case 'again': return one('repeat this process' + (s.once ? ' once' : ''));
    case 'exileEach': if (s.who === 'you' && s.total !== undefined) return one('exile cards from the top of your library until you have exiled cards with total mana value ' + s.total + ' or greater');
      return one((s.who ? PLAYER_WORDS[s.who] : 'each player') + (s.reveals ? ' reveals' : ' exiles') + ' cards from the top of their library until they ' + (s.reveals ? 'reveal ' : s.total !== undefined ? 'have exiled cards with total mana value ' + s.total + ' or greater' : 'exile ') + (s.total !== undefined ? '' : aFilter({ ...s.until })));
    case 'keepOut': return one('that player chooses one of the cards that stopped it');
    case 'shareKeywords': {
      const words = s.kinds.map((k) => (k === 'landwalk' ? 'landwalk' : KEYWORDS[k].name.toLowerCase()));
      return one(refText(s.what) + ' gains ' + words[0] + durText(s.dur) + ' if ' + aFilter(s.among) + ' has ' + words[0] + (words.length > 1 ? '. The same is true for ' + words.slice(1).join(', ') : ''));
    }
    case 'grant':
      return one(refText(s.what) + ' ' + (false ? 'gain' : 'gains') + ' ' + grantedText(s.abilities) + durText(s.dur));
    case 'control':
      if (s.toOwner) return one('each player gains control of all ' + (s.what.t === 'each' ? filterText(s.what.filter, true) : refText(s.what)) + ' they own');
      return one((s.who === undefined || s.who === 'you' ? 'gain control of ' : PLAYER_WORDS[s.who] + ' gains control of ') + refText(s.what) + (s.dur === 'permanent' ? '' : durText(s.dur)));
    case 'edgeCard': return one('return the top ' + filterText(s.filter, false).replace(/ card$/, '') + ' card of your graveyard to ' + (s.to === 'hand' ? 'your hand' : 'the battlefield'));
    case 'windUp': return one('put up to ' + countText(s.n) + ' ' + s.kind + ' counters on ~, to no more than ' + s.total + ' in all');
    case 'exchangeZones': return one('exchange your ' + s.zones.join(' and '));
    case 'exchangeLife': {
      const total = (w: PlayerRef): string => (w === 'you' ? 'your' : PLAYER_WORDS[w] + "'s") + ' life total';
      if ('both' in s.with) return one('two target players exchange life totals');
      return one('exchange ' + total(s.who) + ' with ' + ('stat' in s.with ? (s.with.of.t === 'self' ? '~' : refText(s.with.of)) + "'s " + s.with.stat : total(s.with.who)));
    }
    case 'tradeWithYard': return one('if both targets are still legal, the player who controls ' + refText(s.out) + ' simultaneously sacrifices it and returns ' + refText(s.in) + ' to the battlefield');
    case 'takeFromExile': return one('put any number of ' + filterText({ ...s.filter, zone: undefined } as ObjectFilter, true).replace(/s$/, ' cards') + ' ' + PLAYER_WORDS[s.whose] + ' owns from exile onto the battlefield under your control');
    case 'exchangeControl': if (s.then || s.otherwise) {
      const { then, otherwise, ...plain } = s;
      return one((stepWords(plain).text) + (then ? '. If you do, ' + effectText(then) : '') + (otherwise ? ". If you don't or can't make an exchange, " + effectText(otherwise) : '') + (s.still ? '. This ability still resolves if its target becomes illegal' : ''));
    }
      if (s.all) return one('you and that player each gain control of all ' + (s.a.t === 'each' ? filterText({ ...s.a.filter, controller: undefined } as ObjectFilter, true) : 'permanents') + ' the other controls until end of turn');
      return s.b?.t === 'target' && s.b.req.ofItsController ? one('its controller chooses target permanent another player controls that shares a card type with it. Exchange control of those permanents') : one('exchange control of ' + refText(s.a) + (s.b === undefined ? '' : ' and ' + refText(s.b)));
    case 'become':
      if (s.mods[0]?.modify.k === 'setTypes' && s.mods[0].modify.subtypes?.[0] === 'Treasure' && s.mods[2]?.modify.k === 'addAbilities') return one(refText(s.what) + ' becomes a Treasure artifact with "' + s.mods[2].modify.abilities.map((a) => a.span.text).join(' ') + '" and loses all other card types and abilities' + (s.dur === 'permanent' ? '' : durText(s.dur)));
      // Assimilate (CR 701.72a; grammar/keywordsMore.ts).
      if (next?.op === 'link' && next.as === 'chosen' && s.mods.length === 2 && JSON.stringify(s.mods[0]?.modify).includes('"subtypes":["Borg"],"creatureTypes":true')) return { text: refText(s.what) + ' becomes a Borg artifact creature and loses all other creature types', used: 2 }; {
      const only = s.mods.length === 1 ? s.mods[0]?.modify : undefined;
      if (only && only.k === 'removeTypes' && only.types.join() === 'creature') return one(refText(s.what) + " isn't a creature" + (s.dur === 'permanent' ? '' : durText(s.dur)));
      if (only && only.k === 'switchPT') return one('switch ' + (s.what.t === 'it' ? 'its' : refText(s.what) + "'s") + ' power and toughness' + (s.dur === 'permanent' ? '' : durText(s.dur)));
      // Worked out as the instruction runs: the source's own numbers, not each permanent's (CR 608.2h).
      if (only && only.k === 'setPT' && JSON.stringify([only.power, only.toughness]) === '[{"stat":"power","of":{"t":"self"}},{"stat":"toughness","of":{"t":"self"}}]') {
        return one(refText(s.what) + " has base power and toughness equal to ~'s power and toughness" + (s.dur === 'permanent' ? '' : durText(s.dur)));
      }
      return one(refText(s.what) + ' ' + becomeText(s.mods, quantityText) + (s.dur === 'permanent' ? '' : durText(s.dur)));
    }
    case 'fight':
      // "Whenever a creature that fought this way dies this turn": both of them are watched.
      if (s.pair && next?.op === 'delayed' && next.watch === 'object' && next.when.ev === 'dies' && next.dur === 'untilEOT' && next.on?.t === 'it') return { text: 'the chosen creatures fight each other, then whenever a creature that fought this way dies this turn, ' + chainText(next.body.steps), used: 2 };
      return one(s.pair ? 'the chosen creatures fight each other' : s.each ? 'each of those tokens fights a different one of those creatures' : refText(s.a) + ' fights ' + refText(s.b));
    case 'search': {
      if (s.hold && s.n === 1) return one('search your library for ' + article(filterText(s.filter).replace(/^(.*?)( with .*)?$/, '$1 card$2')) + ' and reveal it');
      if (s.hold) return one('search your library for ' + (s.differentNames || s.upTo ? 'up to ' : '') + s.n + ' ' + (filterText(s.filter).replace(/ ?cards?$/, '') + ' cards').trim() + (s.differentNames ? ' with different names' : '') + ' and reveal them');
      if (s.who === 'controllerOfEach') return one('for each creature exiled this way, its controller searches their library for a basic land card. Those players put those cards onto the battlefield tapped, then shuffle');
      if (s.attachTo) return one('search your ' + (s.zones && s.zones.length > 1 ? s.zones.slice(0, -1).join(', ') + ', and/or ' + s.zones[s.zones.length - 1] : 'library') + ' for ' + article(filterText(s.filter).replace(/ card$/, '').replace(/^(.*?)( with .*)?$/, '$1 card$2')) + ', put it onto the battlefield attached to ~');
      const wide = wideSearchText(s, { filterText, amountText, article, refText });
      if (wide !== null) return one(wide);
      const many = s.n !== 1;
      // "A Forest card and a Plains card": one of each description (StepIR search oneOf).
      const each = s.oneOf ? s.oneOf.map((f) => article(filterText(f)).replace(/( card)?$/, ' card')) : null;
      // More than one of a stated quality is always "up to": the searcher may find fewer (CR 701.23b, 701.23d).
      const up = s.upTo || Object.keys(s.filter).length > 0 || s.differentNames || s.shareLandType || s.notSelfName ? 'up to ' : '';
      const what = (each ? (each.length === 2 ? each.join(' and ') : each.slice(0, -1).join(', ') + ', and ' + each[each.length - 1]) : s.n === 1 ? article(filterText(s.filter)) : up + timesText(s.n) + ' ' + filterText(s.filter).replace(/ card$/, '') + ' cards')
        + (s.notSelfName ? (s.n === 1 && !/cards?$/.test(filterText(s.filter)) ? ' card' : '') + ' not named ~' : '') + (s.differentNames ? ' that each have different names' : '');
      const card = /^(a )?cards? named |cards?( not named ~)?( that each have different names)?$/.test(what) ? '' : ' card';
      const me = s.who === 'you';
      const alike = s.shareLandType ? ' that share a land type' : '';
      return one((me ? 'search your' : PLAYER_WORDS[s.who] + ' searches their') + ' library for ' + what + card + alike + (s.reveal ? (me ? ', reveal ' : ', reveals ') + (many ? 'them' : 'it') : '') + (s.faceDown ? ', exile ' : me ? ', put ' : ', puts ') + (many ? 'them' : 'it') + (s.faceDown ? ' face down' : s.mayEnter ? ' into your hand, or' + (s.mayEnter.cond ? ' if ' + conditionText(s.mayEnter.cond) : '') + ' onto the battlefield' + (s.mayEnter.tapped ? ' tapped' : '') + (s.mayEnter.must ? '' : ' if you want') + ', then shuffle' : s.to === 'battlefield' ? ' onto the battlefield' + (s.tapped ? ' tapped' : '') + (s.underRef ? ' under ' + refText(s.underRef) + "'s control" : '') : s.to === 'graveyard' ? (me ? ' into your graveyard' : ' into their graveyard') : me ? ' into your hand' : ' into their hand'));
    }
    case 'searchTheirs': {
      const { chosenName, ...plain } = s.filter;
      const kind = Object.keys(plain).length === 0 ? '' : filterText(plain).replace(/ ?card$/, '') + ' ';
      const single = s.n === 1;
      const what = kind + (single ? 'card' : 'cards') + (chosenName ? ' with that name' : '') + (s.sameName ? ' with the same name as ' + refText(s.sameName) : '') + (s.namesOf ? ' with the same name as ' + refText(s.namesOf.of) + (s.namesOf.each ? ', one for each of those' : '') : '');
      const it = single ? 'it' : 'them';
      const who = PLAYER_WORDS[s.who];
      return one('search ' + (s.who === 'controllerOfIt' ? "its controller's" : s.who === 'ownerOfIt' ? "its owner's" : who + "'s") + ' ' + (s.zones ? 'graveyard, hand, and library' : 'library') + ' for ' + (s.anyNumber ? 'any number of ' + what : s.all ? 'all ' + what : single && !s.upTo ? article(what) : (s.upTo ? 'up to ' : '') + counted(s.n) + ' ' + what)
        + (s.to === 'exile' ? ' and exile ' + it + (s.faceDown ? ' face down' : '') : s.to === 'graveyard' ? ' and put ' + it + " into that player's graveyard" : ' and put ' + it + ' onto the battlefield' + (s.tapped ? ' tapped' : '') + ' under your control') + ', then that player shuffles' + (s.draws ? (s.draws === 'zombies' ? ', then creates a 2/2 black Zombie creature token' : ', then draws a card') + ' for each card exiled from their hand this way' : ''));
    }
    case 'shuffle': return one(s.who === 'you' ? 'shuffle your library' : PLAYER_WORDS[s.who] + ' shuffles their library');
    case 'encore': return one("for each opponent, create a token that's a copy of ~ that attacks that opponent this turn if able, with haste, and sacrifice them at the beginning of the next end step");
    case 'myriad': return one("for each opponent other than defending player, you may create a token that's a copy of ~, tapped and attacking that player or a planeswalker they control, then exile those tokens at end of combat");
    case 'becomeCopy': {
      const also = [...(s.keepName ? ['its name is ~'] : []), ...(s.except ? [exceptText(s.except.mods, false).replace(/^, except /, '')] : []), ...(s.keepAbility ? ['it has this ability'] : [])];
      return one((s.ifFound ? 'if you do, ' : '') + refText(s.what) + ' becomes a copy of ' + refText(s.of) + (s.dur === 'untilEOT' ? ' until end of turn' : s.dur === 'untilYourNextTurn' ? ' until your next turn' : '') + (also.length > 0 ? ', except ' + also.join(' and ') : ''));
    }
    case 'redirect': if (s.next) {
      const { n, player, andPermanents, what, chosenSource, combat } = s.next;
      const whom = player && what ? refText(what) + ' and/or you' : player === 'eachOpponent' ? 'an opponent' : player ? (player === 'you' ? 'you' : PLAYER_WORDS[player]) + (andPermanents ? ' and/or ' + (andPermanents === true ? 'permanents' : andPermanents) + ' you control' : '') : what ? refText(what) : null;
      const kind = (combat ? 'combat ' : '') + 'damage';
      if (s.next.allTurn) return one('all ' + kind + ' that would be dealt' + (whom === null ? '' : ' to ' + whom) + ' this turn' + (s.next.by ? ' by ' + refText(s.next.by) : chosenSource ? ' by ' + chosenSourceText(chosenSource) : '') + ' is dealt to ' + refText(s.to) + ' instead');
      if (n !== undefined) {
        if (!isNum(n) && !('x' in n)) pendingX = n;
        return one('the next ' + (isNum(n) ? String(n) : 'X') + ' ' + kind + (chosenSource ? ' that ' + chosenSourceText(chosenSource) + ' would deal to ' : ' that would be dealt to ') + (whom ?? 'anything') + ' this turn is dealt to ' + refText(s.to) + ' instead');
      }
      return one('the next time ' + (s.next.by ? refText(s.next.by) + ' would deal ' + kind + ' to ' + (whom ?? 'anything') : chosenSource ? chosenSourceText(chosenSource) + ' would deal ' + kind + (whom === null ? '' : ' to ' + whom) : kind + ' would be dealt to ' + (whom ?? 'anything')) + ' this turn, that damage is dealt to ' + refText(s.to) + ' instead');
    }
      return one('until end of turn, all damage that would be dealt to you and creatures you control is dealt to ' + refText(s.to) + ' instead');
    case 'ownerTucks': if (s.what.t === 'each') return one('for each ' + filterText(s.what.filter) + ', its owner puts it on their choice of the top or bottom of their library'); if (s.by === 'you') return one('put ' + refText(s.what) + " on your choice of the top or bottom of its owner's library");
      return one('the owner of ' + refText(s.what) + (s.second ? ' puts it into their library second from the top or on the bottom' : ' puts it on their choice of the top or bottom of their library'));
    case 'shuffleInto': if (s.by) return one(refText(s.by) + ' shuffles ' + refText(s.what) + ' into their library');
      if (s.what.t === 'several' && s.what.of[0]?.t === 'self' && s.what.of[1] && !(s.what.of[1].t === 'each' && s.what.of[1].filter.zone === 'graveyard')) return one('shuffle ' + refText(s.what) + " into their owners' libraries");
      return s.what.t === 'each' && s.what.filter.zone === 'graveyard' ? one(s.what.of ? refText(s.what.of) + ' shuffles ' + (Object.keys(s.what.filter).length > 1 ? 'all ' + cardWords({ ...s.what.filter, zone: undefined } as ObjectFilter, true) + ' from ' : '') + 'their graveyard into their library' : Object.keys(s.what.filter).length > 2 ? 'shuffle all ' + cardWords((({ zone: _z, controller: _c, chosenType: _t, ...rest }) => rest)(s.what.filter), true) + (s.what.filter.chosenType ? ' of the chosen type' : '') + ' from your graveyard into your library' : 'shuffle your graveyard into your library') : one('the owner of ' + refText(s.what) + ' shuffles it into their library');
    case 'move':
      if (s.onlyTypes) { const { onlyTypes, asAura, keeps, ...plain } = s; return one(stepWords(plain, undefined).text + ". It's " + article((asAura ? 'Aura ' : '') + onlyTypes.join(' ')) + (asAura ? ' with ' + grantedText(asAura) + (keeps ? '' : ' and it loses all other abilities') : '')); }
      // "Each player shuffles their hand and graveyard into their library" (grammar/zoneMove.ts).
      if (s.to === 'library' && s.what.t === 'each' && s.what.filter.zone === 'hand' && next?.op === 'move' && next.to === 'library') return { text: s.what.filter.controller === 'you' ? 'shuffle your hand and graveyard into your library' : 'each player shuffles their hand and graveyard into their library', used: 3 };
      if (s.to === 'library' && s.what.t === 'several' && s.what.of.length === 3 && next?.op === 'shuffle' && next.who === 'eachPlayer') return { text: 'each player shuffles their hand, graveyard, and all permanents they own into their library', used: 2 };
      if (s.to === 'library' && s.what.t === 'each' && s.what.filter.zone === 'hand' && s.what.of !== undefined && next?.op === 'shuffle' && s.pos === undefined) return { text: 'that player shuffles their hand into their library', used: 2 };
      if (s.to === 'command') return one((s.pick?.upTo && s.pick.n === 99 && s.what.t === 'target' && s.what.req.max === 1 ? 'you may return ' : 'return ') + movedText(s) + ' to the command zone');
      if (s.to === 'hand' && s.pick && s.what.t === 'result' && s.what.of === 'milled') return one('put ' + movedText(s) + ' into your hand');
      if (s.to === 'library' && s.pick && s.what.t === 'result') return one('put ' + movedText(s) + ' on top of your library');
      if (s.to === 'hand') return one((s.pick?.upTo && s.pick.n === 99 && s.what.t === 'target' && s.what.req.max === 1 ? 'you may return ' : 'return ') + movedText(s) + (s.from === 'graveyard' ? ' from your graveyard to your hand' : " to its owner's hand"));
      if (s.creatureHostsOnly) return one('return ' + movedText(s) + ' to the battlefield on creatures only');
      if (s.to === 'battlefield') return one((s.pick?.upTo && s.pick.n === 99 && s.what.t === 'target' && s.what.req.max === 1 ? 'you may return ' : 'return ') + movedText(s) + (s.from === 'graveyard' ? ' from your graveyard' : '') + ' to the battlefield' + (s.faceDown ? ' face down' : '') + (s.transformed ? ' transformed' : '') + (s.flipped ? ' flipped' : '') + (s.under === 'owner' ? " under its owner's control" : s.under === 'you' ? ' under your control' : s.under === 'thatPlayer' ? " under that player's control" : '') + (s.tapped && s.attacking ? ' tapped and attacking' + (s.attackingWho ? ' that player' + (s.orTheirs ? ' or a planeswalker they control' : '') : '') : s.tapped ? ' tapped' : s.attacking ? ' attacking' : '')
        + (s.counters ? ' with ' + (s.counters.n === 1 ? article(s.counters.kind) : amountText(s.counters.n) + ' ' + s.counters.kind) + (s.counters.n === 1 ? ' counter' : ' counters') + ' on it' + (s.countersIf ? ' if it is ' + aFilter(s.countersIf) : '') : '') + (s.attachTo ? ' attached to ' + refText(s.attachTo) : '')
        + (s.entersWith ? '. It enters with ' + s.entersWith.map((x) => (typeof x.n === 'number' ? x.n + ' additional ' : 'X additional ') + x.kind + (x.n === 1 ? ' counter' : ' counters') + ' on it' + (x.if ? " if it's " + aFilter(x.if) : '')).join(' and ') + (typeof s.entersWith[0]?.n === 'object' ? ', where X is ' + quantityText(s.entersWith[0].n) : '') : '') + (typeof s.faceDown === 'object' ? ". It's " + article([...s.faceDown.subtypes, ...s.faceDown.types].join(' ')) : ''));
      if (s.to === 'library' && s.pos === 'rolled') return one('put ' + refText(s.what) + " into its owner's library beneath the rolled number of cards");
      if (s.to === 'library' && s.what.t === 'each' && (s.what.filter.zone ?? 'battlefield') === 'battlefield' && typeof s.pos !== 'number' && !s.random) return one('put ' + refText(s.what) + ' on ' + (s.pos === 'bottom' ? 'the bottom' : 'top') + " of their owners' libraries");
      if (s.to === 'library') return one('put ' + refText(s.what) + (typeof s.pos === 'number' && s.pos > 2 ? " into its owner's library " + (ORDINAL_WORDS[s.pos] ?? (s.pos + 1) + 'th') + ' from the top' : s.pos === 2 ? " into its owner's library third from the top" : s.pos === 1 ? " into its owner's library second from the top" : s.pos === 'bottom' ? " on the bottom of its owner's library" : " on top of its owner's library") + (s.random ? ' in a random order' : ''));
      if (s.to === 'graveyard') return one('put ' + refText(s.what) + " into its owner's graveyard");
      return one((s.to === 'exile' ? 'exile ' : 'move ') + refText(s.what) + (s.to === 'exile' && s.from === 'graveyard' ? ' from your graveyard' : ''));
    case 'addMana': return one(addManaText(s));
    case 'attach': return one('attach ' + (s.pick === 'what' && s.what.t === 'each' ? (s.any ? 'any number of ' + filterText(s.what.filter, true) : article(filterText(s.what.filter))) : refText(s.what)) + ' to ' + (s.pick === 'to' && s.to.t === 'each' ? (s.elsewhere ? 'another ' + filterText(s.to.filter) : article(filterText(s.to.filter))) : refText(s.to)));
    case 'manual': return one(s.text);
    case 'eachOne': {
      const act = s.what.t === 'target' ? s.body.steps.at(-1) : undefined;
      const n = s.body.steps[0]?.op === 'draw' ? s.body.steps[0].n : 1;
      if (act?.op === 'acted' && act.act === 'connives') return one(refText(s.what) + ' connives' + (n === 1 ? '' : typeof n === 'number' ? ' ' + n : ' ' + timesText(n)));
    }
      return one('for ' + refText(s.what) + ', ' + chainText(s.body.steps));
    case 'eachDoes': {
      // "Defending player loses 1 life for each creature they control": one player, told of as the card tells it.
      if (s.who === 'votedWithYou') return one('for ' + PLAYER_WORDS[s.who] + ', ' + chainText(s.body.steps));
      if (!s.who.startsWith('each') && s.who !== 'attackingOpponent') {
        if (s.whoRef?.t === 'target' && s.whoRef.req.max > 1) return one('for each of ' + s.whoRef.req.text + ', ' + chainText(s.body.steps).replaceAll('that player controls', 'they control').replaceAll("in that player's", 'in their'));
        const whom = PLAYER_WORDS[s.who];
        return one(chainText(s.body.steps).replace('that player', whom).replaceAll('that player controls', 'they control').replaceAll('that player owns', 'they own').replaceAll("that player's", 'their').replaceAll('that player lost', 'they lost'));
      }
      const whom = s.who.startsWith('eachBut') ? PLAYER_WORDS[s.who] : 'each ' + (s.who === 'attackingOpponent' ? 'opponent attacking that player' : s.who === 'eachOpponent' ? 'opponent' : 'player') + (s.did === undefined ? '' : s.act ? ' who ' + s.act + ' something this way' : s.did ? ' who does' : " who doesn't");
      return one((s.order === 'youFirst' ? 'starting with you, ' : s.order === 'youLast' ? 'starting with the next opponent in turn order, ' : '') + 'for ' + whom + (s.cond ? (secretCondition(s.cond) !== null ? ' who ' + secretCondition(s.cond) : ' of whom this is true: ' + conditionText({ c: 'forPlayer', who: 'thatPlayer', cond: s.cond })) : '') + ', ' + chainText(s.body.steps).replace('that player may that player copies ', 'that player may copy '));
    }
    case 'may':
      {
        const named = sameTarget(s);
        if (JSON.stringify(named) !== JSON.stringify(s)) return stepWords(named, next);
      }
      // "Each other player may copy that spell": the one who may is the one who copies.
      {
        const copies = s.body.steps[0];
        if (copies?.op === 'copySpell' && copies.by === s.who && s.body.steps.length === 1 && !s.ifYouDo && !s.ifYouDont && !s.whenYouDo) { const { by: _by, ...own } = copies; return one(PLAYER_WORDS[s.who] + ' may ' + chainText([own])); }
      }
      if (s.must && s.body.steps.length === 0 && s.whenYouDo) return one('at once, as an ability of its own, ' + chainText(s.whenYouDo.steps));
      if (s.must) return one(chainText(s.body.steps) + (s.whenYouDo ? '. When you do, ' + chainText(s.whenYouDo.steps) : ''));
      // "Its controller may search their library ...": orders to that player, in the card's own form (grammar/otherMay.ts).
      if (s.who === 'you' && s.ifYouDont && !s.ifYouDo && !s.whenYouDo && !s.once && s.again === undefined) {
        // "Create a Food token or a Treasure token" (grammar/token.ts eitherToken): said as the card says it. Not when more is said of a token ("tapped").
        const plain = (t: StepIR | undefined): string | null => (t?.op === 'token' && t.n === 1 && Object.keys(t).every((k) => k === 'op' || k === 'spec' || k === 'n') ? t.spec.predefined ?? null : null);
        const options = (e: EffectIR): (string | null)[] => {
          const t = e.steps.length === 1 ? e.steps[0] : undefined;
          return t?.op === 'may' && t.who === 'you' && t.ifYouDont && !t.ifYouDo && !t.whenYouDo && !t.once && t.again === undefined && !t.must ? [...options(t.body), ...options(t.ifYouDont)] : [plain(t)];
        };
        const [a, b, ...more] = [...options(s.body), ...options(s.ifYouDont)];
        if (a && b && more.length > 0 && more.every((x) => x !== null)) return one('create your choice of ' + list([a, b, ...more as string[]].map((x) => article(x + ' token')), 'or'));
        if (a && b && more.length === 0) return one('create ' + article(a + ' token') + ' or ' + article(b + ' token'));
        // "You may put that card onto the battlefield. If you don't, put it into your hand": a card of the library, that does not return.
        const [put, back] = [s.body.steps[0], s.ifYouDont.steps[0]];
        if (s.body.steps.length === 1 && put?.op === 'move' && put.to === 'battlefield' && put.what.t === 'it' && back?.op === 'putRest' && back.hits) return one('you may put it onto the battlefield' + (put.tapped ? ' tapped' : '') + ". If you don't, " + chainText(s.ifYouDont.steps));
      }
      if (s.either && s.ifYouDont && !s.once) return one((s.who === 'you' ? '' : PLAYER_WORDS[s.who] + ' chooses one: ') + chainText(s.body.steps) + ', or ' + chainText(s.ifYouDont.steps));
      if (s.who !== 'you' && s.body.steps.every((b) => 'who' in b && b.who === s.who) && !s.ifYouDo && !s.whenYouDo && !s.ifYouDont) {
        const asYou = s.body.steps.map((b) => ({ ...b, who: 'you' }) as StepIR);
        return one(PLAYER_WORDS[s.who] + ' may ' + bareVerb(chainText(asYou)).replace(/^you /, '').replace(/\byour\b/g, 'their'));
      }
      return one(((s.who !== 'you' ? PLAYER_WORDS[s.who] + ' may ' : IMPERATIVE.test(chainText(s.body.steps)) ? 'you may ' : 'you may have ') + (s.who === 'you' ? doneTo(bareVerb(chainText(s.body.steps))) : chainText(s.body.steps)) + (s.ifYouDo ? (s.who === 'you' ? '. If you do, ' : '. If they do, ') + chainText(s.ifYouDo.steps) : '') + (s.whenYouDo ? '. When you do, ' + chainText(s.whenYouDo.steps) : '') + (s.ifYouDont ? (s.who === 'you' ? ". If you don't, " : ". If they don't, ") + chainText(s.ifYouDont.steps) : '') + (s.once ? '. Do this only once each turn' : '') + (s.again !== undefined ? '. Then repeat this process' : '')).replace(/^you may have (it|~|that creature) fights /, 'you may have $1 fight ').replace(/^(you may have (?:it|~|that creature|target [^.,]*?)) connives\b/, '$1 connive').replace(/^you may you /, 'you may ').replace(/^(that player|its controller|its owner|defending player|target opponent|target player) may \1 (draws?|creates?|loses?|gains?|sacrifices?|discards?|mills?)\b/, (_m, p: string, v: string) => p + ' may ' + v.replace(/s$/, '')).replace(/^(you may have each other [^.,]*?) has base power/, '$1 have base power').replace(/^(you may have each [^.,]*?) has base power/, '$1 have base power'));
    case 'modal':
      if (s.who === 'you') return one('choose one as this resolves — ' + s.modes.map((m) => chainText(m.steps)).join(', or '));
      if (s.who !== undefined) return one(PLAYER_WORDS[s.who] + ' faces a villainous choice — ' + s.modes.map((m) => chainText(m.steps)).join(', or '));
      return one(modalHead(s) + '\n' + s.modes.map((m, i) => '• ' + (s.costs ? (s.names?.[i] ? s.names[i] + ' — ' : '') + (s.costs[i] ? costText(s.costs[i] as CostIR) : '{0}') + ' — ' : '') + cap(effectText(m)) + '.').map((line, i) => (s.worth ? line.replace('•', '{P}'.repeat(s.worth[i] as number) + ' —') : line)).filter((line, i, all) => (s.worth ? all.indexOf(line) === i : i % (s.repeat ?? 1) === 0)).join('\n')
      + (s.modes.length > 1 && s.modes.every((m) => JSON.stringify(m).includes('"apart":true')) ? '\nEach mode must target a different player' : '')
      + (s.repeat || s.worth ? '\nYou may choose the same mode more than once' : '')
      + (s.maxIf ? '\nIf ' + conditionText(s.maxIf.cond) + (s.maxIf.min ? ', choose ' : ', you may choose ') + (s.maxIf.max === 2 && s.modes.length === 2 ? 'both' : s.maxIf.max === 2 ? 'two' : 'up to ' + s.maxIf.max) : ''));
    case 'delayed':
      // In the card's own words (CR 603.7): the engine waits for it, for the turn or until state-based actions are next checked.
      if (s.watch === 'object' && s.on && s.when.ev === 'dealsDamage' && s.when.whose === 'each') return one((s.dur === 'untilYourNextTurn' ? 'until your next turn, whenever any of those creatures deals combat damage to a player, ' : 'whenever that creature deals combat damage to a player ' + (s.when.or ? 'or planeswalker ' : '') + 'this ' + (s.dur === 'endOfCombat' ? 'combat, ' : 'turn, ')) + chainText(s.body.steps));
      if (s.watch === 'object' && s.on && s.when.ev === 'losesControl') return one('when you lose control of it, ' + chainText(s.body.steps));
      if (s.watch === 'object' && s.on && ((s.when.ev !== 'dies' && s.when.ev !== 'tapped') || s.dur !== 'untilEOT')) {
        return one((s.dur === 'untilYourNextTurn' ? 'until your next turn, ' : '') + triggerText({ ...s.when, filter: { types: ['creature'] } }).replace(/^When(?:ever)? an? creature /, 'whenever any of those creatures ') + (s.dur === 'untilEOT' ? ' this turn' : '') + ', ' + chainText(s.body.steps));
      }
      if (s.watch === 'object' && s.on) return one('when ' + (s.when.ev === 'dies' ? 'that permanent dies' + (s.when.or?.[0]?.ev === 'exiled' ? ' or is exiled' : '') : 'it becomes tapped') + (s.dur === 'untilEOT' ? ' this turn, ' : ', ') + chainText(s.body.steps));
      if (s.watch === 'shield') return one((s.when.ev === 'regenerates' ? 'when it regenerates this way, ' : 'when damage is prevented this way, ') + chainText(s.body.steps));
      if (s.watch === 'damaged' && s.dur === 'untilEOT') return one('if a ' + (s.when.filter?.types ? 'creature' : 'permanent') + (s.when.filter?.controller === 'you' ? ' you control' : '') + ' dealt damage this way dies this turn, ' + chainText(s.body.steps));
      if (s.watch === 'damaged') return one('if ' + (s.when.filter ? article(filterText(s.when.filter)) + (s.when.ev === 'dies' ? ' dies' : ' was destroyed') : s.when.ev === 'dies' ? 'it dies' : 'it is destroyed') + ' this way, ' + chainText(s.body.steps));
      if (s.once && s.when.ev === 'step' && s.when.step === 'main1' && s.when.or) return one('at the beginning of your next main phase this turn, ' + chainText(s.body.steps));
      if (s.once) return one(triggerText(s.when).replace(/^When(?:ever)? you cast /, 'when you next cast ') + ' this turn, ' + chainText(s.body.steps));
      if (s.dur === 'untilYourNextTurn') return one('until your next turn, ' + triggerText(s.when).replace(/^W/, 'w') + ', ' + chainText(s.body.steps));
      if (s.dur === 'untilEndOfYourNextTurn') return one('until the end of your next turn, ' + triggerText(s.when).replace(/^W/, 'w') + ', ' + chainText(s.body.steps));
      if (s.dur === 'untilEOT') return one(triggerText(s.when).replace(/^W/, 'w') + ' this turn, ' + chainText(s.body.steps));
      {
        // Of several instructions, or one with a part of its own ("unless you pay", "when you do"), the moment goes first: said last it would seem to belong to the last of them only.
        const later = chainText(s.body.steps);
        const moment = s.watch ? '' : delayedMoment(s.when);
        return one(moment !== '' && (s.body.steps.length > 1 || s.body.steps[0]?.op === 'if' || later.includes('. ')) ? moment.trim() + ', ' + later : later + moment);
      }
    case 'proliferate': return one('proliferate' + (s.n === undefined ? '' : ' ' + timesText(s.n) + ' times'));
    case 'flip': return one((s.who ? 'that player flips a coin' : 'flip a coin') + (s.win ? '. If ' + (s.who ? 'they' : 'you') + ' win the flip, ' + chainText(s.win.steps) : '') + (s.lose ? '. If ' + (s.who ? 'they' : 'you') + ' lose the flip, ' + chainText(s.lose.steps) : ''));
    case 'prevent':
      if (s.dur) { const { dur: _long, ...turn } = s; return one('until your next turn, ' + stepWords(turn).text.replace(' this turn', '')); }
      if (s.after && ('life' in s.after || 'strikes' in s.after || (s.n !== undefined && 'counters' in s.after))) {
      const { after, ...bare } = s;
      const from = after.from ? ' from a ' + (after.from.colors ?? []).map((x) => COLOR_NAMES[x]).join(' or ') + ' source' : '';
      return one(stepWords(bare).text + ('counters' in after ? '. For each 1 damage prevented this way, put a ' + after.counters + ' counter on it'
        : 'strikes' in after ? '. If damage' + from + ' is prevented this way, ~ deals that much damage to ' + (after.strikes === 'sourceController' ? "that source's controller" : refText(after.strikes))
          : from !== '' ? '. If damage' + from + ' is prevented this way, you gain that much life' : '. You gain life equal to the damage prevented this way'));
    }
    if (s.n !== undefined && s.side === 'by' && s.what) return one('prevent the next ' + quantityText(s.n) + ' ' + (s.combat ? 'combat ' : '') + 'damage that would be dealt this turn by ' + refText(s.what));
    if (s.from && s.what) return one('prevent all ' + (s.combat ? 'combat ' : '') + 'damage that would be dealt this turn to ' + refText(s.what) + ' by ' + refText(s.from));
    if (s.nextTime && s.side === 'by' && s.what) return one('the next time ' + refText(s.what) + ' would deal ' + (s.combat ? 'combat ' : '') + 'damage this turn, prevent that damage');
    if (s.chosenSource) {
      const to = s.player || s.what ? ' to ' + (s.player ? (s.player === 'you' ? 'you' : PLAYER_WORDS[s.player]) + (s.andPermanents ? s.andPermanents === true ? ' and/or permanents you control' : s.andPermanents === 'creatures' ? ' and/or creatures you control' : ' and planeswalkers you control' : '') : refText(s.what as Ref)) : '';
      const kind = (s.combat ? 'combat ' : '') + 'damage';
      if (s.n !== undefined && !isNum(s.n) && !('x' in s.n)) pendingX = s.n;
      if (s.n !== undefined) return one('prevent the next ' + (isNum(s.n) ? s.n : 'X') + ' ' + kind + ' that ' + chosenSourceText(s.chosenSource) + ' would deal' + to + ' this turn');
      return one(s.nextTime ? 'the next time ' + chosenSourceText(s.chosenSource) + ' would deal ' + kind + to + ' this turn, prevent that damage'
        : 'prevent all ' + kind + ' that would be dealt' + to + ' this turn by ' + chosenSourceText(s.chosenSource));
    }
      if (s.avenge) return one("prevent all damage sources you don't control would deal to you and your planeswalkers this turn and send it back");
      else if (s.n !== undefined) {
      // A shield that is used up (CR 615.7).
      const whom = s.player ? (s.player === 'you' ? 'you' : PLAYER_WORDS[s.player]) + (s.andPermanents ? s.andPermanents === true ? ' and/or permanents you control' : s.andPermanents === 'creatures' ? ' and/or creatures you control' : ' and planeswalkers you control' : '') : s.what ? refText(s.what) : 'you';
      const amount = isNum(s.n) ? String(s.n) : 'X';
      if (!isNum(s.n) && !('x' in s.n)) pendingX = s.n;
      return one('prevent the next ' + amount + ' ' + (s.combat ? 'combat ' : '') + 'damage that would be dealt ' + (s.divide ? 'this turn to ' + whom + ', divided as you choose' : 'to ' + whom + ' this turn'));
    }
    if (s.after && 'tokens' in s.after) return one('prevent all ' + (s.combat ? 'combat ' : '') + 'damage that would be dealt to you this turn. For each 1 damage prevented this way, create ' + tokenText(s.after.tokens, 1));
    if (s.after && 'counters' in s.after) return one('if damage would be dealt to ' + (s.what ? refText(s.what) : 'it') + ' this turn, prevent that damage and put that many ' + s.after.counters + ' counters on it');
    if (s.nextTime && s.sources && s.player === 'you') {
      return one('the next time ' + (s.sources.nameIsSelf ? '~' : aFilter(s.sources)) + ' would deal ' + (s.combat ? 'combat ' : '') + 'damage to you this turn, prevent that damage');
    }
    if (s.player || s.sources || s.thisCombat) {
      const side = s.side === 'to' ? ' to ' : s.side === 'by' ? ' by ' : ' to and dealt by ';
      const from = !s.sources ? '' : Object.keys(s.sources).join() === 'controller' ? " by sources you don't control" : ' by ' + (s.sources.types ? filterText(s.sources, true) : filterText(s.sources, true).replace(/permanents/, 'sources'));
      return one('prevent all ' + (s.combat ? 'combat ' : '') + 'damage that would be dealt' + (s.player ? (s.player === 'eachPlayer' ? ' to players' : ' to you' + (s.andPermanents === 'planeswalkers' ? ' and planeswalkers you control' : '')) : s.what ? side + refText(s.what) : '') + (s.thisCombat ? ' this combat' : ' this turn') + from);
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
    case 'shareCounters':
      if (!isNum(s.n) && 'spent' in s.n) pendingX = s.n;
      return one('distribute ' + (!isNum(s.n) && 'spent' in s.n ? 'X' : amountText(s.n)) + ' ' + s.kind + ' counters among any number of ' + filterText(s.filter, true));
    case 'revealCards': return one(s.up ? 'turn ' + refText(s.what) + ' face up' : 'reveal ' + refText(s.what));
    case 'newTargets': return one('you may choose new targets for ' + refText(s.what));
    case 'changeTarget': return one('change ' + (s.to && s.what.t === 'target' && !s.what.req.singleTargetSpell ? 'a' : 'the') + ' target of ' + refText(s.what) + (s.to ? ' to ' + refText(s.to) : '') + (s.must ? '. The new target must be ' + (s.must === 'player' ? 'a player' : aFilter(s.must)) : ''));
    case 'choosePlayer': return one(s.same ? 'that player is the chosen player' : (s.from === 'opponent' ? 'choose an opponent' : 'choose a player') + (s.able ? ' who can gain life' : '') + (s.mostLife ? ' with the most life or tied for most life' : '') + (s.most && JSON.stringify(s.most) === '{"minus":[0,{"lifeOf":"thatPlayer"}]}' ? ' with the lowest life total' : s.most ? ' who ' + (typeof s.most === 'object' && 'count' in s.most ? 'controls' : 'has') + ' the most ' + heldText(s.most) : '') + (s.another ? ' other than the one ~ is attached to' : '') + (s.random ? ' at random' : '') + (s.notAttacked ? " that ~ didn't attack during your last combat" : ''));
    case 'look': return one(lookText(s, { filterText, amountText: counted, article }));
    case 'revealUntil': return one(revealUntilText(s, { filterText, amountText: timesText, article }));
    // Suspend (CR 702.62; effects/suspend.ts).
    case 'suspend': return one(s.paid ? 'put ' + amountText(s.n as Quantity) + " time counters on the exiled card. If it doesn't have suspend, it gains suspend" : 'exile ' + refText(s.what) + ' with ' + (s.n === 'itsManaValue' ? 'a number of time counters on it equal to its mana value' : (s.n === 1 ? 'a time counter' : amountText(s.n) + ' time counters') + ' on it') + (s.gain ? ". If it doesn't have suspend, it gains suspend" : ''));
    case 'cipher': return one('you may exile ~ encoded on a creature you control');
    case 'haunt': return one('exile ' + refText(s.what) + ' haunting ' + refText(s.on));
    case 'gainSuspend': return one("if it doesn't have suspend, it gains suspend");
    case 'timeTravel': return one('time travel' + (s.n === undefined ? '' : ' ' + timesText(s.n) + ' times'));
    case 'castSuspended': return one('you may cast it without paying its mana cost');
    case 'extraTurn': case 'extraPhase': case 'endTurn': case 'endCombat': case 'skip': case 'removeFromCombat':
      return one(turnStepText(s, { ref: refText, filter: (f) => filterText(f, true), amount: countText, player: (p) => PLAYER_WORDS[p], chain: (e) => chainText(e.steps) }));
    case 'chooses': {
      if (s.among && s.by === 'you' && (s.who === 'eachOpponent' || s.who === 'eachPlayer')) return one('for each ' + (s.who === 'eachOpponent' ? 'opponent' : 'player') + ', choose ' + aFilter({ ...s.filter, zone: 'exile' }) + ' that player owns exiled this way');
      if (s.least && next?.op === 'counters' && next.on.t === 'it') return { text: 'bolster ' + counted(next.n), used: 2 };
      const taken = s.aside ? takeAsideText(s, next, filterText, article) : null;
      if (taken !== null) return { text: taken, used: 2 };
      if ((s.aside || s.outOf) && !s.plus && next?.op !== 'move') {
        const few = s.n === 1;
        const card = filterText(s.filter, !few).replace(/ ?\b(?:permanents?|cards?)\b/, '').trim();
        return one((s.who === 'you' ? 'choose ' : PLAYER_WORDS[s.who] + ' chooses ') + (s.upTo ? 'up to ' : '') + (few && !s.upTo ? article((card + ' card').trim()) : amountText(s.n) + ' ' + (card + (few ? ' card' : ' cards')).trim()) + ' from among ' + (s.outOf && s.outOf.t !== 'it' ? refText(s.outOf).replace(/^each /, 'the ') : 'them'));
      }
      if (s.kinds) {
        const whose = s.who === 'eachPlayer' ? 'each player' : s.who === 'eachOpponent' ? 'each opponent' : 'you';
        const kept = list(s.kinds.map((k) => (/^[aeiou]/.test(k) ? 'an ' : 'a ') + k), 'and');
        return one(s.by === 'you' ? 'for ' + whose + ', you choose from among the ' + filterText(s.filter, true) + ' that player controls ' + kept : whose + (whose === 'you' ? ' choose' : ' chooses') + ' from among the ' + filterText(s.filter, true) + (whose === 'you' ? ' you control ' : ' they control ') + kept);
      }
      if (s.who === 'you' && s.filter.zone === 'hand' && s.filter.diedThisTurn === 'drawn') return one('choose ' + amountText(s.n) + ' cards in your hand drawn this turn');
      if (s.who === 'you' && s.filter.zone === 'hand' && Object.keys(s.filter).length === 1 && next?.op === 'move' && next.to === 'library' && (next.pos === 'top' || next.pos === 'bottom') && next.what.t === 'it') {
        return { text: 'put ' + (s.n === 1 ? 'a card' : s.upTo && typeof s.n === 'object' && 'cards' in s.n ? 'any number of cards' : (s.upTo ? 'up to ' : '') + amountText(s.n) + ' cards') + ' from your hand on ' + (next.pos === 'top' ? 'top of' : 'the bottom of') + ' your library' + (s.n === 1 ? '' : ' in any order'), used: 2 };
      }
      const limit = s.atMost ? ' with total ' + (s.atMost.stat === 'manaValue' ? 'mana value' : s.atMost.stat) + ' ' + amountText(s.atMost.n) + ' or less' : '';
      // As many as there are is any number of them.
      // (Cards of a hand up to a number of something else are not: that number is said.)
      const shown = next?.op === 'revealCards' || (next?.op === 'returnToHand' && s.n === 99 && s.upTo && s.who === 'you') ? chosenVerbText(s, next, { filterText, amountText, article }) : null;
      if (shown !== null) return { text: shown, used: 2 };
      const unlimited = s.upTo && (s.n === 99 || (typeof s.n === 'object' && 'count' in s.n && s.filter.zone !== 'hand'));
      if (unlimited && next?.op === 'sacrifice' && next.what.t === 'it') return { text: 'sacrifice any number of ' + filterText(s.filter, true), used: 2 };
      if (s.upTo && typeof s.n === 'number' && s.who === 'you' && !s.any && !s.among && !s.aside && !s.atMost && next?.op === 'sacrifice' && next.what.t === 'it') return { text: 'sacrifice up to ' + amountText(s.n) + ' ' + filterText(s.filter, s.n !== 1), used: 2 };
      // "Sacrifice one of them."
      if (s.among && s.n === 1 && !s.upTo && Object.keys(s.filter).length === 0 && next?.op === 'sacrifice' && next.what.t === 'it') return { text: (s.who === 'controllerOfIt' ? 'their controller sacrifices' : 'sacrifice') + ' one of them', used: 2 };
      // A commander from the command zone (grammar/commandZone.ts).
      if (s.filter.commander && s.filter.zone === 'command' && next?.op === 'move' && next.to === 'battlefield' && next.what.t === 'it') return { text: 'put a commander you own from the command zone onto the battlefield', used: 2 };
      if (unlimited && s.who === 'you' && !s.among) {
        if (s.filter.zone === 'hand' && next?.op === 'move' && next.to === 'battlefield') return { text: ('put any number of ' + filterText({ ...s.filter, zone: undefined }, false) + ' cards from your hand onto the battlefield').replace('card cards', 'cards') + (next.tapped ? ' tapped' : '')
          + (next.faceDown ? ' face down' : '') + (typeof next.faceDown === 'object' ? ". They're " + (next.faceDown.power ?? 2) + '/' + (next.faceDown.toughness ?? 2) + ' ' + [...next.faceDown.types, ...next.faceDown.subtypes].join(' ') + ' creatures' : ''), used: 2 };
        if (next && (next.op === 'tap' || next.op === 'untap') && next.what.t === 'it') return { text: 'you may ' + next.op + ' any number of ' + filterText(s.filter, true) + ' you control', used: 2 };
        return one('choose any number of ' + filterText(s.filter, true) + limit + (s.differentNames ? ' with different ' + (s.differentNames === true ? 'names' : s.differentNames === 'manaValue' ? 'mana values' : s.differentNames + 's') : ''));
      }
      if (s.among && s.filter.controller === 'you') {
        const chosen = 'choose any number of ' + filterText(s.filter, true) + ' that had a counter put on them this way';
        return next?.op === 'phaseOut' && next.what.t === 'it' ? { text: chosen + '. Those permanents phase out', used: 2 } : one(chosen);
      }
      if (s.among) {
        if (s.n === 1 && !s.upTo && Object.keys(s.filter).length === 0 && (next === undefined || next.op === 'mayCast' || next.op === 'counters' || next.op === 'token')) return one('choose one of them');
        if (s.n !== 1 && s.who === 'you' && !s.orYard && next && 'what' in next && next.what?.t === 'it') {
          const picks = 'choose ' + (s.upTo ? 'up to ' : '') + timesText(s.n) + ' ' + filterText({ ...s.filter, zone: 'hand' }, true) + ' from it. ';
          if (next.op === 'discard') return { text: picks + cap(PLAYER_WORDS[next.who]) + ' discards those cards', used: 2 };
          if (next.op === 'move' && next.to === 'library' && next.pos === 'top') return { text: picks + "Put them on top of their owner's library in any order", used: 2 };
        }
        const what = aFilter({ ...s.filter, zone: 'hand' }) + (s.orYard === 'any' ? " from it or a card from that player's graveyard" : s.orYard ? " from that player's graveyard or hand" : ' from it');
        const exiled = next?.op === 'exile' && next.what.t === 'it' && !next.thenDraw;
        return { text: (s.upTo ? 'you may ' : '') + (exiled ? 'exile ' : 'choose ') + what + (exiled && next.until === 'sourceLeaves' ? ' until ~ leaves the battlefield' : ''), used: exiled ? 2 : 1 };
      }
      if (s.any && (s.filter.zone === 'graveyard' || s.filter.zone === 'exile') && next?.op === 'move' && next.to === 'battlefield' && next.what.t === 'it' && !next.from && !next.pick) {
        const lead = 'return it to the battlefield';
        const moved = stepWords(next).text;
        // "That many" of what was given up before: one for each (amountTail).
        const each = amountTail(s.n);
        const put = s.n === 1 || each !== '' ? aFilter(s.filter) : (s.upTo ? 'up to ' : '') + amountText(s.n) + ' ' + filterText(s.filter, true) + (s.atMost ? ' with total ' + (s.atMost.stat === 'manaValue' ? 'mana value' : s.atMost.stat) + ' ' + amountText(s.atMost.n) + ' or less' : '');
        if (moved.startsWith(lead)) return { text: 'put ' + put + (s.random ? ' at random' : '') + ' onto the battlefield' + moved.slice(lead.length) + each, used: 2 };
      }
      const others = othersChoiceText(s, next) ?? othersShown(s, next);
      if (others !== null) return others;
      const acted = chosenVerbText(s, next, { filterText, amountText, article });
      if (acted !== null) return { text: acted, used: 2 };
      const put = s.filter.zone === 'hand' && s.who === 'you' && next?.op === 'move' && next.to === 'battlefield' && next.what.t === 'it';
      const wide = put ? null : wideChoiceText(s, { filterText, amountText: timesText, article });
      if (wide !== null) return one(wide);
      // "put a land card from your hand onto the battlefield": the step after says where it goes.
      if (s.orBoard && s.who === 'you' && s.orYard) return one('choose ' + (s.n === 1 ? 'a permanent you control or a card' : timesText(s.n) + ' things out of the permanents you control and the cards') + ' in your hand or graveyard');
      if (s.orBoard) return one(PLAYER_WORDS[s.who] + ' chooses a card from their hand or a permanent they control');
      if (s.filter.zone === 'hand') {
        const { zone: _z, ...f } = s.filter;
        // "A creature card with mana value 2 or less", and not "a creature with mana value 2 or less card".
        const [, kind = '', rest = ''] = /^(.*?)( (?:with|without|named|of|that) .*)?$/.exec(Object.keys(f).length === 0 ? '' : filterText(f)) ?? [];
        const what = kind.replace(/ ?cards?$/, '');
        const said = (what === '' ? '' : what + ' ');
        const chosen = (s.n === 1 ? article(said + 'card') : (s.upTo ? 'up to ' : '') + timesText(s.n) + ' ' + said + 'cards') + rest + ' from your hand' + (s.orYard ? ' or graveyard' : '');
        // Chosen and put there are one instruction on the card (CR 608.2d), said as the card says it.
        const lead = 'return it to the battlefield';
        const moved = next?.op === 'move' && next.to === 'battlefield' && next.what.t === 'it' && !next.from && !next.pick ? stepWords(next).text : '';
        if (moved.startsWith(lead)) return { text: 'put ' + chosen + ' onto the battlefield' + moved.slice(lead.length), used: 2 };
        return one('choose ' + chosen);
      }
      return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' choose ' : ' chooses ') + (unlimited && s.atMost ? 'any number of ' + filterText(s.filter, true) + ' with total ' + (s.atMost.stat === 'manaValue' ? 'mana value' : s.atMost.stat) + ' ' + amountText(s.atMost.n) + ' or less' : s.upTo ? 'up to ' + countText(s.n) + ' ' + filterText(s.filter, s.n !== 1) : s.n === 1 ? aFilter(s.filter) : amountText(s.n) + ' ' + filterText(s.filter, true)) + (s.greatest ? ' with the greatest ' + (s.greatest === 'manaValue' ? 'mana value' : s.greatest) + ' among those' : '') + (s.who === 'you' ? ' you control' : ' they control'));
    }
    case 'playerSacrifices': if (s.rest) return one(who(s.who, 'sacrifice', 'sacrifices') + (Object.keys(s.filter).length === 0 ? ' the rest' : ' all other ' + filterText(s.filter, true) + (s.who === 'you' ? ' you control' : ' they control')));
      if (typeof s.n === 'object' && 'bound' in s.n && s.n.bound.startsWith('votes:')) return one(who(s.who, 'sacrifice', 'sacrifices') + ' ' + aFilter(s.filter) + ' for each ' + s.n.bound.slice(6) + ' vote');
      return one((s.whoRef?.t === 'target' && s.whoRef.req.max > 1 ? s.whoRef.req.text + ' each sacrifice' : who(s.who, 'sacrifice', 'sacrifices')) + ' ' + (s.share ? 'one in ' + s.share.of + ' of the ' + filterText(s.filter, true) + ' they control, rounded ' + (s.share.up ? 'up' : 'down') : s.all ? 'all ' + filterText(s.filter, true) + (s.who === 'you' ? ' you control' : ' they control') : s.n === 1 ? aFilter(s.filter) : amountText(s.n) + ' ' + filterText(s.filter, amountText(s.n) !== '1') + (amountText(s.n) === '1' ? amountTail(s.n) : ''))
      + (s.greatest ? ' with the greatest ' + (s.greatest === 'manaValue' ? 'mana value' : s.greatest) + ' among ' + (s.greatestOf ? (s.greatestOf.types ? 'creatures and planeswalkers' : 'permanents') : 'those') + ' they control' : '')
      + (s.elseDiscard ? ". Each player who can't discards " + (s.elseDiscard === 1 ? 'a card' : s.elseDiscard + ' cards') : ''));
    case 'spreadCounters': return one('move any number of ' + s.kind + ' counters from ' + refText(s.from) + ' onto ' + filterText(s.onto, true));
    case 'behold': return one('behold ' + aFilter(s.filter));
    case 'takeCounters': {
      const kind = s.kind ? s.kind + ' ' : '';
      const what = s.n === undefined ? 'any number of ' + kind + 'counters' : s.upTo ? 'up to ' + countText(s.n) + ' ' + kind + (s.n === 1 ? 'counter' : 'counters') : s.n === 1 ? 'a ' + kind + 'counter' : countText(s.n) + ' ' + kind + 'counters';
      return one('remove ' + what + ' from ' + (s.from.t === 'each' ? 'among ' + filterText(s.from.filter, true) : refText(s.from)));
    }
    case 'moveCounters': return one('move ' + (s.all ? 'all ' : s.any ? 'any number of ' : 'a ') + (s.kind ? s.kind + ' ' : '') + (s.all || s.any ? 'counters' : 'counter') + ' from ' + (s.any && s.from.t === 'each' ? 'among ' + filterText(s.from.filter, true) : refText(s.from)) + ' onto ' + refText(s.to));
    case 'unlock': return one((s.lock ? 'lock or unlock a door of ' : 'unlock a locked door of ') + (s.of ? refText(s.of) : 'a Room you control'));
    case 'anotherCounter': {
      const what = refText(s.on);
      const that = s.on.t === 'target' && s.on.req.what === 'any' ? 'that permanent or player' : s.on.t === 'target' ? 'it' : what;
      if (s.orRemove && !s.each) return one('choose a counter on ' + what + '. Remove that counter from that permanent or card or put another of those counters on it');
      return one(s.each ? 'for each kind of counter on ' + what + ', give ' + that + ' another counter of that kind' + (s.orRemove ? ' or remove one from it' : '')
        : 'choose a counter on ' + what + '. ' + (that === 'that permanent or player' ? 'Give ' + that + ' another counter of that kind' : 'Put another counter of that kind on ' + that));
    }
    case 'loseMana': return one(who(s.who, 'lose', 'loses') + ' all unspent mana');
    case 'doubleMana': return one('double the amount of each type of unspent mana you have');
    case 'doubleCounters': return one(s.on.t === 'player' ? 'double the number of ' + (s.kind ? s.kind + ' counters' : 'each kind of counter') + ' you have' : 'double the number of ' + (s.kind ? s.kind + ' counters' : 'each kind of counter') + ' on ' + refText(s.on));
    case 'pay': {
      const free = (s.cost.mana ?? []).length === 0 && s.cost.parts.length === 0 && !s.cost.tap && !s.cost.untap;
      const one1 = s.who === 'eachOpponent' ? 'each opponent' : 'each player';
      if (s.together) {
        // "... unless all players pay a combined cost of {5}".
        return one('all players may pay a combined cost of ' + costText(s.cost) + (s.then ? '. If they do, ' + chainText(s.then.steps) : '') + (s.otherwise ? ". If they don't, " + chainText(s.otherwise.steps) : ''));
      }
      if (s.joined) return one('starting with you, each player may pay any amount of mana, X being the total');
      if (s.each) {
        const second = !s.then && s.otherwise?.steps.length === 1 ? s.otherwise.steps[0] : undefined;
        if (second?.op === 'pay' && !second.then && second.otherwise && second.who === 'thatPlayer') return one(chainText(second.otherwise.steps).replace(/^that player\b|(?<= to )that player\b/, one1) + ' unless they ' + deedText(s.cost) + ' or ' + deedText(second.cost));
        const head = free ? one1 + ' may have this happen: ' + (s.then ? chainText(s.then.steps) : 'nothing') : one1 + ' may ' + deedText(s.cost);
        const then = !free && s.then ? '. For ' + one1 + ' who does, ' + chainText(s.then.steps) : '';
        const otherwise = s.otherwise ? '. For ' + one1 + " who doesn't, " + chainText(s.otherwise.steps) : '';
        return one(head + then + otherwise);
      }
      // Nothing to pay: "target opponent may have you draw three cards". What is paid by doing is a sentence of its own.
      if (free && s.then && s.xIn === undefined) {
        const hurt = s.named && s.otherwise ? s.then.steps[0] : undefined;
        if (hurt?.op === 'damage' && typeof hurt.n === 'number' && s.otherwise) return one(chainText(s.otherwise.steps) + ' unless ' + (s.ofAimed ? 'its controller' : s.who === 'targetPlayer' ? 'that player' : PLAYER_WORDS[s.who]) + ' has ~ deal ' + hurt.n + ' damage to them');
        // What you do is said of you, beside the player who decides.
        const mine = (steps: readonly StepIR[]): string => (steps[0] && 'who' in steps[0] && steps[0].who === 'you' ? 'you ' : '') + chainText(steps);
        const group = s.who === 'eachOpponent' || s.who === 'eachPlayer';
        const no = s.otherwise ? (s.who === 'you' ? ". If you don't, " : group ? '. If nobody does, ' : ". If they don't, ") + mine(s.otherwise.steps) : '';
        return one(s.who === 'you' ? 'you may have this happen: ' + chainText(s.then.steps) + no : (s.who === 'eachOpponent' ? 'any opponent' : s.who === 'eachPlayer' ? 'any player' : PLAYER_WORDS[s.who]) + ' may have ' + (mine(s.then.steps).startsWith('you ') ? '' : 'this happen: ') + mine(s.then.steps) + no);
      }
      // One of two things to pay (grammar/offers.ts).
      const second = secondOffer(s);
      if (second && s.who === 'you') {
        const reflex = second.then?.steps.length === 1 ? second.then.steps[0] : undefined;
        const yes = reflex?.op === 'may' && reflex.must && reflex.body.steps.length === 0 && reflex.whenYouDo ? '. When you do, ' + chainText(reflex.whenYouDo.steps) : second.then ? '. If you do, ' + chainText(second.then.steps) : '';
        return one('you may ' + deedText(s.cost) + ' or ' + deedText(second.cost) + yes + (second.otherwise ? ". If you don't, " + chainText(second.otherwise.steps) : ''));
      }
      const told = second?.otherwise?.steps[0];
      if (second?.otherwise && !second.then && !(told && 'who' in told && told.who === s.who)) return one(PLAYER_WORDS[s.who] + ' may ' + deedText(s.cost) + ' or ' + deedText(second.cost) + ". If they don't, " + chainText(second.otherwise.steps));
      if (second?.otherwise && !second.then) return one(chainText(second.otherwise.steps) + ' unless they ' + deedText(s.cost) + ' or ' + deedText(second.cost));
      const acts = (s.cost.mana ?? []).length === 0 && !s.cost.tap && !s.cost.untap && s.cost.parts.length > 0;
      if (s.ofAimed && !s.then && s.otherwise && s.per === undefined && s.x === undefined) return one(chainText(s.otherwise.steps) + ' unless its controller ' + (acts ? s.cost.parts.map(costPartText).join(' and ').replace(/^\w+/, (w) => w + 's') : 'pays ' + payText(s)));
      const head = (s.who === 'you' ? 'you may ' : PLAYER_WORDS[s.who] + ' may ') + (acts && s.xIn === undefined && !/^(one or more|any amount of) /.test(payText(s)) ? s.cost.parts.map(costPartText).join(' and ') : 'pay ' + payText(s))
        + (s.times ? (s.times.max === undefined ? ' any number of times' : ' up to ' + (NUMBER_NAMES[s.times.max] ?? s.times.max) + ' times') : '')
        + (s.most !== undefined ? ', where X is less than or equal to ' + (typeof s.most === 'object' && 'bound' in s.most && s.most.bound === 'amount' ? 'that amount' : quantityText(s.most)) : '')
        + (s.per !== undefined && typeof s.per === 'object' && 'countersOn' in s.per ? ' for each ' + s.per.kind + ' counter on it' : s.per !== undefined ? amountTail(s.per) : '');
      const own = s.then?.steps.length === 1 ? s.then.steps[0] : undefined;
      const then = own?.op === 'may' && own.must && own.body.steps.length === 0 && own.whenYouDo ? '. When ' + (s.times ? 'you pay this cost one or more times' : s.who === 'you' ? 'you do' : 'they do') + ', ' + chainText(s.times ? thatOften(own.whenYouDo.steps) : own.whenYouDo.steps) : s.then ? '. If ' + (s.who === 'you' ? 'you do' : 'they do') + ', ' + chainText(s.then.steps) : '';
      const otherwise = s.otherwise ? '. If ' + (s.who === 'you' ? "you don't" : "they don't") + ', ' + chainText(s.otherwise.steps) : '';
      if (s.x !== undefined && !(then + otherwise).includes('where X is')) pendingX = s.x;
      return one(head + then + otherwise + (s.once ? '. Do this only once each turn' : ''));
    }
    case 'dig': {
      if (s.take === 0 && s.who === 'you' && s.rest === 'bottom') return one('put those cards on the bottom of your library' + (s.random ? ' in a random order' : ''));
      if (s.to === 'library' && s.rest === 'top' && s.filter) return one('look at the top card of your library. If it ' + (s.filter.sharesTypeWith ? 'shares a creature type with ' + refText(s.filter.sharesTypeWith) : 'is ' + aFilter(s.filter)) + ', you may reveal it');
      // One card looked at and taken only if it fits (grammar/effect.ts dig).
      if (s.n === 1 && s.take === 1 && s.filter && s.revealTaken && s.rest === 'top' && s.to === 'hand') {
        const what = aFilter(s.filter).replace(/ ?card$/, '');
        return one("look at the top card of your library. If it's " + (/ of the chosen /.test(what) ? what.replace(' of the chosen ', ' card of the chosen ') : what + ' card') + ', you may reveal it and put it into your hand');
      }
      // An amount is named afterwards or, when it is the event's own, first.
      const counted = typeof s.n === 'object' && !('x' in s.n) && timesX(s.n) === null;
      const top = (s.reveal ? 'reveal ' : 'look at ') + (counted ? (countText(s.n) === 'that many' ? 'that many cards from the top of your library' : 'the top X cards of your library, where X is ' + quantityText(s.n)) : 'the top ' + cardsText(s.n) + ' of your library');
      if (s.rest === 'exile') {
        const theirs = s.who !== 'you' ? top.replace(/\byour library\b/, 'their library') : s.of ? top.replace(/\byour library\b/, (s.of.t === 'target' ? s.of.req.text + "'s" : "that player's") + ' library') : top;
        const place = s.to === 'battlefield' ? ' onto the battlefield' + (s.tapped ? ' tapped' : '') : s.to === 'library' ? ' back on top of ' + (s.who !== 'you' || s.of ? 'that library' : 'your library') : s.to === 'graveyard' ? ' into ' + (s.who !== 'you' || s.of ? 'their' : 'your') + ' graveyard' : ' into ' + (s.who !== 'you' ? 'their' : 'your') + ' hand';
        return one((s.who !== 'you' ? PLAYER_WORDS[s.who] + ' ' + theirs.replace(/^reveal/, 'reveals').replace(/^look/, 'looks') : theirs) + (s.all && s.filter ? '. All of them that are ' + cardWords(s.filter, true) + ' go' : s.filter ? '. You may put ' + (Object.keys(s.filter).length === 0 ? 'one of them' : article(cardWords(s.filter, false)) + ' from among them') : '. Put ' + (s.take === 1 ? 'one' : amountText(s.take)) + ' of them') + place + ' and exile the rest');
      }
      // The rest under another player's library, and these on top.
      if (s.of && s.to === 'library') return one(top.replace(/\byour library\b/, (s.of.t === 'target' ? s.of.req.text + "'s" : "that player's") + ' library') + ', put ' + (s.filter ? 'any number' : amountText(s.take)) + ' of them on top of that library in any order, then put the rest on the bottom of that library in any order');
      if (s.of || (s.to === 'exile' && (!s.filter || Object.keys(s.filter).length === 0))) {
        const whose = !s.of ? 'your' : s.of.t === 'target' ? s.of.req.text + "'s" : "that player's";
        const those = !s.of ? 'your' : 'that', yard = ' into ' + (s.of ? "that player's" : 'your') + ' graveyard';
        const order = s.random ? ' in a random order' : s.order ? ' in any order' : '';
        return one(top.replace(/\byour library\b/, whose + ' library') + ', ' + (s.to === 'exile' ? 'exile ' : 'put ') + (s.filter ? 'any number' : s.take === 1 ? 'one' : amountText(s.take)) + ' of them' + (s.faceDown ? ' face down' : '') + (s.to === 'graveyard' ? yard : '')
          + (s.rest === 'top' && !s.order ? '' : ', then put the rest ' + (s.rest === 'graveyard' ? yard.trim() : (s.rest === 'top' ? 'back on top' : 'on the bottom') + ' of ' + those + ' library' + order)));
      }
      if (s.to === 'exile') return one(top + '. You may exile ' + article(cardWords(s.filter ?? {}, false)) + ' from among them. Put the rest ' + (s.rest === 'bottom' ? 'on the bottom of your library' + (s.random ? ' in a random order' : s.order ? ' in any order' : '') : s.rest === 'graveyard' ? 'into your graveyard' : s.rest === 'hand' ? 'into your hand' : 'on top of your library' + (s.order ? ' in any order' : '')));
      const where = s.to === 'hand' ? ' into your hand' : s.to === 'library' ? ' on top of your library' : s.to === 'graveyard' ? ' into your graveyard' : ' onto the battlefield' + (s.tapped ? ' tapped' : '');
      const any = s.filter !== undefined && Object.keys(s.filter).length === 0;
      const short = s.shortProliferates ? '. If you put fewer than ' + amountText(s.take) + ' cards onto the battlefield this way, proliferate a number of times equal to the difference' : '';
      if (any && s.take !== 1 && !s.revealTaken) {
        return one(top + ', you may put ' + (s.whole ? amountText(s.take) : JSON.stringify(s.take) === JSON.stringify(s.n) ? 'any number' : 'up to ' + amountText(s.take)) + ' of them' + where + ' and '
          + (s.rest === 'bottom' ? 'the rest on the bottom of your library' + (s.random ? ' in a random order' : s.order ? ' in any order' : '') : s.rest === 'graveyard' ? 'the rest into your graveyard' : s.rest === 'hand' ? 'the rest into your hand' : 'the rest on top of your library' + (s.order ? ' in any order' : '')));
      }
      const kinds = s.filter?.anyOf !== undefined && Object.keys(s.filter).length === 1;
      if (s.filter && !any && !s.all && !s.must && (s.oneOf || kinds || (s.revealTaken && s.take !== 1 && typeof s.take === 'number'))) {
        const count = JSON.stringify(s.take) === JSON.stringify(s.n) ? 'any number of ' : 'up to ' + amountText(s.take) + ' ';
        const what = s.oneOf ? eachKindText(s.oneOf) : s.take === 1 ? article(cardWords(s.filter, false)) : count + cardWords(s.filter, true);
        const last = s.rest === 'bottom' ? 'on the bottom of your library' + (s.random ? ' in a random order' : s.order ? ' in any order' : '') : s.rest === 'graveyard' ? 'into your graveyard' : s.rest === 'hand' ? 'into your hand' : 'on top of your library' + (s.order ? ' in any order' : '');
        return one(top + '. You may ' + (s.revealTaken ? 'reveal ' : 'put ') + what + ' from among them' + (s.revealTaken ? ' and put ' + (s.take === 1 ? 'it' : 'them') : '') + where + (s.attacking ? ' and attacking' + (s.attacking === 'thatPlayer' ? ' that player' : '') : '') + '. Put the rest ' + last + short);
      }
      if (s.filter && !any && !s.revealTaken && (s.all || s.must || s.tapped || s.rest === 'hand' || s.take !== 1)) {
        const which = s.all ? 'all ' + cardsOfKind(s.filter) : s.take === 1 ? (s.filter.sharesTypeWith || s.filter.kinOf || s.filter.not?.kinOf) ? article(cardWords(s.filter, false)) : aFilter(s.filter).replace(/ ?cards?$/, '') + ' card' : (isNum(s.take) ? 'up to ' + s.take + ' ' : 'any number of ') + cardsOfKind(s.filter);
        return one(top + (s.all || s.must ? ', put ' : ', you may put ') + which + ' from among them' + where + (s.attacking ? ' and attacking' + (s.attacking === 'thatPlayer' ? ' that player' : '') : '') + ' and '
          + (s.rest === 'bottom' ? 'the rest on the bottom of your library' + (s.random ? ' in a random order' : s.order ? ' in any order' : '') : s.rest === 'graveyard' ? 'the rest into your graveyard' : s.rest === 'hand' ? 'the rest into your hand' : 'the rest on top of your library' + (s.order ? ' in any order' : '')) + short);
      }
      const pick = any && s.take === 1 && !s.revealTaken ? 'you may put one of them' + where
        : any ? (s.take === 1 ? 'you may reveal a card from among them and put it' : 'reveal any number of cards from among them and put them') + where
        : !s.filter ? 'put ' + (s.take === 1 ? 'one of them' : amountText(s.take) + ' of them') + where
        : s.take !== 1 ? (s.revealTaken && typeof s.take === 'number' && typeof s.n === 'number' && s.take < s.n && s.n >= 20 ? 'you may reveal up to ' + amountText(s.take) + ' ' : 'reveal any number of ') + filterText(s.filter).replace(/ ?card$/, '') + ' cards from among them and put them' + where
        : s.reveal || s.revealTaken ? 'you may reveal ' + aFilter(s.filter).replace(/ card$/, '') + ' card from among them and put it' + where
        : 'you may put ' + article(cardWords(s.filter, false)) + ' from among them' + where;
      const rest = s.rest === 'bottom' ? 'the rest on the bottom of your library' + (s.random ? ' in a random order' : s.order ? ' in any order' : '') : s.rest === 'graveyard' ? 'the rest into your graveyard' : s.rest === 'hand' ? 'the rest into your hand' : 'the rest on top of your library' + (s.order ? ' in any order' : '');
      if (s.to === 'battlefield' && s.filter && typeof s.take === 'number' && s.take > 1 && !s.reveal && !s.revealTaken) {
        return one(top + ', put up to ' + s.take + ' ' + filterText(s.filter).replace(/ ?card$/, '') + ' cards from among them' + where + ' and ' + rest + short);
      }
      return one(top + ', ' + pick.replace('card card', 'card') + ' and ' + rest);
    }
    case 'impulse':
      if (s.end) { const { end: _e, ...rest } = s; return one(stepWords(rest).text.replace(/\bthe top card of\b/, 'the bottom card of')); }
      if (s.payLife) { const { payLife: _p, ...rest } = s; return one(stepWords(rest).text + '. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost'); }
      exiledCards = true;
      // "Until end of turn, you may cast noncreature spells from among those cards without paying their mana costs."
      if (s.only || s.uses !== undefined) {
        const whose = !s.of ? 'your' : s.of.t === 'target' ? s.of.req.text + "'s" : s.of.t === 'player' ? PLAYER_WORDS[s.of.p] + "'s" : "that player's";
        const until = s.dur === 'untilEOT' ? 'until end of turn' : s.dur === 'untilYourNextTurn' ? 'until your next turn' : s.dur === 'untilYourNextUpkeep' ? 'until your next upkeep' : s.dur === 'untilYourNextEndStep' ? 'until your next end step' : s.dur === 'permanent' ? 'for as long as they remain exiled' : tiedWords(s.dur)?.trim() ?? 'until the end of your next turn';
        const one1 = s.uses === 1;
        return one('exile the top ' + (s.n === 1 ? 'card' : isNum(s.n) || 'x' in s.n || 'bound' in s.n ? cardsText(s.n) : ((pendingX = s.n), 'X cards')) + ' of ' + whose + ' library. ' + until[0]!.toUpperCase() + until.slice(1) + ', you may ' + narrowText(s, s.castOnly ? 'cast' : 'play', 'those cards')
          + (s.free ? ' without paying ' + (one1 ? 'its mana cost' : 'their mana costs') : '') + (s.anyMana ? ', and ' + anyManaWords(s.anyMana) + ' ' + (one1 ? 'that spell' : 'those spells') : ''));
      }
      if (s.of) {
        const whose = s.of.t === 'target' ? (s.of.req.players === 'any' ? "target player's" : "target opponent's") : s.of.t === 'player' && (s.of.p === 'eachOpponent' || s.of.p === 'eachPlayer') ? PLAYER_WORDS[s.of.p] + "'s" : s.of.t === 'player' && s.of.p === 'thosePlayers' ? "each of those players'" : "that player's";
        const those = whose.startsWith('each ') || s.n !== 1 ? 'those cards' : 'that card';
        if (s.faceDown && (s.poisoned !== undefined || (s.n === 1 && s.dur === 'permanent' && s.anyMana === true && !s.castOnly && !whose.startsWith('target')))) {
          if (s.poisoned !== undefined) return one('each opponent who has ' + s.poisoned + ' or more poison counters exiles the top card of their library face down. You may play those cards for as long as they remain exiled, and ' + anyManaWords(s.anyMana) + ' them');
          const by = s.who === 'controllerOfIt';
          const many = those === 'those cards';
          if (s.now) return one('exile the top ' + (s.n === 1 ? 'card' : cardsText(s.n)) + ' of ' + whose + ' library face down. You may look at ' + those + (many ? ' for as long as they remain exiled' : ' for as long as it remains exiled'));
          return one((by ? 'its controller exiles' : 'exile') + ' the top ' + (s.n === 1 ? 'card' : isNum(s.n) || 'x' in s.n ? cardsText(s.n) : ((pendingX = s.n), 'X cards')) + ' of ' + whose + ' library face down. ' + (by ? 'They' : 'You') + ' may ' + (s.castOnly ? 'cast ' : 'play ') + those
            + (many ? ' for as long as they remain exiled' : ' for as long as it remains exiled') + (s.anyMana ? ', and ' + anyManaWords(s.anyMana) + (many ? ' them' : ' it') : ''));
        }
        if (s.of.t === 'player' && s.of.p === 'eachOpponent' && s.dur === 'permanent' && !s.castOnly && s.anyMana === 'color' && s.n === 1) return one("exile the top card of each opponent's library. You may play those cards for as long as they remain exiled. If you cast a spell this way, you may spend mana as though it were mana of any color to cast it");
        const top = 'exile the top ' + (s.n === 1 ? 'card' : isNum(s.n) ? cardsText(s.n) : ('x' in s.n ? '' : (pendingX = s.n), 'X cards')) + ' of ' + whose + ' library' + (s.faceDown ? ' face down' : '');
        if (s.now) return one(top);
        if (!s.faceDown && s.dur === 'untilEndOfYourNextTurn' && s.anyMana === true && !s.castOnly && s.n !== 1) return one('exile the top ' + (typeof s.n === 'number' ? s.n : 'X') + ' cards of ' + whose + ' library. Until the end of your next turn, you may play those cards. If you cast a spell this way, mana of any type can be spent to cast it');
        if (s.attackTurns) return one(top + '. During any turn you attacked with ' + attackTurnsWords(s.attackTurns) + ', you may ' + (s.castOnly ? 'cast ' : 'play ') + those + (s.anyMana ? ' and ' + anyManaWords(s.anyMana) + ' that spell' : ''));
        return one(s.dur === 'permanent' ? top + '. You may ' + (s.castOnly ? 'cast' : 'play') + (those === 'that card' ? ' that card for as long as it remains exiled' : ' those cards for as long as they remain exiled') + (s.anyMana ? ', and ' + anyManaWords(s.anyMana) + (those === 'that card' ? ' it' : ' them') : '')
          : top + (s.dur === 'untilEOT' ? '. Until end of turn' : s.dur === 'untilYourNextTurn' ? '. Until your next turn' : s.dur === 'untilYourNextUpkeep' ? '. Until your next upkeep' : s.dur === 'untilYourNextEndStep' ? '. Until your next end step' : tiedWords(s.dur) !== undefined ? '. For' + (tiedWords(s.dur) as string).slice(4) : '. Until the end of your next turn') + ', you may ' + (s.castOnly ? 'cast ' : 'play ') + those + (s.anyMana ? ' and ' + anyManaWords(s.anyMana) + ' ' + (those === 'that card' ? 'that spell' : 'those spells') : ''));
      }
      // "During any turn you attacked with a commander, you may play those cards": the permission stays, for those turns.
      if (s.nextTurn) { const { nextTurn: _n, ...rest } = s; return one(stepWords(rest).text.replace(/,? you may (.*) until the end of your next turn/, '. During your next turn, you may $1')); }
      if (s.attackTurns) return one('exile the top ' + (s.n === 1 ? 'card' : isNum(s.n) ? cardsText(s.n) : ((pendingX = s.n), 'X cards')) + ' of your library. During any turn you attacked with ' + attackTurnsWords(s.attackTurns) + ', you may ' + (s.castOnly ? 'cast ' : 'play ') + (s.n === 1 ? 'that card' : 'those cards'));
      if (s.commanderTurns) return one('exile the top ' + (isNum(s.n) ? cardsText(s.n) : ((pendingX = s.n), 'X cards')) + ' of your library, during any turn you attacked with a commander, you may play those cards');
      return one('exile the top ' + (s.n === 1 ? 'card' : isNum(s.n) || 'x' in s.n ? cardsText(s.n) : ((pendingX = s.n), 'X cards')) + ' of your library' + (s.faceDown ? ' face down' : '') + (s.now ? '' : ', you may ' + (s.castOnly ? 'cast ' : 'play ') + (s.n === 1 ? 'it' : 'them') + (s.untilNext ? ' until you exile another card with ~' : s.dur === 'untilEOT' ? ' this turn' : s.dur === 'untilYourNextTurn' ? ' until your next turn' : s.dur === 'untilYourNextEndStep' ? ' until your next end step' : s.dur === 'untilYourNextUpkeep' ? ' until the beginning of your next upkeep' : s.dur === 'permanent' ? (s.n === 1 ? ' for as long as it remains exiled' : ' for as long as they remain exiled') : tiedWords(s.dur) ?? ' until the end of your next turn'))
      + (s.free ? ' without paying ' + (s.n === 1 ? 'its mana cost' : 'their mana costs') : '') + (s.less ? ', and spells you cast this way cost ' + s.less.map(symbolText).join('') + ' less to cast' : ''));
    case 'mayCast':
      if (s.owners) return one((s.dur === 'untilYourNextEndStep' ? 'until your next end step' : s.dur === 'untilYourNextTurn' ? 'until your next turn' : s.dur === 'untilEOT' ? 'until end of turn' : 'until the end of your next turn') + ', each player may play the card they exiled this way');
      if (s.whileYou) { const { whileYou: w, ...rest } = s; return one(stepWords(rest).text + ' if you control ' + article(filterText(w))); }
      if (s.payLife) { const { payLife: _p, ...rest } = s; return one(stepWords(rest).text + '. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost'); }
      if (s.what.t === 'linked' && (s.only || s.uses !== undefined)) {
        const mine = JSON.stringify(s.only) === '{"owner":"you"}';
        return one((s.dur === 'untilEOT' ? 'until end of turn, ' : '') + 'you may ' + (mine ? 'play cards you own exiled with ~' : narrowText(s, s.play ? 'play' : 'cast', 'cards exiled with ~')) + (s.free ? ' without paying ' + (s.uses === 1 ? 'its mana cost' : 'their mana costs') : ''));
      }
      if (s.eachType) return one('until end of turn, for each nonland card type, you may cast a spell of that type from among the exiled cards' + (s.free ? ' without paying its mana cost' : ''));
      if (s.what.t === 'result' && s.what.of === 'milled' && s.uses === 1) return one('until end of turn, you may ' + (s.play ? 'play' : 'cast') + ' one of the cards milled this way');
      return one('you may ' + (s.play ? 'play ' : 'cast ') + (s.what.t === 'result' && s.what.of === 'exiled' ? 'the cards exiled this way' + (s.what.yours === 'not' ? ' that other players own' : '') : refText(s.what)) + (s.yard ? ' from your graveyard' : '') + (s.asAdventure ? ' as an Adventure' : '') + (s.dur === 'untilEOT' ? ' this turn' : s.dur === 'untilYourNextTurn' ? ' until your next turn' : s.dur === 'untilEndOfYourNextTurn' ? ' until the end of your next turn' : tiedWords(s.dur) ?? ' for as long as it remains exiled') + (s.free ? (s.what.t === 'result' ? ' without paying their mana costs' : ' without paying its mana cost') : '') + (s.less ? '. Spells you cast this way cost ' + costText({ mana: s.less, parts: [] }) + ' less to cast' : '') + (s.anyMana ? ', and ' + anyManaWords(s.anyMana) + ' it' : '') + (s.after ? '. If that spell would be put into a graveyard, ' + (s.after === 'exile' ? 'exile it instead' : "put it on the bottom of its owner's library instead") : ''));
    case 'dealOut': return one('look at the top ' + countedCards(s.n) + ' of your library, then ' + s.to.map((z) => (z === 'hand' ? 'put one of them into your hand' : z === 'top' ? 'leave one of them on top of your library' : z === 'bottom' ? 'put one of them on the bottom of your library' : z === 'graveyard' ? 'put one of them into your graveyard' : 'exile one of them')).join(', '));
    case 'hideaway': return one('look at the top ' + countedCards(s.n) + ' of your library, exile one face down, then put the rest on the bottom of your library in a random order');
    case 'colorShield': if (s.plain) return one('choose a color. ' + refText(s.what) + (s.becomes ? ' becomes that color and' : '') + ' gains hexproof from that color until end of turn' + (s.blocks === false ? '' : ". It can't be blocked by creatures of that color this turn"));
      return one('choose a color. Another target creature you control gains toxic 1 and hexproof from that color until end of turn. It can\'t be blocked by creatures of that color this turn');
    case 'uncounterable': return one(refText(s.what) + " can't be countered");
    case 'grantRebound': return one('it gains rebound');
    case 'splitCopy': return one("create a token that's a copy of it at the beginning of the next end step. The token enters with half that many +1/+1 counters on it, rounded down");
    case 'blightToll': return one('for each blight counter on ' + refText(s.on) + ', each opponent loses 4 life unless that player sacrifices a nonland permanent of their choice or discards a card');
    case 'transformIfAllBent': return one("if you've done all four this turn, transform ~");
    case 'returnPaidWith': return one("when that token leaves the battlefield, return all cards exiled with ~ except ~ to the battlefield tapped under their owners' control");
    case 'warpExile': return one('exile ' + refText(s.what) + ' until it is cast again');
    case 'pair': return one('you may pair ~ with ' + (s.withIt ? 'it' : 'another unpaired creature you control'));
    case 'stationCharge': return one('put charge counters equal to the tapped creature\'s power on ~');
    case 'animate': if (s.what) return one('~ becomes an Aura that enchants what it puts onto the battlefield. Put ' + refText(s.what) + ' onto the battlefield' + (s.tapped ? ' tapped' : '') + ' under your control and attach ~ to it');
      if (s.tapped) return one('put enchanted creature card onto the battlefield tapped under your control and attach ~ to it');
      return one('return enchanted creature card to the battlefield under your control and attach ~ to it');
    case 'hold': return one('');
    case 'exileUpToTotal': return one('as many times as you choose, you may exile the top card of your library; only if their total mana value is ' + s.max + ' or less, these are the cards exiled this way');
    case 'exileUntilAlike': return one('exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first');
    case 'doubleX': return one('double the value of X');
    case 'adaptsFresh': return one('the next time ' + refText(s.what) + ' adapts this turn, it adapts as though it had no +1/+1 counters on it');
    case 'noteMana': return one('note the type of mana spent to pay this activation cost');
    case 'copyEvery': return one((s.of === 'spells' ? 'copy all spells you control' : 'copy all other activated and triggered abilities you control') + '. You may choose new targets for the copies');
    case 'exileUnlike': return one('exile all creatures except those that share a creature type with a creature that convoked this spell' + s.also.map((f) => ', and all ' + filterText(f, true)).join(''));
    case 'flipEach': return one('flip a coin for each ' + filterText(s.filter) + '. Destroy each of them whose coin comes up tails');
    case 'randomCounter': return one("choose a kind of counter at random that ~ doesn't have on it from among " + s.kinds.slice(0, -1).join(', ') + ', and ' + s.kinds.at(-1) + '. Put a counter of that kind on ~');
    case 'orWalker': return one('~ deals ' + (equalTo(s.n) ? 'damage ' + equalTo(s.n) : amountText(s.n) + ' damage') + ' to that player or a planeswalker that player controls');
    case 'backAfterwards': return one("exile it instead of putting it into your graveyard as it resolves. If you do, return it to your hand at the beginning of the next end step");
    case 'copyOfTargeted': return one("create a token that's a copy of one of those permanents");
    case 'asideToo': return one('the exiled spell is one of them');
    case 'ownAndLesser': return one('of those cards, take the one you own and each other one with lesser mana value than it');
    case 'counterPerColor': return one('for each color, put a ' + s.kind + ' counter on ' + article(filterText(s.filter)) + ' of that color' + (s.winAt === undefined ? '' : '. If you put ' + s.kind + ' counters on ' + s.winAt + ' of them this way, you win the game'));
    case 'copySummed': return one("create a token that's a copy of one of those creatures, except its power is equal to the total power of those creatures, its toughness is equal to the total toughness of those creatures, and it's a colorless Eldrazi creature");
    case 'mirror': return one('choose ' + refText(s.what) + '. The next time one or more ' + filterText(s.entering, true) + ' enter this turn, they enter as copies of the chosen creature');
    case 'passAround': return one('choose left or right. Each player gains control of all ' + filterText(s.filter, true) + ' controlled by the next player in the chosen direction');
    case 'rollOff': return one('each player rolls a d' + s.sides + ". If one or more opponents had the highest result, ~ can't attack those players or planeswalkers they control this combat");
    case 'keptForLife': return one('for each of those cards, pay ' + s.life + ' life or put the card on top of your library');
    case 'vault': return one('look at the top five cards of your library. As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order, then look at the top five cards of your library. Then shuffle and put the last cards you looked at this way on top in any order');
    case 'castNow':
      if (s.total !== undefined) return one('you may cast up to ' + s.max + ' ' + (s.only ? filterText(s.only, false) + ' ' : '') + 'spells with total mana value ' + s.total + ' or less from your graveyard and/or hand without paying their mana costs' + (s.exile ? '. If those spells would be put into your graveyard, exile them instead' : ''));
      if (s.any && s.what.t === 'each' && s.what.filter.zone === 'hand' && s.free) return one('you may cast any number of ' + (s.only ? filterText(s.only, false) + ' ' : '') + 'spells from your hand without paying their mana costs');
      if (s.any && s.what.t === 'each' && s.free) return one('you may cast ' + (s.max === undefined ? 'any number of ' : 'up to ' + s.max + ' ') + (s.only ? filterText(s.only, false) + ' ' : '') + (s.what.filter.zone === 'exile' ? 'spells from among face-up cards your opponents own from exile' : 'spells from your graveyard') + ' without paying their mana costs');
      if (s.whose) return one('you may cast ' + (s.only ? article(filterText(s.only)).replace(/( cards?)?$/, ' card') : 'a card') + ' that player ' + (s.what.t === 'result' && s.what.of === 'exiled' ? 'exiled' : 'milled') + ' this way' + (s.free ? ' without paying its mana cost' : ''));
      if (s.copy && s.any) return one('copy the exiled cards. ' + (s.optional ? 'You may cast any number of the copies' : 'Cast the copies if able') + ' without paying their mana costs');
      if (s.copy) return one((s.random ? 'choose one of the exiled cards at random and copy it' : s.what.t === 'it' ? 'copy that card' : 'copy the exiled card') + '. You may cast the copy ' + (s.instead ? 'by paying ' + costText(s.instead) + ' rather than paying its mana cost' : s.free ? 'without paying its mana cost' : 'for its mana cost' + (s.less ? ', ' + costText({ mana: s.less, parts: [] }) + ' less' : '')));
      if (s.optional && next?.op === 'putRest' && next.hits && next.to === 'hand') { const said = stepWords(s).text; return { text: said + ". If you don't, put it into your hand", used: 2 }; }
      return one((s.by ? (s.byRef?.t === 'target' ? s.byRef.req.text : PLAYER_WORDS[s.by]) + (s.by === 'thatPlayer' && !s.optional ? ' must, if able, ' : ' may ') : s.optional ? 'you may ' : '') + (s.play ? 'play ' : 'cast ') + (s.what.t === 'aside' ? castAsideText(s, filterText) : s.what.t === 'each' && s.what.filter.zone === 'hand' && s.what.filter.controller === 'you' ? oneFromHand({ ...s.what.filter, ...s.only }).replace(/your hand$/, s.by && s.by !== 'you' ? 'their hand' : 'your hand') : s.what.t === 'linked' && s.what.all && s.only ? article(filterText({ ...s.only, zone: 'stack' })) + ' from among cards exiled with ~' : s.what.t === 'result' && (s.any || s.only) ? (s.any ? (s.maxOf ? 'up to X ' : s.max !== undefined ? 'up to ' + s.max + ' ' : 'any number of ') + filterText({ ...s.only, zone: 'stack' }, true) : article(filterText({ ...s.only, zone: 'stack' }))) + ' from among the cards ' + (RESULT_WORDS[s.what.of] ?? s.what.of) + ' this way' : s.what.t === 'each' && s.what.filter.zone === 'graveyard' && s.what.filter.controller === 'you' ? (s.only ? oneFromYard({ ...s.what.filter, ...s.only }) : cardsOf(s.what.filter, 1, false) + ' from your graveyard') : s.what.t === 'self' ? '~ from your graveyard' : refText(s.what)) + (s.transformed ? ' transformed' : '') + (s.free ? ((s.any && s.what.t === 'result') || (s.what.t === 'aside' && (s.any || (s.max ?? 1) > 1)) ? ' without paying their mana costs' : ' without paying its mana cost') : '') + (s.anyMana ? ', and mana of any type can be spent to cast it' : '') + (s.what.t === 'it' && s.only?.manaValueIs ? ' if its mana value is ' + s.only.manaValueIs : '') + (s.mv && !keptX(s) ? " if that spell's mana value is " + (typeof s.mv.n === 'number' ? s.mv.n + ' or less' : (s.mv.cmp === '<' ? 'less than ' : s.mv.cmp === '=' ? 'the same as ' : 'less than or equal to ') + (JSON.stringify(s.mv.n) === '{"stat":"manaValue","of":{"t":"bound","name":"it"}}' ? 'that of the first spell' : quantityText(s.mv.n))) : '') + (s.exile ? '. If that spell would be put into a graveyard, exile it instead' : ''));
    case 'putRest': return one(putRestText(s) + (s.notCast ? " if it wasn't cast this way" : ''));
    case 'recall': return one('take the card sacrificed for this');
    case 'piles': {
      const text = pilesText(s, { ref: refText, player: PLAYER_WORDS[s.who ?? 'you'], filter: (f) => article(filterText(f)) });
      if (text !== null) return one(text);
      return one('that player separates those cards into two piles, and you put one pile into your ' + s.one + ' and the other ' + (s.other === 'bottom' ? 'on the bottom of your library in any order' : 'into your ' + s.other));
    }
    case 'copySpell': return one(copySpellText(s, refText, s.by === undefined ? null : PLAYER_WORDS[s.by], quantityText, filterText) + (s.thenReturn ? ", then return that spell to its owner's hand" : ''));
    case 'reselect': return one('you may reselect which player or permanent ' + refText(s.what) + ' is attacking');
    case 'ringTempts': return one('the Ring tempts you');
    case 'explore': return one(refText(s.what) + ' explores' + (s.times === undefined ? '' : s.times === 2 ? ', then it explores again' : ' ' + amountText(s.times) + ' times'));
    case 'did': return one('');
    case 'acted': return one(s.act === 'connives' ? refText(s.what) + ' connives' + ('times' in s ? ' ' + timesText(s.times as Quantity) : '') : '');
    case 'discover': return one((s.who ? PLAYER_WORDS[s.who] + ' discovers ' : 'discover ') + quantityText(s.n));
    case 'cascade': return one(s.of ? 'cascade for ' + refText(s.of) + ' (exile cards from the top of your library until you exile a nonland card with lesser mana value, you may cast it without paying its mana cost, and put the rest on the bottom in a random order)' : 'cascade');
    case 'rule': {
      const words = { cantBeSacrificed: "can't be sacrificed", assignsNone: 'assigns no combat damage', cantBlock: "can't block", cantAttack: "can't attack", cantBeBlocked: "can't be blocked", mustAttack: s.elsewhere ? 'attacks each combat if able and attacks a player other than you if able' : 'attacks if able', doesntUntap: "doesn't untap", cantActivate: "can't have its activated abilities activated", ignoresDefender: "can attack as though it didn't have defender" }[s.rule];
      return one(refText(s.what) + ' ' + words + (s.nextTurn ? " during its controller's next turn" : s.dur === 'nextUntap' ? " during its controller's next " + (s.steps ? s.steps + ' untap steps' : 'untap step') : s.thisCombat ? ' this combat' : s.dur === 'untilEOT' ? ' this turn' : (s.rule === 'doesntUntap' ? " during its controller's untap step" : '') + durText(s.dur)));
    }
    case 'transform': return one('transform ' + refText(s.what));
    case 'flipOver': return one('flip ' + refText(s.what));
    case 'designate':
      if (s.as === 'suspected') return one(s.off ? refText(s.what) + (s.what.t === 'each' ? ' are' : ' is') + ' no longer suspected' : 'suspect ' + refText(s.what));
      return one(refText(s.what) + (s.what.t === 'each' ? ' become ' : ' becomes ') + (s.off ? 'un' : '') + s.as + (s.as === 'saddled' ? ' until end of turn' : ''));
    case 'outside': return one(outsideText(s));
    case 'venture': return one(s.undercity ? 'venture into Undercity' : 'venture into the dungeon');
    case 'takeInitiative': return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' take' : ' takes') + ' the initiative');
    case '_drawn': return one('');
    case '_sacrificeKinds': return one('sacrifice one each of: ' + s.kinds.join(', '));
    case 'speedUp': return one('your speed increases by 1');
    case 'dayNight': return one('it becomes ' + s.is);
    case 'becomeMonarch': return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' become' : ' becomes') + ' the monarch');
    case 'turnFace': return one('turn ' + refText(s.what) + ' face ' + (s.up ? 'up' : 'down') + (s.as ? '. It\'s a 2/2 ' + [...s.as.subtypes, ...s.as.types].join(' ') + ' creature' : ''));
    case 'peek': return one('look at ' + refText(s.what));
    case 'cloak': if (s.dread) return one(s.who === 'you' ? 'manifest dread' : (s.who === 'controllerOfIt' ? 'its controller' : 'that player') + ' manifests dread');
      {
        const many = s.n === undefined ? 'card' : isNum(s.n) ? cardsText(s.n) : ((pendingX = s.n), 'X cards');
        const some = s.n === undefined ? 'a card' : many;
        if (s.what) return one((s.manifest ? 'manifest ' : 'cloak ') + refText(s.what));
        if (s.whoRef && s.hand) return one((s.whoRef.t === 'target' ? s.whoRef.req.text : 'that player') + ' each manifest ' + some + ' from their hands');
        if (s.hand) return one((s.manifest ? 'manifest ' : 'cloak ') + some + ' from your hand');
        if (s.manifest && !s.mine && s.who !== 'you') return one((s.who === 'controllerOfIt' ? 'its controller' : 'that player') + ' manifests the top ' + many + ' of their library');
        return one((s.manifest ? 'manifest' : 'cloak') + ' the top ' + many + ' of ' + (s.who === 'you' ? 'your' : (s.who === 'targetOpponent' ? 'target opponent' : s.who === 'thatPlayer' ? 'that player' : 'target player') + "'s") + ' library');
      }
    case 'meld': return one('exile them, then meld them into ' + (s.type ? 'the other side of ~' : '~'));
    case 'emblem': return one(who(s.who ?? 'you', 'get', 'gets') + ' an emblem with "' + (s.abilities.length === 2 ? s.abilities.map((a) => a.span.text).join('" and "') : s.abilities.map((a) => a.span.text).join(' ')) + '"');
    case 'loseGame': return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' lose' : ' loses') + ' the game');
    case 'winGame': return one(PLAYER_WORDS[s.who] + (s.who === 'you' ? ' win' : ' wins') + ' the game');
    case 'playerRule': {
      const r = s.rule;
      if (r.k === 'loyaltyTwice') return one(ruleText(r).replace(/^Y/, 'y').replace('each turn', 'this turn'));
      if (r.k === 'extraLandDrops' && r.of !== undefined) return one('you may play ' + amountText(r.of) + ' additional lands this turn');
      if (r.k === 'extraLandDrops') return one(r.n === 1 ? 'you may play an additional land this turn' : 'you may play ' + r.n + ' additional lands this turn');
      if (r.k === 'tapMade' || r.k === 'tapBonus') return one('until end of turn, ' + ruleText(r).replace(/^[A-Z]/, (ch) => ch.toLowerCase()));
      if (r.k === 'spellsHave' && s.who !== 'you') return one(ruleText(r).replace(' you cast', ' ' + PLAYER_WORDS[s.who] + ' casts'));
      if (r.k === 'costChange') return one((s.dur === 'untilEOT' ? costChangeText(r, true) : costChangeText(r, false) + durText(s.dur)).replace(/^[A-Z]/, (ch) => ch.toLowerCase()));
      if (s.dur === 'theirNextTurn') return one("each opponent can't cast instant or sorcery spells during that player's next turn");
      const when = s.dur === 'untilEOT' ? ' this turn' : s.dur === 'untilTheirNextTurn' ? (s.who === 'thatPlayer' ? " until that player's next turn" : ' until their next turn') : durText(s.dur);
      if (r.k === 'lifeCantChange' && s.who !== 'you' && GROUP_WORDS[s.who] === undefined) return one(PLAYER_WORDS[s.who] + "'s life total can't change" + when);
      if (s.whoRef?.t === 'target' && s.whoRef.req.hitBySelf) return one(s.whoRef.req.text + ' ' + ruleText(r).replace(/^.*?can't/, "can't") + when);
      if (r.k === 'maxHandSize') return one((r.by === undefined ? 'you have no maximum hand size' : 'your maximum hand size is ' + (r.by < 0 ? 'reduced' : 'increased') + ' by ' + Math.abs(r.by)) + when);
      if (r.k === 'playerCant' && r.what === 'ignoreHexproof') return one('until end of turn, ' + hexproofSeen(r));
      if (r.k === 'playerCant') {
        const group = GROUP_WORDS[s.who];
        return one((s.who === 'you' ? 'you' : s.who === 'eachOpponent' ? 'your opponents' : group !== undefined ? 'players' : PLAYER_WORDS[s.who]) + ' ' + playerCantText(r, group === undefined).replace(/^gain /, s.who === 'you' || s.who === 'eachOpponent' || group !== undefined ? 'gain ' : 'gains ') + when);
      }
      if (r.k === 'castFrom') {
        const said = ruleText(r).replace(/^Once each turn, you may play/, 'you may play').replace(/^Once each turn, you/, 'you').replace(/^[A-Z]/, (ch) => ch.toLowerCase());
        return one((s.dur === 'untilEOT' ? 'until end of turn' : durText(s.dur).trim()) + ', ' + said);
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
      // "If you don't put the card into your hand, you may put it into your graveyard": the card looked at, on top still (grammar/effect.ts notTaken, aside.ts notPutMay).
      const [left] = s.then.steps;
      if (left?.op === 'may' && !s.otherwise && left.body.steps.length === 1) {
        const [put] = left.body.steps;
        const goes = put?.op === 'putRest' && put.hits ? put.to : put?.op === 'move' && put.what.t === 'top' ? (put.to === 'library' ? 'bottom' : put.to) : undefined;
        const from = c.c === 'stillThere' ? 'onto the battlefield' : c.c === 'not' && c.cond.c === 'result' && c.cond.of === 'returned' && put?.op === 'move' ? 'into your hand' : undefined;
        if (goes !== undefined && from !== undefined) return one("if you don't put it " + from + ', you may put it ' + (goes === 'bottom' ? 'on the bottom of your library' : 'into your ' + goes));
      }
      if (c.c === 'targeted' && s.otherwise) return one(chainText(s.then.steps).replace('up to one ', '') + ', or ' + chainText(s.otherwise.steps));
      // "Sacrifice it. When you do, ..." of a state trigger (settleDesignations.ts).
      if (c.c === 'couldNot' && s.then.steps.length === 0 && s.otherwise) return one('if you do, ' + chainText(s.otherwise.steps));
      const cond = conditionText(s.cond);
      // "Sacrifice it unless {U} was spent to cast it": where "if not" has no words of its own.
      if (cond.startsWith('not ') && !s.otherwise) return one(chainText(then) + ' unless ' + cond.slice(4));
      return one('if ' + cond + ', ' + chainText(then) + (s.otherwise ? '. Otherwise, ' + chainText(s.otherwise.steps) : ''));
    }
  }
}

function modalHead(s: Extract<StepIR, { op: 'modal' }>): string {
  if (s.worth) return 'choose up to ' + (NUMBER_NAMES[s.max] ?? String(s.max)) + ' {P} worth of modes.';
  const n = s.modes.length;
  const how = s.upToX ? 'up to that many' : s.min === 1 && s.max === 1 ? 'one' : s.min === 2 && s.max === 2 ? 'two' : s.min === 3 && s.max === 3 ? 'three' : s.repeat && s.min === s.max ? NUMBER_NAMES[s.max] ?? String(s.max)
    : s.min === 1 && s.max === 2 && n === 2 ? 'one or both' : s.min === 1 && s.max === n ? 'one or more'
      : s.min === 0 && s.max < n ? 'up to ' + (['one', 'two', 'three'][s.max - 1] ?? s.max) : 'any number';
  if (s.costs) return 'choose ' + how + ' and pay the additional cost.' + (s.freeIf ? ' If ' + conditionText(s.freeIf) + ', cast it without paying the additional cost.' : '');
  return (s.orNone ? 'you may ' : '') + 'choose ' + how + (s.random ? ' at random' : '') + (s.choosesIf ? ' (if ' + conditionText(s.choosesIf) + ', you choose instead)' : '') + (s.unchosenEver ? " that hasn't been chosen" : s.unchosenThisTurn ? " that hasn't been chosen this turn" : '') + ' —';
}

/** The rules whose reader (grammar/playerRules.ts) takes "during your turn" after them. */
/** "7 or less life", "less than 7 life". */
const LIFE_IS = { '<=': (n) => n + ' or less life', '>=': (n) => n + ' or more life', '<': (n) => 'less than ' + n + ' life', '>': (n) => 'more than ' + n + ' life', '=': (n) => 'exactly ' + n + ' life', '!=': (n) => 'a life total other than ' + n } satisfies Record<string, (n: number) => string>;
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
  if (power !== null && toughness !== null && JSON.stringify(power) !== JSON.stringify(toughness)) return "~'s power is equal to " + quantityText(q) + ' and its toughness is equal to ' + quantityText(toughness);
  const what = power !== null && toughness !== null ? "~'s power and toughness are each" : power !== null ? "~'s power is" : "~'s toughness is";
  return what + ' equal to ' + quantityText(q);
}

function whileText(a: Extract<AbilityIR, { kind: 'static' }>): string {
  if (!a.cond) return '';
  if (a.cond.c === 'yourTurn' && a.mods.length > 0 && a.mods.every((m) => 'rule' in m && DURING_YOUR_TURN.has(m.rule.k))) return ' during your turn';
  return (' as long as ' + conditionText(a.cond)).replace(/^ as long as not /, ' unless ');
}

/** Connive (CR 701.50a) is written as its parts (grammar/keywordsMore.ts): said as the one action it is. */
function conniving(steps: readonly StepIR[]): readonly StepIR[] {
  const at = steps.findIndex((s) => s.op === 'acted' && s.act === 'connives');
  const [draw, discard, counters] = steps.slice(at - 3, at);
  if (at < 3 || draw?.op !== 'draw' || discard?.op !== 'discard' || counters?.op !== 'counters') return steps;
  return [...steps.slice(0, at - 3), { op: 'acted', what: counters.on.t === 'target' && counters.on.i > -1 && JSON.stringify(steps.slice(0, at - 3)).includes(JSON.stringify(counters.on)) ? { t: 'it' } : counters.on, act: 'connives', ...(draw.n === 1 ? {} : { times: draw.n }) } as StepIR, ...conniving(steps.slice(at + 1))];
}

/** Steps in one sentence, joined by ", then", without a capital or a full stop. */
/** A target an earlier instruction named, given away or watched by a later one: "that creature", not its whole description again. */
function namedAgain(all: readonly StepIR[]): StepIR[] {
  return all.map((s, i): StepIR => {
    const what = s.op === 'replace' || s.op === 'control' ? s.what : undefined;
    if (what?.t !== 'target' || !JSON.stringify(all.slice(0, i)).includes(JSON.stringify(what))) return s;
    return { ...s, what: { t: 'it', noun: what.req.filter?.types?.join() === 'creature' ? 'creature' : 'permanent' } } as StepIR;
  });
}

export function chainText(all: readonly StepIR[]): string {
  const steps = conniving(namedAgain(all));
  const parts: string[] = [];
  let many = false;
  for (let i = 0; i < steps.length;) {
    const r = stepText(steps[i] as StepIR, steps[i + 1], steps[i + 2]);
    if (r.text !== '') parts.push(ofExiled(many ? saidOfMany(r.text) : r.text, steps[i - 1]));
    many = actsOnMany(steps[i] as StepIR, many);
    i += r.used;
  }
  return parts.join(', then ');
}

/** "Creatures you control get +X/+0, where X is that card's mana value": the card exiled just before, not each creature's own. */
const ofExiled = (text: string, before: StepIR | undefined): string =>
  (before?.op === 'exile' && before.what.t === 'target' && before.what.req.filter?.zone === 'graveyard' && /^each /.test(text) ? text.replace(/, where X is its (mana value|power|toughness)$/, ", where X is that card's $1") : text);

/** "~ deals 2 damage to target creature. That creature deals ...": the one damaged, for "it deals" would be the one that dealt it (settleItself.ts settleDealer). */
const damagedDeals = (text: string, s: StepIR, before: StepIR | undefined): string =>
  (s.op === 'damage' && s.from?.t === 'it' && before?.op === 'damage' && !before.withNext
    ? text.replace(/^it deals/, 'that ' + (before.to.t === 'target' && before.to.req.filter?.types?.join() === 'creature' ? 'creature' : 'permanent') + ' deals') : text);

/** An effect: one sentence per step, "If you do" after a may. */
export function effectText(e: EffectIR, ofMany = false): string {
  const from = e.steps.findIndex((s) => s.op === 'side');
  if (from >= 0) {
    // "Each friend draws a card. Each foe loses 2 life."
    const next = e.steps.findIndex((s, i) => i > from && s.op === 'side');
    const mine = e.steps.slice(from + 1, next < 0 ? undefined : next);
    const of = (e.steps[from] as Extract<StepIR, { op: 'side' }>).of;
    const said = effectText({ steps: mine });
    return [effectText({ steps: e.steps.slice(0, from) }), of ? said.replace(/For each player, that player /g, 'Each player ').replace(/\b([Ee])ach player\b/g, '$1ach ' + of) : said, next < 0 ? '' : effectText({ steps: e.steps.slice(next) })].filter((x) => x !== '').join(' ');
  }
  const sentences: string[] = [];
  let many = ofMany;
  const steps = conniving(namedAgain(e.steps));
  for (let i = 0; i < steps.length;) {
    const s = steps[i] as StepIR;
    const r = stepText(s, steps[i + 1], steps[i + 2]);
    // Unread words are kept exactly as written, capitals included.
    let text = s.op === 'manual' ? r.text : cap(damagedDeals(ofExiled(many ? saidOfMany(r.text) : r.text, steps[i - 1]), s, steps[i - 1]));
    many = actsOnMany(s, many);
    if (text !== '') sentences.push(text);
    i += r.used;
  }
  let out = sentences.map((x) => (x.endsWith('—') || x.includes('\n•') ? x : x + '.')).join(' ').replace(/\.\./g, '.');
  // Cards of a library put into a hand were not in it before: "you put a card into your hand this way" (CR 608.2c).
  const puts = (s: StepIR): boolean => (s.op === 'dig' && s.to === 'hand') || (s.op === 'move' && s.to === 'hand' && s.what.t === 'result' && s.what.of === 'milled') || (s.op === 'may' && s.body.steps.some(puts));
  if (steps.some(puts) && !steps.some((s) => s.op === 'returnToHand')) {
    out = out.replace(/\b([Uu]nless|[Ii]f) (an? [^.,]*?) (was|wasn't) returned to its owner's hand this way/g, (_, w: string, what: string, was: string) => w + ' you ' + (was === 'was' ? 'put ' : "didn't put ") + what.replace(/ (permanent|card)$/, '') + ' card' + ' into your hand this way');
  }
  // "Put all land cards from among them onto the battlefield ... untap those lands": as many as there were.
  if (steps.some((s) => s.op === 'dig' && s.all)) out = out.replace(/\buntap it\b/, 'untap them');
  // What an opponent keeps you from casting is one of the cards the exiling stopped at; the rest are the others.
  const until = steps.flatMap((s) => (s.op === 'exileEach' && s.until && s.total === undefined ? [s.until] : []))[0];
  if (until && steps.some((s) => s.op === 'keepOut')) out = out.replace('one of the cards that stopped it', article(filterText(until)) + ' exiled this way').replace('from among them', 'from among the other cards exiled this way');
  return out;
}

// ---------------------------------------------------------------------------------------------
// Costs, triggers, conditions, statics
// ---------------------------------------------------------------------------------------------

/** "exile any number of blue cards from your hand": what is given up one by one to pay less. */
function anyNumberGiven(p: CostPart): string {
  if (p.k === 'removeCounters') return 'remove any number of ' + p.kind + ' counters from among ' + filterText(p.among ?? {}, true);
  if (!('what' in p) || p.what.t !== 'choose') return costPartText(p);
  const hand = p.what.filter.zone === 'hand';
  return (p.k === 'tapOther' ? 'tap' : p.k) + ' any number of ' + filterText(p.what.filter, true) + (hand ? ' from your hand' : '');
}

const ALIKE_TEXT = { cardType: ' that share a card type', creatureType: ' that share a creature type', color: ' that share a color', name: ' with the same name', names: ' with different names' };
/** A part about its own source or about things that are chosen: the permanent that gives the ability is said before. */
type OwnPart<T> = T extends { what: Selection } ? Omit<T, 'what'> & { what: Exclude<Selection, { t: 'giver' | 'host' }> } : T;
function costPartText(p: CostPart): string {
  if ('what' in p && p.what?.t === 'giver') return 'Sacrifice the permanent that gives this ability';
  if ('what' in p && p.what?.t === 'host') return (p.k === 'tapOther' ? 'Tap' : 'Sacrifice') + ' the permanent ~ is attached to';
  if (p.k === 'unattach' && p.giver) return 'Unattach the permanent that gives this ability';
  return costPartWords(p as OwnPart<CostPart>) + ('alike' in p && p.alike && p.alike !== 'yard' && !p.orYard ? ALIKE_TEXT[p.alike] : '');
}

/** "Cast red spells from among them", "play one of them": a leave of so many cards, or of a kind. */
function narrowText(s: { only?: ObjectFilter; uses?: number }, verb: string, those: string): string {
  if (!s.only) return verb + (s.uses === 1 ? ' one of ' : ' up to ' + s.uses + ' of ') + those;
  const f = { ...s.only, zone: 'stack' as const };
  return verb + ' ' + (s.uses === 1 ? article(filterText(f)) : filterText(f, true)) + ' from among ' + those;
}

function costPartWords(p: OwnPart<CostPart>): string {
  switch (p.k) {
    case 'sacrifice':
      if (p.what.t !== 'self' && p.what.filter.anyOf?.some((f) => f.token === true) && p.what.filter.anyOf.some((f) => f.types?.includes('enchantment'))) return 'sacrifice an artifact, enchantment, or token';
      if (p.what.t !== 'self' && p.n === 1 && p.what.filter.anyOf && Object.keys(p.what.filter).every((k) => k === 'anyOf' || k === 'other')) return 'sacrifice ' + (p.what.filter.other ? 'another ' + list(p.what.filter.anyOf.map((f) => filterText(f)), 'or') : list(p.what.filter.anyOf.map((f) => (f.other ? filterText(f) : aFilter(f))), 'or'));
      if (p.some && p.what.t === 'choose') return 'sacrifice one or more ' + filterText(p.what.filter, true);
      return 'sacrifice ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n));
    case 'toLibrary':
      if (p.bottom) return 'put ' + (p.what.t === 'self' ? '~' + (p.from ? ' from your ' + p.from : '') : choose(p.what.filter, p.n)) + (p.what.t === 'self' && !p.from ? " on the bottom of its owner's library" : ' on the bottom of your library');
      return 'put a card from your hand on top of your library';
    case 'discard': return p.random ? 'discard ' + (p.n === 1 ? 'a card' : amountText(p.n) + ' cards') + ' at random' : p.what.t === 'choose' && p.what.filter.namedAsSelf ? 'discard another card named ~' : p.all ? 'discard your hand' : p.what.t === 'self' ? 'discard ~' : 'discard ' + (p.n === 1 ? article(filterText({ ...p.what.t === 'choose' ? p.what.filter : {}, zone: undefined } as ObjectFilter)) : amountText(p.n) + ' ' + filterText({ ...(p.what.t === 'choose' ? p.what.filter : {}), zone: undefined } as ObjectFilter, true));
    case 'exile':
      if (p.totalMana !== undefined) return 'collect evidence ' + p.totalMana;
      if (p.orYours && p.what.t === 'choose') return 'behold ' + aFilter({ ...p.what.filter, zone: undefined } as ObjectFilter) + ' and exile it';
      if (p.top && p.what.t === 'choose') return 'exile the top ' + (typeof p.n === 'number' && p.n > 1 ? amountText(p.n) + ' ' : '') + cardWords({ ...p.what.filter, zone: undefined } as ObjectFilter, typeof p.n === 'number' && p.n > 1) + ' of your graveyard';
      if (p.orMore && !p.orYard && p.what.t === 'choose') return 'exile ' + amountText(p.n) + ' or more ' + filterText(p.what.filter, true);
      if (p.some && p.what.t === 'choose') return 'exile one or more ' + filterText(p.what.filter, true);
      if (p.what.t !== 'self' && p.what.filter.anyOf?.some((f) => f.allTypes)) return 'exile ' + amountText(p.n as number) + (p.what.filter.other ? ' other' : '') + ' artifact creatures and/or Vehicles you control';
      if (p.alike === 'cardType') return 'exile two that share a card type from among permanents you control and cards in your graveyard';
      if (p.orYard && p.what.t === 'choose') return 'exile ' + (p.orMore ? (p.n === 1 ? 'one' : amountText(p.n)) + ' or more ' + filterText({ ...p.what.filter, other: undefined }, true) : p.n === 1 ? aFilter({ ...p.what.filter, other: undefined }) : amountText(p.n) + ' ' + filterText({ ...p.what.filter, other: undefined }, true)) + ' from among permanents you control and cards in your graveyard';
      if (p.alike === 'yard' && p.what.t === 'choose') return 'exile ' + amountText(p.n) + ' ' + cardWords({ ...p.what.filter, zone: undefined } as ObjectFilter, true) + ' from a single graveyard';
      return 'exile ' + (p.what.t === 'self' ? '~' + (p.from ? ' from your ' + p.from : '') : choose(p.what.filter, p.n));
    case 'toGraveyard':
      if (p.opponents) return p.n === 1 ? "put a card an opponent owns from exile into that player's graveyard" : 'put ' + amountText(p.n) + " cards your opponents own from exile into their owners' graveyards";
      return 'put ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n)) + " into its owner's graveyard";
    case 'returnToHand': return 'return ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n)) + " to its owner's hand";
    case 'reveal': return p.all ? 'reveal your hand' : p.what.t === 'self' ? 'reveal ~' + (p.from ? ' from your hand' : '') : p.orYours ? 'behold ' + (p.n === 1 ? aFilter(p.what.filter) : choose(p.what.filter, p.n)) : 'reveal ' + choose({ ...p.what.filter, zone: 'hand', controller: 'you' }, p.n);
    case 'untapOther': return 'untap ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n));
    case 'tapOther':
      // Crew (CR 702.122a).
      if (p.totalPower !== undefined) return 'tap any number of ' + (p.saddle || (p.what.t === 'choose' && p.what.filter.other) ? 'other ' : '') + 'untapped creatures you control with total power ' + p.totalPower + ' or more';
      return 'tap ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n));
    case 'life': return typeof p.n === 'object' && !('x' in p.n) ? 'pay life equal to ' + quantityText(p.n) : 'pay ' + amountText(p.n) + ' life';
    case 'removeCounters':
      if (p.all || p.some) return 'remove ' + (p.all ? 'all ' : 'one or more ') + (p.kind === '*' ? '' : p.kind + ' ') + 'counters from ' + (p.among ? 'among ' + filterText(p.among, true) : '~');
      return 'remove ' + (p.n === 1 ? 'a' : amountText(p.n)) + ' ' + (p.kind === '*' ? '' : p.kind + ' ') + (p.n === 1 ? 'counter' : 'counters') + ' from ' + (p.among ? (p.one ? aFilter(p.among) : 'among ' + filterText(p.among, true)) : '~');
    case 'counterOn': return 'put ' + (p.counter?.n === 1 ? 'a ' : (typeof p.counter?.n === 'object' ? 'X' : p.counter?.n ?? 0) + ' ') + (p.counter?.kind ?? '') + (p.counter?.n === 1 ? ' counter' : ' counters') + ' on ' + (p.what.t === 'self' ? '~' : choose(p.what.filter, p.n));
    case 'putCounters': return 'put ' + (p.n === 1 ? 'a' : amountText(p.n)) + ' ' + p.kind + ' ' + (p.n === 1 ? 'counter' : 'counters') + ' on ~';
    case 'energy': return typeof p.n === 'object' && !('x' in p.n) ? 'pay an amount of {E} equal to ' + quantityText(p.n) : 'pay ' + (typeof p.n === 'number' && p.n <= 5 ? '{E}'.repeat(p.n) : amountText(p.n) + ' {E}');
    case 'givesLife': return 'have ' + (p.who === 'others' ? 'each other player' : p.who === 'anOpponent' ? 'an opponent' : 'player ' + (p.who.seat + 1)) + ' gain ' + amountText(p.n) + ' life';
    case 'exert': return 'exert ~';
    case 'unattach': return 'unattach ~';
    case 'mill':
      if (p.exile) return 'exile the top ' + (p.n === 1 ? 'card' : amountText(p.n) + ' cards') + ' of your library';
      return 'mill ' + (p.n === 1 ? 'a card' : amountText(p.n) + ' cards');
    case 'unread': return p.text;
  }
}

function choose(f: ObjectFilter, n: Quantity): string {
  if ((f.other || ownWords(f)) && n === 1) return filterText(f);
  // (A count of the same things: all there are.)
  if (typeof n === 'object' && 'count' in n) return 'all ' + filterText(n.count, true);
  return n === 1 ? article(filterText(f)) : amountText(n) + ' ' + filterText(f, true);
}

/** What a payment inside an effect is of: "{2}", "any amount of {R}". */
export const payText = (s: { cost: CostIR; xIn?: Color; least?: 1; x?: Quantity; ownMana?: true }): string => (s.ownMana ? 'its mana cost' : s.cost.parts.length === 1 && !s.cost.mana?.length && s.x === undefined && s.cost.parts.some((p) => p.k === 'life' && typeof p.n === 'object' && 'x' in p.n) ? 'any amount of life' : s.cost.parts.some((p) => p.k === 'energy' && typeof p.n === 'object' && 'x' in p.n) ? (s.least ? 'one or more {E}' : 'any amount of {E}') : s.xIn ? 'any amount of {' + s.xIn + '}' : costText(s.cost).replace(/^((?:\{[^}]+\})+), Pay (\d+ life)$/, '$1 and $2'));

/** The question whether to pay it: "Pay {2}?", but "Discard a card?" and "Pay 3 life?" say it already. */
export const payQuestion = (cost: string): string => (cost === 'nothing' ? 'Pay {0}' : /^(?:\{|any )/.test(cost) ? 'Pay ' + cost : cap(cost)) + '?';

/** What mana a permission to cast takes (CR 609.4b). */
const attackTurnsWords = (k: { with: ObjectFilter; n: number }): string => (k.with.nameIsSelf ? '~' : k.n === 1 ? aFilter(k.with) : k.n + ' or more ' + filterText(k.with, true));
const anyManaWords = (any: true | 'color' | undefined): string => (any === 'color' ? 'you may spend mana as though it were mana of any color to cast' : 'mana of any type can be spent to cast');

/** The mana of a cost, apart from the part of it that is a waterbend cost (CostIR waterbend). */
function apartFromWaterbend(c: CostIR): { plain: CostSymbol[]; bend: CostSymbol[] } {
  let plain = [...(c.mana ?? [])];
  const bend: CostSymbol[] = [];
  for (const s of c.waterbend ?? []) {
    const same = plain.map((m) => JSON.stringify(m)).lastIndexOf(JSON.stringify(s));
    if (same >= 0) { bend.push(...plain.splice(same, 1)); continue; }
    if (s.kind !== 'generic') continue;
    // One amount by now, or less than was printed (CR 601.2f): as much of it as there is.
    let left = s.n;
    plain = plain.flatMap((m): CostSymbol[] => {
      if (m.kind !== 'generic' || left === 0) return [m];
      const taken = Math.min(m.n, left);
      left -= taken;
      return m.n > taken ? [{ ...m, n: m.n - taken }] : [];
    });
    if (left < s.n) bend.push({ kind: 'generic', n: s.n - left });
  }
  return { plain, bend };
}

/** " Spend only black mana on X." */
const onlyText = (o: NonNullable<CostIR['only']>): string => (o.chosenColor ? ' Spend only mana of the chosen color to activate this ability.' : ' Spend only ' + (o.colors ?? []).map((c) => COLOR_NAMES[c]).join(' and/or ') + ' mana on X.');

const MADE_BY: Record<MadeOnly, string> = { creature: 'creatures', basicLand: 'basic lands', treasure: 'Treasures' };
export function costText(c: CostIR): string {
  const parts: string[] = [];
  // "{2}, Waterbend {3}": only that part of the mana may be paid by tapping (CR 701.67a).
  const { plain, bend } = apartFromWaterbend(c);
  if (plain.length > 0) parts.push(plain.map(symbolText).join(''));
  if (bend.length > 0) parts.push('Waterbend ' + bend.map(symbolText).join(''));
  if (c.mana && plain.length + bend.length === 0) parts.push('{0}');
  if (c.madeOnly) parts[parts.length - 1] += ' (only mana produced by ' + MADE_BY[c.madeOnly] + ')';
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
  const words = triggerWords(w, plainTriggerText, { filterText, aFilter, article });
  // "enchanted player", "the monarch" in place of "a player" (TriggerIR.player).
  if (w.player === undefined) return words;
  const name = w.player === 'monarch' ? 'the monarch' : w.player === 'attachedController' ? "the enchanted permanent's controller" : w.player === 'chosen' ? 'the chosen player' : w.player === 'eitherChosen' ? 'one of the chosen players' : 'enchanted player';
  // "Whenever a creature enchanted player controls enters".
  if (w.ev === 'enters' || w.ev === 'dies') return words.replace(/ (?=(?:enters|dies)\b)/, ' ' + name + ' controls ');
  return w.ev === 'step' ? words.replace(' of each ', ' of ' + name + "'s ") : words.replace(/\ba player\b/, name);
}

/** Who is attacked (TriggerIR.defender), in words. */
const ATTACKED: Record<NonNullable<TriggerIR['defender']>, string> = {
  you: 'you', notYou: 'one of your opponents', player: 'a player', youOrYours: 'you or a planeswalker you control', yours: 'a planeswalker you control',
  notYouOrTheirs: 'one of your opponents or a planeswalker an opponent controls', enchanted: 'enchanted player', enchantedOrTheirs: 'enchanted player or a planeswalker they control',
};

function plainTriggerText(w: TriggerIR): string {
  // "Whenever ~ attacks while saddled" (CR 702.171b).
  if (w.filter?.designation === 'saddled' && w.filter.nameIsSelf) { const { designation: _d, ...mount } = w.filter; return plainTriggerText({ ...w, filter: mount }) + ' while saddled'; }
  const f = w.filter;
  const subject = w.subject === 'attached' ? 'the permanent this is attached to' : w.oneOrMore && f ? 'one or more ' + filterText(f, true) : f ? aFilter(f) : '~';
  const whoseP = w.whose === 'opponent' ? 'an opponent' : w.whose === 'each' ? 'a player' : 'you';
  switch (w.ev) {
    case 'enters': return (f?.nameIsSelf ? 'When ' : 'Whenever ') + subject + ' enters' + (w.untapped ? ' untapped' : w.tapped ? ' tapped' : '') + (w.during ? ' during the ' + w.during.map((x) => (x === 'declareAttackers' ? 'declare attackers' : 'declare blockers')).join(' or ') + ' step' : '');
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
      if (w.oneOrMore && f?.commander && f.owner === 'you') return 'Whenever you attack with your commander';
      return 'Whenever ' + subject + (w.oneOrMore ? ' attack' : ' attacks') + (w.nth === 1 ? ' for the first time each turn' : '') + (w.alone ? ' alone' : '') + (w.defenderHas ? ' a player who controls ' + w.defenderHas.n[1] + ' or more ' + filterText(w.defenderHas.filter, true) : w.defenderIs ? (w.defenderIs === 'moreLife' ? ' a player who has more life than you' : w.defenderIs === 'initiative' ? ' the player who has the initiative' : w.defenderIs === 'monarch' ? ' the monarch' : ' the player with the most life or tied for most life') : w.defender ? ' ' + ATTACKED[w.defender] : '');
    case 'unblocked': return 'Whenever ' + subject + (w.oneOrMore ? ' attack' : ' attacks') + (w.defender ? ' ' + ATTACKED[w.defender] : '') + (w.oneOrMore ? " and aren't blocked" : " and isn't blocked");
    case 'blocks': return 'Whenever ' + subject + ' blocks' + (w.opposing ? ' ' + aFilter(w.opposing) : '') + (w.alone ? ' alone' : '');
    case 'dealsDamage':
      return 'Whenever ' + subject + ' deals ' + (w.combat ? 'combat damage' : 'damage') + (w.victim ? ' to ' + aFilter(w.victim) : w.of === 'thatPlayer' ? ' to that player' : w.whose === 'each' ? ' to a player' : w.whose === 'opponent' ? ' to an opponent' : w.whose === 'your' ? ' to you' : '') + (w.hurtHas ? ' who controls more lands than you' : '');
    case 'dealtDamage': return 'Whenever ' + subject + ' is dealt damage';
    case 'becomesTarget': {
      const by = w.whose === 'opponent' ? ' an opponent controls' : w.whose === 'your' ? ' you control' : '';
      // Once for each spell or ability, told from its side.
      if (w.oneOrMore) return 'Whenever ' + (w.byActivated ? 'an activated ability' : 'a spell or ability') + by + ' targets ' + (f ? (w.byActivated ? 'one or more ' + filterText(f, true) : aFilter(f)) : 'something');
      const nth = w.nth !== undefined ? ' for the ' + (['first', 'second', 'third', 'fourth', 'fifth'][w.nth - 1] ?? w.nth + 'th') + ' time each turn' : '';
      return 'Whenever ' + (w.you === 'only' ? 'you become' : (w.you ? 'you or ' : '') + subject + ' becomes') + ' the target of a spell' + (w.bySpell ? '' : ' or ability') + by + nth;
    }
    case 'becomesBlocked': return 'Whenever ' + subject + ' becomes blocked' + (w.opposing ? ' by ' + aFilter(w.opposing) : '');
    case 'untapped': return 'Whenever ' + subject + ' becomes untapped';
    case 'unattached': return 'Whenever ' + subject + ' becomes unattached from a permanent';
    case 'transforms': return 'Whenever ' + subject + ' transforms' + (w.toBack ? ' to its back face' : '');
    case 'exerted': return (f?.nameIsSelf ? 'When you exert ' : 'Whenever you exert ') + subject;
    case 'enlists': return 'Whenever ' + subject + ' enlists a creature';
    case 'turnedFaceUp': return 'When ' + subject + ' is turned face up';
    case 'explores': case 'connives': case 'mutates': return 'Whenever ' + subject + ' ' + w.ev;
    case 'exploits': return 'Whenever ' + subject + ' exploits a creature';
    case 'dayNight': return 'Whenever ' + (w.becomes === undefined ? 'day becomes night or night becomes day' : w.becomes === 'day' ? 'night becomes day' : 'day becomes night');
    case 'revealsDrawn': return 'Whenever you reveal ' + subject + ' this way';
    case 'miracle': return 'When ' + subject + ' is revealed for its miracle';
    case 'spellBuried': return 'When ~ is put into a graveyard after resolving';
    case 'madness': return 'When ' + subject + ' is exiled by its madness';
    case 'becomesPlotted': return 'When ' + subject + ' becomes plotted';
    case 'becomesMonstrous': return 'When ' + subject + ' becomes monstrous';
    case 'chapterResolved': return 'Whenever the final chapter ability of a Saga you control resolves';
    case 'tapped': return 'Whenever ' + subject + ' becomes tapped' + (w.nth === 1 ? ' for the first time each turn' : '');
    case 'crewed': return 'Whenever ' + subject + ' becomes crewed' + (w.more?.time ? ' for the first time each turn' : '') + (w.more?.crewers ? ', if it was crewed by ' + (w.more.crewers[0] === '=' ? 'exactly ' + w.more.crewers[1] : w.more.crewers[1] + ' or more') + ' creatures' : '');
    case 'unlocks': return w.full ? 'Whenever you fully unlock a Room' : f?.nameIsSelf ? 'When you unlock this door' : 'Whenever you unlock a door';
    case 'losesControl': return 'When you lose control of ~';
    case 'entryTriggers': return 'Whenever entering causes a triggered ability of ' + subject + ' to trigger';
    case 'attackTriggers': return 'Whenever an attacking ability of a creature you control triggers';
    case 'cast':
      if (f?.nameIsSelf) return 'When you cast ~' + (w.mode === undefined ? '' : ' with its ' + (['first', 'second', 'third', 'fourth'][w.mode] ?? w.mode + 1 + 'th') + ' mode');
      if (w.nth !== undefined) return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'cast your ' : 'casts their ') + (['first', 'second', 'third', 'fourth'][w.nth - 1] ?? 'first') + ' ' + filterText({ ...(f ?? {}), zone: 'stack' }) + ' each turn';
      return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'cast' : 'casts') + ' ' + (f ? article(filterText({ ...f, zone: 'stack' })) : 'a spell') + (w.aimed ? ' with one or more targets' : '') + (w.targets ? ' that targets ' + aFilter(w.targets) : '') + (w.targeting ? ' that targets ' + (w.targeting.nameIsSelf ? '~' : article(filterText(w.targeting))) : '') + (w.notOwned ? " they don't own" : '') + (w.notFromHand ? ' from anywhere other than ' + (w.whose === 'your' ? 'your' : 'their') + ' hand' : '');
    case 'mills': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'mill' : 'mills') + (w.oneOrMore ? ' one or more ' + filterText({ ...(f ?? {}), zone: 'library' }, true) : ' ' + article(filterText({ ...(f ?? {}), zone: 'library' })));
    case 'collectsEvidence': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'collect evidence' : 'collects evidence');
    case 'foretells': return 'Whenever ' + whoseP + (w.whose === 'your' ? ' foretell' : ' foretells') + ' a card';
    case 'bends': return 'Whenever ' + whoseP + ' waterbend, earthbend, firebend, or airbend';
    case 'scries': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'scry or surveil' : 'scries or surveils');
    case 'proliferates': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'proliferate' : 'proliferates');
    case 'draws': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'draw' : 'draws') + ' a card';
    case 'gainsLife': return 'Whenever ' + whoseP + ' ' + (w.whose === 'your' ? 'gain' : 'gains') + ' life';
    case 'step': {
      if (w.step === 'beginCombat') return w.whose === 'your' ? 'At the beginning of combat on your turn' : w.whose === 'opponent' ? "At the beginning of combat on each opponent's turn" : 'At the beginning of each combat';
      if (w.step === 'endCombat') return 'At the end of combat' + (w.whose === 'your' ? ' on your turn' : '');
      const whose = w.whose === 'your' ? 'your' : w.whose === 'opponent' ? "each opponent's" : 'each';
      return 'At the beginning of ' + whose + ' ' + (STEP_WORDS[w.step as Step] ?? String(w.step));
    }
    case 'state': return 'When ' + (w.cond ? conditionText(w.cond) : 'a state is true');
    case 'completesDungeon': return 'Whenever ' + whoseP + (w.whose === 'your' ? ' complete' : ' completes') + ' a dungeon';
    case 'ringTempts': return 'Whenever the Ring tempts you';
    case 'becomesMonarch': return 'Whenever ' + whoseP + (w.whose === 'your' ? ' become' : ' becomes') + ' the monarch';
    default: return 'Whenever ' + subject + ' ' + w.ev;
  }
}

export function conditionText(c: ConditionIR): string {
  switch (c.c) {
    case 'controls': {
      const theirs = c.filter.controller === 'opponent';
      // "At least five other Mountains": other than the one the event was about.
      if (c.filter.notRef?.t === 'it' && c.filter.other && !c.n) { const { notRef: _n, other: _o, ...rest } = c.filter; return 'you control ' + aFilter(rest) + ' other than that permanent or ~'; }
      const named: ObjectFilter = c.filter.notRef?.t === 'it' ? (({ notRef: _n, ...rest }) => ({ ...rest, other: true as const }))(c.filter) : c.filter;
      const f: ObjectFilter = theirs ? (({ controller: _c, ...rest }) => rest)(named) : named;
      const head = theirs ? 'an opponent controls ' : 'you control ';
      if (!theirs && !c.n && Object.keys(f).join() === 'commander') return 'you control a commander';
      if (!theirs && !c.n && f.commander && f.owner === 'you') return 'you control your commander';
      if (c.n && c.powers) return head + c.n[1] + ' or more ' + filterText(f, true) + ' with different powers';
      if (c.n?.[0] === '=' && !theirs) return head + 'exactly ' + amountText(c.n[1]) + ' ' + filterText(f, c.n[1] !== 1);
      // How many: all of theirs together, where "an opponent controls eight" would be one opponent's.
      if (c.n && theirs) return 'your opponents control ' + c.n[1] + (c.n[0] === '<=' ? ' or fewer ' : ' or more ') + filterText(f, true);
      if (c.n && f.controller === 'thatPlayer') { const { controller: _t, ...rest } = f; return 'that player controls ' + c.n[1] + (c.n[0] === '<=' ? ' or fewer ' : ' or more ') + filterText(rest, true); }
      if (c.n?.[0] === '=') return head + 'exactly ' + c.n[1] + ' ' + filterText(f, c.n[1] !== 1);
      if (c.n) return head + c.n[1] + (c.n[0] === '<=' ? ' or fewer ' : ' or more ') + filterText(f, true);
      return head + aFilter(f);
    }
    case 'prime': return quantityText(c.of) + ' is a prime number';
    case 'turnFact': return turnFactText(c.fact, refText, aFilter);
    case 'lastTurn': return lastTurnText(c);
    case 'happened': {
      const moreWords = happenedMoreText(c);
      if (moreWords !== null) return moreWords;
      const spell = c.what === 'noncreatureSpell' ? 'noncreature spell' : c.what === 'instantSorcerySpell' ? 'instant or sorcery spell' : 'spell';
      const more = c.n ? c.n[1] + (c.n[0] === '<=' ? ' or fewer ' : ' or more ') : null;
      switch (c.what) {
        case 'spell': case 'noncreatureSpell': case 'instantSorcerySpell':
          return (c.who === 'opponent' ? 'an opponent cast ' : "you've cast ") + (more !== null ? more + spell + 's' : article(spell)) + ' this turn';
        case 'lifeLost': return (c.who === 'opponent' ? 'an opponent' : c.who === 'thatPlayer' ? 'that player' : 'you') + ' lost ' + (more ?? '') + 'life this turn';
        case 'cardDiscarded': return (c.who === 'thatPlayer' ? 'that player' : c.who === 'anyone' ? 'a player' : 'you') + ' discarded a card this turn';
        case 'lifeGained': return (c.who === 'opponent' ? 'an opponent' : c.who === 'thatPlayer' ? 'that player' : 'you') + ' gained ' + (more !== null ? more : '') + 'life this turn';
        case 'void': return 'a nonland permanent left the battlefield this turn or a spell was warped this turn';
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
      if (c.hand) return 'your hand was discarded' + tail;
      if (c.share !== undefined) { const { share, ...plain } = c; return conditionText(plain).replace(' or more ', ' ').replace(/ (?=were )/, share === 'name' ? ' with the same name ' : ' that share ' + (share === 'color' ? 'a color ' : share === 'cardType' ? 'a card type ' : 'all their card types ')); }
      if (c.was) return 'it was ' + (Object.keys(c.filter ?? {}).join() === 'attacking' ? 'attacking' : aFilter(c.filter ?? {}));
      if (c.of === 'died') return (more !== null ? more + resultNoun('x', c.filter, true).replace(/ x$/, '') + ' died' : article(resultNoun('x', c.filter, false).replace(/ x$/, '')) + ' died') + tail;
      if (c.of === 'returned') return (more !== null ? more + resultNoun(c.of, c.filter, true).replace(' returned ', ' were returned ') : article(resultNoun(c.of, c.filter, false)).replace(' returned ', ' was returned ')) + tail;
      if (c.of === 'entered' && more === null && !c.filter) return 'you put a card onto the battlefield' + tail;
      if (c.of === 'entered') return 'you put ' + (more !== null ? more + resultNoun(c.of, c.filter, true) : article(resultNoun(c.of, c.filter, false))).replace(' put onto', ' onto') + tail;
      return more !== null ? more + resultNoun(c.of, c.filter, true).replace(/ (\S+)$/, ' were $1') + tail : article(resultNoun(c.of, c.filter, false)).replace(/ (\S+)$/, ' was $1') + tail;
    }
    case 'dealtThisWay': return (c.who === 'object' ? (c.filter ? aFilter(c.filter).replace(/ card$/, ' permanent') : 'a permanent') + ' was' : c.who === 'you' ? 'you were' : c.who === 'thatPlayer' ? 'that player was' : c.who === 'anOpponent' ? 'an opponent was' : 'a player was') + ' dealt ' + (c.n[1] === 1 ? '' : c.n[1] + ' or more ') + 'damage this way';
    case 'spentFrom': return 'you spent mana from ' + aFilter(c.filter) + (c.of === 'this' ? ' to activate this ability' : ' to cast it');
    case 'kicked': return '~ was kicked' + (c.by === undefined ? '' : ' with its ' + c.by + ' kicker');
    case 'playerChosen': return 'a player was chosen this way';
    case 'extraPaid': return "this spell's additional cost was paid";
    case 'gifted': return 'the gift was promised';
    case 'castHow': return 'firstSpell' in c ? "~ is the first spell you've cast this game" : 'namesake' in c ? "you've cast another spell named ~ this game" : 'controlled' in c ? 'you controlled ' + aFilter(c.controlled) + ' as you cast ~' : 'paid' in c ? (c.paid === 'own' ? "~'s alternative cost was paid" : "~'s " + c.paid + ' cost was paid') : 'yourMain' in c ? 'you cast ~ during your main phase' : 'foretold' in c ? '~ was foretold' : '~ was cast from ' + (c.from === 'exile' ? 'exile' : c.from === 'command' ? 'the command zone' : 'your ' + c.from);
    case 'haveLost': return c.n + ' or more players have lost the game';
    case 'completedDungeon': return "you've completed " + (c.name ?? 'a dungeon');
    case 'playerIs': return c.as === 'attackedYouLast' ? 'you attacked during your last turn' : c.as === 'initiative' ? 'you have the initiative' : c.as === 'monarch' ? "you're the monarch" : 'you have the most life or are tied for most life';
    case 'attackingPlayer': return "it's attacking " + (c.as === 'initiative' ? 'the player who has the initiative' : c.as === 'monarch' ? 'the monarch' : 'the player with the most life or tied for most life');
    case 'halfLife': return "a player's life total is less than or equal to half their starting life total";
    case 'ownAll': return c.type ? 'you both own and control ~ and ' + article(c.type) + ' named ' + c.names.join(', ') : 'you both own and control ' + c.names.join(', ') + ', and ~';
    case 'theirTurn': return "it's that player's turn";
    case 'opponentOfYou': return 'that player is your opponent';
    case 'spellTargets': return 'it targets ' + (Object.keys(c.filter).length === 0 ? 'a permanent' : article(filterText(c.filter))) + (c.player ? ' or player' : '');
    case 'dayNight': return c.is === 'neither' ? "it's neither day nor night" : "it's " + c.is;
    case 'designated': return c.as === 'enduringStory' ? 'you have an enduring story' : c.as === 'initiative' ? 'you have the initiative' : c.as === 'noMonarch' ? 'there is no monarch' : c.as === 'monarch' ? "you're the monarch" : "you have the city's blessing";
    case 'targeted': return 'a target was chosen';
    case 'controllerPoisoned': return c.n === undefined ? 'its controller is poisoned' : 'its controller has ' + c.n + ' or more poison counters';
    case 'commonColor': return COLOR_NAMES[c.color] + ' is the most common color among ' + filterText(c.among, true) + ' or is tied for most common';
    case 'topCard': return 'the top card of your ' + c.zone + ' is ' + (Object.keys(c.filter).join() === 'colors' ? (c.filter.colors ?? []).map((x) => COLOR_NAMES[x]).join(' or ') : aFilter(c.filter) + ' card');
    case 'castFromZone': return '~ was cast from a ' + c.zone;
    case 'escaped': return '~ escaped';
    case 'where': return c.is === 'battlefield' ? '~ is on the battlefield' : c.is === 'cameUnder' ? '~ came under your control this turn'
      : '~ is in your graveyard with ' + (c.directly ? 'a creature card directly' : c.n + ' or more creature cards') + ' above it';
    case 'sinceLastUpkeep': return '~ came under your control since the beginning of your last upkeep';
    case 'youCast': return c.anyone ? 'it was cast' : c.fromHand ? 'you cast it from your hand' : c.from ? 'you cast it from ' + (c.yours ? 'your ' : 'a ') + c.from : 'you cast it';
    case 'cameFrom': return 'it entered from ' + (c.yours ? 'your ' : 'a ') + c.zone;
    case 'someoneDid': return 'a player does';
    case 'couldNot': return c.they ? "the player can't" : "you can't";
    case 'nobodyChosen': return "you can't choose a player this way";
    case 'unpaid': return "they don't";
    case 'castThisWay': return 'you cast ' + (c.filter ? article(filterText({ ...c.filter, zone: 'stack' })) : 'a spell') + ' this way';
    case 'activatedTimes': return 'this ability has been activated ' + amountText(c.n) + ' or more times this turn';
    case 'stillThere': return 'that card is still where it was';
    case 'forPlayer': {
      const who = { anOpponent: 'an opponent', eachOpponent: 'each opponent', aPlayer: 'a player', eachPlayer: 'each player', defendingPlayer: 'defending player', thatPlayer: 'that player', activePlayer: 'attacking player', attachedController: "enchanted creature's controller" }[c.who];
      const k = c.cond;
      if (k.c === 'compare' && typeof k.a === 'object' && 'playerCounters' in k.a && k.b === 1) return who + (k.a.playerCounters === 'poison' ? ' is poisoned' : ' has ' + article(k.a.playerCounters + ' counter'));
      if (k.c === 'compare' && typeof k.a === 'object' && 'count' in k.a && k.a.count.controller === 'thatPlayer' && k.cmp === '>=' && typeof k.b === 'number') return who + ' controls ' + k.b + ' or more ' + filterText({ ...k.a.count, controller: undefined }, true);
      if (k.c === 'all' && k.conds[0]?.c === 'opponentOfYou') return who + ' is your opponent and ' + k.conds.slice(1).map((x) => conditionText({ ...c, cond: x }).replace(who + ' ', '')).join(' and ');
      if (k.c === 'any' && k.conds.every((x) => x.c === 'compare' && x.cmp === '=' && typeof x.a === 'object' && 'cards' in x.a && x.a.cards === 'hand')) return who + ' has exactly ' + k.conds.map((x) => (x.c === 'compare' ? String(x.b) : '')).join(' or ') + ' cards in hand';
      if (k.c === 'compare' && k.cmp === '=' && typeof k.a === 'object' && 'cards' in k.a && k.a.cards === 'hand' && k.a.of === 'thatPlayer' && typeof k.b === 'number') return who + ' has exactly ' + k.b + ' cards in hand';
      if (k.c === 'theirTurn') return "it's " + who + "'s turn";
      if (k.c === 'attackedYou') return who + ' attacked you this turn';
      if (k.c === 'not' && k.cond.c === 'attackedYou') return who + " didn't attack you this turn";
      if (k.c === 'not' && k.cond.c === 'theirTurn') return "it's not " + who + "'s turn";
      if (c.who === 'defendingPlayer' && k.c === 'not' && k.cond.c === 'opponentOfYou') return "you're the defending player";
      if (k.c === 'playerIs') return who + (k.as === 'attackedYouLast' ? ' attacked you during their last turn' : k.as === 'initiative' ? ' has the initiative' : k.as === 'monarch' ? ' is the monarch' : ' has the most life or is tied for most life');
      if (k.c === 'compare' && typeof k.a === 'object' && 'count' in k.a && k.a.count.controller === 'thatPlayer' && k.cmp === '=' && k.b === 0) return who + ' controls no ' + filterText({ ...k.a.count, controller: undefined }, true);
      if (k.c === 'happened' && k.who === 'thatPlayer' && k.n?.[0] === '>=' && (k.what === 'cardDrawn' || k.what === 'spell')) return who + (k.what === 'spell' ? ' cast ' : ' has drawn ') + k.n[1] + ' or more ' + (k.what === 'spell' ? 'spells' : 'cards') + ' this turn';
      if (k.c === 'compare' && typeof k.a === 'object' && typeof k.b === 'number' && (k.cmp === '<=' || k.cmp === '>=')) {
        if ('poison' in k.a) return who + ' has ' + k.b + (k.cmp === '<=' ? ' or fewer' : ' or more') + ' poison counters';
        if ('lifeOf' in k.a && k.a.lifeOf === 'thatPlayer') return who + ' has ' + LIFE_IS[k.cmp](k.b);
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
      const said = whoText(k, false);
      if (said.startsWith('who ')) return who + said.slice(3);
      return 'for ' + who + ', ' + conditionText(k);
    }
    case 'is': {
      if (c.filter.notPutByMe) return 'this did not put it there';
      if (c.filter.trait?.enteredYours) return 'it entered under your control';
      const f = c.filter;
      if (f.anyOf && (c.what.t === 'it' || c.what.t === 'equipped' || c.what.t === 'enchanted') && Object.keys(f).length === 1) return f.anyOf.map((g) => conditionText({ ...c, filter: g })).reduce((a, b) => a + ' or ' + b.replace(/^(?:it's|(?:enchanted|equipped) \w+ is) /, ''));
      const keys = Object.keys(f);
      if (keys.join() === 'power,toughness' && f.power?.[0] === '=' && f.toughness?.[0] === '=') return (c.what.t === 'self' ? '~' : c.what.t === 'it' ? 'it' : refText(c.what)) + ' is ' + f.power[1] + '/' + f.toughness[1];
      if (keys.join() === 'enteredThisTurn') return (c.what.t === 'self' ? '~' : c.what.t === 'it' ? 'it' : refText(c.what)) + ' entered the battlefield this turn';
      if (keys.join() === 'controller' && f.controller === 'you') return 'you control ' + (c.what.t === 'self' ? '~' : c.what.t === 'it' ? 'it' : refText(c.what));
      if (keys.join() === 'attackedThisTurn') return (c.what.t === 'self' ? '~' : c.what.t === 'it' ? 'it' : refText(c.what)) + ' attacked this turn';
      const only = (k: keyof ObjectFilter): boolean => keys.length === 1 && keys[0] === k;
      const has = only('keyword') ? KEYWORDS[f.keyword as keyof typeof KEYWORDS].name.toLowerCase()
        : only('power') && f.power ? 'power ' + f.power[1] + (CMP_WORDS[f.power[0]] ?? '')
        : only('toughness') && f.toughness ? 'toughness ' + f.toughness[1] + (CMP_WORDS[f.toughness[0]] ?? '')
        : only('manaValue') && f.manaValue ? 'mana value ' + f.manaValue[1] + (CMP_WORDS[f.manaValue[0]] ?? '') : null;
      const is = only('name') ? 'named ' + f.name : only('designation') ? (f.designation === 'ringBearer' ? 'a Ring-bearer' : String(f.designation)) : only('colors') && f.colors ? list(f.colors.map((c) => COLOR_NAMES[c]), 'or') : only('colorless') ? 'colorless' : only('tapped') ? (f.tapped ? 'tapped' : 'untapped') : only('attacking') ? 'attacking' : only('blocking') ? 'blocking' : only('token') && f.token ? 'a token' : only('commander') && f.commander ? 'a commander'
        : only('supertypes') && f.supertypes?.length === 1 && f.supertypes[0] === 'legendary' ? 'legendary' : f.nameIsSelf ? '~' : article(filterText(f));
      const w = c.what;
      if (w.t === 'it') return has !== null ? 'it has ' + has : "it's " + is;
      const subject = w.t === 'self' ? '~' : refText(w);
      // What left, as it last was (CR 608.2h).
      const left = w.t === 'bound' && w.name === 'itLki';
      return subject + (has !== null ? (left ? ' had ' : ' has ') + has : (left ? ' was ' : ' is ') + is);
    }
    case 'not':
      if (c.cond.c === 'unpaid') return 'they do';
      if (c.cond.c === 'someoneDid') return 'no one does';
      if (c.cond.c === 'is' && Object.keys(c.cond.filter).join() === 'controller' && c.cond.filter.controller === 'you') return conditionText(c.cond).replace('you control', "you don't control");
      if (c.cond.c === 'is' && c.cond.filter.designation === 'tributePaid') return "tribute wasn't paid";
      if (c.cond.c === 'is' && c.cond.what.t === 'self' && c.cond.filter.keyword && Object.keys(c.cond.filter).length === 1) return conditionText(c.cond).replace('~ has ', "~ doesn't have ");
      if (c.cond.c === 'castHow' && 'paid' in c.cond) return conditionText(c.cond).replace(' was paid', " wasn't paid");
      if (c.cond.c === 'castHow' && 'from' in c.cond) return conditionText(c.cond).replace(' was cast', " wasn't cast");
      if (c.cond.c === 'sameNamed') return conditionText(c.cond).replace('it has the same', "it doesn't have the same");
      if (c.cond.c === 'lastTurn' && c.cond.who === 'aPlayer' && c.cond.what === 'spell' && !c.cond.n) return 'no spells were cast last turn';
      if (c.cond.c === 'happened' && c.cond.what === 'creatureDied' && c.cond.who === 'anyone' && !c.cond.n) return 'no creatures died this turn';
      if (c.cond.c === 'happened' && c.cond.what === 'loyaltyActivated' && c.cond.who === 'you') return conditionText(c.cond).replace("you've activated", "you didn't activate");
      { const undone = c.cond.c === 'happened' ? notDoneText(c.cond) : null; if (undone !== null) return undone; }
      if (c.cond.c === 'youCast') return c.cond.anyone ? "it wasn't cast" : "you didn't cast it" + (c.cond.fromHand ? ' from your hand' : '');
      if (c.cond.c === 'happened' && c.cond.what === 'landPlayed') return "you haven't played a land this turn";
      if (c.cond.c === 'happened' && c.cond.what === 'attack' && c.cond.who === 'anyone') return 'no creatures attacked this turn';
      if (c.cond.c === 'happened' && (c.cond.what === 'spell' || c.cond.what === 'noncreatureSpell') && c.cond.who === 'you' && !c.cond.n) return "you haven't cast " + article(c.cond.what === 'spell' ? 'spell' : 'noncreature spell') + ' this turn';
      if (c.cond.c === 'turnFact' && c.cond.fact.k === 'addedMana') return "you haven't added mana with this ability this turn";
      if (c.cond.c === 'attacked') return (c.cond.what.t === 'self' ? '~' : refText(c.cond.what)) + " didn't attack this turn";
      if (c.cond.c === 'controls' && !c.cond.n && c.cond.filter.controller !== 'opponent') { const { controller: _c, ...f } = c.cond.filter; return 'you control no ' + filterText(f, true); }
      if (c.cond.c === 'happened' && c.cond.what === 'leftBattlefield' && c.cond.who === 'anyone') return 'no permanents left the battlefield this turn';
      if (c.cond.c === 'is' && Object.keys(c.cond.filter).join() === 'enteredThisTurn') return (c.cond.what.t === 'self' ? '~' : refText(c.cond.what)) + " didn't enter this turn";
      if (c.cond.c === 'turnFact' && c.cond.fact.k === 'wasHurt') return (c.cond.fact.what.t === 'self' ? '~' : refText(c.cond.fact.what)) + " wasn't dealt damage this turn";
      if (c.cond.c === 'any' && c.cond.conds[0]?.c === 'happened' && c.cond.conds[0].what === 'landFromExile') return "you haven't played a card from exile this turn";
      if (c.cond.c === 'turnFact' && c.cond.fact.k === 'exerted') return (c.cond.fact.what.t === 'self' ? '~' : refText(c.cond.fact.what)) + " hasn't been exerted this turn";
      if (c.cond.c === 'controls' && c.cond.n && !c.cond.powers && c.cond.filter.controller !== 'opponent' && c.cond.filter.controller !== 'thatPlayer') return "you don't control " + c.cond.n[1] + (c.cond.n[0] === '<=' ? ' or fewer ' : ' or more ') + filterText((({ controller: _c, ...f }) => f)(c.cond.filter), true);
      if (c.cond.c === 'yourTurn') return "it's not your turn";
      if (c.cond.c === 'controls' && c.cond.filter.controller === 'opponent' && c.cond.n === undefined) { const { controller: _c, ...f } = c.cond.filter; return 'no opponent controls ' + article(filterText(f)); }
      if (c.cond.c === 'turnFact' && c.cond.fact.k === 'dealtEver') return "~ hasn't dealt " + (c.cond.fact.combat ? 'combat ' : '') + 'damage yet';
      if (c.cond.c === 'any') return c.cond.conds.map((x) => conditionText({ c: 'not', cond: x })).join(' and ');
      if (c.cond.c === 'compare' && c.cond.cmp === '>=' && typeof c.cond.b === 'number' && c.cond.b >= 1 && typeof c.cond.a === 'object' && ('cardTypesIn' in c.cond.a || 'kindsAmong' in c.cond.a)) return conditionText({ ...c.cond, cmp: '<=', b: c.cond.b - 1 });
      if (c.cond.c === 'compare' && typeof c.cond.a === 'object' && 'countersOn' in c.cond.a && c.cond.cmp === '>=' && c.cond.b === 1) return (c.cond.a.countersOn.t === 'self' ? '~' : 'it') + " doesn't have " + article(c.cond.a.kind + ' counter') + ' on it';
      if (c.cond.c === 'is' && /^(?:it's|~ is) /.test(conditionText(c.cond))) return conditionText(c.cond).replace(/^(it's|~ is) /, '$1 not ');
      if (c.cond.c === 'result' && c.cond.of === 'entered' && !c.cond.n) return conditionText(c.cond).replace(/^you put /, "you didn't put ");
      if (c.cond.c === 'result' && !c.cond.n && !c.cond.was && !c.cond.hand) return conditionText(c.cond).replace(/^(?:an?|the) /, 'no ');
      return negated(conditionText(c.cond));
    case 'startingPlayer': return 'you were the starting player';
    case 'yourTurn': return "it's your turn";
    case 'extraTurn': return "it's an extra turn";
    case 'beenAttacked': return "you've been attacked this step";
    case 'sparedYou': return 'none of those creatures attacked you';
    case 'attackedYou': return 'attacked you this turn';
    case 'sameNamed': return 'it has the same name as ' + c.among.map((f) => (f.zone === undefined || f.zone === 'battlefield' ? 'another ' + filterText(f) : article(filterText(f)) + (f.zone === 'graveyard' && !/graveyard/.test(filterText(f)) ? ' card in your graveyard' : '')).replace(/^((?:a|an) \w+) in (your|a) graveyard$/, '$1 card in $2 graveyard')).join(' or ');
    case 'endStep': return c.whose === 'your' ? "it's your end step" : "it's an opponent's end step";
    case 'firstEndStep': return "it's the first end step of the turn";
    case 'combatPhase': return c.first ? "it's the first combat phase of " + (c.whose === 'your' ? 'your' : 'the') + ' turn' : c.whose === 'your' ? "it's your combat phase" : "it's a combat phase";
    case 'somePlayerHand': return 'a player has ' + c.atMost + ' or fewer cards in hand';
    case 'opponentPoisoned': return 'an opponent has ' + c.poison + ' or more poison counters';
    case 'mainPhase': return c.whose === 'your' ? "it's your main phase" : "it's a main phase";
    case 'compare':
      if (typeof c.a === 'object' && 'devoured' in c.a && c.cmp === '>=' && c.b === 1) return 'it devoured ' + article(filterText(c.a.devoured));
      {
        const board = boardFactText(c, filterText);
        if (board !== null) return board;
      }
      if (typeof c.a === 'object' && 'bound' in c.a && c.a.bound === 'discovered') return "the discovered card's mana value is less than " + String(c.b);
      if (typeof c.a === 'object' && 'count' in c.a && c.a.count.attackingYou && c.cmp === '>=' && c.b === 1) { const { attackingYou: _a, ...f } = c.a.count; return article(filterText(f)) + ' is attacking you'; }
      if (typeof c.a === 'object' && 'x' in c.a && typeof c.b === 'number') return 'X is ' + c.b + (c.cmp === '<=' ? ' or less' : ' or more');
      if (typeof c.a === 'object' && 'count' in c.a && c.a.sameName) { const { controller: _c, ...f } = c.a.count; return 'you control ' + String(isNum(c.b) ? c.b : quantityText(c.b)) + ' or more ' + filterText(f, true) + ' with the same name'; }
      // "~ entered under your control this turn" (grammar/conditionFacts.ts).
      if (typeof c.a === 'object' && 'turned' in c.a && c.a.turned === 'attacked' && c.a.who === 'you' && c.cmp === '>=' && typeof c.b === 'number') return 'you attacked with ' + (c.b === 1 ? article(filterText(c.a.filter)) : c.b + ' or more ' + filterText(c.a.filter, true)) + ' this turn';
      if (typeof c.a === 'object' && 'turned' in c.a && c.a.turned === 'entered' && c.a.filter.nameIsSelf && Object.keys(c.a.filter).length === 1 && c.a.who === 'you' && c.cmp === '>=' && c.b === 1) return '~ entered under your control this turn';
      if (typeof c.a === 'object' && 'turned' in c.a && c.a.turned === 'cast' && c.a.who === 'you' && c.cmp === '>=' && c.b === 1) return "you've cast " + (c.a.butIt ? 'another ' + filterText({ ...c.a.filter, zone: 'stack' }) : article(filterText({ ...c.a.filter, zone: 'stack' }))) + ' this turn';
      if (typeof c.a === 'object' && 'turned' in c.a && c.a.who === 'thatPlayer' && (c.b === 0 || c.a.turned === 'entered')) return c.a.turned === 'cast' ? "that player didn't cast " + article(filterText({ ...c.a.filter, zone: 'stack' })) + ' this turn' : 'that player had ' + String(c.b) + ' or more ' + filterText(c.a.filter, true) + ' enter under their control this turn';
      if (typeof c.a === 'object' && 'turned' in c.a && c.a.turned === 'bounced' && c.b === 1) return 'a permanent was put into your hand from the battlefield this turn';
      if (typeof c.a === 'object' && 'damageOn' in c.a && typeof c.b === 'number') return c.b + ' or more damage was dealt to ' + (c.a.damageOn.t === 'self' ? '~' : refText(c.a.damageOn)) + ' this turn';
      if (typeof c.a === 'object' && 'turned' in c.a && c.cmp === '>=' && typeof c.b === 'number') return c.b + ' or more ' + turnedText(c.a, true).replace(' that ', ' ').replace(' put into a grave', ' were put into a grave');
      if (typeof c.a === 'object' && 'x' in c.a && c.cmp === '>=' && typeof c.b === 'number') return 'X is ' + c.b + ' or more';
      if (typeof c.a === 'object' && 'distinctNames' in c.a && typeof c.b === 'number') return 'you control ' + c.b + (c.cmp === '>=' ? ' or more ' : ' or fewer ') + filterText({ ...c.a.distinctNames, controller: undefined, zone: undefined } as ObjectFilter, true) + ' with different names';
      if (typeof c.a === 'object' && 'count' in c.a && c.a.count.controller === 'opponent' && c.a.count.types?.[0] === 'land' && typeof c.b === 'number') return 'your opponents control ' + c.b + ' or more lands';
      { const chance = chanceCondition(c); if (chance !== null) return chance; }
      if (typeof c.a === 'object' && 'bound' in c.a && c.a.bound === 'castNth' && c.cmp === '=' && typeof c.b === 'number') return "it's the " + (['first', 'second', 'third', 'fourth'][c.b - 1] ?? c.b + 'th') + " spell you've cast this turn";
      if (typeof c.a === 'object' && 'spent' in c.a && !c.a.from && c.cmp === '>=' && typeof c.b === 'number' && c.b > 1 && c.a.spent !== 'any' && c.a.spent !== 'colors') return 'at least ' + c.b + ' {' + c.a.spent + '} was' + spentOn(c.a.of);
      if (typeof c.a === 'object' && 'spent' in c.a && c.cmp === '>=' && c.b === 1) return (c.a.spent === 'any' ? 'mana' : c.a.spent === 'snow' ? 'snow mana' : '{' + c.a.spent + '}') + ' was' + spentOn(c.a.of);
      if (typeof c.a === 'object' && 'result' in c.a && c.a.result === 'drew' && c.a.filter?.controller === 'you' && ((c.cmp === '=' && c.b === 0) || (c.cmp === '>=' && c.b === 1))) return c.b === 0 ? "you didn't draw a card this way" : 'you drew a card this way';
      if (typeof c.b === 'object' && 'result' in c.b && c.b.result === 'died' && typeof c.a === 'object' && 'happened' in c.a) return 'another creature died this turn';
      if (typeof c.a === 'object' && 'result' in c.a && c.cmp === '>=' && c.b === 1) return c.a.result === 'excess' ? 'excess damage was dealt' + (c.a.theirs ? " to a creature you don't control" : '') + ' this way' : quantityText(c.a) + ' is 1 or more';
      if (typeof c.a === 'object' && 'bound' in c.a && c.a.bound === 'amount' && typeof c.b === 'number') return 'you gained ' + LIFE_IS[c.cmp](c.b);
      if (typeof c.a === 'object' && 'lifeOf' in c.a && typeof c.b === 'number') return (c.a.lifeOf === 'you' ? 'you have ' : PLAYER_WORDS[c.a.lifeOf] + ' has ') + LIFE_IS[c.cmp](c.b);
      if (typeof c.a === 'object' && 'countersOn' in c.a && c.cmp === '=' && c.b === 0) return (c.a.countersOn.t === 'self' ? '~' : 'it') + ' has no ' + (c.a.kind === '*' ? '' : c.a.kind + ' ') + 'counters on it';
      if (typeof c.a === 'object' && 'countersOn' in c.a && typeof c.b === 'number') return (c.a.countersOn.t === 'self' ? '~' : 'it') + ' has ' + (c.cmp === '<' ? 'fewer than ' + c.b + ' ' : c.cmp === '=' ? 'exactly ' + c.b + ' ' : c.b + (c.cmp === '<=' ? ' or fewer ' : ' or more ')) + (c.a.kind === '*' ? '' : c.a.kind + ' ') + (c.cmp === '=' && c.b === 1 ? 'counter' : 'counters') + ' on it';
      if (typeof c.a === 'object' && 'cards' in c.a && typeof c.b === 'number') {
        const n = c.cmp === '<' ? 'fewer than ' + c.b : c.b + (c.cmp === '<=' ? ' or fewer' : ' or more');
        return c.a.cards === 'hand' ? 'you have ' + n + ' cards in hand' : 'there are ' + n + ' cards in your ' + c.a.cards;
      }
      if (typeof c.a === 'object' && 'total' in c.a && c.a.total === 'power' && !c.a.greatest && c.a.of.controller === 'you' && typeof c.b === 'number' && c.cmp === '>=') {
        const { controller: _c, ...f } = c.a.of;
        return filterText(f, true) + ' you control have total power ' + c.b + ' or greater';
      }
      if (typeof c.a === 'object' && 'players' in c.a && typeof c.b === 'number' && c.cmp === '>=') return 'you have ' + c.b + ' or more opponents';
      if (typeof c.a === 'object' && 'stillExiled' in c.a && c.cmp === '>=' && c.b === 1) return 'any of those cards are still exiled';
      if (typeof c.a === 'object' && ('cardTypesIn' in c.a || 'kindsAmong' in c.a) && typeof c.b === 'number' && (c.cmp === '>=' || c.cmp === '<=')) return 'there are ' + c.b + (c.cmp === '>=' ? ' or more ' : ' or fewer ') + quantityText(c.a).replace('the number of ', '');
      if (typeof c.a === 'object' && 'devotion' in c.a && typeof c.b === 'number' && c.cmp === '<') return quantityText(c.a) + ' is less than ' + c.b;
      if (typeof c.a === 'object' && 'count' in c.a && c.a.count.zone === 'graveyard' && c.a.count.controller === 'you' && typeof c.b === 'number' && c.cmp === '>=') {
        const { zone: _z, controller: _c, ...f } = c.a.count;
        return 'you have ' + c.b + ' or more ' + cardsOfKind(f) + ' in your graveyard';
      }
      if (typeof c.a === 'object' && 'total' in c.a && c.a.greatest && c.a.total === 'power' && typeof c.b === 'object' && 'total' in c.b && c.b.greatest && c.cmp === '>=') {
        return 'you control a creature with the greatest power among creatures on the battlefield';
      }
      if (typeof c.a === 'object' && 'total' in c.a && c.a.total === 'counters' && typeof c.b === 'number' && c.cmp === '>=') return 'there are ' + c.b + ' or more counters among ' + filterText(c.a.of, true);
      if (typeof c.a === 'object' && 'stat' in c.a && typeof c.b === 'number' && (c.cmp === '>=' || c.cmp === '<=')) return quantityText(c.a) + ' is ' + c.b + (c.cmp === '>=' ? ' or greater' : ' or less');
      if (typeof c.a === 'object' && 'yours' in c.a && c.a.yours === 'speed' && c.b === 4) return 'you have max speed';
      if (typeof c.a === 'object' && 'yours' in c.a && c.a.yours === 'attackedYouLast') return 'a player attacked you during their last turn';
      if (typeof c.a === 'object' && 'total' in c.a && !c.a.greatest && typeof c.b === 'number' && c.cmp === '>=') return quantityText(c.a) + ' is ' + c.b + ' or greater';
      if (JSON.stringify(c.a).startsWith('{"minus":[{"count":{"subtypes":["Cave"]')) return 'the number of other Caves you control plus the number of Cave cards in your graveyard is three or greater';
      return statCompareText(c, quantityText) ?? quantityText(c.a) + { '>': ' is greater than ', '<': ' is less than ', '=': ' is equal to ', '!=': ' is not equal to ', '>=': ' is greater than or equal to ', '<=': ' is less than or equal to ' }[c.cmp] + quantityText(c.b);
    case 'all':
      // The count beside it only says that there is one to be the greatest.
      if (c.conds.length === 2 && JSON.stringify(c.conds[1]).includes('"total":"manaValue","of":{"types":["artifact"]},"greatest":true')) return 'you control the artifact with the greatest mana value or tied for the greatest mana value';
      if (c.conds.length === 2 && JSON.stringify(c.conds[0]).includes('{"minus":[{"happened":"spell","who":"you"},{"happened":"noncreatureSpell"')) return "you've cast both a creature spell and a noncreature spell this turn";
      if (JSON.stringify(c.conds) === '[{"c":"not","cond":{"c":"designated","as":"noMonarch"}},{"c":"not","cond":{"c":"designated","as":"monarch"}}]') return 'an opponent is the monarch';
      return c.conds.map(conditionText).join(' and ');
    case 'any': {
      // grammar/itsStats.ts: the second half is only there for a table with no other creature.
      const [one1] = c.conds;
      if (c.conds.length === 2 && one1?.c === 'compare' && one1.cmp === '>' && typeof one1.b === 'object' && 'total' in one1.b && one1.b.greatest && one1.b.of.notRef?.t === 'it') return "its power is greater than each other creature's power";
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
  if ('filter' in a && a.filter.onStack?.length === 3) return { text: 'Spells and abilities', many: true };
  // "Creatures you control other than legendary Knights": a group without another.
  if ('filter' in a && a.filter.not && Object.keys(a.filter.not).length > 1) {
    const { not, ...rest } = a.filter;
    return { text: cap(filterText(rest, true)) + ' other than ' + filterText(not, true), many: true };
  }
  // "Skeletons you control and other Zombies you control": each group by its own words.
  if ('filter' in a && a.filter.anyOf && eitherWord(a.filter) === null && Object.keys(a.filter).every((k) => k === 'anyOf' || k === 'other' || k === 'controller')) {
    const { anyOf, ...shared } = a.filter;
    return { text: cap(list(anyOf.map((g) => filterText({ ...shared, ...g }, true)), 'and')), many: true };
  }
  if ('filter' in a) return { text: cap(filterText(a.filter, true)), many: true };
  return { text: cap(refText(a)), many: false };
}

/** What each permanent a static ability changes must be itself (StaticIR fits). */
function fitsText(f: ObjectFilter): string {
  const is = (g: ObjectFilter): string => conditionText({ c: 'is', what: { t: 'it' }, filter: g });
  if (f.not && Object.keys(f).length === 1) return is(f.not).replace(/^it's /, "it's not ").replace(/^it has /, "it doesn't have ");
  return is(f);
}

function staticText(mods: readonly StaticIR[]): string {
  const sentences: string[] = [];
  let i = 0;
  while (i < mods.length) {
    const m = mods[i] as StaticIR;
    if ('rule' in m) {
      const r = m.rule;
      // CR 509.1c: said of the creatures that could block, not of the one they must block.
      if (r.k === 'untapsWithOthers') { sentences.push('Untap all ' + filterText(r.affected.filter, true) + " during each other player's untap step"); i++; continue; }
      if (r.k === 'mayStayTapped') { sentences.push('You may choose not to untap ~ during your untap step'); i++; continue; }
      if (r.k === 'noLoyaltyRule') { sentences.push(('filter' in r.affected ? filterText(r.affected.filter, true).replace(/^[a-z]/, (ch) => ch.toUpperCase()) : '~') + " aren't put into their owners' graveyards for having 0 loyalty"); i++; continue; }
      if (r.k === 'noLegendRule') { sentences.push('The "legend rule" doesn\'t apply' + ('filter' in r.affected && Object.keys(r.affected.filter).length > 0 ? ' to ' + filterText(r.affected.filter, true) : '')); i++; continue; }
      if (r.k === 'asUnblocked') { sentences.push('You may have ' + ('filter' in r.affected ? filterText(r.affected.filter, true) : refText(r.affected)) + ' assign ' + ('filter' in r.affected ? "their combat damage as though they weren't blocked" : "its combat damage as though it weren't blocked")); i++; continue; }
      if (r.k === 'lure') { sentences.push('All ' + (r.by ? filterText(r.by, true) : 'creatures') + ' able to block ' + ('filter' in r.affected ? filterText(r.affected.filter, true) : refText(r.affected)) + ' do so'); i++; continue; }
      if (r.k === 'activatesHasty') { sentences.push(ruleText(r)); i++; continue; }
      if (r.k === 'cantBeBlockedBy' && r.by.nameIsSelf && r.byPower === '<' && 'filter' in r.affected) { sentences.push("~ can't block " + filterText(r.affected.filter, true) + " with power greater than ~'s power"); i++; continue; }
      if (r.k === 'attackLimit') { sentences.push('No more than ' + (r.n === 1 ? 'one creature' : r.n + ' creatures') + ' can attack ' + (r.you ? 'you' : '~') + ' each combat'); i++; continue; }
      if (r.k === 'attackTogether') { sentences.push('If a creature an opponent controls attacks, all creatures that opponent controls attack if able'); i++; continue; }
      if (r.k === 'combatLimit') { sentences.push('No more than ' + (r.n === 1 ? 'one creature' : r.n + ' creatures') + ' can ' + r.of + ' each combat'); i++; continue; }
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
    // What is asked or counted of each is said of each.
    const each = 'filter' in m.affected && (m.fits !== undefined || (m.modify.k === 'addPT' && JSON.stringify(m.modify).includes('"ofEach"')));
    const who = each && 'filter' in m.affected ? { text: 'Each ' + filterText(m.affected.filter, false).replace(/^another /, 'other '), many: false } : affectedText(m.affected);
    const parts: string[] = [];
    let j = i;
    while (j < mods.length) {
      const n = mods[j] as StaticIR;
      const aff = 'rule' in n ? ('affected' in n.rule ? n.rule.affected : null) : n.affected;
      if (JSON.stringify(aff) !== JSON.stringify(m.affected) || JSON.stringify('fits' in n ? n.fits : undefined) !== JSON.stringify(m.fits)) break;
      parts.push(changeText(n, who.many));
      j++;
    }
    sentences.push(who.text + ' ' + parts.join(' and ') + (m.fits ? ' as long as ' + fitsText(m.fits) : ''));
    i = j;
  }
  return sentences.join('. ');
}

function changeText(m: StaticIR, many: boolean): string {
  if ('rule' in m) {
    const r = m.rule;
    switch (r.k) {
      case 'cantAttack': return r.defender === 'attackedThisTurn' ? "can't attack a player " + (many ? 'they have' : 'it has') + ' already attacked this turn' : r.defender === 'owner' ? "can't attack " + (many ? 'their owners' : 'its owner') + (r.planeswalkers ? ' or planeswalkers its owner controls' : '') : r.defender ? "can't attack you" + (r.planeswalkers ? ' or planeswalkers you control' : '') : "can't attack";
      case 'cantBlock': return "can't block";
      case 'cantBlockThose': return "can't block " + filterText(r.attackers, true);
      case 'cantBeBlocked': return "can't be blocked";
      case 'cantBeBlockedBy':
        if (r.byPower || r.unlessBy) return "can't be blocked " + blockedByText(r);
        if (r.by.not && Object.keys(r.by).length === 1) return "can't be blocked except by " + filterText(r.by.not, true);
        return "can't be blocked by " + filterText(r.by, true);
      case 'mustAttackMost': if (r.who) return (many ? 'attack' : 'attacks') + " the enchanted permanent's controller each combat if able"; return (many ? 'attack' : 'attacks') + ' an opponent with the most life among your opponents each combat if able';
      case 'mustAttack': return r.goad ? (many ? 'are goaded' : 'is goaded') : many ? 'attack each combat if able' : 'attacks each combat if able';
      case 'attacksAsHasty': return 'can attack ' + (r.foes ? 'your opponents and planeswalkers your opponents control ' : '') + 'as though ' + (many ? 'they' : 'it') + ' had haste';
      case 'ignoresDefender': return r.defender === 'attackedYou' ? 'can attack players who attacked you during their last turn as though ' + (many ? 'they' : 'it') + " didn't have defender" : 'can attack as though ' + (many ? 'they' : 'it') + " didn't have defender";
      case 'mustBeBlocked': return 'must be blocked if able';
      case 'mustBeBlockedBy': return 'must be blocked by ' + (r.n ? r.n + ' or more creatures' : aFilter(r.by ?? {})) + ' if able';
      case 'blockedAsWithout': return 'can be blocked as though ' + (many ? 'they' : 'it') + " didn't have " + r.kws.map((k) => KEYWORDS[k].name.toLowerCase()).join(' or ');
      case 'blocksAs': return 'can block ' + filterText(r.attackers, true) + ' as though ' + (many ? 'they' : 'it') + ' had ' + KEYWORDS[r.kw].name.toLowerCase();
      case 'cantBlockAlone': return "can't block alone";
      case 'mustBlock': return many ? 'block each combat if able' : 'blocks each combat if able';
      case 'keepsDamage': return "don't lose damage during cleanup steps".replace("don't", many ? "don't" : "doesn't");
      case 'cantActivate': return (many ? "can't have their activated abilities activated" : "can't have its activated abilities activated") + (r.tapping ? ' when those have {T} in their costs' : '') + (r.exceptMana ? " unless they're mana abilities" : '');
      case 'crewBonus': return (r.saddles ? (many ? 'saddle and ' : 'saddles and ') : '') + (r.toughness ? (many ? 'crew using their toughness rather than their power' : 'crews using its toughness rather than its power') : (many ? 'crew as though their power were ' : 'crews as though its power were ') + r.n + ' greater');
      case 'winOnEmptyDraw': return 'if you would draw a card from an empty library, you win the game instead';
      case 'drawInOthers': return "you draw a card during each opponent's draw step";
      case 'noLoyaltyRule': return 'may have no loyalty';
      case 'lethalByPower': return 'are destroyed by damage equal to their power rather than their toughness';
      case 'noLegendRule': return "aren't subject to the legend rule";
      case 'doesntUntap': {
        // Whose untap step: the controller's of the thing itself, which is you only for your own permanent (CR 502.3).
        const own = !('filter' in r.affected) && r.affected.t === 'self';
        return (many ? "don't untap during their controllers' untap steps" : own ? "doesn't untap during your untap step" : "doesn't untap during its controller's untap step") + (r.unlessMonarch ? ' unless that player is the monarch' : '');
      }
      case 'damageByToughness': return many ? 'assign combat damage equal to their toughness rather than their power' : 'assigns combat damage equal to its toughness rather than its power';
      case 'maxBlockers': return "can't be blocked by more than " + (r.n === 1 ? 'one creature' : r.n + ' creatures');
      case 'minBlockers': return r.all ? "can't be blocked unless all creatures defending player controls block " + (many ? 'them' : 'it') : "can't be blocked except by " + (NUMBER_NAMES[r.n] ?? r.n) + ' or more creatures';
      case 'mayEnlist': return 'may enlist an untapped creature as it attacks';
      case 'mayStayTapped': return 'may stay tapped during your untap step';
      case 'mayExert': return 'may be exerted as it attacks';
      case 'blocksTapped': return 'can block as though ' + (many ? 'they' : 'it') + ' were untapped';
      case 'staysExiled': return "can't be put into the command zone from exile";
      case 'extraBlocks': return r.n === null ? 'can block any number of creatures' : 'can block an additional ' + (r.n === 1 ? 'creature' : (NUMBER_NAMES[r.n] ?? r.n) + ' creatures') + ' each combat' + (r.per === undefined ? '' : ' for each of ' + quantityText(r.per));
      case 'attacksAlone': return 'can only attack alone';
      case 'cantAttackUnless': case 'cantBlockUnless': {
        const [deed, doing] = r.k === 'cantAttackUnless' ? ['attack', 'attacking'] : ['block', 'blocking'];
        const n = r.cond.c === 'controls' ? r.cond.n?.[1] ?? 1 : 1;
        const bare = r.cond.c === 'controls' ? { ...r.cond.filter, attacking: undefined, blocking: undefined } as ObjectFilter : {};
        return "can't " + deed + ' unless ' + (r.cond.c === 'controls' ? (n > 1 ? 'at least ' + n + ' other ' + filterText(bare, true) + ' are' : article(filterText(bare)) + ' is') + ' also ' + doing : conditionText(r.cond));
      }
      case 'attackCost': case 'blockCost': {
        const pays = (who: string): string => who + (r.cost.parts.some((p) => p.k !== 'life') ? " does this: '" + costText(r.cost) + "'" : ' pays ' + costText(r.cost).replace(/^Pay /, ''));
        const paid = ' unless ' + pays((many ? 'their' : 'its') + ' controller') + (many ? ' for each of those creatures' : '');
        const at = r.defender === undefined ? '' : r.defender === 'walkers' ? ' planeswalkers you control' : ' you' + (r.defender === 'yours' ? ' or planeswalkers you control' : '');
        const whom = r.whom === undefined ? '' : ' ' + ('filter' in r.whom ? filterText(r.whom.filter, true) : refText(r.whom));
        return (r.k === 'blockCost' ? "can't block" + whom : "can't attack" + at) + (r.perCounters ? ' unless its controller pays ' + costText(r.cost) + ', where X is the number of ' + (r.perCounters === true ? '' : r.perCounters + ' ') + 'counters on ' + (r.perCounters === true ? 'that creature' : 'it') : r.x !== undefined ? paid + ', where X is ' + quantityText(r.x) : paid);
      }
      default: return ruleText(r);
    }
  }
  if (m.modify.k === 'addPT') {
    const { power, toughness } = m.modify;
    if (typeof power === 'object' && 'count' in power && JSON.stringify(power) === JSON.stringify(toughness)) return (many ? 'get' : 'gets') + ' +1/+1 for each ' + countedText(power.count, false) + (power.of ? controlledText(power.of, power.count) : '');
    // "-4/-4 for each card in your hand" (perEach); one alone keeps "-X/-X, where X is ...".
    const each = perEach(power, toughness);
    if (each && Math.abs(each.p) + Math.abs(each.t) > 2) return (many ? 'get ' : 'gets ') + sizesText(each.p, each.t) + each.each;
    return (many ? 'get ' : 'gets ') + sizesText(power, toughness);
  }
  if (m.modify.k === 'addActivatedOf') return (many ? 'have' : 'has') + ' all ' + (m.modify.only ?? 'activated') + ' abilities of ' + (m.modify.of === 'topCard' ? 'that card' : m.modify.of.nameIsSelf ? '~' : 'all ' + filterText(m.modify.of, true)) + (m.modify.except ? ' except ' + m.modify.except + ' abilities' : '');
  if (m.modify.k === 'addKeywordsOf') {
    const { kind, of } = m.modify;
    const what = kind === 'landwalk' ? 'landwalk' : KEYWORDS[kind].name.toLowerCase();
    const from = of.linkedTo ? aFilter(of) : of.counters ? 'an exiled creature card with ' + article(of.counters.kind) + ' counter on it' : 'a creature card in a graveyard';
    // Of those with a quality, each there is (CR 702.14a, 702.16a).
    return (many ? 'have ' : 'has ') + (kind === 'landwalk' || kind === 'protection' ? 'each kind of ' + what + ' that ' + from + ' has' : what + ' if ' + from + ' has it');
  }
  if (m.modify.k === 'addLinkedActivated' && m.modify.cards === 'any') return (many ? 'have' : 'has') + ' all activated abilities of all cards exiled with ~';
  if (m.modify.k === 'addLinkedActivated') return (many ? 'have' : 'has') + ' all activated abilities of all ' + (m.modify.cards ?? 'creature') + ' cards exiled with ~';
  if (m.modify.k === 'addAbilities') return (many ? 'have ' : 'has ') + grantedText(m.modify.abilities);
  // CR 205.1b: "is a Wizard in addition to its other types".
  if (m.modify.k === 'addTypes' && m.modify.elsewhere === 'graveyard') return 'are the chosen type in addition to their other types';
  if (m.modify.k === 'addTypes' && m.modify.chosen) return (many ? 'are' : 'is') + ' the chosen type in addition to ' + (many ? 'their' : 'its') + ' other types' + sameElsewhere(m.modify);
  if (m.modify.k === 'setTypes' && m.modify.chosen) return (many ? 'are' : 'is') + ' the chosen type' + sameElsewhere(m.modify);
  if (m.modify.k === 'addTypes' && m.modify.elsewhere) return 'are ' + list([...m.modify.types.map((t) => t + 's'), ...m.modify.subtypes.map(plural)], 'and') + ' in addition to their other types' + sameElsewhere(m.modify);
  if (m.modify.k === 'addTypes' && m.modify.types.length + m.modify.subtypes.length === 0 && m.modify.supertypes.length > 0) return (many ? 'are ' : 'is ') + m.modify.supertypes.join(' ');
  if (m.modify.k === 'removeTypes' && m.modify.types.length === 1 && m.modify.supertypes.length + m.modify.subtypes.length === 0) return (many ? "aren't " : "isn't a ") + m.modify.types[0] + (many ? 's' : '');
  if (m.modify.k === 'removeTypes' && m.modify.types.length + m.modify.subtypes.length === 0) return (many ? "aren't " : "isn't ") + m.modify.supertypes.join(' ');
  if (m.modify.k === 'addTypes' && m.modify.types.length === 0) {
    const words = [...m.modify.supertypes, ...m.modify.types.map((t) => t.charAt(0).toUpperCase() + t.slice(1)), ...m.modify.subtypes].join(' ');
    return (many ? 'are ' : 'is ' + (/^[AEIOU]/.test(words) ? 'an ' : 'a ')) + words + (many ? 's' : '') + ' in addition to ' + (many ? 'their' : 'its') + ' other types';
  }
  if ((m.modify.k === 'setColors' || m.modify.k === 'addColors') && m.modify.elsewhere) { const { elsewhere: _e, ...modify } = m.modify; return changeText({ ...m, modify }, many) + sameElsewhere(m.modify); }
  if (m.modify.k === 'addColors') return (many ? 'are ' : 'is ') + (m.modify.chosenColor ? 'the chosen color' : list(m.modify.colors.map((c) => COLOR_NAMES[c]), 'and')) + ' in addition to ' + (many ? 'their' : 'its') + ' other colors';
  // CR 613.1b: "You control enchanted creature".
  if (m.modify.k === 'control' && m.modify.who) return (many ? 'are' : 'is') + " under the monarch's control";
  if (m.modify.k === 'control') return (many ? 'are' : 'is') + ' under your control';
  if (m.modify.k === 'asLastExiled') return m.modify.what === 'size' ? 'has the power and toughness of the last creature card exiled with it' : 'has the creature types of the last creature card exiled with it' + (m.modify.keep ? " and is still a " + m.modify.keep.join(' ') : '');
  if (m.modify.k === 'everyCreatureType') return (many ? 'are' : 'is') + ' every creature type' + (m.modify.elsewhere ? ', and so are your creature spells and cards in other zones' : '');
  return becomeModText(m.modify, 'is', many, quantityText) ?? 'change';
}

/** "The same is true for creature spells you control and creature cards you own ..." */
const sameElsewhere = (m: { elsewhere?: 'creature' | 'graveyard' | 'nonlandPermanent' | 'land' | 'all' }): string =>
  (m.elsewhere === undefined ? '' : m.elsewhere === 'all' ? ', and so are all spells and all cards in other zones' : m.elsewhere === 'land' ? ', and so are your land cards in other zones' : ', and so are your ' + (m.elsewhere === 'creature' ? 'creature' : 'nonland permanent') + ' spells and cards in other zones');

/** Who can't block it: "by creatures with greater power", "except by creatures with flying or Dragons". */
function blockedByText(r: { by: ObjectFilter; unlessBy?: ObjectFilter[]; byPower?: string; ofSource?: true }): string {
  if (r.byPower === '<') return 'by creatures with power less than ' + (r.ofSource ? "~'s power" : 'its power');
  if (r.unlessBy && Object.keys(r.by).length > 0 && JSON.stringify(r.by) !== '{"types":["creature"]}') return 'by ' + filterText(r.by, true) + ' except by ' + r.unlessBy.map((f) => filterText(f, true)).join(' or ');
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
    case 'mustBeBlocked': return who + ' must be blocked' + when + ' if able';
    case 'mustBlock': return who + ' blocks' + (r.whom ? ' ' + refText(r.whom) : '') + when + ' if able';
    case 'cantBlockIt': return who + " can't block " + refText(r.whom) + when;
    case 'damageByToughness': return who + ' assigns combat damage equal to its toughness rather than its power' + when;
    case 'extraBlocks': return who + (r.n === null ? ' can block any number of creatures' : ' can block an additional ' + (r.n === 1 ? 'creature' : (NUMBER_NAMES[r.n] ?? r.n) + ' creatures')) + when;
    case 'cantAttackYou':
      // A player's creatures, whichever they are by then: said of the player (CR 611.2c).
      if (s.what.t === 'each' && r.inNextTurnOf === 'thatPlayer' && JSON.stringify(s.what.filter) === '{"types":["creature"],"controller":"thatPlayer"}') return "that player can't attack you" + (r.walkers ? ' or permanents you control' : '') + ' during their next turn';
      if (r.only) return who + " can't attack " + filterText(r.only, true) + ' you control' + when;
      return who + " can't attack you" + (r.walkers ? ' or planeswalkers you control' : '') + (s.whileCounter !== undefined ? ' for as long as it has a ' + s.whileCounter + ' counter on it' : r.inNextTurnOf ? ' during their next turn' : when);
    case 'maxBlockers': return who + " can't be blocked by more than " + (r.n === 1 ? 'one creature' : r.n + ' creatures') + when;
    case 'minBlockers': return who + " can't be blocked" + when + ' except by ' + (NUMBER_NAMES[r.n] ?? r.n) + ' or more creatures';
    case 'mustAttackYou': if (r.what !== undefined || r.inNextTurnOf !== undefined) return who + ' attacks' + (r.what === 'any' ? '' : r.what === 'source' ? ' ~' : ' you') + (r.inNextTurnOf === undefined ? when : ' during ' + (r.inNextTurnOf === 'controllerOfIt' ? "its controller's" : "that player's") + ' next turn') + ' if able';
      return who + ' attacks ' + (r.who ? (PLAYER_WORDS[r.who] ?? 'that player') : 'you') + (s.dur === 'untilEOT' || s.dur === 'permanent' ? '' : ' each combat') + when + ' if able';
    case 'lure': return 'all creatures able to block ' + who + when + ' do so';
    default: {
      const one = s.what.t === 'self' || s.what.t === 'enchanted' || s.what.t === 'equipped' || (s.what.t === 'target' && s.what.req.max === 1);
      return who + (r.k === 'blockCost' ? " can't block" : r.alsoBlock ? " can't attack or block" : " can't attack" + (r.defender ? ' you' : '') + (r.defender === 'yours' ? ' or planeswalkers you control' : '')) + when + ' unless ' + (one ? 'its controller pays ' : 'their controller pays ') + costText(r.cost).replace(/^Pay /, '') + (one ? '' : ' for each of those creatures');
    }
  }
}

const CAME_WORDS = { milled: ' that were milled this turn', surveilled: " you've surveilled this turn", library: ' that were put there from your library this turn', elsewhere: ' that were put there from anywhere other than the battlefield this turn', thisTurn: ' this turn' } as const;
/** "You may play lands and cast spells from among cards ..." (grammar/castFromAmong.ts). */
function amongText(r: Extract<RuleModIR, { k: 'castFrom' }>): string {
  const { linkedTo, ...cards } = r.cards;
  const of = { ...cards, zone: 'stack' as const };
  const what = (cards.types ?? []).includes('land') ? 'play lands' : r.oncePerTurn ? (r.play ? 'play a land or cast ' : 'cast ') + article(filterText(of)) : (r.play ? 'play lands and cast ' : 'cast ') + filterText(of, true);
  const whose = linkedTo ? (r.own ? 'cards you own' : 'cards') + ' exiled with ~' : r.counter ? (r.mine ? 'cards you exiled that have ' : r.own ? 'cards you own in exile with ' : 'cards in exile with ') + r.counter + ' counters on them' : 'cards in your ' + r.zone;
  return (r.yourTurn ? 'Once during each of your turns, you may ' : r.oncePerTurn ? 'Once each turn, you may ' : 'You may ') + what + ' from among ' + whose + (r.came ? CAME_WORDS[r.came] : '')
    + (r.free ? ' without paying ' + (r.oncePerTurn ? 'its mana cost' : 'their mana costs') : '') + (r.extra ? ', and pay this as well: ' + costText({ parts: r.extra }) : '')
    + (r.anyMana ? '. ' + (r.anyMana === 'color' ? 'You may spend mana as though it were mana of any color' : 'Mana of any type can be spent') + ' to cast those spells' : '')
    + (r.payLife ? '. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost' : '')
    + (r.after ? '. If a spell cast this way would be put into your graveyard, exile it instead' : '')
    + (r.enterWith ? '. If you cast a spell this way, that permanent enters with ' + (r.enterWith.n === 1 ? 'a ' : r.enterWith.n + ' ') + r.enterWith.kind + (r.enterWith.n === 1 ? ' counter' : ' counters') + ' on it' : '');
}

function ruleText(r: Extract<StaticIR, { rule: unknown }>['rule']): string {
  switch (r.k) {
    case 'regeneratesItself': return 'If ~ would be destroyed, regenerate it';
    case 'sacrificedForHost': return 'If the enchanted permanent would be destroyed, instead sacrifice ~ and that permanent gains indestructible until end of turn';
    case 'untapsForCounter': return r.who === 'self' ? 'If ~ would untap during your untap step, remove a ' + r.counter + ' counter from it instead. If you do, untap it'
      : 'If a permanent with a ' + r.counter + " counter on it would untap during its controller's untap step, remove all " + r.counter + ' counters from it instead';
    case 'extraSpellCopy': return 'If you would copy a spell one or more times, instead copy it that many times plus an additional time. You may choose new targets for the additional copy';
    case 'extraVote': return 'While voting, you ' + (r.may ? 'may vote an additional time' : 'get an additional vote');
    case 'extraLandDrops': if (r.n >= 1000) return 'You may play any number of lands on each of your turns'; if (r.who === 'eachPlayer') return 'Each player may play ' + (r.n === 1 ? 'an additional land' : (NUMBER_NAMES[r.n] ?? r.n) + ' additional lands') + ' on each of their turns'; return r.n === 1 ? 'You may play an additional land on each of your turns' : 'You may play ' + (NUMBER_NAMES[r.n] ?? r.n) + ' additional lands on each of your turns';
    case 'untapLimit': return (r.who === 'you' ? 'You' : r.who ? 'Your opponents' : 'Players') + " can't untap more than " + (NUMBER_NAMES[r.n] ?? r.n) + ' ' + (Object.keys(r.filter).length === 0 ? 'permanents' : filterText(r.filter, r.n !== 1)) + (r.who === 'you' ? ' during your untap step' : ' during their untap steps');
    case 'activatesHasty': return 'You may activate abilities of ' + filterText(r.affected.filter, true) + ' as though those creatures had haste';
    case 'maxHandSize': if (r.by !== undefined) return (r.who === 'you' ? 'Your' : r.who === 'eachPlayer' ? "Each player's" : "Each opponent's") + ' maximum hand size is ' + (r.by < 0 ? 'reduced' : 'increased') + ' by ' + Math.abs(r.by); if (r.who === 'eachPlayer') return r.n === null ? 'Players have no maximum hand size' : "Each player's maximum hand size is " + quantityText(r.n); return r.n === null ? 'You have no maximum hand size' : (r.who === 'chosenPlayer' ? "The chosen player's" : 'Your') + ' maximum hand size is ' + quantityText(r.n);
    case 'skip': return skipRuleText(r);
    case 'costChange': return costChangeText(r, false);
    case 'playerCant': if (r.what === 'ignoreHexproof') return hexproofSeen(r).replace(/^[a-z]/, (ch) => ch.toUpperCase()); if (r.overLands) return "Each opponent can't cast noncreature spells with mana value greater than the number of lands that player controls"; return GROUP_WORDS[r.who as 'you'] === undefined ? PLAYER_WORDS[r.who] + ' ' + playerCantText(r, true) : GROUP_WORDS[r.who as 'you'] + ' ' + playerCantText(r, false);
    case 'objectCant': return objectCantText(r);
    case 'damageAsWither': return 'All damage is dealt as though its source had wither';
    case 'damageUnpreventable': return (r.combat ? 'Combat damage' : 'Damage') + (r.source === undefined ? '' : ' that would be dealt by ' + (r.source === 'self' ? '~' : filterText(r.source, true))) + " can't be prevented";
    case 'damageAsInfect': return 'All damage is dealt to ' + (r.who === 'you' ? 'you' : 'players') + ' as though its source had infect';
    case 'keepsMana': if (r.colorless || r.into) return 'If ' + (r.who === 'you' ? 'you' : 'a player') + ' would lose unspent mana, that mana becomes ' + (r.into ? COLOR_NAMES[r.into] : 'colorless') + ' instead'; return (r.who === 'you' ? 'You' : 'Players') + " don't lose unspent " + (r.color ? { W: 'white ', U: 'blue ', B: 'black ', R: 'red ', G: 'green ' }[r.color] : '') + 'mana as steps and phases end';
    case 'lifeCantChange':
      if (r.who !== 'you') return r.only === 'lose' ? "Players can't lose life" : "Players' life totals can't change";
      if (r.damageOnly) return "Damage doesn't cause you to lose life";
      if (r.floor !== undefined) return 'Damage that would reduce your life total to less than ' + r.floor + ' reduces it to ' + r.floor + ' instead';
      return r.exceptCombatDamage ? "Your life total can't be reduced by sources other than combat damage" : "Your life total can't change";
    case 'revealTop': return r.who === 'eachPlayer' ? 'Players play with the top card of their libraries revealed' : 'Play with the top card of your library revealed';
    case 'tapMade': {
      const when = 'If ' + (r.youTap ? 'you tap ' + aFilter(r.of) + ' for mana' : aFilter(r.of) + ' is tapped for ' + (r.atLeast ? r.atLeast + ' or more mana' : 'mana'));
      if (r.times !== undefined) return when + ', it produces ' + (r.times === 2 ? 'twice' : r.times + ' times') + ' as much of that mana instead';
      return when + ', it produces ' + (r.make === 'anyColor' ? 'mana of a color of your choice' : (r.make ?? []).map((m) => '{' + m + '}').join(' or ')) + ' instead of any other type' + (r.one ? ' and amount' : '');
    }
    case 'tapBonus': if (r.anyWay) return "Whenever a land's ability causes you to add one or more mana of the chosen color, add an additional one mana of that color";
      if (r.filter) {
      const thing = article(filterText(r.filter)).replace(/ card$/, ' permanent');
      return 'Whenever ' + (r.on === 'each' ? 'a player taps ' : 'you tap ') + thing + ' for ' + (r.on === 'yoursForC' ? '{C}' : r.chosenColor ? 'mana of the chosen color' : 'mana') + ', ' + (r.on === 'each' ? 'that player adds ' : 'add ')
        + (r.chosenColor ? 'an additional one mana of that color' : typeof r.add === 'string' ? 'one mana of any type that permanent produced' : 'an additional ' + r.add.map((t) => '{' + t + '}').join(''));
    }
      if (r.on === 'each') return 'Whenever a player taps ' + article(r.of ?? 'land') + ' for mana, that player adds ' + (typeof r.add === 'string' ? 'one mana of any type that land produced' : 'an additional ' + r.add.map((t) => '{' + t + '}').join(''));
      return r.add === 'produced' ? 'Whenever you tap a land for mana, add one mana of any type that land produced'
      : r.on === 'yoursForC' ? 'Whenever you tap a permanent for {C}, add an additional {C}'
      : (r.of && r.on !== 'enchanted' ? 'Whenever you tap ' + article(r.of) + ' for mana, add an additional ' : 'Whenever enchanted ' + (r.on === 'enchanted' && r.of ? r.of : 'land') + ' is tapped for mana, its controller adds an additional ') + (r.chosenColor ? 'one mana of the chosen color' : r.add === 'anyTwo' ? 'two mana in any combination of colors' : r.add === 'anyColor' ? 'one mana of any color' : r.add.map((t) => '{' + t + '}').join('') + (r.each ? ' for each ' + filterText(r.each) + ' on the battlefield' : ''));
    case 'spellsHelped': return filterText({ ...r.spells, zone: 'stack' }, true).replace(/^./, (ch) => ch.toUpperCase()) + ' you cast have ' + r.by;
    case 'castFrom':
      if (r.counter === 'stash') return "During your turn, you may play cards you don't own with stash counters on them from exile, and mana of any type can be spent to cast those spells";
      if (r.counter === 'collection') return 'Once each turn, you may play a card from exile with a collection counter on it if it was exiled by an ability you controlled, and you may spend mana as though it were mana of any color to cast it';
      if (r.shared) return 'That spell may be cast from the top of your library instead';
      if (r.own || r.came || r.mine || r.free || r.cards.linkedTo === 'exiled') return amongText(r);
      if (r.payLife && r.zone === 'library') return 'You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost';
      if (r.payLife) return 'Once during each of your turns, you may cast ' + article(filterText({ ...r.cards, zone: 'stack' })) + ' by paying life equal to its mana value rather than paying its mana cost';
      if (r.anyYard) return ruleText({ ...r, anyYard: undefined } as RuleModIR).replace(/your graveyard/g, 'any graveyard').replace(/put into any graveyard/, 'put into a graveyard');
      if (r.after) return ruleText({ ...r, after: undefined } as RuleModIR) + '. If a spell cast this way would be put into your graveyard, exile it instead';
      if (r.enterWith) return ruleText({ ...r, enterWith: undefined } as RuleModIR) + '. If you cast a spell this way, that permanent enters with ' + (r.enterWith.n === 1 ? 'a ' : r.enterWith.n + ' ') + r.enterWith.kind + (r.enterWith.n === 1 ? ' counter' : ' counters') + ' on it' + (r.enterWith.also ? ' and is ' + article(r.enterWith.also.join(' ')) + ' in addition to its other types' : '');
      if (r.eachType) return 'During each of your turns, you may play a land and cast a permanent spell of each permanent type from your ' + r.zone;
      if (r.gains) return ruleText({ ...r, gains: undefined } as RuleModIR) + '. If you do, it gains ' + grantedText(r.gains);
      if (r.orLand) return 'Once during each of your turns, you may play a land or cast ' + article(filterText({ ...r.cards, zone: 'stack' })) + ' from your ' + r.zone;
      if (r.oncePerTurn && !r.yourTurn && !r.play) return 'Once each turn, you may cast ' + article(filterText({ ...r.cards, zone: 'stack' })) + ' from ' + (r.zone === 'library' ? 'the top of your library' : 'your ' + r.zone) + (r.extra ? ', and pay this as well: ' + costText({ parts: r.extra }) : '');
      if (r.cards.nameIsSelf) return 'You may cast ~ from ' + (r.zone === 'exile' ? '' : 'your ') + r.zone + (r.instead ? ' by paying ' + costText(r.instead) + ' rather than paying its mana cost' : '') + (r.extra ? ' by paying this as well: ' + costText({ parts: r.extra }) : '') + (r.using ? ' using its ' + r.using + ' ability' : '');
      if (r.then) return ruleText({ ...r, then: undefined, thenOf: undefined } as RuleModIR) + '. If you cast ' + (r.thenOf ? article(filterText({ ...r.thenOf, zone: 'stack' })) : 'a spell') + ' this way, ' + (r.then === 'tapped' ? 'it enters tapped' : 'it gains haste until end of turn');
      if (r.extra) return ruleText({ ...r, extra: undefined } as RuleModIR) + ', and pay this as well: ' + costText({ parts: r.extra });
      if (r.zone === 'exile') return 'You may ' + (r.play ? 'play ' + filterText(r.cards, true) : 'cast spells from among ' + filterText(r.cards, true));
      if (r.zone === 'library') return 'You may ' + (r.play ? 'play ' + filterText(r.cards, true) : 'cast ' + filterText({ ...r.cards, zone: 'stack' }, true)) + ' from the top of your library';
      // "Once during each of your turns, you may cast a Dragon creature spell from your graveyard" (grammar/casts.ts).
      if (r.oncePerTurn && r.yourTurn && r.play) return 'Once during each of your turns, you may play ' + article(filterText(r.cards, false)) + ' from your ' + r.zone;
      if (r.oncePerTurn && r.yourTurn) return 'Once during each of your turns, you may cast ' + article(filterText({ ...r.cards, zone: 'stack' })) + ' from your ' + r.zone;
      if (!r.play && !(r.cards.types ?? []).includes('land')) return 'You may cast ' + filterText({ ...r.cards, zone: 'stack' }, true) + ' from your ' + r.zone;
      return 'You may play ' + filterText(r.cards, true) + ' from your ' + r.zone;
    case 'manual': return r.text;
    case 'flashIfTargets': return 'You may cast ~ as though it had flash if it targets a commander';
    case 'companion': return r.text;
    case 'dayAsEnters': return "if it's neither day nor night, it becomes day as ~ enters";
    case 'commanderColor': return 'If ~ is your commander, choose a color before the game begins. ~ is the chosen color';
    case 'openingHand': return !r.later ? 'If ~ is in your opening hand' + (r.notFirst ? " and you're not the starting player" : '') + ', you may begin the game with it on the battlefield' + (r.counter ? ' with a ' + r.counter + ' counter on it' : '') + (r.exiles ? '. If you do, exile a card from your hand' : '')
      : 'You may reveal ~ from your opening hand. If you do, at the beginning of ' + (r.later.when.step === 'main1' ? 'your first main phase of the game' : r.later.when.whose === 'your' ? 'your first upkeep' : 'the first upkeep') + ', ' + effectText(r.later.effect).replace(/^[A-Z]/, (ch) => ch.toLowerCase()).replace(/\.$/, '');
    case 'copyEquippedTokens': if (r.tokens) return 'if you would create one or more tokens, you may instead create that many ' + r.tokens.map((t) => tokenText(t, 2).replace(/^(?:two|2) /, '')).join(' or that many ');
      if (r.of) return 'the first time you would create one or more tokens ' + (r.yourTurn ? 'during each of your turns' : 'each turn') + ', you may instead ' + (r.of === 'chosen' ? 'choose a creature other than ~ and create that many tokens that are copies of that creature' : 'create that many tokens that are copies of enchanted permanent');
      return 'as long as ~ is attached to a creature, the first time you would create one or more tokens each turn, you may instead create that many tokens that are copies of equipped creature';
    case 'sacrificeForLess': return 'As an additional cost to cast ~, you may ' + (r.part ? anyNumberGiven(r.part) : 'sacrifice any number of nonland permanents') + ', each taking {' + (r.n ?? 1) + '} off';
    case 'manaLifeCost': return 'mana abilities of ~ cost an additional ' + r.n + ' life to activate';
    case 'cantBeAttacked': return "can't be attacked";
    case 'loyaltyTwice': return 'You may activate the loyalty abilities of ' + (r.self ? '~' : 'planeswalkers you control') + ' twice each turn';
    case 'loyaltyAgain': return 'For each planeswalker you control, you may activate one of its loyalty abilities once more';
    case 'onceMore': return r.fresh ? "As long as you haven't activated an exhaust ability this turn, you may activate exhaust abilities as though they haven't been activated" : 'Each ' + (r.sort === 'powerUp' ? 'power-up' : r.sort) + ' ability of permanents you control can be activated an additional time';
    case 'loyaltyAnyTime': if (r.yours) return "You may activate loyalty abilities of planeswalkers you control on any player's turn any time you could cast an instant"; return "You may activate loyalty abilities of ~ on any player's turn any time you could cast an instant";
    case 'counterCap': return "~ can't have more than " + r.n + ' ' + r.kind + ' counters on it';
    case 'paidWithManaOf': return r.made === 'nothing' ? "no mana can be spent to cast ~" : 'spend only mana produced by ' + MADE_BY[r.made] + ' to cast ~';
    case 'cantBeCopied': return "~ can't be copied";
    case 'attachOnly': return '~ can be attached only to ' + aFilter(r.to);
    case 'asTurnedUp': return 'As ~ is turned face up, put ' + r.n + ' ' + r.kind + ' counters on it';
    case 'cantBeCountered': return "~ can't be countered";
    case 'additionalCost': if (r.forFlash) return r.cost.parts.length > 0 ? 'You may cast ~ as though it had flash with this additional cost: ' + costText(r.cost) : 'You may cast ~ as though it had flash if you pay ' + costText(r.cost) + ' more to cast it';
        if (r.cost.only && r.cost.parts.length === 0 && !r.cost.mana) return onlyText(r.cost.only).slice(1, -1);
      return 'As an additional cost to cast ~, ' + (r.optional ? (r.cost.parts.length === 0 && r.cost.mana ? 'you may pay ' : 'you may ') : '') + costText(r.cost).replace(/^[A-Z]/, (ch) => ch.toLowerCase()) + [r.or, r.orToo].map((c) => (c ? (c.parts.length === 0 ? ' or pay ' : ' or ') + costText(c).replace(/^[A-Z]/, (ch) => ch.toLowerCase()) : '')).join('');
    case 'activateLess': return (r.first ? 'The first activated ability you activate' : 'Activated abilities you activate') + (r.yourTurn ? ' during your turn' : '') + (r.first ? ' that targets ' : ' that target ') + aFilter(r.targets) + (r.first ? ' costs {' : ' cost {') + r.n + '} less to activate';
    case 'abilitiesLess': return abilitiesLessText(r);
    case 'keywordLess': return r.kw.charAt(0).toUpperCase() + r.kw.slice(1) + ' costs' + (r.who === 'you' ? ' you pay' : r.who === 'opponents' ? ' your opponents pay' : '') + ' cost {' + (isNum(r.n) ? r.n : 'X') + '} ' + (r.more ? 'more' : 'less') + (isNum(r.n) ? '' : ', where X is ' + quantityText(r.n));
    case 'payNothing': {
      if (r.sort === 'foretell') return 'The first card you foretell each turn costs {0} to foretell';
      const what = r.sort === 'equip' ? 'equip ability you activate' : r.sort === 'powerUp' ? 'power-up ability you activate' : 'card you cycle';
      return 'You may pay {0} rather than pay ' + (r.first ? 'the ' + (r.sort === 'powerUp' ? 'power-up' : r.sort) + ' cost of the first ' + what + (r.first === 'yourTurn' ? ' during each of your turns' : ' each turn') : r.sort + ' costs');
    }
    case 'anyTime': return r.sort === 'equip' ? 'You may activate equip abilities any time you could cast an instant' : "Foretelling cards from your hand can be done on any player's turn";
    case 'equipLess': return 'Equip abilities you activate' + (r.self ? ' that target ~' : '') + ' cost {' + r.n + '} less to activate';
    case 'spellsHave': {
      const one = r.nth !== undefined || r.next === true;
      const { manaValue: mv, commander, ...kinds } = r.spells;
      const least = !one && mv?.[0] === '>=' && typeof mv[1] === 'number' ? ' with mana value ' + mv[1] + ' or greater' : null;
      const spells = (commander ? 'commander ' : '') + filterText({ ...kinds, ...(mv && least === null ? { manaValue: mv } : {}), zone: 'stack' }, !one);
      const from = r.from === undefined ? '' : r.from === 'hand' ? ' from your hand' : r.from === 'notHand' ? ' from anywhere other than your hand' : ' from ' + r.from;
      if (r.next) return 'the next ' + spells + ' you cast this turn has ' + givenText(r.ability, r.own);
      return (one ? 'The ' + ordinalWord(r.nth as number) + ' ' + spells : spells.replace(/^./, (ch) => ch.toUpperCase())) + ' you cast' + from + (least ?? '') + (one ? ' each turn' + (r.manaFrom ? ' that mana from a ' + r.manaFrom + ' was spent to cast' : '') + ' has ' : r.manaFrom ? ' that mana from ' + article(r.manaFrom) + ' was spent to cast have ' : ' have ') + givenText(r.ability, r.own);
    }
    case 'cardsHave': if (r.everyone) return 'Each ' + filterText(r.cards, false).replace(/(?:(?:^| )card)?$/, ' card').trim() + " in each player's hand has " + givenText(r.ability, r.own); if (r.zone === 'exile') return 'So has each ' + filterText(r.cards, false) + ' card you own in exile'; return 'Each ' + filterText({ ...r.cards, zone: r.zone, controller: 'you' }, false).replace(/^(?!.*\bcards? )(.*?)(?= in your )/, '$1 card') + ' has ' + givenText(r.ability, r.own);
    case 'spellsEvoke': return filterText({ ...r.spells, zone: 'stack' }, true).replace(/^./, (ch) => ch.toUpperCase()) + ' you cast from your hand have evoke ' + costText(r.cost);
    case 'yardFlashback': return 'Each of the ' + filterText(r.cards, true) + " in your graveyard has flashback, for that card's mana cost";
    case 'lookAtExiled': return 'You may look at cards exiled with ~';
    case 'lookAtFaceDown': return "You may look at face-down creatures you don't control any time";
    case 'nextSpell': return 'The next ' + filterText({ ...r.spells, zone: 'stack' }) + ' you cast ' + { uncounterable: "can't be countered", flash: 'can be cast as though it had flash', convoke: 'has convoke', improvise: 'has improvise', free: 'can be cast without paying its mana cost' }[r.gets];
    case 'flashFor': if (r.nth !== undefined) return 'You may cast the ' + (['first', 'second', 'third'][r.nth - 1] ?? r.nth + 'th') + ' ' + filterText({ ...r.spells, zone: 'stack' }) + ' you cast each turn as though it had flash';
      return (r.who === 'eachPlayer' ? 'Any player may cast ' : 'You may cast ') + filterText({ ...r.spells, zone: 'stack' }, true) + (r.from ? ' from the top of your library' : '') + ' as though they had flash';
    case 'lookAtTop': return 'You may look at the top card of your library any time';
    case 'revealHands': return r.who === 'you' ? 'Play with your hand revealed' : (r.who === 'eachPlayer' ? 'Players' : 'Your opponents') + ' play with their hands revealed';
    case 'flashIf': return 'You may cast ~ as though it had flash' + (r.xMost !== undefined ? ' if X is ' + r.xMost + ' or less' : '') + (r.cond ? ' if ' + conditionText(r.cond) : '') + (r.ifLate ? ". If you cast it any time a sorcery couldn't have been cast, its controller sacrifices it at the beginning of the next cleanup step" : '');
    case 'searchTop': return 'If an opponent would search a library, that player searches the top ' + r.n + ' cards of that library instead';
    case 'cantCauseSearch': return "Spells and abilities your opponents control can't cause their controller to search their library";
    case 'payBan': return "Players can't pay life" + (r.sacrifice ? ' or sacrifice ' + filterText(r.sacrifice, true) : '') + ' to cast spells or activate abilities' + (r.notMana ? " that aren't mana abilities" : '');
    case 'cantCauseDiscard': return "Spells and abilities your opponents control can't cause you to discard cards";
    case 'cantCauseSacrifice': return r.yourTriggers ? "Triggered abilities you control can't cause you to sacrifice or exile " + filterText(r.what, true) + ' you control' : "Spells and abilities your opponents control can't cause you to sacrifice " + filterText(r.what, true);
    case 'altCostOf': return altCostOfText(r);
    case 'altCost':
      if (r.cost.mana === undefined || r.cost.parts.length > 0) {
        const lead = r.cond ? 'If ' + conditionText(r.cond) + ', you may ' : 'You may ';
        return r.cost.mana === undefined && r.cost.parts.length === 0 ? lead + 'cast ~ without paying its mana cost'
          : lead + costText(r.cost).replace(/^[A-Z]/, (ch) => ch.toLowerCase()) + " rather than pay ~'s mana cost";
      }
      return 'You may cast ~ ' + (r.from ? 'from your ' + r.from + ' ' : '') + (r.cost.parts.length === 0 && !r.cost.mana ? 'without paying its mana cost' : 'for ' + costText(r.cost)) + (r.cond ? ' if ' + conditionText(r.cond) : '');
    case 'colorAs': return 'You may spend ' + COLOR_NAMES[r.mana] + ' mana as though it were ' + COLOR_NAMES[r.as] + ' mana';
    case 'offering': return 'You may cast ~ any time you could cast an instant by sacrificing ' + aFilter(r.what) + ' and paying the difference in mana costs';
    case 'neverAimed': return "You can't choose " + article(filterText(r.filter, false)) + " as ~'s target as you cast it";
    case 'mostX': return "X can't be greater than " + quantityText(r.n);
    case 'anyMana': return (r.who === 'you' ? 'You may' : 'Players may') + ' spend mana ' + (r.color ? 'as though it were mana of any color' : 'of any type') + (r.own ? " to activate ~'s abilities" : r.only ? ' to ' + spendText(r.only) : '');
    case 'leastCost': return 'Each spell that would cost less than ' + String(r.n) + ' mana to cast costs ' + String(r.n) + ' mana to cast';
    case 'lifeForColor': return 'For each {' + r.color + '} in a cost, you may pay 2 life rather than pay that mana';
    case 'moreDevotion': return 'Your devotion to each color and each combination of colors is increased by ' + r.n;
    case 'twoCoins': return 'If you would flip a coin, instead flip two coins and ignore one';
    case 'firstCoinsWon': return 'The first time you flip one or more coins each turn, those coins come up heads and you win those flips';
    case 'radHeals': return 'You gain life rather than lose life from radiation';
    case 'extraDie': return 'If you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll';
    case 'assist': return 'Assist: another player can pay up to {' + (r.n === 'x' ? 'X' : r.n) + "} of ~'s cost";
    case 'castOnlyIf': if (r.from) return 'Cast ~ only from your graveyard'; return 'Cast ~ only ' + [...(r.during ? ['during ' + duringText(r.during)] : []), ...(r.cond ? [onlyIfText(r.cond)] : [])].join(' and only ');
    case 'keepsCounters': return "Counters remain on ~ as it moves to any zone other than a player's hand or library";
    case 'facesAgain': return 'If an opponent would face a villainous choice, they face that choice an additional time';
    case 'revealsFirstDraw': return (r.may ? 'You may reveal' : 'Reveal') + ' the first card you draw ' + (r.yourTurn ? 'on each of your turns' : 'each turn') + ' as you draw it';
    case 'winOnEmptyDraw': return (r.who === 'you' ? 'If you would draw a card while your library has no cards in it, you win' : 'If a player would draw a card while their library has no cards in it, that player wins') + ' the game instead';
    default: return r.k;
  }
}

/** The players a static rule is about, as a sentence starts. */
const GROUP_WORDS: Readonly<Partial<Record<PlayerRef, string>>> = { you: 'You', eachOpponent: 'Your opponents', eachPlayer: 'Players' };

/** "can't gain life", "can't cast more than one spell each turn"; one: said of a single player ("has hexproof"). */
const hexproofSeen = (r: Extract<RuleModIR, { k: 'playerCant' }>): string => (r.players ? 'your opponents and ' : '') + filterText(r.filter ?? {}, true) + ' with hexproof can be the targets of spells and abilities' + (r.who === 'you' ? ' you control' : '') + " as though they didn't have hexproof";

/** "~ enters with your choice of a deathtouch counter or a lifelink counter on it". */
const counterChoiceText = (kinds: readonly string[], n: Quantity): string => '~ enters with your choice of '
  + (n === 1 ? list(kinds.map((k) => (/^[aeiou]/i.test(k) ? 'an ' : 'a ') + k + ' counter'), 'or') + ' on it' : String(n) + ' different counters on it from among ' + list([...kinds], 'and'));

/** "Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast from exile", "you may cast Dragon spells without paying their mana costs". */
function altCostOfText(r: Extract<RuleModIR, { k: 'altCostOf' }>): string {
  const free = r.cost.mana === undefined && r.cost.parts.length === 0;
  if (r.firstOfTurn) return 'The first spell each player casts during each of their turns may be cast without paying its mana cost';
  if (r.value) return 'You may pay {X} rather than pay the mana cost for ' + filterText({ ...r.spells, zone: 'stack' }, true) + " you cast, where X is that spell's mana value";
  const often = !r.once ? '' : r.ownTurn ? 'once during each of your turns, ' : 'once each turn, ';
  const one = filterText({ ...r.spells, zone: 'stack' }, !r.once);
  const spells = (r.once ? (/^[aeiou]/i.test(one) ? 'an ' : 'a ') : '') + one + (r.who === 'you' && !free ? ' you cast' : '') + (r.from ? ' from ' + r.from.map((z) => (z === 'hand' ? 'your hand' : z)).join(' or ') : '');
  const who = r.who === 'eachPlayer' ? 'any player may ' : 'you may ';
  const text = often + who + (free ? 'cast ' + spells + ' without paying ' + (r.once ? 'its mana cost' : 'their mana costs')
    : 'pay ' + costText(r.cost).replace(/^Pay /, '') + ' rather than pay the mana cost for ' + spells);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function playerCantText(r: Extract<RuleModIR, { k: 'playerCant' }>, one: boolean): string {
  const { during, exceptMana, exceptLoyalty, did, ...rest } = r;
  const spared = exceptMana ? " unless they're mana abilities" + (exceptLoyalty ? ' or loyalty abilities' : '') : '';
  if (did) return 'who ' + (did === 'spell' ? 'cast a spell' : did === 'attackedYours' ? 'attacked you or a planeswalker you control' : 'attacked') + ' this turn ' + playerCantText(rest, one);
  if (during === 'othersTurns' || during === 'offSorcery') return playerCantText(rest, one).replace(/^can't/, 'can') + (during === 'othersTurns' ? ' only during their own turns' : ' only any time they could cast a sorcery');
  if (during === 'combat') return playerCantText(rest, one) + ' during combat' + spared;
  if (during || exceptMana) return playerCantText(rest, one) + (during ? ' during their main phases' : '') + spared;
  switch (r.what) {
    case 'ignoreHexproof': return hexproofSeen(r);
    case 'startOver': return 'start over instead of losing the game';
    case 'protected': return r.filter?.controller === 'thatPlayer' || r.filter?.ofSeat !== undefined ? 'gain protection from that player' : r.filter?.controller === 'opponent' ? 'have protection from each of your opponents' : r.filter?.chosenName ? 'have protection from the chosen card name' : r.filter?.types ? 'have protection from ' + r.filter.types.map((type) => (type === 'sorcery' ? 'sorceries' : type + 's')).join(' and from ') : 'gain protection from everything';
    case 'gainLife': return "can't gain life";
    case 'becomeMonarch': return "can't become the monarch";
    case 'blockMany': return "can't block with more than " + (r.limitPerTurn === 1 ? 'one creature' : r.limitPerTurn + ' creatures');
    case 'drawCards': return r.limitPerTurn === undefined ? "can't draw cards" : "can't draw more than " + r.limitPerTurn + (r.limitPerTurn === 1 ? ' card' : ' cards') + ' each turn';
    case 'search': return "can't search libraries";
    case 'getCounters': return "can't get " + (r.counterKind ?? 'any') + ' counters';
    case 'cast':
      if (r.limitPerTurn !== undefined && r.more) return 'can cast only ' + String(r.limitPerTurn) + ' more ' + filterText({ ...r.filter, zone: 'stack' }, r.limitPerTurn !== 1);
      if (r.limitPerTurn !== undefined) return "can't cast more than " + r.limitPerTurn + ' ' + filterText({ ...r.filter, zone: 'stack' }, r.limitPerTurn !== 1) + ' each turn';
      return "can't cast " + filterText({ ...r.filter, zone: 'stack' }, true) + (!r.from ? '' : r.from.length === 4 ? ' from anywhere other than hands' : ' from ' + r.from.map((z) => ({ graveyard: 'graveyards', library: 'libraries', hand: 'their hands' } as Record<string, string>)[z] ?? z).join(' or '));
    case 'activate': if (r.loyalty) return "can't activate planeswalkers' loyalty abilities"; if (r.cycling) return "can't cycle cards";
      return "can't activate abilities" + (r.from ? ' of cards in graveyards' : r.filter ? ' of ' + filterText(r.filter, true) : '');
    case 'playLand': return r.from ? "can't play lands from " + (r.from[0] === 'hand' ? 'their hands' : 'graveyards') : "can't play lands" + (r.filter?.chosenName ? ' with that name' : '');
    case 'loseGame': return "can't lose the game";
    case 'loseToLife': return "don't lose the game for having 0 or less life";
    case 'winGame': return "can't win the game";
    case 'gainControl': return "can't gain control of permanents you own";
    case 'beTargeted': return (one ? 'has ' : 'have ') + (r.by === 'opponents' ? (r.colors ? r.colors.map((c) => 'hexproof from ' + (({ W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' } as const)[c])).join(' and ') : 'hexproof') : 'shroud');
  }
}

/** What follows the objects a rule is about: "can't be sacrificed". */
function objectCantText(r: Extract<RuleModIR, { k: 'objectCant' }>): string {
  switch (r.what) {
    case 'beSacrificed': return "can't be sacrificed";
    case 'enter': return "can't enter the battlefield from " + (r.from ?? []).map((z) => ({ library: 'libraries', hand: 'hands', graveyard: 'graveyards' } as Record<string, string>)[z] ?? z).join(' or ');
    case 'becomeUnattached': return "can't become unattached unless equipped creature leaves the battlefield";
    case 'getCounters': return r.counterKind === undefined ? "can't have counters put on them" : "can't get " + r.counterKind + ' counters';
    case 'transform': return "can't transform";
    case 'beTurnedUp': return "can't be turned face up";
    case 'beEquipped': return "can't be equipped";
    case 'becomeUntapped': return "can't become untapped";
    case 'beEnchanted': return "can't be enchanted by other Auras";
    case 'becomeSuspected': return "can't become suspected";
    case 'loseCounters': return "can't have " + (r.counterKind ?? 'any') + ' counters removed from them';
    case 'crewVehicles': return "can't crew Vehicles";
    case 'beCountered': return "can't be countered" + (r.bySpells ? ' by ' + filterText({ ...r.bySpells, zone: 'stack' }, true) : '');
    case 'beTargeted': {
      const theirs = r.by?.who !== 'anyone';
      if (r.by?.sources) {
        const spells = filterText({ ...r.by.sources, zone: 'stack' }, true);
        return "can't be the target of " + (r.by.only ? '' : spells + ' or ') + 'abilities from ' + spells.replace(/spells$/, 'sources') + (theirs ? ' your opponents control' : '');
      }
      if (r.by?.only) return "can't be the target of abilities" + (theirs ? ' your opponents control' : '');
      if (r.by?.spells === undefined) return "can't be the target of spells or abilities" + (theirs ? ' your opponents control' : '');
      const { colors, ...rest } = r.by.spells;
      if (colors && colors.length > 1 && Object.keys(rest).length === 0) return "can't be the target of " + colors.map((c) => COLOR_NAMES[c]).join(' or ') + ' spells' + (theirs ? ' your opponents control' : '');
      return "can't be the target of " + filterText({ ...r.by.spells, zone: 'stack', ...(theirs ? { controller: 'opponent' as const } : {}) }, true);
    }
  }
}

/** A cost change (CR 601.2f); turn: one made by an effect for the turn. */
function costChangeText(r: Extract<RuleModIR, { k: 'costChange' }>, turn: boolean): string {
  if (r.notOwnTurn) { const { notOwnTurn: _n, ...rest } = r; return costChangeText(rest, turn) + " except during its controller's turn"; }
  if (r.most !== undefined) { const { most, ...rest } = r; return costChangeText(rest, turn) + ". This effect can't reduce its cost more than " + most + ' times over'; }
  if (r.by) { const { by: _b, ...rest } = r; return costChangeText(rest, turn).replace(' to cast', ' to cast by ' + r.by); }
  const spells = filterText({ ...r.spells, zone: 'stack' }, r.nth === undefined && !r.next);
  if (r.forLife !== undefined) return 'As an additional cost to cast ' + spells + ', you may pay ' + r.forLife + ' life. Those spells cost ' + r.delta.map(symbolText).join('') + ' less to cast if you paid life this way. This effect reduces only the amount of colored mana you pay';
  const cast = (r.who === 'you' ? ' you cast' : r.who === 'eachOpponent' ? ' your opponents cast' : r.who === 'eachPlayer' ? '' : ' ' + PLAYER_WORDS[r.who] + ' casts') + (r.from && !r.self && r.from.join() !== 'graveyard,exile,library,command' ? ' from ' + r.from.map((z) => (z === 'graveyard' ? (r.who === 'you' ? 'your graveyard' : 'graveyards') : z)).join(' or from ') : '') + (r.targetsChosenPlayer ? ' that target the chosen player' : '') + (r.targetsSelf ? ' that target ~' : r.targetsAttached ? ' that target what ~ is attached to' : r.targetsYours ? ' that target you or a permanent you control' : '') + (r.from?.join() === 'graveyard,exile,library,command' ? ' from anywhere other than ' + (r.who === 'you' ? 'your' : 'their') + ' hand' : '') + (r.targets && !r.self ? ' that target ' + aFilter(r.targets) : '');
  if (r.self && r.targets) return '~ costs ' + r.delta.map(symbolText).join('') + (r.reduce ? ' less' : ' more') + ' to cast if it targets ' + aFilter(r.targets) + (r.targetsA ? ' that target ' + article(filterText(r.targetsA)) : '');
  if (r.self && r.from?.join() === 'graveyard') { const { from: _f, ...rest } = r; return costChangeText(rest, turn).replace(' to cast', ' to cast from your graveyard'); }
  const subject = r.self ? '~ costs' : r.next ? 'The next ' + spells + ' you cast this turn costs' : r.nth !== undefined ? 'The ' + (['first', 'second', 'third'][r.nth - 1] ?? r.nth + 'th') + ' ' + spells + (r.who === 'eachOpponent' ? ' each opponent casts' : r.who === 'eachPlayer' ? ' each player casts' : ' you cast') + ' each turn costs' : cap(spells) + cast + (turn && cast !== '' ? ' this turn' : '') + ' cost';
  const dir = r.reduce ? ' less' : ' more';
  if (r.life !== undefined) return subject + ' an additional ' + r.life + ' life to cast' + (r.per === undefined ? '' : typeof r.per === 'object' && 'targets' in r.per ? ' for each target' + (r.per.targets === 'all' ? '' : ' beyond the first') : ' for each of ' + quantityText(r.per));
  const amount = r.delta.map(symbolText).join('');
  const end = turn && cast === '' ? ' this turn' : '';
  const per = r.per;
  if (per === undefined) return subject + ' ' + amount + dir + ' to cast' + end + (r.coloredOnly ? '. This effect reduces only the amount of colored mana you pay' : '');
  if (typeof per === 'object' && 'x' in per) return subject + ' {X}' + dir + ' to cast' + end;
  if (typeof per === 'object' && 'ofSpell' in per) return subject + ' ' + amount + dir + ' to cast for each ' + (per.ofSpell === 'named' ? 'card with its name in your graveyard' : per.ofSpell === 'exiledTypes' ? 'card type it shares with cards exiled with ~' : per.ofSpell === 'targets' ? filterText(per.filter) + ' it targets' : filterText(per.filter) + ' its caster controls');
  if (typeof per === 'object' && 'targets' in per) return subject + ' ' + amount + dir + ' to cast for each target' + (per.targets === 'all' ? '' : ' beyond the first');
  if (typeof per === 'object' && 'happened' in per && per.happened === 'creatureAttacked') return subject + ' ' + amount + dir + ' to cast for each creature ' + (per.who === 'you' ? 'you attacked with' : 'that attacked') + ' this turn';
  if (typeof per === 'object' && 'happened' in per && per.happened === 'lifeGained') return subject + ' ' + amount + dir + ' to cast for each 1 life you gained this turn';
  if (typeof per === 'object' && 'happened' in per && per.happened === 'spell' && per.who === 'opponents') return subject + ' ' + amount + dir + ' to cast for each spell your opponents have cast this turn';
  if (typeof per === 'object' && 'happened' in per && per.happened === 'spell' && per.who === 'thatPlayer') return subject + ' ' + amount + dir + ' to cast for each other spell its caster has cast this turn';
  if (typeof per === 'object' && 'happened' in per && per.happened === 'spell') return subject + ' ' + amount + dir + ' to cast for each spell you have already cast this turn';
  if (typeof per === 'object' && 'happened' in per && per.happened === 'lifeLost' && per.who === 'opponents') return subject + ' ' + amount + dir + ' to cast for each 1 life your opponents have lost this turn';
  if (typeof per === 'object' && 'countersOn' in per) return subject + ' ' + amount + dir + ' to cast for each ' + per.kind + ' counter on ' + (per.countersOn.t === 'self' ? '~' : 'it');
  if (typeof per === 'object' && 'count' in per) return subject + ' ' + amount + dir + ' to cast for each ' + (per.distinct ? 'differently named ' : '') + filterText(per.count);
  if (r.delta.some((s) => s.kind !== 'generic')) return subject + ' ' + amount + dir + ' to cast for each of ' + quantityText(per);
  // "{2} less for each" of something: twice as much as there are.
  const each = r.delta.length === 1 && r.delta[0]?.kind === 'generic' ? r.delta[0].n : 1;
  return subject + ' X' + dir + ' to cast, where X is ' + (each === 1 ? '' : each === 2 ? 'twice ' : each + ' times ') + quantityText(per);
}

const REPLACE_WORDS: ReplaceWords = { a: (f) => aFilter(f), many: (f) => filterText(f, true), ref: (r) => refText(r), dur: (d) => durText(d), token: (spec, n) => tokenText(spec, n), quantity: (q) => quantityText(q) };

function replacementText(rep: ReplacementIR): string {
  // "If an opponent was dealt damage this turn, ~ enters with ..." (grammar/replacementWhen.ts); "enters tapped unless ..." has words of its own.
  const { unless, ...r } = rep;
  if (unless === undefined || (rep.event === 'enter' && rep.apply.k === 'entersTapped' && (unless.c !== 'not' || rep.unlessReveal !== undefined))) return plainReplacementText(rep);
  // "If you would draw a card while your library has no cards in it, ...".
  if (rep.event === 'draw' && rep.apply.k === 'instead' && unless.c === 'not') return plainReplacementText(r).replace('would draw a card', 'would draw a card while ' + conditionText(unless.cond));
  return plainReplacementText(r) + (rep.event === 'enter' ? ' if ' : ' as long as ') + conditionText(unless.c === 'not' ? unless.cond : { c: 'not', cond: unless });
}

function plainReplacementText(r: ReplacementIR): string {
  if (r.apply.k === 'redirect' && r.apply.to === 'itsController') return 'All damage that would be dealt to the creature ~ is attached to is dealt to its controller instead';
  if (r.apply.k === 'redirect') return 'All ' + (r.match.combat ? 'combat ' : r.match.combat === false ? 'noncombat ' : '') + 'damage that would be dealt to you ' + (r.match.orYou ? 'and other permanents you control ' : '') + (r.match.source !== undefined && r.match.source !== 'self' ? 'by ' + filterText(r.match.source, true) + ' ' : '') + 'is dealt to ' + (r.apply.to === 'self' ? '~' : 'the creature ~ is attached to') + ' instead';
  if (r.apply.k === 'moveInstead' && r.apply.life && typeof r.match.what === 'object') return 'If a ' + filterText(r.match.what, false) + ' would die, instead exile it and you gain ' + r.apply.life + ' life';
  // "Instead" in general (explainReplace.ts).
  const more = replacementNewer(r, REPLACE_WORDS, (e) => effectText(e)) ?? replacementMore(r, REPLACE_WORDS);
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
  if (r.event === 'damage' && r.apply.k === 'prevent' && r.apply.countersOnIt && r.apply.eachPrevented) return 'If ' + (r.match.combat === undefined ? '' : r.match.combat ? 'combat ' : 'noncombat ') + 'damage would be dealt to ~, prevent that damage. Put a ' + r.apply.countersOnIt + ' counter on ~ for each 1 damage prevented this way';
  if (r.event === 'damage' && r.apply.k === 'prevent' && r.apply.countersOnIt && (r.match.toAttached || r.match.what === 'self')) return 'If ' + (r.match.toAttached ? 'the permanent it is attached to' : '~') + ' would be dealt damage, prevent that damage and put that many ' + r.apply.countersOnIt + ' counters on it';
  if (r.event === 'damage' && r.apply.k === 'prevent') {
    const m = r.match;
    const would = (): string => 'If ' + (m.source === undefined ? 'a source' : sourceText(m.source, REPLACE_WORDS)) + ' would deal ' + (m.least !== undefined ? m.least + ' or more ' : m.most !== undefined ? m.most + ' or less ' : '') + (m.combat === true ? 'combat ' : m.combat === false ? 'noncombat ' : '') + 'damage' + damageTo(r, REPLACE_WORDS);
    if (r.apply.half) return would() + ', prevent half that damage, rounded up';
    if (m.least !== undefined || m.most !== undefined) return would() + ', prevent that damage';
    if (r.apply.n !== 'all' && m.source !== undefined) return would() + ', prevent ' + (typeof r.apply.n === 'number' ? r.apply.n + ' of that damage' : 'X of that damage, where X is ' + quantityText(r.apply.n));
    if (r.apply.but !== undefined) return 'If ' + (m.source === undefined ? 'a source' : sourceText(m.source, REPLACE_WORDS)) + ' would deal ' + (m.combat === true ? 'combat ' : m.combat === false ? 'noncombat ' : '') + 'damage' + damageTo(r, REPLACE_WORDS) + ', prevent all but ' + r.apply.but + ' of that damage';
    if (r.apply.takes || r.apply.gain) return 'If ' + (m.combat === true ? 'combat ' : m.combat === false ? 'noncombat ' : '') + 'damage would be dealt' + damageTo(r, REPLACE_WORDS) + ', prevent that damage' + (r.apply.takes ? (r.apply.takes.n === 'one' ? ' and remove a ' + r.apply.takes.kind + ' counter from it' : ' and remove that many ' + r.apply.takes.kind + ' counters from it') + (r.apply.takes.rads ? ', then give each player a rad counter for each ' + r.apply.takes.kind + ' counter removed this way' : '') : '. You gain life equal to the damage prevented this way');
    const to = m.toAttached ? ' to the permanent ~ is attached to' : m.orYou && m.what !== undefined && m.what !== 'self' ? ' to you and ' + filterText(m.what, true) : m.what === 'self' ? ' to ~' : m.what !== undefined ? ' to ' + filterText(m.what, true) : m.player !== undefined ? ' to ' + (m.player === 'you' ? 'you' : PLAYER_WORDS[m.player]) : m.recipient === 'player' ? ' to players' : m.recipient === 'permanent' ? ' to permanents' : '';
    const by = m.byAttached ? ' by the permanent ~ is attached to' : m.source === 'self' ? ' by ~' : m.source !== undefined ? ' by ' + filterText(m.source, true) : '';
    return 'Prevent ' + (r.apply.n === 'all' ? 'all ' : 'the next ' + amountText(r.apply.n) + ' ') + (m.combat === true ? 'combat ' : m.combat === false ? 'noncombat ' : '') + 'damage that would be dealt' + to + by;
  }
  const subject = r.match.what === 'self' || r.match.what === undefined ? '~ enters' : cap(filterText(r.match.what, true)) + ' enter';
  switch (r.apply.k) {
    case 'chooseAsEnters': return enterChoiceText(r.apply);
    case 'asEnters': return (r.apply.at === 'transforms' ? 'As ~ transforms' : r.apply.at ? 'As ~ is turned face up' : 'As ~ enters') + (r.apply.orTurnedUp ? ' or is turned face up' : '') + ', ' + effectText(r.apply.besides ? withItself(r.apply.effect) : r.apply.effect).replace(/^[A-Z](?=[a-z])/, (ch) => ch.toLowerCase()).replace(/\.$/, '');
    case 'sacrificesForCounters': return 'As ~ enters, you may sacrifice any number of ' + filterText(r.apply.filter, true) + '. ~ enters with ' + (r.apply.each === 1 ? '' : r.apply.each + ' times ') + 'that many +1/+1 counters on it';
    case 'entersPrepared': return subject + ' prepared';
    case 'entersAsCopy': {
      if (r.apply.fixed) return filterText(typeof r.match.what === 'object' ? r.match.what : {}, true).replace(/^[a-z]/, (ch) => ch.toUpperCase()) + ' enter as a copy of ' + (r.apply.fixed === 'self' ? '~' : 'enchanted creature');
      const also = [...(r.apply.keepName ? ['its name is ~'] : []), ...(r.apply.except ? [exceptText(r.apply.except, false).replace(/^, except /, '')] : []),
        ...(r.apply.keepAbilities ? ["it has ~'s other abilities"] : []), ...(r.apply.keepSize ? ["its power and toughness are equal to ~'s power and toughness"] : []),
        ...(r.apply.counters ?? []).map((k) => 'it enters with ' + (k.n === 1 ? 'an additional ' : amountText(k.n) + ' additional ') + k.kind + (k.n === 1 ? ' counter' : ' counters') + ' on it' + (k.ifType ? " if it's " + article(k.ifType) : k.ifYours ? ' if you control that creature' : ''))];
      const except = (also.length > 0 ? ', except ' + also.join(' and ') : '') + (r.apply.embalmed ? ', except if it was embalmed, ' + exceptText(r.apply.embalmed, false).replace(/^, except /, '') : '');
      return r.apply.dur ? 'As ~ enters, you may have it become a copy of ' + aFilter(r.apply.of) + ' until end of turn' + except : 'You may have ~ enter ' + (r.apply.tapped ? 'tapped ' : '') + 'as a copy of ' + aFilter(r.apply.of) + except + (r.apply.thenExile ? '. When you do, exile that card' : '');
    }
    case 'entersUntapped': return subject + ' untapped';
    case 'entersAlso': if (r.apply.pt) return 'As ' + (typeof r.match.what === 'object' ? aFilter(r.match.what) : '~') + ' enters, it becomes a ' + r.apply.pt.join('/') + ' ' + [...r.apply.modify.subtypes, ...r.apply.modify.types].join(' ') + ' in addition to its other types';
      return subject + ' as ' + article([...r.apply.modify.supertypes, ...r.apply.modify.subtypes, ...r.apply.modify.types].join(' ')) + ' in addition to its other types';
    case 'entersTapped': {
      if (r.unlessPayLife !== undefined) return 'As ~ enters, you may pay ' + r.unlessPayLife + " life. If you don't, ~ enters tapped";
      // "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless you revealed ... this way or ..." (grammar/revealLand.ts).
      if (r.unlessReveal) {
        const card = article(filterText({ ...r.unlessReveal, zone: 'hand' }).replace(/ (?:in|from) (?:your|a) hand$/, ''));
        const noun = /\bcard$/.test(card) ? card : card + ' card';
        return 'As ~ enters, you may reveal ' + noun + ' from your hand. ~ enters tapped unless you revealed ' + noun + ' this way' + (r.unless ? ' or ' + conditionText(r.unless) : '');
      }
      if (r.unlessPayLife !== undefined) return 'As ~ enters, you may pay ' + r.unlessPayLife + " life. If you don't, it enters tapped";
      return subject + ' tapped' + (r.unless ? ' unless ' + conditionText(r.unless) : '');
    }
    case 'entersWithCounters': if (r.apply.revealed) return 'As ~ enters, put ' + (r.apply.n === 1 ? 'a ' : amountText(r.apply.n) + ' ') + r.apply.kind + (r.apply.n === 1 ? ' counter' : ' counters') + ' on it for each ' + filterText({ ...r.apply.revealed, zone: 'hand' }) + ' you reveal';
      if (r.apply.choice) return counterChoiceText(r.apply.choice, r.apply.n).replace('~ enters', r.escaped ? '~ escapes' : '~ enters');
      if (r.kicked !== undefined) { const { kicked, ...rest } = r; return 'If ~ was kicked' + (kicked === '' ? '' : ' with its ' + kicked + ' kicker') + ', ' + replacementText(rest).replace(/^~/, 'it'); }
      if (r.optional) return 'You may have ~ enter with ' + (r.apply.n === 1 ? 'a' : amountText(r.apply.n)) + ' ' + r.apply.kind + (r.apply.n === 1 ? ' counter' : ' counters') + ' on it';
      if (r.escaped) return '~ escapes with ' + quantityText(r.apply.n) + ' ' + r.apply.kind + ' counters on it';
      if (!isNum(r.apply.n) && !('x' in r.apply.n)) return subject + ' with a number of ' + r.apply.kind + ' counters on it equal to ' + quantityText(r.apply.n);
      return subject + ' with ' + (r.apply.n === 1 ? 'a' : amountText(r.apply.n)) + ' ' + r.apply.kind + ' ' + (r.apply.n === 1 ? 'counter' : 'counters') + ' on it';
    case 'manual': return r.apply.text;
    case 'entersUnder': return 'As ' + subject + ", choose an opponent. It enters under that player's control";
    default: return subject;
  }
}

/** A keyword ability as printed (CR 702): "Ward {2}", "Protection from red", "Equip {1}{W}". */
export function keywordText(a: Extract<AbilityIR, { kind: 'keyword' }>): string {
  if (a.kw === 'ninjutsu' && a.arg === 'commander') { const { arg: _arg, ...plain } = a; return 'Commander ninjutsu' + keywordText(plain).slice('Ninjutsu'.length); }
  const name = KEYWORDS[a.kw].name;
  if (a.kw === 'partnerWith') return 'Partner with ' + (a.arg ?? '');
  if (a.ownManaCost) return name + ' for its mana cost' + (a.cost && a.cost.parts.length > 0 ? ' and ' + costText({ parts: a.cost.parts }).replace(/^[A-Z]/, (c) => c.toLowerCase()) : '');
  if (a.kw === 'prototype' && a.cost) return 'Prototype ' + costText(a.cost) + ' \u2014 ' + (a.arg ?? '');
  if (a.kw === 'gift') return 'Gift ' + (a.arg !== undefined && Object.hasOwn(GIFTS, a.arg) ? GIFTS[a.arg as keyof typeof GIFTS] : 'a card');
  if (a.kw === 'splice' && a.cost) return 'Splice onto ' + (a.filter?.subtypes ? 'Arcane' : 'instant or sorcery') + (a.cost.parts.length === 0 && !a.cost.tap ? ' ' : '—') + costText(a.cost);
  if (a.kw === 'splitSecond' && a.arg === 'kicked') return 'If ~ was kicked, it has split second';
  if (a.kw === 'casualty' && a.arg === 'x') return "Casualty X. The copy isn't legendary and has starting loyalty X";
  if (a.kw === 'casualty' || a.kw === 'ripple') return KEYWORDS[a.kw].name + ' ' + (a.n ?? 0);
  if (a.kw === 'saddle') return 'Saddle ' + (a.n ?? 0);
  if (a.kw === 'crew') return 'Crew ' + (a.n ?? 0);
  if (a.kw === 'toxic' && a.n !== undefined) return 'Toxic ' + a.n;
  if (a.kw === 'enchant' && a.arg !== undefined && !a.filter) return 'Enchant ' + a.arg;
  if (a.kw === 'suspend' && a.x !== undefined) return name + ' X—' + costText(a.cost as CostIR) + ". X can't be 0";
  if (a.kw === 'suspend' || a.kw === 'impending' || a.kw === 'awaken') return name + (a.n !== undefined ? ' ' + a.n : '') + (a.cost ? '—' + costText(a.cost) : '');
  if (a.kw === 'kicker' && a.xMin !== undefined) return name + ' ' + costText(a.cost as CostIR) + ". X can't be 0";
  if (a.kw === 'warp') return 'Warp ' + (a.cost ? costText(a.cost) : '');
  if (a.kw === 'devour' && (a.x !== undefined || a.filter)) return a.x !== undefined ? 'Devour X, where X is the number of creatures devoured this way' : 'Devour ' + filterText(a.filter as ObjectFilter) + ' ' + a.n;
  if (a.x !== undefined && ['firebending', 'annihilator', 'afflict', 'bushido', 'mobilize', 'ward'].includes(a.kw)) return name + (a.kw === 'ward' ? ' {X}' : ' X') + ', where X is ' + quantityText(a.x);
  if (a.kw === 'firebending') return 'Firebending ' + (a.n ?? 'X');
  if ((a.kw === 'rampage' || a.kw === 'renown' || a.kw === 'vanishing' || a.kw === 'mobilize' || a.kw === 'hideaway' || a.kw === 'devour' || a.kw === 'tribute' || a.kw === 'dredge' || a.kw === 'backup' || a.kw === 'annihilator' || a.kw === 'afflict' || a.kw === 'bushido' || a.kw === 'fabricate') && a.n !== undefined) return name + ' ' + a.n;
  if (a.less || a.limit) { const { less, limit, ...plain } = a; return keywordText(plain) + '.' + (less ? activateLessText(less).replace(/\.$/, '') : '') + (limit ? ' Activate only once each turn' : ''); }
  if (a.kw === 'equip' && a.cost && a.filter) return name + ' ' + filterText(a.filter) + (a.cost.parts.length === 0 ? ' ' : '—') + costText(a.cost);
  if (a.cost) {
    const onlyMana = a.cost.parts.length === 0 && !a.cost.tap && !a.cost.untap;
    const typed = a.kw === 'cycling' && a.arg ? (a.arg === 'basic land' ? 'Basic landcycling' : a.arg.charAt(0).toUpperCase() + a.arg.slice(1) + 'cycling') : name;
    return typed + (onlyMana ? ' ' : '—') + costText(a.cost);
  }
  if (a.quality) {
    const q = a.quality;
    return name + ' from ' + (q.k === 'itsColors' ? 'each of its colors' : q.k === 'exiledTypes' ? "each of the exiled card's card types" : q.k === 'chosenPlayer' ? 'the chosen player' : 'each ' + (q.k === 'colorsAmong' ? 'color' : 'mana value') + ' among ' + filterText(q.of, true));
  }
  if (a.filter) {
    if (a.kw === 'protection' && a.filter.chosenColor) return name + ' from the chosen color' + (a.spares ? " (this effect doesn't remove ~)" : a.sparesAll ? " (this effect doesn't remove Auras" + (a.sparesAll === 'yours' ? ' and Equipment you control that are already attached to it' : '') + ')' : '');
    if (a.kw === 'landwalkOf') return (a.filter.supertypes ? a.filter.supertypes.join(' ') + ' landwalk' : name) + (a.filter.chosenType ? ' of the chosen type' : ' of ' + (a.filter.subtypes ?? []).join(' and '));
    if (a.kw === 'protection' && a.filter.controller === 'opponent' && Object.keys(a.filter).length === 1) return name + ' from each of your opponents';
    if (a.kw === 'protection' || a.kw === 'hexproof') return name + ' from ' + (a.filter.colors && Object.keys(a.filter).length === 1 ? (a.filter.colors.length === 5 ? 'each color' : a.filter.colors.map((c) => COLOR_NAMES[c]).join(' and from ')) : filterText(a.filter, true));
    return name + ' ' + filterText(a.filter, false);
  }
  return a.kw === 'protection' ? name + ' from everything' : name;
}

/** What "if this card is suspended" asks of an ability that works from exile (CR 702.62b; compile.ts). */
const SUSPENDED = JSON.stringify({ c: 'compare', a: { countersOn: { t: 'self' }, kind: 'time' }, cmp: '>=', b: 1 });

/** "if A and only if B": the conditions of a restriction, each said on its own (grammar/activateOnly.ts reads them back). */
function onlyIfText(c: ConditionIR): string {
  return (c.c === 'all' ? c.conds : [c]).map((x) => {
    const said = conditionText(x);
    // "If A or if B": either will do. (Not where the two have shorter words together.)
    const either = x.c === 'any' ? x.conds.map(conditionText) : [];
    return 'if ' + (either.length > 1 && said === either.join(' or ') ? either.join(' or if ') : said);
  }).join(' and only ');
}

/** One ability in canonical card English. What it exiles says nothing about the ability it is quoted in, nor about the next one. */
/** What two parts of a sentence say badly together, each of them right alone. */
const wellSaid = (said: string): string => said
  .replace(/^[a-z]/, (c) => c.toUpperCase())
  // "Enchanted creatures or enchantment creatures": the second kind has no words of its own there.
  .replace(/\b(that's|that are) (enchanted|equipped) or (?=[ .,])/g, (_all, be: string, how: string) => be + ' ' + how + ' or ' + (be === 'that are' ? (how === 'enchanted' ? 'enchantments' : 'Equipment') : how === 'enchanted' ? 'an enchantment' : 'an Equipment'))
  .replace(/\b(number of (?:other )?(?:[A-Z][a-z]+s|Elves)) permanents\b/g, '$1 on the battlefield').replace(/\bpermanent permanent\b/g, 'permanent')
  .replace(/\bsuspected suspected\b/g, 'suspected').replace(/\byou may may\b/g, 'you may').replace(/\byou you\b/g, 'you').replace(/\ban (?=Unicorn)/g, 'a ')
  .replace(/\b([Cc])reate 1 (\d+\/\d+ [^.,"]*?creature token)s\b/g, '$1reate a $2')
  .replace(/\bup to 1 creatures\b/g, 'up to one creature')
  .replace(/\b(creature|land|artifact|enchantment|planeswalker)(s?) permanents?\b(?! cards?\b)/g, '$1$2')
  // "Search your library for a card with mana value 2": what is said of a card after the word has that word once.
  .replace(/\bcard ((?:with (?:mana value|the same name|flashback|disturb|power|toughness)|named|that's an?) (?:(?! and | then | a card| from )[^.,])*?) (cards?)(?=,|\.| and )/g, '$2 $1')
  .replace(/\bcard (that's (?:enchanted|equipped)|with an? [^.,]*? on it) or a card that's (?=enchanted|equipped)/g, 'card $1 or ')
  .replace(/\bit's a card that's (?=enchanted|equipped)/g, "it's ")
  .replace(/\bif not you've /g, "if you haven't ").replace(/\bif not ~ escaped\b/g, 'unless it escaped')
  .replace(/\b(players|creatures)'s\b/g, "$1'").replace(/\b(any number of target players') graveyard\b/g, '$1 graveyards')
  .replace(/\bthe top a card (for each [^.]*?) of (your library|that player's library)/g, 'the top card of $2 $1')
  .replace("reveal the top card of your library, then return it to its owner's hand", 'reveal the top card of your library and put it into your hand');

/** "No cards in your library", not "0 or fewer"; "half the creatures", not "one in 2 of them". */
const plainNumbers = (text: string): string => text.replace(/(?<![\d.])0 or fewer\b/g, 'no').replace(/\bone in 2 of the\b/g, 'half the').replace(/\bis level(?=\d)/g, 'is level ');

export function explainAbility(a: AbilityIR): string {
  const outer = exiledCards;
  exiledCards = false;
  try {
    // ("An indestructible counter", "Mercenaries", whichever sentence says it.)
    const plain = plainNumbers(abilityText(a));
    const options = / chooses ([a-z]+) or ([a-z]+), then those choices are revealed/.exec(plain);
    return wellSaid(options ? choiceNamed(plain, options.slice(1)) : plain).replace(/\b(a|A) (?=[aeiou][a-z]* counter\b)/g, '$1n ').replace(/\b(Mercenar|All|[Ss]orcer)ys\b/g, '$1ies');
  } finally {
    exiledCards = outer;
  }
}

function abilityText(a: AbilityIR): string {
  // An anchor word's ability (CR 614.12b): the word, then the ability.
  if (a.onlyIfWord !== undefined) {
    const { onlyIfWord, ...rest } = a;
    return onlyIfWord + ' — ' + explainAbility(rest as AbilityIR);
  }
  // A line left to the players as a whole (compile.ts, the rule in finish): what still happens by
  // itself is said first (the cost is paid, the event triggers it), then the line as the card has it.
  const only = (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered') && a.effect.steps.length === 1 ? a.effect.steps[0] : undefined;
  if (only && only.op === 'manual' && a.conf === 'none') {
    if (a.kind === 'triggered') return triggerText(a.when) + (a.when.while ? ' while ' + conditionText(a.when.while) : '') + (a.ifCond ? ', if ' + conditionText(a.ifCond) : '') + ': by hand — ' + only.text;
    if (a.kind === 'activated') return (a.loyalty !== undefined ? (a.loyaltyX ? a.loyaltyX + 'X' : a.loyalty > 0 ? '+' + a.loyalty : String(a.loyalty)) : costText(a.cost)) + ': by hand — ' + only.text;
    return 'By hand — ' + only.text;
  }
  switch (a.kind) {
    case 'keyword': return keywordText(a);
    case 'spell': return (a.way ? 'When cast for its ' + a.way + ' cost: ' : '') + effectText(a.effect) + (a.xMin !== undefined ? " X can't be 0." : '');
    case 'activated': {
      const cost = a.loyalty !== undefined ? (a.loyaltyX ? a.loyaltyX + 'X' : a.loyalty > 0 ? '+' + a.loyalty : String(a.loyalty)) : costText(a.cost);
      let out = (a.exhaust ? 'Exhaust — ' : a.powerUp ? 'Power-up — ' : '') + cost + ': ' + (a.zone === 'command' ? effectText(a.effect).replace('Return ~ to the battlefield under your control', 'Put ~ onto the battlefield from the command zone') : a.zone === 'hand' ? effectText(a.effect).replace('Return ~ to the battlefield', 'Put ~ from your hand onto the battlefield') : effectText(a.effect)) + (a.noCopy ? " This ability can't be copied." : '') + (a.xMin ? " X can't be 0." : '') + (a.cost.only ? onlyText(a.cost.only) : '');
      if (a.less) {
        out += activateLessText(a.less);
      }
      if (a.loyalty === undefined && a.timing === 'sorcery') out += ' Activate only as a sorcery.';
      if (a.loyalty === undefined && a.limit === 'oncePerTurn') out += ' Activate only once each turn.';
      // Where it is activated from (CR 113.6b), when its cost and effect do not say so.
      if (a.zone === 'graveyard' && !/\bfrom your graveyard\b/.test(out)) out += ' Activate only if ~ is in your graveyard.';
      if (a.yardToo) out += ' Activate only if ~ is on the battlefield or in your graveyard.';
      const suspended = a.zone === 'exile' && JSON.stringify(a.cond) === SUSPENDED;
      const together = whenTogether(a.during, a.cond, onlyIfText);
      if (suspended) out += ' Activate only if ~ is suspended.';
      else if (together !== null) out += ' Activate only ' + together + '.';
      else if (a.cond) out += ' Activate only ' + onlyIfText(a.cond) + '.';
      if (a.during && together === null) out += (' Activate only during ' + duringText(a.during) + '.').replace('during outside', 'outside');
      if (a.asInstant) out += ' Activate only as an instant.';
      if (a.onlyOnce) out += ' Activate only once.';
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
      // "If three or more cards have been exiled with ~, ... return those cards": all of them, which "the exiled card" would not say.
      const all = a.ifCond !== undefined && JSON.stringify(a.ifCond).includes('"linkedTo":"exiled"');
      const head = triggerText(a.when) + (a.when.while ? ' while ' + conditionText(a.when.while) : '') + ', ' + (a.zone === 'command' && a.alsoIn?.includes('battlefield') ? 'if ~ is in the command zone or on the battlefield, ' : a.zone === 'graveyard' && !/graveyard/.test(JSON.stringify([a.when, a.effect, a.ifCond])) ? 'if ~ is in your graveyard, ' : a.zone === 'exile' && !/exile/.test(JSON.stringify([a.when, a.effect, a.ifCond])) ? 'if ~ is exiled, ' : '') + (a.ifCond ? 'if ' + conditionText(a.ifCond) + ', ' : '');
      // A condition that opens the effect is written after its instruction, since "When ..., if ..." at
      // the front is an intervening "if" (CR 603.4), which is also checked when the event happens.
      const first = a.effect.steps[0];
      const plain = (s: StepIR): boolean => !['if', 'may', 'pay', 'modal', 'delayed', 'manual'].includes(s.op);
      if (!a.ifCond && first && first.op === 'if' && !first.otherwise && first.then.steps.every(plain)) {
        const rest = a.effect.steps.slice(1);
        return head + chainText(first.then.steps) + (' if ' + conditionText(first.cond)).replace(/^ if not /, ' unless ') + '.' + (rest.length > 0 ? ' ' + effectText({ steps: rest }) : '') + limitSentence(a.limit);
      }
      // After "blocks a creature" the first "it" is the creature on the other side: said outright.
      // Whenever you attack with several, "those creatures" are all of them.
      const said = a.when.oneOrMore && !a.when.opposing ? effectText(a.effect, true) : a.when.opposing ? effectText(a.effect).replace(/\b[Ii]t\b(?!')/, (m) => (m === 'It' ? 'That creature' : 'that creature')) : effectText(a.effect);
      // After a spell was cast, "its colors" are that spell's, said outright beside "~".
      const spoken = a.when.ev === 'cast' ? said.replace(/\bfor each of its colors\b/g, "for each of that spell's colors").replace(/(~ gets [^.]*, where X is )its (?=mana value|power|toughness)/, "$1that spell's ") : said;
      // "It" is by then the token the ability made: what the event was about is said outright, and so is the token.
      const steps = JSON.stringify(a.effect.steps);
      const token = steps.includes('"op":"token"');
      const body = !token ? spoken : (a.when.ev === 'cast' && /"stat":"\w+","of":\{"t":"bound","name":"it"\}/.test(steps) ? spoken.replace(/\bwhere X is its (?=mana value|power|toughness)/, "where X is that spell's ") : spoken)
        .replace(/\battach it to it\b/, steps.includes('"what":{"t":"bound","name":"it"},"to":{"t":"it"}') ? 'attach it to that token' : 'attach it to it');
      if (all && body.includes('the exiled card')) return head + body.charAt(0).toLowerCase() + body.slice(1).replace(/\bthe exiled card\b/g, 'each card exiled with ~') + limitSentence(a.limit);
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
      if (a.zone === 'graveyard' && a.mods.every((m) => 'modify' in m)) return 'As long as ~ is in your graveyard' + (a.cond ? ' and ' + conditionText(a.cond) : '') + ', ' + body.charAt(0).toLowerCase() + body.slice(1) + '.';
      if (a.zone === 'stack') return 'As long as ~ is on the stack' + (a.cond ? ' and ' + conditionText(a.cond) : '') + ', ' + body.charAt(0).toLowerCase() + body.slice(1) + '.';
      if (a.zone === 'command' && a.alsoIn?.includes('battlefield')) return 'As long as ~ is in the command zone or on the battlefield, ' + body.charAt(0).toLowerCase() + body.slice(1) + whileText(a) + '.';
      // A condition after two sentences would seem to be of the second alone.
      if (a.cond && /\. If (you cast )?a spell /.test(body)) return whileText(a).trim().replace(/^./, (ch) => ch.toUpperCase()) + ', ' + body.charAt(0).toLowerCase() + body.slice(1) + '.';
      const both = a.cond ? /^You have hexproof\. ([^.]+ have hexproof)$/.exec(body)?.[1] : undefined;
      if (a.cond && both !== undefined) return 'As long as ' + conditionText(a.cond) + ', you and ' + both.charAt(0).toLowerCase() + both.slice(1) + '.';
      return body + whileText(a) + '.';
    }
    case 'replacement': { const does = replacementText(a.rep) + '.'; return a.inYard ? 'As long as ~ is in your graveyard, ' + does.replace(/^(?:Each|Other|Another|Creatures|Permanents|Artifacts)\b/, (w) => w.toLowerCase()) : does; }
    case 'deckRule': return a.rule === 'partner' && a.arg ? 'Partner—' + a.arg.charAt(0).toUpperCase() + a.arg.slice(1) : a.rule === 'partnerWith' ? 'Partner with ' + (a.arg ?? '') : a.rule === 'doctorsCompanion' ? "Doctor's companion" : a.rule === 'chooseBackground' ? 'Choose a Background' : a.rule === 'otherColors' ? 'A deck with this commander can have ' + (a.arg ?? '') + '.' : a.rule === 'canBeCommander' ? '~ can be your commander' : 'A deck can have ' + (a.arg === undefined ? 'any number of' : a.arg) + ' cards named ~.';
    case 'unread': return a.text;
  }
}

/** Every ability of a face, one per line. */
export function explainAbilities(abilities: readonly AbilityIR[]): string {
  return abilities.map(explainAbility).join('\n');
}

/** A keyword given to spells or to cards ("unearth {2}{B}"), with its cost where that is the object's own mana cost. */
function givenText(a: AbilityIR, own: OwnCost | undefined): string {
  const name = a.kind === 'keyword' ? KEYWORDS[a.kw].name.toLowerCase() : 'scavenge';
  const more = own?.plus ?? (a.kind === 'keyword' && a.ownManaCost ? a.cost?.parts : undefined);
  if (own?.value) return name + ' {X}, where X is its mana value';
  if (own || (a.kind === 'keyword' && a.ownManaCost)) return name + '. The ' + name + ' cost is equal to its mana cost' + (own?.less ? ' reduced by {' + own.less + '}' : '') + (more?.length ? ' plus ' + costText({ parts: more }).replace(/^[A-Z]/, (ch) => ch.toLowerCase()) : '');
  if (a.kind !== 'keyword') return name;
  return name + (a.n === undefined ? '' : ' ' + a.n) + (a.cost ? ' ' + costText(a.cost) : '');
}
