// Words for looks, reveals, the wider searches and choices without targets (ir.ts StepIR look,
// revealUntil, search zones / anyNumber / split, chooses any / upTo), as grammar/library.ts reads
// them back. explain.ts calls these from its step table.
import type { ObjectFilter, PlayerRef, Quantity, Ref, StepIR } from '../ir.js';
import { KEYWORDS } from '../keywords.js';
import { PLAYER_WORDS } from './grammar/player.js';

/** What explain.ts lends: a filter, an amount and a count of cards in words. */
export interface Words {
  filterText: (f: ObjectFilter, many?: boolean) => string;
  amountText: (q: Quantity) => string;
  article: (w: string) => string;
  refText?: (r: Ref) => string;
}

const POSSESSIVE: Readonly<Partial<Record<PlayerRef, string>>> = {
  targetOpponent: "target opponent's", targetPlayer: "target player's", thatPlayer: "that player's",
  defendingPlayer: "defending player's", controllerOfIt: "its controller's", ownerOfIt: "its owner's", ownersOfExiled: "the exiled card's owner's",
  eachPlayer: "each player's", eachOpponent: "each opponent's",
};

export function lookText(s: Extract<StepIR, { op: 'look' }>, w: Words): string {
  const back = s.reorder ? ' and put them back in any order' : '';
  if (s.random !== undefined) return (s.by === 'you' && !s.reveal ? 'look at ' + (s.random === 1 ? 'a card' : w.amountText(s.random) + ' cards') + ' at random in ' + (POSSESSIVE[s.who] ?? 'your') + ' hand' : '') || (s.who === 'you' ? 'reveal ' : PLAYER_WORDS[s.who] + ' reveals ') + (s.random === 1 ? 'a card' : w.amountText(s.random) + ' cards') + ' at random from ' + (s.who === 'you' ? 'your' : 'their') + ' hand';
  if (s.zone === 'hand') {
    if (s.reveal) return s.who === 'you' ? 'reveal your hand' : PLAYER_WORDS[s.who] + ' reveals their hand';
    return 'look at ' + (POSSESSIVE[s.who] ?? 'your') + ' hand';
  }
  if (s.by === 'thatPlayer') return 'that player looks at the top ' + w.amountText(s.n) + ' cards of your library';
  if (s.by === 'targetOpponent') return 'target opponent looks at the top ' + w.amountText(s.n) + ' cards of your library and puts them back in any order';
  const top = s.n === 1 ? 'the top card of ' : 'the top ' + w.amountText(s.n) + ' cards of ';
  if (s.reveal) return (s.who === 'you' ? 'reveal ' + top + 'your library' : PLAYER_WORDS[s.who] + ' reveals ' + top + 'their library') + back;
  return 'look at ' + top + (s.by === 'you' ? POSSESSIVE[s.who] ?? 'your' : 'your') + ' library' + back;
}

export function revealUntilText(s: Extract<StepIR, { op: 'revealUntil' }>, w: Words): string {
  // "With a different name than that spell": what was kept for it (StepIR hold).
  if (JSON.stringify(s.until).includes('"name":"held"')) {
    const { not, ...others } = s.until;
    const until = not?.anyOf?.[0] ? { ...others, not: not.anyOf[0] } : others;
    return revealUntilText({ ...s, until }, w) + ' with a different name than that';
  }
  const what = w.filterText(s.until).replace(/ ?card$/, '');
  const rest = s.rest === 'bottomRandom' ? 'the rest on the bottom of your library in a random order' : s.rest === 'bottom' ? 'the rest on the bottom of your library in any order'
    : s.rest === 'graveyard' ? 'the rest into your graveyard' : s.rest === 'exile' ? 'exile the rest' : 'shuffle the rest into your library';
  const noun = /\bcard\b/.test(what) ? what : / that shares a (?:creature|card) type with /.test(what) ? what.replace(/ that shares a /, ' card that shares a ') : /^with /.test(what) ? 'card ' + what : / of the chosen type$/.test(what) ? what.replace(/ of the chosen type$/, ' card of the chosen type') : (what === '' ? '' : what + ' ') + 'card';
  const nouns = noun.replace(/\bcard\b/, 'cards');
  if (s.rest === 'aside') {
    const verb = s.exiles ? 'exile' : 'reveal';
    const top = ' cards from the top of ' + (s.who === 'you' ? 'your' : 'their') + ' library until ' + (s.who === 'you' ? 'you ' : 'they ') + verb + ' ';
    return (s.who === 'you' ? verb : PLAYER_WORDS[s.who] + ' ' + verb + 's') + top + (s.n === undefined ? w.article(noun) : w.amountText(s.n) + ' ' + nouns);
  }
  const [their, they] = s.who === 'you' ? ['your', 'you reveal'] : ['their', 'they reveal'];
  const head = s.who === 'you' ? 'reveal' : PLAYER_WORDS[s.who] + ' reveals';
  return (head + ' cards from the top of your library until you reveal ' + (s.n === undefined ? w.article(noun) : w.amountText(s.n) + ' ' + nouns)).replace('your', their as string).replace('you reveal', they as string)
    + (s.to === 'exile' ? '. Exile ' : s.to === 'hand' && s.who !== 'you' ? '. They put ' : '. Put ') + (s.n === undefined ? 'that card' : 'those cards') + (s.to === 'exile' ? '' : ' ')
    + (s.to === 'exile' ? '' : s.to === 'hand' ? 'into ' + their + ' hand' : s.to === 'graveyard' ? 'into ' + their + ' graveyard' : 'onto the battlefield' + (s.tapped ? ' tapped' : '') + (s.attacking ? (s.tapped ? ' and' : '') + ' attacking' : '') + (s.oneEach ? ", one under each opponent's control," : '')) + ' and ' + (s.who === 'you' ? rest : rest.replace('your', 'their'));
}

/** "A basic land card or a card with flash": two descriptions no one noun covers. */
const eitherCard = (f: ObjectFilter): boolean => Object.keys(f).join() === 'anyOf' && (f.anyOf ?? []).length === 2 && (f.anyOf ?? []).some((g) => g.name === undefined && (g.keyword !== undefined || g.supertypes !== undefined))
  && !(f.anyOf ?? []).some((g) => g.name !== undefined);

/** A search with zones, "any number of", two places or the top of the library; null for one explain.ts words itself. */
/** "A snow permanent card, a legendary card, or a Saga card": several kinds, one of them told by a word like "legendary" alone. */
const kinds = (f: ObjectFilter): boolean => Object.keys(f).join() === 'anyOf' && (f.anyOf?.length ?? 0) > 2 && f.anyOf?.some((g) => Object.keys(g).join() === 'supertypes') === true;

export function wideSearchText(s: Extract<StepIR, { op: 'search' }>, w: Words): string | null {
  if (s.exileRest) return 'search your library ' + (s.zones?.includes('graveyard') ? 'and graveyard ' : '') + 'for ' + String(s.n) + ' cards and exile the rest, then put the cards found on top of your library in any order';
  if (s.to === 'library' && s.who !== 'you') {
    const two = s.whoRef?.t === 'target' && s.whoRef.req.max === 2;
    const noun = (w.filterText(s.filter, false).replace(/ ?card$/, '') + ' card').trim();
    const found = s.n === 1 ? w.article(noun) : (s.upTo ? 'up to ' : '') + w.amountText(s.n) + ' ' + noun + 's';
    return (two ? 'two target players each search' : PLAYER_WORDS[s.who] + ' searches') + ' their library for ' + found + ', then ' + (two ? 'shuffle and put' : 'shuffles and puts') + (s.n === 1 ? ' that card' : ' those cards') + ' on top';
  }
  if (!s.zones && !s.anyNumber && !s.split && s.to !== 'library' && s.to !== 'exile' && !s.sameName && !s.counters && !s.oneOf && !eitherCard(s.filter) && !kinds(s.filter)) return null;
  const many = s.anyNumber || s.n !== 1;
  // The name goes after the noun: "cards named ~".
  const { name, ...unnamed } = s.filter;
  const kind = Object.keys(unnamed).length === 0 ? '' : w.filterText(unnamed, false).replace(/ ?card$/, '');
  const noun = (kind === '' ? '' : kind + ' ') + (many ? 'cards' : 'card') + (name === undefined ? '' : ' named ' + name) + (s.notSelfName ? ' not named ~' : '') + (s.namesOf ? ' with the same name as ' + (w.refText?.(s.namesOf.of) ?? 'those') + (s.namesOf.each ? ', one for each of those' : '') : '') + (s.differentNames ? ' that each have different names' : '') + (s.shareLandType ? ' that share a land type' : '') + (s.atMost ? ' with total ' + (s.atMost.stat === 'manaValue' ? 'mana value' : s.atMost.stat) + ' ' + s.atMost.n + ' or less' : '') + (s.sameName && w.refText ? ' with the same name as ' + w.refText(s.sameName) : '');
  // "A basic land card or a card named ...": descriptions side by side, one of them a name.
  const either = !many && Object.keys(s.filter).join() === 'anyOf' && (eitherCard(s.filter) || kinds(s.filter) || s.filter.anyOf?.some((f) => f.name !== undefined)) ? s.filter.anyOf ?? null : null;
  const each = s.oneOf?.map((f) => w.article(w.filterText(f, false).replace(/( card)?$/, ' card')));
  const what = each ? (each.length === 2 ? each.join(' and ') : each.slice(0, -1).join(', ') + ', and ' + each[each.length - 1]) : either ? either.map(({ name: n, keyword, ...f }) => w.article((Object.keys(f).length === 0 ? '' : w.filterText(f, false).replace(/ ?card$/, '') + ' ') + 'card') + (keyword === undefined ? '' : ' with ' + KEYWORDS[keyword].name.toLowerCase()) + (n === undefined ? '' : ' named ' + n)).join(' or ') : s.anyNumber ? 'any number of ' + noun : s.n === 1 ? w.article(noun) : (s.split ? '' : s.upTo || Object.keys(s.filter).length > 0 || s.differentNames || s.shareLandType || s.notSelfName || s.sameName ? 'up to ' : '') + w.amountText(s.n) + ' ' + noun;
  const zones = s.zones ?? ['library'];
  const where = 'your ' + (zones.length === 1 ? zones[0] : zones.length === 2 ? zones.join(' and/or ') : zones.slice(0, -1).join(', ') + ', and/or ' + zones[zones.length - 1]);
  const it = many ? 'them' : 'it';
  const place = (to: string, tapped?: true): string => (to === 'battlefield' ? 'onto the battlefield' + (tapped ? ' tapped' : '') : to === 'graveyard' ? 'into your graveyard' : to === 'exile' ? 'into exile' : 'into your hand');
  const reveal = s.reveal ? ', reveal ' + it : '';
  let end: string;
  if (s.to === 'library') end = reveal + ', then shuffle and put ' + (many ? 'those cards' : 'that card') + (s.at === 2 ? ' third from the top' : ' on top');
  else if (s.to === 'exile') end = reveal + ', exile ' + it + (s.faceDown ? ' face down' : '');
  else if (s.split && s.split[0]) end = reveal + ', put ' + (s.split[0].n === 1 ? 'one' : w.amountText(s.split[0].n)) + ' of them ' + place(s.split[0].to, s.split[0].tapped) + (typeof s.n === 'number' && s.n > s.split[0].n + 1 ? ' and the rest ' : ' and the other ') + place(s.to, s.tapped);
  else end = reveal + ', put ' + it + ' ' + place(s.to, s.tapped) + (s.counters ? ' with ' + (s.counters['+1/+1'] ? 'an additional +1/+1' : 'a ' + Object.keys(s.counters)[0]) + ' counter on it' : '');
  if (s.who === 'controllerOfIt') return 'its controller searches ' + where.replace('your', 'their') + ' for ' + what + end.replace(/, put /, ', puts ').replace(/\byour\b/g, 'their');
  return 'search ' + where + ' for ' + what + end;
}

/** A choice among objects of any player, or of fewer than the number said; null for one explain.ts words itself. */
export function wideChoiceText(s: Extract<StepIR, { op: 'chooses' }>, w: Words): string | null {
  if (!s.any && !s.upTo) return null;
  if (s.who !== 'you') return null;
  // Your own permanents are written without their "you control" in the IR.
  const f: ObjectFilter = s.any || s.filter.zone === 'hand' ? (s.filter.zone === 'hand' ? { ...s.filter, controller: 'you' } : s.filter) : { ...s.filter, controller: 'you' };
  const one = s.n === 1 && !s.upTo;
  const text = w.filterText(f, !one);
  return 'choose ' + (one ? (f.other ? text : w.article(text)) : (s.upTo ? 'up to ' : '') + w.amountText(s.n) + ' ' + text) + (s.random ? ' at random' : '');
}

/** "tap up to two creatures", "exile up to two cards from a graveyard": the choice and what is done to the chosen, in one clause; null for anything else. */
export function chosenVerbText(s: Extract<StepIR, { op: 'chooses' }>, next: StepIR | undefined, w: Words): string | null {
  if (!next) return null;
  const any = s.n === 99 && s.upTo === true;
  const own = { ...s.filter, ...(s.any ? {} : { controller: 'you' as const }) };
  if (any && next.op === 'returnToHand' && next.what.t === 'it' && (s.filter.zone ?? 'battlefield') === 'battlefield') return 'return any number of ' + w.filterText(own, true) + " to their owner's hand";
  if (next.op === 'revealCards' && next.what.t === 'it' && s.filter.zone === 'hand' && s.who === 'you') return 'reveal ' + (any ? 'any number of ' + w.filterText(own, true) : s.n === 1 && !s.upTo ? w.article(w.filterText(own, false)) : (s.upTo ? 'up to ' : '') + w.amountText(s.n) + ' ' + w.filterText(own, true));
  if (s.filter.zone === 'hand') return null;
  const choice = wideChoiceText(s, w);
  if (choice === null) return null;
  const verbs = ['tap', 'untap', 'destroy', 'exile'];
  if (!verbs.includes(next.op) || JSON.stringify(next) !== JSON.stringify({ op: next.op, what: { t: 'it' } })) return null;
  if (next.op !== 'exile' && (s.filter.zone ?? 'battlefield') !== 'battlefield') return null;
  return next.op + choice.slice('choose'.length);
}
