// The card-text compiler (docs/RULES-ENGINE.md section 3.2, step 6): card text to ability IR.
//
// compileCard is pure and versioned. Each ability's confidence is computed from what was read,
// never assumed (section 3.1): a manual step or an unread cost part makes it 'partial'; a target
// phrase that was not understood makes it 'none' (targets are never guessed); a line nothing
// reads is an 'unread' ability with its words kept.
import { ofGiver } from './settleGiver.js';
import { thoseOfNothing } from './those.js';
import { settleThat, strip as withoutNouns } from './settleThat.js';
import { anchoredTo, chosenSentences, enterChoiceLine, expandAnchors, settleChoices } from './enterChoice.js';
import type { CostSymbol, Card } from '@proxytable/shared';
import { parseManaCost } from '@proxytable/shared';
import type { ObjectFilter, AbilityIR, AbilityOf, CompiledCard, CompiledFace, ConditionIR, Confidence, CostIR, CostPart, Designation, EffectIR, PlayerRef, Quantity, Ref, RuleModIR, Span, StepIR, TargetReq, TriggerIR } from '../ir.js';
import { SACRIFICED } from './grammar/quantity.js';
import { laterX } from './grammar/turnObjects.js';
import type { ManaType } from '../state.js';
import { inKnownWords, selfSaid } from './sameWords.js';
import { minConfidence, SAID_BEFORE, SAME_AIM, SAME_PLAYERS, shiftTargets } from '../ir.js';
import { defKey } from '../library.js';
import type { Seat } from '../state.js';
import { parseTypeLine } from '../typeLine.js';
import type { CardOverride, LineOverride, OverrideFile } from '../overrides.js';
import { applyCharOverrides, cardOverride } from '../overrides.js';
import type { Token } from './lexer.js';
import { lex, sliceText } from './lexer.js';
import { aimedPlayer } from './grammar/thirdPerson.js';
import { costChangeStatic, lifeForLess } from './grammar/playerRules.js';
import type { NormContext } from './normalize.js';
import { asWhenItEnters, deedOf } from './enterDeed.js';
import { isAutomatic } from '../effects/automatic.js';
import { normalizeLine, normalizeText, stripLabel } from './normalize.js';
import type { Piece } from './split.js';
import { BULLET, MODE_HEADER, continues, splitAbilities, splitKeywordList } from './split.js';
import type { TypoRule } from './typos.js';
import type { P, ParseCtx } from './grammar/kit.js';
import { alt, end, lit, many, map, opt, parseAll, punct, seq, whole, word } from './grammar/kit.js';
import { cost as wholeCost, costPart, buildCost } from './grammar/cost.js';
import { manaOfSource } from './grammar/conditionBoard.js';
import { eventAnswers, eventIf, groupIf, narrowed } from './grammar/eventConditions.js';
import { CAST_NTH, THAT_TARGET, condition, ifAttached, ifCond, unless } from './grammar/condition.js';
import { effectBody } from './grammar/effect.js';
import { clone } from '../clone.js';
import { settleSubject } from './settleSubject.js';
import { addsMana, moveLibrary, notItsOwn } from './grammar/addsMana.js';
import { ENLIST, enlistLine } from './grammar/enlist.js';
import { aboutTarget } from './grammar/eventsWide.js';
import { exertLine, NOT_EXERTED } from './grammar/exert.js';
import { mendOffer, momentFirst } from './grammar/payments.js';
import { settleBecome } from './grammar/become.js';
import { settleInTurn } from './settleInTurn.js';
import { settleThatOrController } from './settleCopies.js';
import { settleOthers } from './settleOthers.js';
import { hostOfChosen, hostOrItself, notTheGivenUp, ofEveryTarget, pastOffer, settleDealer, settleItself, settleLoneTarget, tokenPastMill, withLater, withOffer } from './settleItself.js';
import { settleOtherThanTokens, settleThatMany } from './settleThatMany.js';
import { settleSpent } from './grammar/spent.js';
import { settleThisWay } from './grammar/thisWay.js';
import { inferZone } from './grammar/laterTimes.js';
import { settleInstead } from './grammar/instead.js';
import { RULES_WORDS } from './grammar/vocab.js';
import { conditionText, effectText } from './explain.js';
import { numberOthers, settleMore } from './settleMore.js';
import { linkFace, linkWords } from './links.js';
import { settleCastX, settleLinkedX, strayCostX, strayX, ownX, xOfItself } from './linkedX.js';
import { amountOfCondition, oneNumber, settleAmount } from './settleAmount.js';
import { settleBackup } from './settleBackup.js';
import { settleCast } from './settleCast.js';
import { settleExiled } from './settleExiled.js';
import { headsCounted, settleChance } from './settleChance.js';
import { settleTurns } from './settleTurns.js';
import type { KeywordRead } from './grammar/keyword.js';
import { keywordRead } from './grammar/keyword.js';
import { mayEnterWith } from './grammar/replacementWhen.js';
import { type StaticRead, affected, entersReplacement, entersTappedUnless, spellRule, staticAbility } from './grammar/static.js';
import { kindOf } from './grammar/trigger.js';
import { namesPlayer, trigger } from './grammar/triggerEvents.js';
import { thisWayTrigger } from './grammar/casts.js';
import { spellsHaveCascade } from './grammar/copies.js';
import { ifOtherwise, takeTriggerLimit, unchosenModes } from './grammar/triggerLimits.js';
import { readSuspend } from './grammar/suspend.js';
import { KEYWORD_IDS } from '../ir.js';
import { KEYWORDS } from '../keywords.js';
import type { AbilityBody } from './templates/table.js';
import { COMPILED_TEMPLATES } from './templates/table.js';
import { filterPhrase, sortFilter, betweenNon } from './grammar/filter.js';
import { playerHasAbility, stateTrigger } from './grammar/designations.js';
import { settleDesignations, settleEnchantPlayer, settleFlips } from './settleDesignations.js';
import { halvesOf } from '../halves.js';

/**
 * Bumped whenever the same text may compile differently. fixtures.node.test.ts pins this number
 * together with a hash of what the invented fixture cards and example lines compile to, so a
 * change of reading that forgets the number fails there.
 */
export const COMPILER_VERSION = 71;

/**
 * Definitions of keywords the engine does not know, learned from reminder text on the cards
 * (the group explains its invented keywords on the card) or given in the override file.
 * Keys are lower case; values are the definition in card English, "~" for the card.
 */
export type KeywordBook = Record<string, string>;

/**
 * A book made by learnKeywords also carries, as a property that is not enumerable (so it is no
 * keyword, and is left out of JSON and of copies), the subtypes seen on the type lines of the
 * cards it was learned from: a word that is a creature type somewhere in the same card pool reads
 * as one in lower case too ("a clockwork"). CompileOptions.subtypes gives them explicitly.
 */
const BOOK_SUBTYPES = ' subtypes';
let lastSubtypes: { joined: string; list: readonly string[] } = { joined: '', list: [] };
function poolSubtypes(book: KeywordBook | undefined): readonly string[] {
  const hidden = book === undefined ? undefined : (book as Record<string, unknown>)[BOOK_SUBTYPES];
  if (typeof hidden !== 'string') return [];
  // One list for one pool, as for the names below.
  if (hidden !== lastSubtypes.joined) lastSubtypes = { joined: hidden, list: hidden.split(',').filter((s) => s !== '') };
  return lastSubtypes.list;
}

/**
 * The same for the names of the cards the book was learned from (one to a line: names have commas),
 * so text may speak of another card of the pool by its name. CompileOptions.names gives them explicitly.
 */
const BOOK_NAMES = ' names';
let lastNames: { joined: string; list: readonly string[] } = { joined: '', list: [] };
function poolNames(book: KeywordBook | undefined): readonly string[] {
  const hidden = book === undefined ? undefined : (book as Record<string, unknown>)[BOOK_NAMES];
  if (typeof hidden !== 'string' || hidden === '') return [];
  // One list for one pool, however many cards are read with it (grammar/named.ts indexes it once).
  if (hidden !== lastNames.joined) lastNames = { joined: hidden, list: hidden.split('\n').filter((s) => s !== '') };
  return lastNames.list;
}

/** "token named Brass Shard": the name a card gives the token it makes (CR 111.4). */
const TOKEN_NAMED = /\btokens?(?: with [a-z]+(?: [a-z]+)?)? named ([A-Z][\w'’-]*(?: [A-Z][\w'’-]*)*)/g;

/** "Create Brass Warden, a legendary 2/2 ... token": the same, the name said first. */
const TOKEN_FIRST = /\b[Cc]reates? ((?:The )?[A-Z][\w'’-]*(?: [A-Z][\w'’-]*)*), a legendary /g;

/** The names of these cards and of the tokens they say they make (CR 201.2, 111.4), for CompileOptions.names. */
export function learnNames(cards: readonly Card[]): string[] {
  const made = cards.flatMap((c) => [...c.text.matchAll(TOKEN_NAMED), ...c.text.matchAll(TOKEN_FIRST)].map((m) => m[1] as string));
  return [...new Set([...cards.map((c) => c.name.trim()), ...made].filter((n) => n !== '' && !n.includes('\n')))].sort();
}

/** The subtypes on the type lines of these cards (CR 205.3), for CompileOptions.subtypes. */
export function learnSubtypes(cards: readonly Card[]): string[] {
  const seen = new Set<string>();
  for (const card of cards) for (const s of parseTypeLine(card.typeLine, card.mainType).subtypes) if (/^[A-Z][A-Za-z'-]+$/.test(s)) seen.add(s);
  return [...seen].sort();
}

export interface CompileOptions {
  /** Whose card this is (DefKey); 'builtin' when absent. */
  owner?: Seat | 'builtin';
  /** Invented keywords known from other cards (learnKeywords). */
  keywords?: KeywordBook;
  /** Subtypes used in the same card pool (learnSubtypes); a book from learnKeywords brings its own. */
  subtypes?: readonly string[];
  /** Names of the cards of the same pool (learnNames); a book from learnKeywords brings its own. */
  names?: readonly string[];
  /** The name the override file knows the card by, when card is one part of it (halves.ts). */
  as?: string;
  /** Reading one of the two texts of a card with cleave or awaken. */
  asWay?: true;
  /** Whether the card's mana cost, or its other face, brings an X; absent when text is read without a card (then any X is let through). */
  castX?: boolean;
}

/** What one face is read with. */
interface FaceCtx {
  name: string;
  isSpell: boolean;
  subtypes: string[];
  /** Subtypes of the whole card pool, which read as subtypes in lower case too. */
  pool: readonly string[];
  /** The card's own subtypes and the pool's, one list for all its lines (grammar/vocab.ts keeps a reader for each list). */
  allSubtypes: readonly string[];
  /** Names of the cards of the whole pool, which text may speak of. */
  names: readonly string[];
  book: KeywordBook;
  typos: TypoRule[];
  notes: string[];
  depth: number;
  /** What the card's text says about linked abilities (links.ts). */
  links?: { chosen?: true };
}

const strip = (s: string): string => s.replace(/[.;]\s*$/, '').trim();

// ---------------------------------------------------------------------------------------------
// Keywords, known and invented
// ---------------------------------------------------------------------------------------------

/** CR 702.176a: the static part of impending, beside the keyword itself: the layers look at a card's own abilities only (keywordAbilities.ts has the rest). */
const notYetACreature = (span: AbilityIR['span']): AbilityIR => ({
  kind: 'static', conf: 'understood', span,
  cond: { c: 'all', conds: [{ c: 'is', what: { t: 'self' }, filter: { designation: 'impended' } }, { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'time' }, cmp: '>=', b: 1 }] },
  mods: [{ layer: '4', affected: { t: 'self' }, modify: { k: 'removeTypes', supertypes: [], types: ['creature'], subtypes: [] } }],
});

const WHOLE_KEYWORD = whole(keywordRead);
/** The fixed idioms, each of which has to read a whole text. */
const TEMPLATES = COMPILED_TEMPLATES.map((tpl) => ({ tpl, p: whole(tpl.p) }));

/** A keyword the engine knows, read whole ("Ward {2}"), or null. */
function readKnownKeyword(text: string, ctx: ParseCtx): KeywordRead | null {
  return WHOLE_KEYWORD(lex(strip(text)), 0, ctx)?.v ?? equipSaidMore(text, ctx);
}

/** "Equip {3}. This ability costs {1} less to activate for each other Equipment you control.", "Equip {0}. Activate only once each turn." (CR 702.6a, 602.5b). */
function equipSaidMore(text: string, ctx: ParseCtx): KeywordRead | null {
  const crew = /^(Crew \d+)\. Activate only once each turn\.?$/i.exec(text.trim());
  const crewed = crew ? whole(keywordRead)(lex(strip(crew[1] as string)), 0, ctx)?.v : undefined;
  if (crewed?.kw === 'crew') return { ...crewed, limit: 'oncePerTurn' };
  const m = /^(Equip\b[^.]*)\. (?:This ability costs (\{\d+\}|\{x\}) less to activate(?: (if|for each)|, (where x is)) ([^."]+)|(Activate only once each turn))\.?$/i.exec(text.trim());
  const equip = m ? whole(keywordRead)(lex(strip(m[1] as string)), 0, ctx)?.v : undefined;
  if (!m || equip?.kw !== 'equip') return null;
  if (m[6] !== undefined) return { ...equip, limit: 'oncePerTurn' };
  const [mana, how, what] = [m[2] as string, (m[3] ?? m[4] as string).toLowerCase(), m[5] as string];
  const less = lessByTarget(mana, how, what, ctx) ?? (/\btargets?\b/i.test(what) ? null : abilityLess(mana, m[3] ?? ', ' + (m[4] as string), what, ctx));
  return less ? { ...equip, less } : null;
}

/** The same said of the creature the ability targets (CR 601.2f, 602.2b). */
function lessByTarget(mana: string, how: string, what: string, ctx: ParseCtx): AbilityOf<'activated'>['less'] | null {
  const n = Number(/\d+/.exec(mana)?.[0] ?? NaN);
  if (how === 'where x is') return /^\{x\}$/i.test(mana) && /^the power of the creature it targets$/i.test(what) ? { n: 1, of: 'power' } : null;
  if (!Number.isInteger(n)) return null;
  if (how === 'for each') {
    const counter = /^(\S+) counter on the creature it targets$/i.exec(what)?.[1];
    return /^color of the creature it targets$/i.test(what) ? { n, of: 'colors' } : counter ? { n, of: { counter: counter.toLowerCase() } } : null;
  }
  const said = /^it targets (an? .+)$/i.exec(what)?.[1];
  const f = said === undefined ? undefined : whole(seq(word('a', 'an'), filterPhrase))(lex(said), 0, ctx)?.v[1];
  return f && !f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? { n, targets: f.f } : null;
}

const KEYWORD_NAMES = KEYWORD_IDS.map((id) => KEYWORDS[id].name.toLowerCase());

/** Levenshtein distance, small strings only. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_v, k) => k);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] as number;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j] as number;
      row[j] = Math.min((row[j] as number) + 1, (row[j - 1] as number) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length] as number;
}

/** A misspelled keyword name ("indestrucible"), by edit distance; long names only. */
export function fuzzyKeyword(text: string): string | null {
  const t = strip(text).toLowerCase();
  if (t.length < 6 || !/^[a-z ]+$/.test(t)) return null;
  let best: string | null = null;
  for (const name of KEYWORD_NAMES) {
    // "Siphon" is a word of its own, so it is not taken for a misspelling of the group's Syphon.
    if (name.length < 6 || name === 'syphon') continue;
    const slips = name.length >= 10 ? 2 : 1;
    if (Math.abs(t.length - name.length) > slips) continue;
    const d = distance(t, name);
    if (d > 0 && d <= slips && best === null) best = name;
  }
  return best;
}

/** "Gloomstep", "Night Watch", "Rally 2", "Toll {2}": a line that looks like one keyword with a parameter. */
const KEYWORD_SHAPE = /^([A-Za-z][A-Za-z'-]*(?: [A-Za-z][A-Za-z'-]*){0,2})(?:\s+(\d+|X|(?:\{[^}]+\})+))?\.?$/;
const NOT_A_KEYWORD = /\b(?:you|your|target|each|draw|add|create|deal|deals|gain|gains|lose|loses|get|gets|has|have|the|a|an|of|to|from|when|whenever|at|if|may|can't|cast|tap|untap|destroy|exile|return|put|sacrifice|discard|scry|surveil|mill|investigate|travel|proliferate|explore|connive|manifest|earthbend|airbend|waterbend|amass|populate|transform|choose|flip|equipped|enchanted)\b/i;

/**
 * CR 702 keywords the IR has no KeywordId for yet (see gaps.ts). A list naming one of them is
 * still a keyword list: the others are read, this one is left by hand.
 */
export const OTHER_KEYWORDS: readonly string[] = [
  'suspend',
  'escape', 'spectacle', 'ascend', 'fading', 
  'banding', 'flanking', 'evolve', 'extort',
  'transmute',
  'champion', 'affinity', 'bloodthirst', 'cipher', 'cumulative upkeep', 
  'enlist', 'modular',
  'outlast', 'poisonous', 'reconfigure', 'scavenge',
  'undaunted', 'bargain', 'boast', 'craft',
  'fabricate', 'frenzy', 'graft', 'ravenous', 'islandwalk',
  'swampwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'landwalk',
  'partner with', 'hexproof from', 'offspring', 'gift', 'impending', 
];

/** A CR keyword without a KeywordId: its name, or null. */
export function otherKeyword(text: string): string | null {
  const t = strip(text).toLowerCase();
  // "Boast abilities you activate cost ..." speaks of them, and has none.
  if (/^boast abilities\b/.test(t)) return null;
  for (const k of OTHER_KEYWORDS) if (t === k || t.startsWith(k + ' ') || t.startsWith(k + '—') || t.startsWith(k + '-')) return k;
  return null;
}

/** The name of an invented keyword on this line, or null. */
export function inventedKeywordName(text: string): { name: string; param?: string } | null {
  const m = KEYWORD_SHAPE.exec(strip(text));
  if (!m || NOT_A_KEYWORD.test(m[1] as string)) return null;
  // "Suspend- {2}": a hyphen typed after the name is no part of it.
  const name = (m[1] as string).toLowerCase().replace(/-+$/, '');
  // (An instruction with a reader of its own, whatever its reminder text says: grammar/token.ts.)
  if (KEYWORD_NAMES.includes(name) || name === 'empower jace') return null;
  return m[2] !== undefined ? { name, param: m[2] } : { name };
}

/** "Leech: When ~ ..." : an invented keyword followed by its definition, or null. */
export function definitionLine(text: string): { name: string; def: string } | null {
  const m = /^([A-Za-z][A-Za-z'-]*(?: [A-Za-z][A-Za-z'-]*)?):\s*(\S.*)$/.exec(text);
  if (!m) return null;
  const head = inventedKeywordName(m[1] as string);
  if (!head || head.param !== undefined) return null;
  return { name: head.name, def: m[2] as string };
}

/** Learns invented keywords from the reminder text of every card given (CR 207.2a). */
export function learnKeywords(cards: readonly Card[], base: KeywordBook = {}): KeywordBook {
  const book: KeywordBook = { ...base };
  const seen = new Set<string>([...poolSubtypes(base), ...learnSubtypes(cards)]);
  const pool = [...seen];
  for (const card of cards) {
    // A keyword is explained in parentheses or after a colon: a text with neither teaches nothing.
    if (!/[(:]/.test(card.text)) continue;
    const tl = parseTypeLine(card.typeLine, card.mainType);
    const ctx: NormContext = { name: card.name, subtypes: tl.subtypes, pool };
    for (const piece of splitAbilities(normalizeText(card.text, ctx)).pieces) {
      const dl = definitionLine(piece.text);
      if (dl && !Object.hasOwn(book, dl.name)) { book[dl.name] = dl.def; continue; }
      if (piece.reminders.length === 0) continue;
      // An action word explained where it is used: "..., loot. (Draw a card, then discard a card. ...)".
      const action = explainedAction(piece.text, piece.reminders, book);
      if (action) { book[action.word] = action.def; continue; }
      const kw = inventedKeywordName(piece.text);
      if (kw && !Object.hasOwn(book, kw.name) && readKnownKeyword(piece.text, PLAIN_CTX_FOR_LEARNING) === null) {
        book[kw.name] = piece.reminders.join(' ');
      }
    }
  }
  Object.defineProperty(book, BOOK_SUBTYPES, { value: [...seen].sort().join(','), enumerable: false, writable: true, configurable: true });
  Object.defineProperty(book, BOOK_NAMES, { value: [...new Set([...poolNames(base), ...learnNames(cards)])].sort().join('\n'), enumerable: false, writable: true, configurable: true });
  return book;
}

const PLAIN_CTX_FOR_LEARNING: ParseCtx = { ownSubtypes: [], compileQuoted: () => [] };

// ---------------------------------------------------------------------------------------------
// Confidence (docs section 3.1)
// ---------------------------------------------------------------------------------------------

const TARGET_WORD = /\btargets?\b/i;

/**
 * Every manual text under an ability, for the why and for coverage. With quoted false, without
 * the words of the abilities it hands to something else (a token's, what "gains ..." grants):
 * those are abilities of their own (CR 113.3), each read whole or by hand by itself.
 */
export function manualTexts(a: AbilityIR, quoted = true): string[] {
  const out: string[] = [];
  const steps = (e: EffectIR): void => { for (const s of e.steps) step(s); };
  const step = (s: StepIR): void => {
    if (s.op === 'manual') out.push(s.text);
    else if (s.op === 'may') { steps(s.body); if (s.ifYouDo) steps(s.ifYouDo); if (s.whenYouDo) steps(s.whenYouDo); if (s.ifYouDont) steps(s.ifYouDont); }
    else if (s.op === 'flip') { if (s.win) steps(s.win); if (s.lose) steps(s.lose); }
    else if (s.op === 'modal') for (const m of s.modes) steps(m);
    else if (s.op === 'delayed' || s.op === 'eachDoes' || s.op === 'eachOne') steps(s.body);
    else if (s.op === 'pay') { if (s.then) steps(s.then); if (s.otherwise) steps(s.otherwise); for (const p of s.cost.parts) if (p.k === 'unread') out.push(p.text); }
    else if (s.op === 'if') { if (s.cond.c === 'manual') out.push(s.cond.text); steps(s.then); if (s.otherwise) steps(s.otherwise); }
    else if (s.op === 'grant') { if (quoted) for (const n of s.abilities) out.push(...manualTexts(n)); }
    else if (s.op === 'token') { if (quoted) for (const n of [...s.spec.abilities, ...(s.also ?? []).flatMap((a) => a.spec.abilities)]) out.push(...manualTexts(n)); }
    else if (s.op === 'addMana' && s.restriction?.k === 'manual') out.push(s.restriction.text);
  };
  const cost = (c: CostIR): void => { for (const p of c.parts) if (p.k === 'unread') out.push(p.text); };
  switch (a.kind) {
    case 'unread': out.push(a.text); break;
    case 'spell': steps(a.effect); break;
    case 'activated': cost(a.cost); if (a.cond?.c === 'manual') out.push(a.cond.text); steps(a.effect); break;
    case 'triggered': if (a.ifCond?.c === 'manual') out.push(a.ifCond.text); steps(a.effect); break;
    case 'static':
      if (a.cond?.c === 'manual') out.push(a.cond.text);
      for (const m of a.mods) {
        if ('rule' in m) { if (m.rule.k === 'manual') out.push(m.rule.text); }
        else if (m.modify.k === 'addAbilities' && quoted) for (const n of m.modify.abilities) out.push(...manualTexts(n));
      }
      break;
    case 'replacement': if (a.rep.apply.k === 'manual') out.push(a.rep.apply.text); break;
    case 'keyword': if (a.cost) cost(a.cost); break;
    default: break;
  }
  return out;
}

/** The confidence of an ability, from its nodes. */
export function confidenceOf(a: AbilityIR): Confidence {
  if (a.kind === 'unread') return 'none';
  const manual = manualTexts(a);
  let conf: Confidence = manual.length === 0 ? 'understood' : 'partial';
  if (manual.some((m) => TARGET_WORD.test(m))) conf = 'none';
  const nested = (abs: readonly AbilityIR[]): void => { for (const n of abs) conf = minConfidence(conf, n.conf); };
  const walk = (e: EffectIR): void => {
    for (const s of e.steps) {
      if (s.op === 'grant') nested(s.abilities);
      else if (s.op === 'token') { nested(s.spec.abilities); for (const a of s.also ?? []) nested(a.spec.abilities); }
      else if (s.op === 'may') { walk(s.body); if (s.ifYouDo) walk(s.ifYouDo); if (s.whenYouDo) walk(s.whenYouDo); if (s.ifYouDont) walk(s.ifYouDont); }
      else if (s.op === 'flip') { if (s.win) walk(s.win); if (s.lose) walk(s.lose); }
      else if (s.op === 'modal') s.modes.forEach(walk);
      else if (s.op === 'delayed' || s.op === 'eachDoes' || s.op === 'eachOne') walk(s.body);
      else if (s.op === 'pay' || s.op === 'if') { if (s.then) walk(s.then); if (s.otherwise) walk(s.otherwise); }
    }
  };
  if (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered') walk(a.effect);
  if (a.kind === 'static') for (const m of a.mods) if (!('rule' in m) && m.modify.k === 'addAbilities') nested(m.modify.abilities);
  return conf;
}

/** Numbers the targets of an ability in reading order (Ref target i, CR 115.1). */
function numberTargets(body: AbilityBody): AbilityBody {
  if (body.kind === 'spell' || body.kind === 'activated' || body.kind === 'triggered') return { ...body, effect: numberEffect(body.effect) };
  return body;
}

/**
 * "Gain control of target Equipment, then create a … creature token and attach that Equipment to it":
 * "that Equipment" is the target, and only the second "it" the token just made (CR 608.2c).
 */
function attachAimed(effect: EffectIR): EffectIR {
  const first = effect.steps[0];
  const aimed = first?.op === 'control' && first.what.t === 'target' && 'filter' in first.what.req && first.what.req.filter?.subtypes?.includes('Equipment') ? first.what : null;
  if (!aimed) return effect;
  return { ...effect, steps: effect.steps.map((s, i) => (s.op === 'attach' && s.what.t === 'it' && s.to.t === 'it' && effect.steps[i - 1]?.op === 'token' ? { ...s, what: aimed } : s)) };
}

/**
 * The targets of one effect, numbered from 0. What the effect sets up for later, a reflexive
 * "when you do" (CR 603.12) or a delayed trigger (CR 603.7), is a triggered ability of its own
 * whose targets are chosen when it is put on the stack (CR 603.3d): numbered from 0 again.
 */
function numberEffect(effect: EffectIR): EffectIR {
  let next = 0;
  /** What was asked for so far. */
  const before: TargetReq[] = [];
  // ("The chosen creature" in an ability of its own, put on the stack later, would be that target no more: left to the players.)
  const later = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : JSON.stringify(e).includes('"i":' + SAME_AIM + ',') ? { steps: [{ op: 'manual', text: 'What was chosen before' }] } : numberEffect(e));
  // "Another target creature" after an earlier target of the same effect: not what was chosen for
  // those (CR 115.3, TargetReq.apart). With no target before it, "another" is "other than this permanent".
  const apart = (req: TargetReq): TargetReq => {
    if (before.length === 0 || req.filter?.other !== true || !/\b(?:another|other) targets?\b|\btarget (?:another|other)\b|\ba (?:second|third) target\b/i.test(req.text)) return req;
    // After a target player, or targets that could be no such thing ("destroy target artifact ... other target
    // creatures"), it is still other than this permanent.
    if (before.every((r) => r.what === 'player')) return req;
    const types = req.filter.types;
    if (types && before.every((r) => r.what === 'player' || (r.what === 'object' && r.filter?.types !== undefined && !r.filter.types.some((x) => types.includes(x))))) return { ...req, apart: true };
    const { other: _o, ...filter } = req.filter;
    // "Another target spell or permanent": either kind is another one.
    const { other: _p, ...or } = req.or ?? {};
    return { ...req, filter, ...(req.or ? { or } : {}), apart: true };
  };
  // "... that shares a card type with it" after another target: "it" is that target (TargetReq.shareWithPrevious). With none before it, "it" is what the event was about.
  const sharing = (req: TargetReq): TargetReq => {
    // "Target creature that player controls" after a target player: theirs, whoever an event was about.
    const last = before.at(-1);
    if (req.what === 'object' && req.filter?.controller === 'thatPlayer' && !req.share && !req.onePer && (last?.what === 'player' || last?.what === 'any') && last.max === 1) {
      const { controller: _c, ...filter } = req.filter;
      return { ...req, filter, share: 'controller', shareWithPrevious: true, theirs: true };
    }
    if (req.what !== 'object' || req.filter?.sharesTypeWith?.t !== 'it' || before.at(-1)?.what !== 'object') return req;
    const { sharesTypeWith: _s, cardTypes, notRef, ...filter } = req.filter;
    return { ...req, filter: { ...filter, ...(notRef && notRef.t !== 'it' ? { notRef } : {}) }, ...(notRef?.t === 'it' ? { apart: true as const } : {}), share: cardTypes ? 'cardType' : 'creatureType', shareWithPrevious: true };
  };
  let aimed: Ref | null = null;
  const given: Extract<Ref, { t: 'target' }>[] = [];
  const numbered = (r: Extract<Ref, { t: 'target' }>): Ref => { const g = { ...r, req: sharing(apart(r.req)), i: next++ }; given.push(g); before.push(g.req); return g; };
  // ("Target creature and all Auras attached to it": one target, and what is attached to it.)
  // ("Each other creature" than the one aimed at: that one, not a target more.)
  const butAimed = (r: Ref): Ref | null => (r.t === 'each' && aimed && r.filter.notRef?.t === 'target' && r.filter.notRef.i === SAME_AIM ? { ...r, filter: { ...r.filter, notRef: aimed } } : null);
  // ("All cards from target player's hand and graveyard": what that one player has, in the one place and in the other.)
  const ofAimed = (x: Ref): boolean => x.t === 'each' && x.of?.t === 'target' && x.of.i === SAME_AIM;
  const ref = (r: Ref): Ref => butAimed(r) ?? (r.t === 'each' && aimed && ofAimed(r) ? { ...r, of: aimed } : r.t === 'several' && r.of.some((x) => x.t === 'each' && x.on) ? { ...r, of: r.of.map(ref) } : r.t === 'several' && aimed && r.of.some((x) => ofAimed(x) || (x.t === 'target' && x.i === SAME_AIM)) ? { ...r, of: r.of.map(ref) } : r.t === 'each' && r.on ? { ...r, on: ref(r.on) } : r.t === 'target' && r.i === SAME_AIM && aimed ? (r.unpicked && aimed.t === 'target' ? { ...aimed, unpicked: true } : aimed) : r.t === 'target' && r.i === SAID_BEFORE ? given.find((g) => g.req.text === r.req.text) ?? numbered(r) : r.t === 'target' ? numbered(r) : r.t === 'several' ? { ...r, of: r.of.map((x): Ref => { if (x.t !== 'target') return numberOthers(x, () => { before.push({ what: 'any', min: 1, max: 1, text: '' }); return next++; }); const req = apart(x.req); before.push(req); return { ...x, req, i: next++ }; }) } : numberOthers(r, () => { before.push({ what: 'any', min: 1, max: 1, text: '' }); return next++; }));
  const steps = (e: EffectIR): EffectIR => ({ steps: e.steps.map(step) });
  const opt = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : steps(e));
  // "Target player draws ...", "target opponent discards ...": the player is a target like any
  // other (CR 115.1). One phrase, one target: later steps about "target player" mean the same one.
  let playerTarget: Ref | null = null;
  let groupTarget: Ref | null = null;
  // "Target opponent loses 2 life and gets a poison counter": that one player.
  const onePlayer = (r: Ref): Ref | null => {
    if (r.t !== 'target' || r.i === SAID_BEFORE || r.i === SAME_AIM || r.req.what !== 'player' || (r.req.text !== 'target player' && r.req.text !== 'target opponent')) return null;
    if (playerTarget?.t === 'target' && playerTarget.req.text === r.req.text) return playerTarget;
    const mine = numbered(r);
    playerTarget ??= mine;
    return mine;
  };
  const who = <T extends { who: PlayerRef; whoRef?: Ref }>(s: T): T => {
    if (s.whoRef?.t === 'target' && s.whoRef.i === SAME_PLAYERS && groupTarget) return { ...s, whoRef: groupTarget };
    if (s.whoRef) return { ...s, whoRef: (groupTarget = ref(s.whoRef)) };
    if (s.who !== 'targetPlayer' && s.who !== 'targetOpponent') return s;
    if (playerTarget === null) {
      const opponent = s.who === 'targetOpponent';
      playerTarget = { t: 'target', i: next++, req: { what: 'player', players: opponent ? 'opponent' : 'any', min: 1, max: 1, text: opponent ? 'target opponent' : 'target player' } };
      before.push(playerTarget.req);
    }
    return { ...s, whoRef: playerTarget };
  };
  const drop = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  // "The number of creatures target player controls": the player inside an amount is a target of
  // the effect like any other (CR 115.1) and takes the next number, after the instruction's own.
  // "Draw X cards and gain X life, where X is ...": one phrase, so one target however often X is said.
  // The effects an instruction holds were numbered as they were read, and quoted abilities are
  // abilities of their own.
  let phrases = new Map<string, number>();
  const counted = (v: unknown, key = ''): unknown => {
    if (Array.isArray(v)) return key === 'abilities' ? v : v.map((x) => counted(x));
    if (typeof v !== 'object' || v === null) return v;
    const rec = v as Record<string, unknown>;
    if (Array.isArray(rec.steps)) return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(rec)) out[k] = counted(x, k);
    const of = out.of as Ref | undefined;
    if (out.count !== undefined && typeof of === 'object' && of.t === 'target') {
      const phrase = JSON.stringify(rec);
      const i = phrases.get(phrase) ?? next++;
      phrases.set(phrase, i);
      out.of = { ...of, i };
    }
    return out;
  };
  const step = (s: StepIR): StepIR => {
    const read = own(s);
    return JSON.stringify(read).includes('"count"') ? Object.fromEntries(Object.entries(read).map(([k, x]) => [k, counted(x, k)])) as unknown as StepIR : read;
  };
  const own = (s: StepIR): StepIR => {
    // "Target player gets a poison counter": the player is a target here too.
    if (s.op === 'counters' && s.on.t === 'player' && (s.on.p === 'targetPlayer' || s.on.p === 'targetOpponent')) return { ...s, on: who({ who: s.on.p } as { who: PlayerRef; whoRef?: Ref }).whoRef as Ref };
    // (Said of "target player" as what the counters go on: the same one, CR 115.1.)
    const on = s.op === 'counters' && s.on.t === 'target' ? aimedPlayer(s.on) : undefined;
    if (on !== undefined && s.op === 'counters') return { ...s, on: who({ who: on } as { who: PlayerRef; whoRef?: Ref }).whoRef as Ref };
    switch (s.op) {
      case 'draw': case 'discard': case 'mill': case 'loseMana': case 'scry': case 'surveil': case 'gainLife': case 'loseLife': case 'playerSacrifices': return who(s);
      case 'pay': { const w = who(s); return drop({ ...w, then: opt(s.then), otherwise: opt(s.otherwise) }); }
      case 'if': {
        if (s.cond.c !== 'is' || s.cond.what.t !== 'target') return drop({ ...s, then: steps(s.then), otherwise: opt(s.otherwise) });
        // "... a copy of target token, two if it is a Squirrel": the branches speak of the one target the condition asks about.
        const phrase = JSON.stringify(s.cond.what.req);
        const what = ref(s.cond.what);
        const same = (x: StepIR): boolean => x.op === 'token' && x.spec.copyOf?.t === 'target' && JSON.stringify(x.spec.copyOf.req) === phrase;
        const branch = (e: EffectIR): EffectIR => ({ steps: e.steps.map((x) => (x.op === 'token' && same(x) ? { ...x, spec: { ...x.spec, copyOf: what } } : step(x))) });
        return drop({ ...s, cond: { ...s.cond, what }, then: branch(s.then), otherwise: s.otherwise === undefined ? undefined : branch(s.otherwise) });
      }
      case 'doubleCounters': case 'anotherCounter': return { ...s, on: ref(s.on) };
      case 'unlock': return s.of ? { ...s, of: ref(s.of) } : s;
      case 'spreadCounters': return { ...s, from: ref(s.from) };
      case 'takeCounters': return { ...s, from: ref(s.from) };
      case 'moveCounters': return { ...s, from: ref(s.from), to: ref(s.to) };
      case 'changeTarget': return { ...s, what: ref(s.what), ...(s.to ? { to: ref(s.to) } : {}) };
      case 'handOut': case 'phaseOut': case 'newTargets': case 'revealCards': case 'colorShield': return { ...s, what: ref(s.what) };
      case 'unattach': return { ...s, from: ref(s.from) };
      case 'tapByControl': return { ...s, each: s.each.map(ref) };
      case 'regenerate': return { ...s, what: ref(s.what) };
      case 'rule': case 'transform': case 'flipOver': case 'mayCast': case 'copySpell': case 'acted': return { ...s, what: ref(s.what) };
      case 'castNow': return { ...s, what: ref(s.what), ...(s.byRef ? { byRef: ref(s.byRef) } : {}) };
      case 'combatRule': { const what = ref(s.what); return (s.rule.k === 'mustBlock' || s.rule.k === 'cantBlockIt') && s.rule.whom ? { ...s, what, rule: { ...s.rule, whom: ref(s.rule.whom) } } : { ...s, what }; }
      case 'becomeBlocked': return { ...s, what: ref(s.what) };
      case 'shuffle': return who(s);
      case 'prevent': {
        const w = s.what ? { ...s, what: ref(s.what) } : s;
        // "~ deals that much damage to any target": a target of its own, named after the one protected (CR 115.3).
        return w.after && 'strikes' in w.after && w.after.strikes !== 'sourceController' ? { ...w, after: { ...w.after, strikes: ref(w.after.strikes) } } : w;
      }
      case 'damage': return s.from ? { ...s, from: ref(s.from), to: ref(s.to) } : { ...s, to: ref(s.to) };
      case 'exile': { const what = ref(s.what); return s.holder ? { ...s, what, holder: ref(s.holder) } : { ...s, what }; }
      case 'aim': return { ...s, what: (aimed = ref(s.what)) };
      case 'destroy': case 'tap': case 'untap': case 'sacrifice': case 'returnToHand': case 'counter': case 'goad':
        return { ...s, what: ref(s.what) };
      // "Target opponent gains control of target creature": the player first, as the words go.
      case 'control': { const w = s.who === undefined ? s : { ...s, ...who({ who: s.who, whoRef: s.whoRef }) }; return drop({ ...w, what: ref(s.what) }); }
      case 'exchangeLife': { const w = who(s); return { ...w, with: 'both' in w.with ? w.with : 'stat' in w.with ? { ...w.with, of: ref(w.with.of) } : who(w.with) }; }
      case 'mirror': return { ...s, what: ref(s.what) };
      case 'tradeWithYard': { const out = ref(s.out); return { ...s, out, in: ref(s.in) }; }
      case 'exchangeControl': { const a = ref(s.a); return s.b === undefined ? { ...s, a } : { ...s, a, b: ref(s.b) }; }
      case 'shareKeywords': case 'pump': case 'grant': case 'become': return { ...s, what: ref(s.what) };
      // "Return target Aura card ... attached to target creature": two targets, in the order of the words (CR 115.3).
      case 'move': { const what = ref(s.what); return s.attachTo ? { ...s, what, attachTo: ref(s.attachTo) } : { ...s, what }; }
      case 'counters': return { ...s, on: onePlayer(s.on) ?? ref(s.on) };
      case 'impulse': return s.of ? { ...who(s), of: ref(s.of) } : who(s);
      case 'fight': { const a = ref(s.a); return { ...s, a, b: ref(s.b) }; }
      case 'attach': { const what = ref(s.what); return { ...s, what, to: ref(s.to) }; }
      // "Target creature becomes a copy of another target creature": two targets, in the order of the words (CR 115.3).
      case 'becomeCopy': { const what = ref(s.what); return { ...s, what, of: ref(s.of) }; }
      case 'token': {
        const made = s.spec.copyOf ? { ...s, spec: { ...s.spec, copyOf: ref(s.spec.copyOf) } } : s;
        const copied = made.attachTo ? { ...made, attachTo: ref(made.attachTo) } : made.blocking ? { ...made, blocking: ref(made.blocking) } : made;
        if (copied.under !== 'targetPlayer' && copied.under !== 'targetOpponent') return copied;
        const w = who<{ who: PlayerRef; whoRef?: Ref }>({ who: copied.under, ...(copied.underRef ? { whoRef: copied.underRef } : {}) });
        return w.whoRef ? { ...copied, underRef: w.whoRef } : copied;
      }
      case 'may': return drop({ ...s, body: steps(s.body), ifYouDo: opt(s.ifYouDo), whenYouDo: later(s.whenYouDo), ifYouDont: opt(s.ifYouDont) });
      case 'chooses': return s.outOf ? { ...who(s), outOf: ref(s.outOf) } : who(s);
      case 'revealSwap': case 'loseGame': case 'winGame': case 'playerRule': case 'look': case 'revealUntil': case 'skip': case 'becomeMonarch': case 'cloak': case 'setLife': return who(s);
      case 'emblem': return s.who === undefined ? s : who(s as typeof s & { who: PlayerRef });
      case 'search': { const w = s.who === 'targetPlayer' || s.who === 'targetOpponent' ? who(s) : s; return w.sameName ? { ...w, sameName: ref(w.sameName) } : w; }
      case 'piles': { const w = s.who === undefined ? s : { ...s, ...who({ who: s.who, whoRef: s.whoRef }) }; return drop(w.of ? { ...w, of: ref(w.of) } : w); }
      case 'searchTheirs': return s.sameName ? { ...who(s), sameName: ref(s.sameName) } : who(s);
      case 'extraTurn': return drop({ ...who(s), atEndStep: later(s.atEndStep) });
      case 'extraPhase': return { ...s, ...(s.untap ? { untap: ref(s.untap) } : {}), ...(s.sent ? { sent: ref(s.sent) } : {}) };
      case 'shuffleInto': { const by = s.by ? ref(s.by) : undefined; return { ...s, ...(by ? { by } : {}), what: ref(s.what) }; }
      case 'removeFromCombat': case 'reselect': case 'suspend': case 'gainSuspend': case 'ownerTucks': case 'explore': return { ...s, what: ref(s.what) };
      case 'redirect': return { ...s, ...(s.next?.what ? { next: { ...s.next, what: ref(s.next.what) } } : {}), to: ref(s.to) };
      case 'flip': return drop({ ...s, win: opt(s.win), lose: opt(s.lose) });
      case 'process': return { ...s, body: steps(s.body) };
      // Each mode is a text of its own: a phrase in one is no phrase of another, and "target player" said in two modes is two targets (CR 700.2, 601.2c).
      case 'modal': {
        const faced = s.who === undefined ? s : { ...s, ...who({ who: s.who, whoRef: s.whoRef }) };
        const before = playerTarget;
        const modes = s.modes.map((m) => { phrases = new Map(); playerTarget = null; groupTarget = null; return steps(m); });
        playerTarget = before;
        return drop({ ...faced, modes });
      }
      case 'eachDoes': return { ...who(s), body: steps(s.body) };
      case 'eachOne': return { ...s, what: ref(s.what), body: steps(s.body) };
      case 'delayed': return { ...s, ...(s.on ? { on: ref(s.on) } : {}), body: later(s.body) as EffectIR };
      default: return s;
    }
  };
  return attachAimed(steps(effect));
}

/**
 * A step without the abilities it hands to something else (a token's, or what "gains ..." grants,
 * CR 113.3): those are read on their own, and their words ("that player", "target", X) say
 * nothing about the effect that hands them out.
 */
function ownWords(s: StepIR): string {
  // "for each opponent who controls ...": the player looked at in there is each of them in turn, named by the count itself.
  const text = (x: unknown): string => JSON.stringify(x, (k, v: unknown) => (k === 'playersWho' ? undefined : v));
  if (s.op === 'grant' || s.op === 'emblem') return text({ ...s, abilities: [] });
  if (s.op === 'token') return text({ ...s, spec: { ...s.spec, abilities: [] }, ...(s.also ? { also: s.also.map((a) => ({ ...a, spec: { ...a.spec, abilities: [] } })) } : {}) });
  return text(s);
}

/** True when the ability itself names a target (a mana ability has none, CR 605.1a): what it gives to something else, or sets up for later (CR 603.7), chooses its own targets then. */
function hasOwnTarget(e: EffectIR): boolean {
  return e.steps.length > 0 && JSON.stringify(e, (k, v: unknown) => (notItsOwn(k, v) ? undefined : v)).search(/"t":"target"|"target(?:Player|Opponent)"/) >= 0;
}

/** "The mana value of a commander you own": which of them is chosen first, once (CR 608.2d). */
function chooseCommander(body: AbilityBody): AbilityBody {
  if ((body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') || !JSON.stringify(body.effect).includes('"pick":true')) return body;
  return { ...body, effect: { ...body.effect, steps: [{ op: 'chooseValue', of: 'number', commanders: true }, ...body.effect.steps] } };
}

/** Trigger events that say which player "that player" is (triggers.ts binds it). */
const NAMES_A_PLAYER: readonly string[] = ['cast', 'copies', 'draws', 'gainsLife', 'step', 'mills', 'putIntoGraveyard'];

/** "If a player lost 4 or more life this turn": the player looked at in there is each of them in turn, and nobody else. */
const isGroupCond = (v: unknown): boolean => typeof v === 'object' && v !== null && 'c' in v && v.c === 'forPlayer' && 'who' in v && v.who !== 'thatPlayer';

/** A payment or deed offered to one targeted player. */
const offeredToTarget = (s: StepIR): s is Extract<StepIR, { op: 'pay' }> => s.op === 'pay' && !s.named && (s.who === 'targetOpponent' || s.who === 'targetPlayer') && (s.whoRef === undefined || (s.whoRef.t === 'target' && s.whoRef.req.max === 1));
/**
 * "That player" must be somebody: the player of the trigger event, or a player an earlier
 * instruction targeted. After "return ... to its owner's hand" it is that owner. Anything else is
 * not guessed: the instruction is left to the players.
 */
function settleThatPlayer(body: AbilityBody): AbilityBody {
  // "Target opponent may have you draw a card. If they don't, they lose 4 life": the player it was offered to, whoever the event is about.
  // (Where the event names nobody, "deals damage to that player" finds the one targeted by itself.)
  const aboutSomebody = body.kind === 'triggered' && [body.when, ...(body.when.or ?? [])].some((e) => NAMES_A_PLAYER.includes(e.ev) && !(e.ev === 'step' && e.whose === 'your'));
  const saidOfThem = aboutSomebody ? /"thatPlayer"|"t":"bound","name":"player"/ : /"thatPlayer"/;
  if ('effect' in body && body.effect.steps.some((x) => offeredToTarget(x) && saidOfThem.test(JSON.stringify([x.then ?? 0, x.otherwise ?? 0])))) {
    const theirs_ = (e: EffectIR, who: string): EffectIR => {
      const said = JSON.stringify(e).split('"thatPlayer"').join('"' + who + '"');
      return JSON.parse(aboutSomebody ? said.split('{"t":"bound","name":"player"}').join('{"t":"player","p":"' + who + '"}') : said) as EffectIR;
    };
    return settleThatPlayer({ ...body, effect: { ...body.effect, steps: body.effect.steps.map((x) => (offeredToTarget(x) ? { ...x, ...(x.then ? { then: theirs_(x.then, x.who) } : {}), ...(x.otherwise ? { otherwise: theirs_(x.otherwise, x.who) } : {}) } : x)) } } as AbilityBody);
  }
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  const asksThem = body.kind === 'triggered' && body.ifCond !== undefined && /"who":"thatPlayer"/.test(JSON.stringify(body.ifCond, (_k, v: unknown) => (isGroupCond(v) ? undefined : v)) ?? '');
  // "Whenever a creature an opponent controls dies, that player ...": that opponent, its controller.
  const theirs = body.kind === 'triggered' && body.when.filter?.controller === 'opponent' && !body.when.oneOrMore && !body.when.or;
  // "... deals 1 damage to that player": the same, where the player is what is dealt damage.
  const [hit] = body.effect.steps;
  // "When ~ enters, target creature an opponent controls deals damage equal to its power to that player": its controller, as what entered names no player.
  const dealerOnly = body.kind === 'triggered' && !body.when.or && body.when.filter?.nameIsSelf === true && body.when.player === undefined && ['dies', 'enters', 'leaves'].includes(body.when.ev)
    && hit?.op === 'damage' && hit.from?.t === 'target' && hit.from.req.max === 1 && hit.from.req.filter?.controller === 'opponent';
  if ((theirs || dealerOnly) && body.kind === 'triggered' && ['dies', 'enters', 'leaves'].includes(body.when.ev) && hit?.op === 'damage' && hit.to.t === 'bound' && hit.to.name === 'player') {
    return settleThatPlayer({ ...body, effect: { ...body.effect, steps: [{ ...hit, to: { t: 'player', p: 'controllerOfIt', ...(dealerOnly && hit.from?.t === 'target' ? { of: hit.from } : {}) } }, ...body.effect.steps.slice(1)] } });
  }
  // "Whenever a creature enchanted player controls enters, that player loses 1 life": that one player. With a target to choose it may be somebody else.
  const named = body.kind === 'triggered' && (body.when.ev === 'enters' || body.when.ev === 'dies') ? body.when.player : undefined;
  if (named === 'enchanted' || named === 'chosen') {
    const said = JSON.stringify(body.effect);
    if (!/"thatPlayer"|"t":"bound","name":"player"/.test(said)) return asksThem ? { ...body, effect: { steps: [{ op: 'manual', text: effectText(body.effect) }] } } : body;
    if (asksThem || said.includes('"t":"target"')) return { ...body, effect: { steps: [{ op: 'manual', text: effectText(body.effect) }] } };
    const who = named === 'enchanted' ? 'enchantedPlayer' : 'chosenPlayer';
    return { ...body, effect: JSON.parse(said.split('"thatPlayer"').join('"' + who + '"').split('{"t":"bound","name":"player"}').join('{"t":"player","p":"' + who + '"}')) as EffectIR };
  }
  if (!asksThem && !JSON.stringify(body.effect).includes('"thatPlayer"')) return body;
  // (A quick way out only: quoted abilities are left out step by step below.)
  if (body.kind === 'triggered') {
    const w = body.when;
    // "If a Warrior you control dealt combat damage to a player this turn, ... that player" (turnFacts.ts factPlayers).
    const conditionNames = body.ifCond?.c === 'turnFact' && body.ifCond.fact.k === 'dealtDamage' && body.ifCond.fact.to !== undefined;
    // ("At the beginning of your upkeep" is about you, whom no card calls "that player".)
    if ([w, ...(w.or ?? [])].every((e) => (NAMES_A_PLAYER.includes(e.ev) && (e.ev !== 'step' || e.whose !== 'your' || conditionNames)) || (e.ev === 'dealsDamage' && !e.victim && e.whose !== undefined && e.whose !== 'your')
      // "... becomes the target of a spell or ability an opponent controls, ... that player ...": who controls what targets it (CR 115.1).
      || e.ev === 'becomesTarget' || namesPlayer(e))) return body;
    // "if that player controls more creatures than you" of an event that is about no player: nobody is meant.
    if (asksThem && body.ifCond && !theirs) return { ...body, ifCond: { c: 'manual', text: conditionText(body.ifCond) } };
  }
  const st: { named: boolean; prev?: StepIR } = { named: false };
  const eff = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : { steps: fix(e.steps) });
  const fix = (steps: readonly StepIR[]): StepIR[] => steps.map((s): StepIR => {
    let out: StepIR = s;
    switch (s.op) {
      case 'may': out = { ...s, body: eff(s.body) as EffectIR, ...(s.ifYouDo ? { ifYouDo: eff(s.ifYouDo) as EffectIR } : {}), ...(s.whenYouDo ? { whenYouDo: eff(s.whenYouDo) as EffectIR } : {}), ...(s.ifYouDont ? { ifYouDont: eff(s.ifYouDont) as EffectIR } : {}) }; break;
      case 'process': out = { ...s, body: eff(s.body) as EffectIR }; break;
      case 'flip': out = { ...s, ...(s.win ? { win: eff(s.win) as EffectIR } : {}), ...(s.lose ? { lose: eff(s.lose) as EffectIR } : {}) }; break;
      case 'if': case 'pay':
        if (s.op === 'if' && s.cond.c === 'forPlayer' && s.cond.who === 'thatPlayer' && !st.named && !(theirs && st.prev === undefined)) { out = { op: 'manual', text: cap(effectText({ steps: [s] })) }; break; }
        if (s.op === 'pay' && s.who === 'thatPlayer' && !st.named) { out = { op: 'manual', text: cap(effectText({ steps: [s] })) }; break; }
        if (s.op === 'pay' && s.each) {
          // "For each opponent who doesn't, ... that player": the player whose answer it is (effects/counterspells.ts).
          const was = st.named;
          st.named = true;
          out = { ...s, ...(s.then ? { then: eff(s.then) as EffectIR } : {}), ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) };
          st.named = was;
          break;
        }
        if (s.op === 'pay' && s.then && !s.together && (s.named || s.who === 'eachOpponent' || s.who === 'eachPlayer')) {
          // "If a player does, ... that player": the one who paid or accepted, and nobody where nobody did.
          const was = st.named;
          st.named = true;
          const then = eff(s.then) as EffectIR;
          st.named = was;
          out = { ...s, then, ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) };
          break;
        }
        // "Target opponent may have you draw a card. If they don't, they lose 4 life": the one player that was targeted (CR 115.1).
        if (s.op === 'pay' && (s.who === 'targetPlayer' || s.who === 'targetOpponent')) st.named = true;
        out = { ...s, ...(s.then ? { then: eff(s.then) as EffectIR } : {}), ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) } as StepIR; break;
      case 'modal': {
        // "That player" in an option is the one who faces the choice (CR 701.55a).
        const was = st.named;
        if (s.who !== undefined) st.named = true;
        out = { ...s, modes: s.modes.map((m) => eff(m) as EffectIR) };
        st.named = was;
        break;
      }
      // Each of the players is "that player" in their turn (effects/inTurn.ts).
      case 'eachOne': out = { ...s, body: eff(s.body) as EffectIR }; break;
      case 'eachDoes': { const was = st.named; st.named = true; out = { ...s, body: eff(s.body) as EffectIR }; st.named = was || s.whoRef !== undefined || s.who === 'targetPlayer' || s.who === 'targetOpponent'; break; }
      // A delayed trigger for one player's step names that player itself (TriggerIR of).
      // ("... deals combat damage to that player this turn": with no player spoken of there is nobody to watch.)
      case 'delayed': out = s.when.of === 'thatPlayer' && s.when.ev === 'dealsDamage' && !st.named ? { op: 'manual', text: cap(effectText({ steps: [s] })) } : s.when.of !== undefined || (NAMES_A_PLAYER.includes(s.when.ev) && s.when.ev !== 'step' && s.when.whose !== 'your') || (s.when.ev === 'dealsDamage' && !s.when.victim && !s.when.or && s.when.whose !== undefined && s.when.whose !== 'your') ? s : { ...s, body: eff(s.body) as EffectIR }; break;
      default: {
        // The condition of a card found names its own player ("if an opponent controls more lands than you").
        const own = ownWords(s.op === 'search' && s.mayEnter ? { ...s, mayEnter: {} } : s);
        // "Choose an opponent. That player ...": the player chosen as the effect resolves.
        if (s.op === 'choosePlayer') st.named = true;
        // "Choose target opponent. That player ...": the one player that was targeted (CR 115.1).
        if (s.op === 'aim' && s.what.t === 'target' && s.what.req.what === 'player' && s.what.req.max === 1) st.named = true;
        // "Target player discards a card for each poison counter they have": "they" is the player of this very instruction.
        // "~ deals damage to target player equal to the number of cards in that player's hand": likewise.
        const ofItself = ('who' in s && (s.who === 'targetPlayer' || s.who === 'targetOpponent')) || (s.op === 'damage' && s.to.t === 'target' && (s.to.req.what === 'player' || s.to.req.who !== undefined) && s.to.req.max === 1)
          // "Separate all creatures target player controls into two piles ... of that player's choice".
          || (s.op === 'piles' && s.of?.t === 'each' && s.of.of?.t === 'target');
        if (!st.named && !ofItself && own.includes('"thatPlayer"')) {
          const plain = 'who' in s && s.who === 'thatPlayer' && !own.includes('"controller":"thatPlayer"');
          if (plain && st.prev?.op === 'returnToHand') out = { ...s, who: 'ownerOfIt' } as StepIR;
          // "Put target creature card from an opponent's graveyard onto the battlefield under your control. Then that player mills": whose graveyard it was is its owner (CR 404.1).
          else if (plain && st.prev?.op === 'move' && st.prev.under === 'you' && st.prev.what.t === 'target' && st.prev.what.req.max === 1 && st.prev.what.req.what === 'object' && st.prev.what.req.filter?.zone === 'graveyard' && st.prev.what.req.filter.controller === 'opponent') out = { ...s, who: 'ownerOfIt' } as StepIR;
          // "Tap target creature an opponent controls. Creatures that player controls ...": the controller of that creature.
          // (What was put onto the battlefield under your control has you for its controller: whose it was is then left open.)
          else if (st.prev && aboutTheirs(st.prev) && !(st.prev.op === 'move' && st.prev.under === 'you') && !own.includes('"t":"target"')) out = JSON.parse(JSON.stringify(s).split('"thatPlayer"').join('"controllerOfIt"')) as StepIR;
          // (Of damage dealt to you: who controlled its source then, which may be a spell that is gone by now, CR 608.2h.)
          else if (plain && theirs && st.prev === undefined) out = { ...s, who: body.kind === 'triggered' && body.when.ev === 'dealsDamage' && body.when.whose === 'your' ? 'controllerOfSource' : 'controllerOfIt' } as StepIR;
          // "Whenever a land an opponent controls enters, that player exiles the top two cards of their library": who controls it.
          else if (theirs && st.prev === undefined && s.op === 'impulse' && body.kind === 'triggered' && body.when.ev === 'enters' && !own.includes('"t":"target"')) { out = JSON.parse(JSON.stringify(s).split('"thatPlayer"').join('"controllerOfIt"')) as StepIR; }
          else out = { op: 'manual', text: cap(effectText({ steps: [s] })) };
        }
        if ('who' in s && (s.who === 'targetPlayer' || s.who === 'targetOpponent')) st.named = true;
        // "Target player gets two rad counters. If that player is you, ...".
        if (s.op === 'counters' && s.on.t === 'target' && s.on.req.what === 'player' && s.on.req.max === 1) st.named = true;
        // "Exile target player's graveyard. That player ...": the one player whose cards those were.
        if ('what' in s && typeof s.what === 'object' && s.what.t === 'each' && s.what.of?.t === 'target' && s.what.of.req.what === 'player' && s.what.of.req.max === 1) st.named = true;
        // "~ deals 2 damage to target player. Then that player ...": the one player the first instruction targeted (CR 608.2c).
        if (s.op === 'damage' && st.prev === undefined && s.to.t === 'target' && (s.to.req.what === 'player' || s.to.req.who !== undefined) && s.to.req.max === 1) st.named = true;
      }
    }
    st.prev = out;
    return out;
  });
  return { ...body, effect: { steps: fix(body.effect.steps) } } as AbilityBody;
}
/** An instruction about one target permanent that an opponent controls: afterwards "it" is that permanent. */
const aboutTheirs = (s: StepIR): boolean => 'what' in s && typeof s.what === 'object' && s.what.t === 'target' && s.what.req.what === 'object' && s.what.req.max === 1 && s.what.req.filter?.controller === 'opponent';

/**
 * "Whenever ~ becomes the target of a spell or ability, counter it": what is countered is that
 * spell or ability (CR 701.6a), never the permanent. null when "that spell or ability" is said
 * where no event has one.
 */
function settleTargeter(body: AbilityBody): AbilityBody | null {
  // "For each card looked at while scrying this way": only of a trigger that says who scried.
  if (JSON.stringify(body).includes('"bound":"lookedAt"') && !(body.kind === 'triggered' && body.when.ev === 'scries' && !body.when.or)) return null;
  // "If you haven't added mana with this ability this turn": kept count of only for a trigger that asks it as it triggers (effects/mana.ts).
  const ofMana = (v: unknown): boolean => (JSON.stringify(v, (k, x: unknown) => (k === 'abilities' ? undefined : x)) ?? '').includes('"k":"addedMana"');
  if (ofMana(body.kind === 'triggered' ? { ...body, ifCond: undefined } : body)) return null;
  if (JSON.stringify(body).includes('"c":"sparedYou"') && !(body.kind === 'triggered' && body.when.ev === 'attacks' && body.when.oneOrMore && !body.when.or)) return null;
  if (!('effect' in body) || !JSON.stringify(body.effect).includes('"op":"counter"')) return body;
  const known = body.kind === 'triggered' && [body.when, ...(body.when.or ?? [])].every((w) => w.ev === 'becomesTarget');
  // (A quoted ability is settled by itself.)
  if (!known) return JSON.stringify(body.effect, (k, v: unknown) => (k === 'abilities' ? undefined : v)).includes('"name":"targeter"') ? null : body;
  const fix = (x: unknown): unknown => {
    if (typeof x !== 'object' || x === null) return x;
    if (Array.isArray(x)) return x.map(fix);
    const rec = x as Record<string, unknown>;
    if (rec.op === 'counter' && (rec.what as Ref).t === 'it') return { ...rec, what: { t: 'bound', name: 'targeter' } };
    return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, k === 'abilities' ? v : fix(v)]));
  };
  return { ...body, effect: fix(body.effect) as EffectIR } as AbilityBody;
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Instructions after which "If you can't, ..." asks a plain question: they do one thing, with no choice or branch of their own. */
const NOT_PLAIN: readonly string[] = ['if', 'may', 'pay', 'modal', 'delayed', 'manual', 'flip', 'choosePlayer', 'chooses'];

/** The target references of one instruction, by number; not those of abilities it hands out. */
function targetRefsOf(s: StepIR): Ref[] {
  const found = new Map<number, Ref>();
  const walk = (v: unknown, key?: string): void => {
    if (typeof v !== 'object' || v === null || key === 'abilities') return;
    if (Array.isArray(v)) { v.forEach((x) => walk(x)); return; }
    const rec = v as Record<string, unknown>;
    if (rec.t === 'target' && typeof rec.i === 'number') { if (!found.has(rec.i)) found.set(rec.i, v as Ref); return; }
    for (const [k, x] of Object.entries(rec)) walk(x, k);
  };
  walk(s);
  return [...found.values()];
}

/**
 * Conditions that speak of the instruction just before them (CR 608.2c) are kept only where the
 * engine can answer them, and are left by hand anywhere else, never guessed:
 *  - "If you can't, ..." straight after a plain instruction;
 *  - "If they don't, ..." straight after "counter ... unless its controller pays" (CR 118.12);
 *  - "If that target is a creature, ..." straight after an instruction with exactly one target,
 *    which is put into the condition (CR 115.1);
 *  - "If it's the third spell you've cast this turn, ..." in a "whenever you cast" ability only.
 * Runs after the targets are numbered.
 */
function settleResults(body: AbilityBody): AbilityBody {
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  const words = JSON.stringify(body.effect);
  if (!words.includes('"couldNot"') && !words.includes('"nobodyChosen"') && !words.includes('"unpaid"') && !words.includes(THAT_TARGET) && !words.includes(CAST_NTH)) return body;
  const yourCast = body.kind === 'triggered' && body.when.ev === 'cast' && body.when.whose === 'your' && !body.when.or;
  const eff = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : { steps: fix(e.steps) });
  const settle = (cond: Extract<StepIR, { op: 'if' }>['cond'], prev: StepIR | undefined): typeof cond => {
    // "If you can't choose an opponent this way": only where one was to be chosen.
    if (cond.c === 'nobodyChosen') return words.includes('"op":"choosePlayer"') ? cond : { c: 'manual', text: "you can't choose a player this way" };
    if (cond.c === 'couldNot' && cond.they) return prev && (prev.op === 'playerSacrifices' || prev.op === 'discard') && !/^you|^each/.test(prev.who) ? cond : { c: 'manual', text: "that player can't" };
    if (cond.c === 'couldNot') return prev && !NOT_PLAIN.includes(prev.op) ? cond : { c: 'manual', text: "you can't" };
    if (cond.c === 'not' && cond.cond.c === 'unpaid') return prev && prev.op === 'counter' && prev.unless ? cond : { c: 'manual', text: 'they do' };
    if (cond.c === 'unpaid') return prev && prev.op === 'counter' && prev.unless ? cond : { c: 'manual', text: "they don't" };
    if (cond.c === 'is' && cond.what.t === 'bound' && cond.what.name === THAT_TARGET) {
      const refs = prev ? targetRefsOf(prev) : [];
      const only = refs.length === 1 ? refs[0] : undefined;
      if (only) return { ...cond, what: only };
      return { c: 'manual', text: 'that target is ' + conditionText({ ...cond, what: { t: 'it' } }).replace(/^it's /, '') };
    }
    if (cond.c === 'compare' && typeof cond.a === 'object' && 'bound' in cond.a && cond.a.bound === CAST_NTH) return yourCast ? cond : { c: 'manual', text: conditionText(cond) };
    return cond;
  };
  const fix = (steps: readonly StepIR[]): StepIR[] => steps.map((s, i): StepIR => {
    switch (s.op) {
      case 'may': return { ...s, body: eff(s.body) as EffectIR, ...(s.ifYouDo ? { ifYouDo: eff(s.ifYouDo) as EffectIR } : {}), ...(s.whenYouDo ? { whenYouDo: eff(s.whenYouDo) as EffectIR } : {}), ...(s.ifYouDont ? { ifYouDont: eff(s.ifYouDont) as EffectIR } : {}) };
      case 'process': return { ...s, body: eff(s.body) as EffectIR };
      case 'flip': return { ...s, ...(s.win ? { win: eff(s.win) as EffectIR } : {}), ...(s.lose ? { lose: eff(s.lose) as EffectIR } : {}) };
      case 'pay': return { ...s, ...(s.then ? { then: eff(s.then) as EffectIR } : {}), ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) };
      // "If the player does, ...": the "if you can't" of effects.ts, which looks at the instruction before, the other way round.
      case 'if': if (s.cond.c === 'not' && s.cond.cond.c === 'couldNot' && !s.otherwise) return fix([...steps.slice(0, i), { op: 'if', cond: s.cond.cond, then: { steps: [] }, otherwise: s.then }])[i] as StepIR;
        return { ...s, cond: settle(s.cond, steps[i - 1]), then: eff(s.then) as EffectIR, ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) };
      case 'modal': return { ...s, modes: s.modes.map((m) => eff(m) as EffectIR) };
      case 'delayed': return { ...s, body: eff(s.body) as EffectIR };
      default: return s;
    }
  });
  return { ...body, effect: { steps: fix(body.effect.steps) } } as AbilityBody;
}

/** "It" in "... instead" is the target of what is replaced (instead.ts), once the targets have their numbers. */
function settleInsteadOf(body: AbilityBody): AbilityBody {
  return body.kind === 'spell' || body.kind === 'activated' || body.kind === 'triggered' ? { ...body, effect: settleInstead(body.effect) } as AbilityBody : body;
}

/**
 * Whether anything in an ability was left as words: an instruction, a condition, a rule, part of
 * a cost. With quoted false the abilities it hands to something else are not looked into.
 */
export function hasUnread(a: AbilityIR | AbilityBody, quoted = true): boolean {
  const words = JSON.stringify(a, (k, v: unknown) => (k === 'span' || k === 'why' || k === 'texts' || k === 'text' || (!quoted && k === 'abilities') ? undefined : v));
  return /"(?:op|c|k)":"manual"|"k":"unread"|"kind":"unread"/.test(words);
}

/**
 * THE RULE (docs section 3.1): nothing of a printed line runs by itself unless every word of the
 * line was read. A line with words nobody read is one instruction by hand that shows the whole
 * line: its cost is still paid and a trigger whose event and condition were read still triggers,
 * but no instruction of it is carried out and no target is chosen by the engine. A trigger whose
 * event may have been cut short (loose), or whose condition was not read, is no trigger at all.
 * A static or replacement ability with unread words applies nothing.
 */
function byHand(body: AbilityBody, span: Span, why: string[], loose: boolean): AbilityIR {
  const text = span.text;
  const whole: EffectIR = { steps: [{ op: 'manual', text }] };
  const said = [...why, 'the whole line is left to the players'].join('; ');
  switch (body.kind) {
    case 'spell': return { kind: 'spell', effect: whole, conf: 'none', span, why: said };
    case 'activated': {
      const { effect: _e, mana: _m, ...rest } = body;
      return { ...rest, effect: whole, mana: false, conf: 'none', span, why: said };
    }
    case 'triggered': {
      if (loose || body.ifCond?.c === 'manual' || hasUnread({ ...body, effect: { steps: [] } }, false)) return unread(text, span, [...why, 'the event or its condition was not read whole: it never triggers by itself'].join('; '));
      const { effect: _e, optional: _o, ...rest } = body;
      return { ...rest, optional: false, effect: whole, conf: 'none', span, why: said };
    }
    default: return unread(text, span, said);
  }
}

/**
 * The guard on the rule above, for the compiler itself and for tests: an ability that has unread
 * words has no instruction the engine carries out. (A static ability may hand out a quoted
 * ability that is by hand: that one is judged as the line it is.)
 */
export function readWholeOrByHand(a: AbilityIR): boolean {
  switch (a.kind) {
    case 'spell': case 'activated': case 'triggered': {
      if (!hasUnread(a)) return true;
      if (a.kind === 'triggered' && hasUnread({ ...a, effect: { steps: [] } }, false)) return false;
      return a.effect.steps.length === 1 && a.effect.steps[0]?.op === 'manual';
    }
    case 'static': return !hasUnread(a, false) && a.mods.every((m) => 'rule' in m || m.modify.k !== 'addAbilities' || m.modify.abilities.every(readWholeOrByHand));
    case 'replacement': return !hasUnread(a, false);
    default: return true;
  }
}

/**
 * "Whenever equipped creature attacks, each other attacking creature gets +1/+1": other than the creature
 * that attacks, not than the Equipment, which is none of them anyway (CR 608.2c). Of groups; not in an ability handed on.
 * "Enchanted creature deals 3 damage to any other target", "fights another target creature": other than
 * the creature that does it, not than the Aura (CR 115.4, 701.14).
 */
function otherThanAttached(body: AbilityBody, text: string): AbilityBody {
  if (!('effect' in body)) return body;
  const about = body.kind === 'triggered' && body.when.subject === 'attached' && !body.when.or;
  const holder: Ref = { t: /\bequipped\b/i.test(text) ? 'equipped' : 'enchanted' };
  const held = (r: unknown): boolean => { const t = (r as Ref | undefined)?.t; return t === 'enchanted' || t === 'equipped' || (about && t === 'it'); };
  const but = (f: ObjectFilter): ObjectFilter => { const { other: _other, ...rest } = f; return sortFilter({ ...rest, notRef: holder }); };
  /** A target "another" or "other" than who does the deed. */
  const aimed = (to: unknown): unknown => {
    const ref = to as Ref | undefined;
    return ref?.t === 'target' && ref.req.filter?.other === true && !ref.req.filter.notRef ? { ...ref, req: { ...ref.req, filter: but(ref.req.filter) } } : to;
  };
  const visit = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(visit);
    if (typeof v !== 'object' || v === null) return v;
    const r = v as Record<string, unknown>;
    const f = r.filter as ObjectFilter | undefined;
    if (about && r.t === 'each' && f && f.other && !f.notRef && (f.types ?? []).includes('creature')) return { ...r, filter: but(f) };
    const did = r.op === 'damage' && held(r.from) ? { ...r, to: aimed(r.to) } : r.op === 'fight' && held(r.a) ? { ...r, b: aimed(r.b) } : r;
    return Object.fromEntries(Object.entries(did).map(([k, x]) => [k, k === 'abilities' ? x : visit(x)]));
  };
  return { ...body, effect: visit(body.effect) as EffectIR } as AbilityBody;
}

const enlistAbilities = (span: Span): AbilityIR[] => [
  { kind: 'static', mods: [clone(ENLIST.may)], conf: 'understood', span },
  { kind: 'triggered', when: clone(ENLIST.when), optional: false, effect: clone(ENLIST.effect), conf: 'understood', span },
];

function finish(asFound: AbilityBody, span: Span, extraWhy?: string, loose = false, said = span.text): AbilityIR {
  // "If X is 5 or more" after a sentence that said what X is.
  const known = JSON.stringify(asFound).includes('"a":{"x":true}') ? laterX(asFound, span.text) : null;
  const asRead = known ?? asFound;
  const nothing = thoseOfNothing(asRead, span.text);
  if (nothing !== null) return byHand(asRead, span, ['not clear: what "' + nothing + '" means: nothing is named before it'], loose);
  const unsettled = notTheGivenUp(hostOfChosen(manaOfCountered(otherThanAttached(asRead, span.text))));
  // "Enchanted player", "the monarch" and state triggers only where the engine carries them out (settleDesignations.ts).
  const either = settleThatOrController(unsettled);
  if (either === null) return unread(span.text, span, 'who "that player or that permanent\'s controller" is');
  const aimed00 = settleTargeter(either);
  const aimed0 = aimed00 === null ? null : settleOthers(aimed00, span.text);
  if (aimed0 !== null && hostOrItself(aimed0)) return unread(span.text, span, 'whether "it" is this permanent or what it is attached to');
  const aimed = aimed0 === null ? null : settleOtherThanTokens(settleThatMany(settleItself(aimed0, span.text)));
  if (aimed === null) return unread(span.text, span, aimed00 === null ? 'which spell or ability is meant' : aimed0 === null ? 'who the other players are' : 'other than which of them it counts');
  // "If X is 5 or more" (grammar/turnObjects.ts): the X announced for the spell or in the ability's cost (CR 107.3a), never one a sentence defines.
  if (JSON.stringify(aimed).includes('"a":{"x":true}') && (/\bwhere x is\b/i.test(span.text) || !(aimed.kind === 'spell' || (aimed.kind === 'static' && aimed.mods.every((m) => 'rule' in m && m.rule.k === 'cantBeCountered')) || xOfItself(aimed) || (aimed.kind === 'activated' && (aimed.cost.mana ?? []).some((s) => s.kind === 'x'))))) return unread(span.text, span, 'which X is meant');
  // "When this creature enters, you may sacrifice X Foods": that X could be the one it was cast with (CR 107.3m).
  if (aimed.kind === 'triggered' && (strayX(aimed) || (/\bsacrifice x /i.test(span.text) && JSON.stringify(aimed.effect).includes('"tally":"sacrificed"') && ownX(aimed)))) return byHand(aimed, span, ['which X is meant'], loose);
  // "You may pay X life" with no word of what X is: "any amount of life" is how a card leaves it to the payer.
  if (aimed.kind === 'triggered' && /\bpay x life\b/i.test(span.text) && !/\bwhere x is\b/i.test(span.text) && !ownX(aimed)) return byHand(aimed, span, ['which X is meant'], loose);
  // "Other spells you've cast this turn" of a permanent: other than the spell it was, which nothing tells from the rest once it is there (CR 400.7).
  // As it enters it is the last spell of its card, and a cost or "cast only if" is asked about before it is cast (triggers.ts turnedCount).
  if (aimed.kind !== 'spell' && aimed.kind !== 'static' && !(aimed.kind === 'triggered' && aimed.when.ev === 'enters' && aimed.when.filter?.nameIsSelf === true) && JSON.stringify(aimed).includes('"butIt":"self"')) return byHand(aimed, span, ['other than which spell it counts'], loose);
  if (aimed.kind === 'activated' && strayCostX(aimed)) return byHand(aimed, span, ['which X is meant: its cost has none'], loose);
  // What died or entered this turn is asked as something happens, not by an ability that is always on.
  // (As the condition of an ability that is on or off it is: statics.ts reads the turn's log. How big or able something was then is not in it.)
  // (Nor by an alternative cost, which is asked about as the spell is cast; nor by the number of counters something enters with.)
  if (!turnedAsItHappens(aimed as AbilityIR) && (aimed.kind === 'replacement' || (aimed.kind === 'static' && (JSON.stringify(aimed.mods.filter((m) => !('rule' in m && m.rule.k === 'castOnlyIf'))).includes('"turned":') || !turnedIsPrinted(aimed.cond)))) && JSON.stringify(aimed).includes('"turned":')) return unread(span.text, span, 'what happened this turn is not counted all the time');
  const told = settleInTurn(aimed);
  if (told === null) return unread(span.text, span, 'who of the players is meant');
  // "If it doesn't have the same name as ...", "if that enchantment is an Aura, ... to the token": of the one object the event is about.
  const alone = (...evs: string[]): boolean => aimed.kind === 'triggered' && !aimed.when.oneOrMore && !aimed.when.or && aimed.when.filter !== undefined && aimed.when.filter.nameIsSelf !== true && evs.includes(aimed.when.ev);
  if (JSON.stringify(aimed).includes('"c":"sameNamed"') && !alone('enters', 'dies', 'attacks') && !(aimed.kind === 'triggered' && aimed.when.ev === 'cast' && !aimed.when.oneOrMore && !aimed.when.or)) return unread(span.text, span, 'which object is meant');
  if (/\bthat enchantment is an aura\b/i.test(span.text) && !(alone('enters') && aimed.kind === 'triggered' && aimed.when.filter?.types?.join() === 'enchantment')) return unread(span.text, span, 'which enchantment is meant');
  if (/\bthe amassed army's\b/i.test(span.text) && !/\bamass \w+ (?:\d+|x)\. when you do, [^"]*the amassed army's/i.test(span.text)) return unread(span.text, span, 'which Army is meant');
  const subject = settleSubject(told);
  if (subject === null) return unread(span.text, span, 'which creature connives');
  const designated = settleDesignations(settleMore(settleThatPlayer(chooseCommander(subject)), span.text));
  const more = designated === null ? null : oneNumber(amountOfCondition(designated));
  // Dice, random picks, chosen values and divided amounts, checked as a whole (settleChance.ts).
  const cast = more === null ? null : settleCast(more);
  const chance = more === null || cast === null || settleAmount(more) === null || settleExiled(more) === null ? null : settleChance(headsCounted(cast));
  // "Spent to cast it" only where "it" is surely the ability's own source (grammar/spent.ts).
  // And "it becomes" right after the ability spoke of its own source is that source (grammar/become.ts).
  // An extra turn or phase in a sentence of its own after "If you do, ..." (settleTurns.ts).
  // "If you've cast another spell this turn" counts the spell that says it; of a permanent that was not cast nobody could say.
  if (unsettled.kind !== 'spell' && /\bcast another spell this turn\b/i.test(span.text)) return unread(span.text, span, '"another spell" is read only on an instant or sorcery');
  // "The number of times it was kicked" (CR 702.33c-e): of the spell itself or as the permanent it became enters; "it" of any other event is something else.
  if (unsettled.kind === 'triggered' && JSON.stringify(unsettled).includes('"bound":"timesPaid"') && !((unsettled.when.ev === 'enters' || unsettled.when.ev === 'cast') && (unsettled.when.filter?.nameIsSelf === true || (unsettled.when.ev === 'cast' && unsettled.when.filter?.trait?.kicked === true)))) return unread(span.text, span, 'how often what was kicked');
  // "The amount of life you gained": of the event that says so, and of no other (CR 603.2, 608.2h).
  const life = /\b(?:amount of|each 1) life you (gained|lost)\b(?! this turn)/i.exec(span.text)?.[1];
  const ofThatLife = (x: AbilityBody): boolean => x.kind === 'triggered' && x.when.ev === (life === 'gained' ? 'gainsLife' : 'losesLife') && x.when.whose === 'your' && !x.when.or;
  // (Said inside an ability something is given: of that ability's own event.)
  const handed = unsettled.kind === 'static' && !/\blife you (?:gained|lost)\b/i.test(span.text.replace(/"[^"]*"/g, '')) ? unsettled.mods.flatMap((m) => ('modify' in m && m.modify.k === 'addAbilities' ? m.modify.abilities : [])) : [];
  if (life !== undefined && !ofThatLife(unsettled) && !(handed.length > 0 && handed.every(ofThatLife))) return unread(span.text, span, 'which life was ' + life);
  // "Whenever you cast a spell ..., ~ deals that much damage": how much only an equal mana value or a count of targets says (triggers.ts castBindings).
  if (unsettled.kind === 'triggered' && unsettled.when.ev === 'cast' && !unsettled.when.or && !unsettled.when.aimed && unsettled.when.filter?.manaValueVs?.cmp !== '=' && unsettled.when.filter?.trait?.symbol === undefined
    && /"(?:n|p|t)":\{"bound":"amount"\}/.test(JSON.stringify({ ...unsettled.effect.steps[0], body: null, ifYouDo: null, then: null, otherwise: null, cost: null }))) return unread(span.text, span, 'how much "that much" is');
  // "When ~ leaves the battlefield, exile that token": a token another ability made, never ~ itself (CR 607.2; sameWordsLinks.ts says which).
  if (unsettled.kind === 'triggered' && unsettled.when.filter?.nameIsSelf === true && /^[^"]*?\bthat token\b/i.test(span.text) && !/\btokens?\b.*\bthat token\b/is.test(span.text)) return unread(span.text, span, 'which token "that token" means');
  // "Those opponents", "each opponent dealt damage": of an event about several at once; "that player" of one is nobody in particular.
  if (/"bound":"players"|"thosePlayers"/.test(JSON.stringify(unsettled)) && !(unsettled.kind === 'triggered' && unsettled.when.more?.players && (unsettled.when.ev === 'dealsDamage' || (unsettled.when.whose === undefined && !JSON.stringify(unsettled).includes('"bound":"players"'))))) return unread(span.text, span, 'which players are meant');
  if (unsettled.kind === 'triggered' && unsettled.when.more?.players && unsettled.when.ev === 'dealsDamage' && JSON.stringify(unsettled.effect).includes('"thatPlayer"')) return unread(span.text, span, 'which of the players is meant');
  // "That permanent or player": only of one damage event (CR 120.1).
  if (JSON.stringify(unsettled).includes('"name":"dealtTo"') && !(unsettled.kind === 'triggered' && unsettled.when.ev === 'dealsDamage' && !unsettled.when.or && !unsettled.when.oneOrMore)) return unread(span.text, span, 'which permanent or player is meant');
  if (ownCastMana(unsettled) && !('effect' in unsettled && unsettled.effect.steps.some((x) => x.op === 'counter' && x.tellMana)) && !(unsettled.kind === 'triggered' && unsettled.when.ev === 'cast' && !unsettled.when.or && !unsettled.when.oneOrMore)) return unread(span.text, span, 'which spell the mana was spent on');
  const turned = chance === null ? null : settleTurns(settleBecome(settleSpent(chance, said)), (s) => effectText({ steps: [s] }));
  const body = turned === null ? null : aimedBeforeIf(otherThanAffected(otherThanEntered(turned)));
  if (body === null) return unread(span.text, span, 'a description the engine cannot judge here');
  // "That creature", "that land": which earlier thing the words mean (settleThat.ts), once the targets have their numbers.
  const own = settleOwnWords(withLater(withOffer(body)));
  const past = 'effect' in own ? tokenPastMill(own.effect) : undefined;
  if (past === null) return unread(span.text, span, 'which token "that token" means');
  const that = settleThat(numberTargets(past ? { ...own, effect: past } as AbilityBody : own));
  const dealt = settleDealer(ofEveryTarget(that.body as AbilityBody, span.text), span.text);
  if (dealt === null) return unread(span.text, span, 'which of them deals the damage');
  const numbered = inferZone(settleThisWay(settleResults(settleInsteadOf(settleLoneTarget(dealt))), { conditionText, effectText }));
  // "Shares a card type with it" with no target before it speaks of something else, which this reading can't hold.
  const loneShare = (v: unknown): boolean => v !== null && typeof v === 'object'
    && (((v as { t?: unknown }).t === 'target' && (v as { i?: unknown }).i === 0 && (v as { req?: TargetReq }).req?.shareWithPrevious === true) || Object.values(v).some(loneShare));
  if (loneShare(numbered)) return unread(span.text, span, '"shares a card type with it" is read only after another target');
  // "Up to X target cards ..., where X is the number of permanents target opponent controls": how many there may be hangs on a target not chosen yet (CR 601.2c).
  if (countsOnTarget(numbered)) return unread(span.text, span, 'how many targets there are hangs on another target');
  if ('effect' in numbered && pastOffer(numbered.effect.steps)) return unread(span.text, span, 'whether the last sentence holds when the offer is declined');
  if (numbered.kind === 'triggered' && strayLki(numbered.effect.steps)) return unread(span.text, span, 'what "it was" speaks of');
  const draft = { ...numbered, conf: 'understood', span } as AbilityIR;
  const conf = confidenceOf(draft);
  const manual = manualTexts(draft);
  const why = [extraWhy, ...(conf === 'understood' ? [] : manual.map((m) => (TARGET_WORD.test(m) && conf === 'none' ? 'target not understood: ' : 'not read: ') + m))]
    .filter((x): x is string => x !== undefined && x !== '');
  // The rule: a line with words nobody read is by hand as a whole. For a static ability only its
  // own words count; a quoted ability it hands out is a line of its own.
  const effectful = numbered.kind === 'spell' || numbered.kind === 'activated' || numbered.kind === 'triggered';
  const notRead = [...why.filter((w) => w !== extraWhy), ...(that.unclear !== null ? ['not clear: ' + that.unclear] : [])];
  if (that.unclear !== null || hasUnread(draft, effectful) || (loose && conf !== 'understood')) return byHand(numbered, span, [...(extraWhy !== undefined && extraWhy !== '' ? [extraWhy] : []), ...notRead], loose);
  const out = { ...numbered, conf, span } as AbilityIR;
  return why.length > 0 ? { ...out, why: why.join('; ') } : out;
}

/** Whether how many targets there may be is itself told by a target. */
const countsOnTarget = (v: unknown): boolean => v !== null && typeof v === 'object'
  && (((v as { t?: unknown }).t === 'target' && /"t":"target"/.test(JSON.stringify((v as { req?: TargetReq }).req?.upTo ?? null))) || Object.values(v).some(countsOnTarget));

/** What asks the turn's log only at one moment: "if an opponent cast a blue spell this turn, you may pay {R} rather than ...", counters something enters with. */
function turnedAsItHappens(ir: AbilityIR): boolean {
  if (ir.kind === 'static') return ir.cond === undefined && ir.mods.length > 0 && (ir.mods.every((m) => 'rule' in m && m.rule.k === 'altCost' && turnedIsPrinted(m.rule.cond))
    // "This spell costs {1} less to cast for each spell you've cast this turn": asked as it is cast (CR 601.2f).
    || ir.mods.every((m) => 'rule' in m && m.rule.k === 'costChange' && m.rule.self === true && m.rule.per !== undefined && turnedIsPrinted({ c: 'compare', a: m.rule.per, cmp: '>=', b: 0 }))
    // A size by what entered this turn (grammar/staticMore.ts staticAmount keeps it to the types they had).
    || ir.mods.every((m) => 'modify' in m && m.modify.k === 'addPT' && !JSON.stringify(m.affected).includes('"turned":')));
  if (ir.kind !== 'replacement' || ir.rep.event !== 'enter' || ir.rep.apply.k !== 'entersWithCounters') return false;
  const { apply, ...rest } = ir.rep;
  return !JSON.stringify(rest).includes('"turned":') && turnedIsPrinted({ c: 'compare', a: apply.n, cmp: '>=', b: 0 });
}

/** Whether what a condition asks of the turn's log is printed on the objects themselves: types, colours and the like (CR 613.1; statics.ts). */
function turnedIsPrinted(cond: ConditionIR | undefined): boolean {
  return cond === undefined || !/"(?:power|toughness|keyword|counters|attached|damaged)":/.test(JSON.stringify(cond));
}

function unread(text: string, span: Span, why?: string): AbilityIR {
  return why === undefined ? { kind: 'unread', text, conf: 'none', span } : { kind: 'unread', text, conf: 'none', span, why };
}

// ---------------------------------------------------------------------------------------------
// One ability
// ---------------------------------------------------------------------------------------------

const MODAL = /^(?:(.*?)[,.]?\s+)?choose (one|two|three|one or both|one or more|any number|up to (?:one|two|three))(?: of them)?\s*[—:.-]?\s*$/i;
/** "Choose one and pay the additional cost. If <condition>, cast it without paying the additional cost." (the modes carry the costs). */
const PAID_MODES = /^(?:tiered|choose one additional cost\.?|choose (one|two|three|one or both|one or more|any number) and pay the additional cost\.?(?:\s*if (.+?)[,.]\s*cast (?:it|~|this spell) without paying the additional cost)?)\.?$/i;
/** "• Name — {1} — Draw a card.": a mode's flavour name, its additional cost, its text. */
const MODE_COST = /^(?:[^{}—:]{1,40}?\s*—\s*)?((?:\{[^}]+\})+)\s*—\s*(\S.*)$/;
/** "When you cast this spell, copy it." in front of what a mode does. */
const WHEN_CAST = /^when you cast (?:~|this spell), ([^.]+\.)\s+(\S.*)$/i;
const MODE_LABEL = /^[A-Z][\w' -]{1,40}?:\s+(?=[A-Z~])/;

type OwnAll = Extract<ConditionIR, { c: 'ownAll' }>;
/** The "you both own and control ..." of a condition, by itself or beside others ("if there are four or more land cards in your graveyard and ..."). */
const ownAllOf = (c: ConditionIR | null | undefined): OwnAll | null => (c?.c === 'ownAll' ? c : c?.c === 'all' ? c.conds.find((x): x is OwnAll => x.c === 'ownAll') ?? null : null);

/** The names of the "if you both own and control ..." a meld stands under, however deep, written on it; null when one stands under none. */
function bindMeld<T>(x: T, owned: OwnAll | null): T | null {
  if (typeof x !== 'object' || x === null) return x;
  if (Array.isArray(x)) {
    const list = x.map((y) => bindMeld(y as unknown, owned));
    return list.some((y, i) => y === null && x[i] !== null) ? null : list as T;
  }
  const o = x as Record<string, unknown>;
  if (o.op === 'meld') return owned ? { ...o, names: [...owned.names], ...(owned.type ? { type: owned.type } : {}) } as T : null;
  const cond = o.op === 'if' ? ownAllOf(o.cond as ConditionIR) : null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    out[k] = bindMeld(v, k === 'then' && cond ? cond : owned);
    if (out[k] === null && v !== null) return null;
  }
  return out as T;
}

/**
 * What only one kind of ability can say: "meld them" after its own "if you both own and control ..."
 * (CR 712.4a), and the words of power of the spell whose cast triggered it. Anywhere else the words stay by hand.
 */
function settleOwnWords(body: AbilityBody): AbilityBody {
  // (Inside "an opponent ..." that player is the one looked at.)
  const inOne = body.kind === 'static' && body.cond?.c === 'forPlayer' && body.cond.who !== 'thatPlayer' && body.cond.cond.c === 'happened';
  if (body.kind === 'static' && body.cond && !inOne && /"c":"ownAll"|"who":"thatPlayer"/.test(JSON.stringify(body.cond).replace(/"playersWho":.*/, ''))) return { ...body, cond: { c: 'manual', text: conditionText(body.cond) } };
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  const owned = body.kind === 'triggered' ? ownAllOf(body.ifCond) : null;
  const cast = body.kind === 'triggered' && body.when.ev === 'cast' && !body.when.or;
  const steps = body.effect.steps.map((s): StepIR => {
    const bound = bindMeld(s, owned);
    return bound === null || (!cast && JSON.stringify(s).includes('"bound":"castWords"')) ? { op: 'manual', text: cap(effectText({ steps: [s] })) } : bound;
  });
  return { ...body, effect: { steps } } as AbilityBody;
}

/**
 * A line of a spell that changes or goes on from the one above it (CR 608.2c), as the sentence that says
 * it there: "Y instead if C" is "If C, Y instead", and the card or lands the line above moved are "it"
 * and "them". null for a line that stands alone.
 */
function goesOnFrom(above: string, line: string): string | null {
  const said = line.trim();
  if (/^if\b.*\binstead\.?$/i.test(said)) return said;
  // "Threshold — If C, instead Y." on a line of its own: Y in the place of all that is printed above it.
  const first = /^(if [^."]+?), instead (?!of\b)([^"]+)$/i.exec(said);
  if (first) return cap(first[1] as string) + ', instead of all that ' + (first[2] as string);
  const late = /^([^."]+?) instead (if [^."]+)\.?$/i.exec(said);
  if (late) {
    const card = /^return target [^.]*card from your graveyard to your hand\.?$/i.test(above.trim());
    const what = (late[1] as string).replace(/^./, (ch) => ch.toLowerCase());
    return cap(late[2] as string) + ', ' + (card ? what.replace(/\bthat card from your graveyard\b/, 'it') : what) + ' instead.';
  }
  const lands = /^(if [^."]+, untap )those lands\.?$/i.exec(said);
  return lands && /\bput all (?:basic )?land cards from among them onto the battlefield tapped\b/i.test(above) ? (lands[1] as string) + 'them.' : null;
}

/** "Choose one —" left as words by the effect grammar, and nothing else: the header of the modes under it. Words before it are kept. */
const modeHeader = (s: StepIR): boolean => s.op === 'manual' && /^choose (?:one|two|three|one or both|one or more|any number|up to (?:one|two|three))(?: of them)?\s*[—:.-]?\s*$/i.test(s.text.trim());

const UP_TO_THAT_MANY = /^choose up to that many\s*[—:.-]?$/i;

/** The least and the most modes to choose of n (CR 700.2). */
function howMany(how: string, n: number): [number, number] {
  if (how.startsWith('up to ')) return [0, howMany(how.slice('up to '.length), n)[1]];
  return how === 'one' ? [1, 1] : how === 'two' ? [2, 2] : how === 'three' ? [3, 3] : how === 'one or both' ? [1, 2] : how === 'one or more' ? [1, n] : [0, n];
}

/** A mode's text without a flavour name in front ("Name — ...", "Name: ..."; CR 207.2c). */
function modeText(name: string): string {
  // A mode named as the card is ("~ — Draw a card").
  const t = name.replace(/^~\s*—\s*(?=[A-Z])/, '');
  const dash = stripLabel(t);
  if (dash.label !== undefined) return dash.text;
  return MODE_LABEL.test(t) ? t.replace(MODE_LABEL, '') : t;
}

function modalStep(head: string, modes: readonly string[], c: ParseCtx): StepIR {
  const m = MODAL.exec(head);
  const [min, max] = howMany((m?.[2] ?? 'one').toLowerCase(), modes.length);
  return { op: 'modal', min, max, modes: modes.map((raw) => { const t = modeText(raw); const toks = lex(t); return { steps: effectBody(t, toks, c).steps }; }) };
}

/** The modes under a triggered or activated ability take the place of the header among its instructions, which says how many are chosen (CR 700.2). */
function underHeader(steps: readonly StepIR[], modes: readonly string[], c: ParseCtx): StepIR[] {
  // "You may sacrifice another creature. When you do, choose two —": the modes of the ability that triggers then (CR 603.12, 700.2).
  const last = steps.at(-1);
  if (last?.op === 'may' && last.whenYouDo?.steps.length === 1 && modeHeader(last.whenYouDo.steps[0] as StepIR) && !steps.some(modeHeader)) return [...steps.slice(0, -1), { ...last, whenYouDo: { ...last.whenYouDo, steps: underHeader(last.whenYouDo.steps, modes, c) } }];
  // "You may pay {1}. When you do, choose one —", and as many of them as a cost was paid times: "choose up to that many —".
  const paid = last?.op === 'pay' && last.then?.steps.length === 1 && !steps.some(modeHeader) ? last.then.steps[0] : undefined;
  if (last?.op === 'pay' && paid?.op === 'may' && paid.must && paid.whenYouDo?.steps.length === 1) {
    const said = paid.whenYouDo.steps[0] as StepIR;
    const upToX = last.times !== undefined && said.op === 'manual' && UP_TO_THAT_MANY.test(said.text.trim());
    const made = upToX ? [{ ...modalStep('choose any number', modes, c), upToX: true as const } as StepIR] : modeHeader(said) ? underHeader([said], modes, c) : null;
    if (made) return [...steps.slice(0, -1), { ...last, then: { steps: [{ ...paid, whenYouDo: { ...paid.whenYouDo, steps: made } }] } }];
  }
  const head = steps.find(modeHeader);
  return unchosenModes([...steps.filter((s) => !modeHeader(s)), modalStep(head?.op === 'manual' ? head.text.trim() : 'choose one', modes, c)]);
}

/** A modal spell whose modes each have an additional cost (CR 601.2b, 700.2); null when the head or a cost does not read. */
function paidModal(head: string, modes: readonly string[], c: ParseCtx): AbilityBody[] | null {
  const m = PAID_MODES.exec(head.trim());
  if (!m || modes.length === 0) return null;
  const [min, max] = howMany((m[1] ?? 'one').toLowerCase(), modes.length);
  const freeIf = m[2] === undefined ? undefined : whole(condition)(lex(m[2]), 0, c)?.v;
  if (m[2] !== undefined && freeIf === undefined) return null;
  const effects: EffectIR[] = [];
  const costs: (CostIR | null)[] = [];
  const names: string[] = [];
  const casts: AbilityBody[] = [];
  for (const [i, raw] of modes.entries()) {
    const mc = MODE_COST.exec(raw);
    if (!mc) return null;
    const read = whole(wholeCost)(lex(mc[1] as string), 0, c)?.v;
    if (!read) return null;
    costs.push((read.mana ?? []).length === 0 && read.parts.length === 0 && !read.tap && !read.untap ? null : read);
    // "When you cast this spell, copy it." in a mode: an ability of its own, for a spell cast with that mode (CR 601.2i, 603.2).
    const said = WHEN_CAST.exec(mc[2] as string);
    if (said) casts.push({ kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your', mode: i }, optional: false, effect: { steps: effectBody(said[1] as string, lex(said[1] as string), c).steps } });
    names.push(raw.trim().startsWith('{') ? '' : (raw.split('—')[0] as string).trim());
    const t = said ? said[2] as string : mc[2] as string;
    effects.push({ steps: effectBody(t, lex(t), c).steps });
  }
  const step: StepIR = { op: 'modal', min, max, modes: effects, costs, ...(names.some((n) => n !== '') ? { names } : {}), ...(freeIf ? { freeIf } : {}) };
  return [{ kind: 'spell', effect: { steps: [step] } }, ...casts];
}

/** The index of the first top-level ":" (an activated ability's cost ends there). */
function colonAt(toks: readonly Token[]): number {
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i] as Token;
    if (tk.k === 'punct' && tk.p === ':') return i;
    if (tk.k === 'punct' && tk.p === '.') return -1;
  }
  return -1;
}

/** Reads "cost: effect". null when the part before the colon is not a cost. */
/** "This ability costs {1} less to activate for each ..." or "... if ...": the sentence of its own after an activated ability's effect. */
// Only outside quotation marks: one inside a quoted ability belongs to that ability, which is read by itself (CR 113.3).
const LESS_TO_ACTIVATE = /^((?:[^"]*"[^"]*")*[^"]*?)\s*(?:this ability|~) costs (\{\d+\}(?:\{[wubrg]\})*|(?:\{[wubrg]\})+|\{x\}) (?:less|(more)) to activate(?: (if|for each)|, (where x is)) ([^."]+)\.(?=\s|$)/i;

/** That sentence read as the same cost change said of a spell (grammar/playerRules.ts), or null when it is not read whole. */
function abilityLess(mana: string, how: string, what: string, c: ParseCtx): { n: number; colored?: CostSymbol[]; per?: Quantity; cond?: ConditionIR; more?: true } | null {
  const read = whole(costChangeStatic)(lex('~ costs ' + mana + ' less to cast ' + how + ' ' + what), 0, c)?.v;
  const mod = read?.mods[0];
  if (!read || !mod || !('rule' in mod) || mod.rule.k !== 'costChange') return null;
  const { delta, per } = mod.rule;
  const generic = delta[0]?.kind === 'generic' ? delta[0].n : 0;
  const colored = delta.slice(delta[0]?.kind === 'generic' ? 1 : 0);
  // (Mana of a color is taken off once; "for each" with it is not read.)
  if (colored.some((s) => s.kind !== 'color') || generic + colored.length === 0 || (colored.length > 0 && per !== undefined)) return null;
  return { n: generic, ...(colored.length > 0 ? { colored } : {}), ...(per !== undefined ? { per } : {}), ...(read.cond ? { cond: read.cond } : {}) };
}

/**
 * "When ~ dies, destroy target permanent. If it was a creature, ...": the words speak of the target, which was
 * not kept as it was (ParseCtx.was), and the condition would ask about what the event was about.
 */
const sacrificeIn = (cost: CostIR | undefined): boolean => cost?.parts.some((p) => p.k === 'sacrifice') === true;

/** "The sacrificed creature" is the one paid with (CR 608.2h), so with another sacrifice among its own instructions nothing says which of the two is meant. paid: one was sacrificed to cast the spell. */
function whichSacrificed(a: AbilityIR, paid: boolean): boolean {
  if ((a.kind !== 'spell' || !paid) && (a.kind !== 'activated' || !sacrificeIn(a.cost))) return false;
  let own = false;
  const said = JSON.stringify(a.effect, (_k, v) => { if (v?.op === 'sacrifice' || (v?.op === 'playerSacrifices' && v.who === 'you')) own = true; return v; });
  return own && said.includes('"name":"' + SACRIFICED + '"');
}

/** What a spell says of the one thing given up to cast it ("if the discarded card was ...") stands only on a card with that additional cost, of one thing (CR 601.2b, 608.2h). */
function paidUnsaid(a: AbilityIR, costs: readonly CostIR[]): boolean {
  if (a.kind !== 'spell') return false;
  // (How many there were, and what they add up to, is said of any number of them.)
  const said: { of: unknown; many: boolean }[] = [];
  JSON.stringify(a.effect, (k, v: unknown) => { if (k === 'abilities') return undefined; if (typeof v === 'object' && v !== null && (v as { paid?: unknown }).paid === true) said.push('result' in v ? { of: v.result, many: true } : { of: (v as { of?: unknown }).of, many: false }); return v; });
  const as: Record<string, string> = { discarded: 'discard', sacrificed: 'sacrifice', exiled: 'exile', revealed: 'reveal', beheld: 'reveal', tapped: 'tapOther' };
  return said.some(({ of, many }) => !costs.some((c) => c.parts.some((p) => p.k === as[String(of)] && 'n' in p && (many || p.n === 1))));
}

const strayLki = (steps: readonly StepIR[]): boolean => {
  const aims = (s: StepIR): boolean => s.op !== 'counter' && ['what', 'to', 'on'].some((k) => {
    const r = (s as unknown as Record<string, Ref | undefined>)[k];
    return typeof r === 'object' && r?.t === 'target' && r.req.what !== 'player' && (r.req.filter?.zone ?? 'battlefield') === 'battlefield';
  });
  return steps.some((s, k) => s.op === 'if' && s.cond.c === 'is' && s.cond.what.t === 'bound' && s.cond.what.name === 'itLki' && steps.slice(0, k).some(aims));
};

/** The text with every quoted ability blanked out, each other character where it was. */
const outsideQuotes = (text: string): string => text.replace(/"[^"]*"/g, (quoted) => ' '.repeat(quoted.length));

const ONLY_MANA = /\s*Spend only (?:mana of (the chosen color) to activate this ability|(white|blue|black|red|green)(?: and\/or (white|blue|black|red|green))? mana on X)\./;
/** Which mana pays, by those words. */
function onlyMana(m: RegExpExecArray): CostIR['only'] {
  if (m[1] !== undefined) return { part: 'all', chosenColor: true };
  const colors = [m[2], m[3]].flatMap((w) => (w === undefined ? [] : [({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' } as const)[w as 'white']]));
  return { part: 'x', colors };
}
function readActivated(printed: string, lexed: readonly Token[], colon: number, c: ParseCtx, modes: readonly string[]): AbilityBody | null {
  // "X can't be 0.": the least X that may be announced.
  // (Said inside a quoted ability it is of that one, which is read by itself: CR 113.3.)
  const zero = /\s*X can't be 0\./.exec(outsideQuotes(printed));
  if (zero) {
    const text = printed.slice(0, zero.index) + printed.slice(zero.index + zero[0].length);
    const body = readActivated(text, lex(text), colon, c, modes);
    return body && body.kind === 'activated' ? { ...body, xMin: 1 } : null;
  }
  const single = /\s*This ability can't be copied\./.exec(outsideQuotes(printed));
  if (single) {
    const text = printed.slice(0, single.index) + printed.slice(single.index + single[0].length);
    const body = readActivated(text, lex(text), colon, c, modes);
    return body && body.kind === 'activated' ? { ...body, noCopy: true } : null;
  }
  // "Spend only black mana on X.", "Spend only mana of the chosen color to activate this ability.": said of the cost (CR 601.2f).
  const spend = ONLY_MANA.exec(outsideQuotes(printed));
  if (spend) {
    const text = printed.slice(0, spend.index) + printed.slice(spend.index + spend[0].length);
    const body = readActivated(text, lex(text), colon, c, modes);
    const only = onlyMana(spend);
    const symbols = body?.kind === 'activated' ? body.cost.mana ?? [] : [];
    return body && body.kind === 'activated' && !body.mana && only && symbols.some((s) => s.kind === (only.part === 'x' ? 'x' : 'generic')) ? { ...body, cost: { ...body.cost, only } } : null;
  }
  const said = LESS_TO_ACTIVATE.exec(printed);
  // "... if it targets a creature with power 3 or less": by what it targets, never at any time.
  const less = !said ? null : /\btargets\b/i.test(said[6] as string) ? lessByTarget(said[2] as string, (said[4] ?? said[5] as string).toLowerCase(), said[6] as string, c)
    : abilityLess(said[2] as string, said[4] ?? ', ' + (said[5] as string), said[6] as string, c);
  if (said && !less) return null;
  if (less && said?.[3]) { if ('targets' in less || 'of' in less || ('colored' in less && less.colored)) return null; less.more = true; }
  const text = said ? (said[1] as string) + printed.slice(said[0].length) : printed;
  const toks = said ? lex(text) : lexed;
  let before = toks.slice(0, colon);
  // "Exhaust — cost: effect": once only (CR 702.177a).
  const lead = before[0];
  const exhaust = lead?.k === 'word' && lead.w === 'exhaust' && before[1]?.k === 'punct';
  // "Power-up — cost: effect": once only, and cheaper on the turn its permanent entered (CR 702.193a).
  const powerUp = lead?.k === 'word' && lead.w === 'power-up' && before[1]?.k === 'punct';
  // "Forecast — cost: effect": from hand, only in the upkeep of the card's owner and once each turn (CR 702.57).
  const forecast = lead?.k === 'word' && lead.w === 'forecast' && before[1]?.k === 'punct';
  // "Boast — cost: effect", "Outlast — cost: effect" (sameWords.ts writes what else the keyword says): other cards ask for it by that name.
  const called = lead?.k === 'word' && (lead.w === 'boast' || lead.w === 'outlast') && before[1]?.k === 'punct' ? lead.w : undefined;
  if (exhaust || powerUp || forecast || called) before = before.slice(2);
  const first = before[0];
  // A loyalty ability: "+1:", "-2:", "0:" (CR 606.4).
  let loyalty: number | undefined;
  let pieces: ReturnType<typeof buildCost> = { parts: [] };
  let loyaltyX: '+' | '-' | undefined;
  const second = before[1];
  if (before.length === 1 && first && first.k === 'num') {
    // "0070:" is no loyalty cost (a mana cost that lost its symbols, most likely): not guessed.
    if (first.to - first.from > String(first.n).length + first.sign.length) return null;
    loyalty = first.sign === '-' ? -first.n : first.n;
  } else if (before.length === 2 && first && first.k === 'punct' && first.p === '-' && second?.k === 'num') {
    loyalty = -second.n;
  } else if (before.length === 2 && first && first.k === 'punct' && (first.p === '-' || first.p === '+') && second?.k === 'word' && second.w === 'x') {
    // "-X:" and "+X:" (CR 606.4, 107.3): X is announced as the ability is activated.
    loyalty = 0;
    loyaltyX = first.p;
  } else {
    // Parts split at top-level commas (", and" too).
    const parts: [number, number][] = [];
    let start = 0;
    for (let i = 0; i <= before.length; i++) {
      const tk = before[i];
      if (i === before.length || (tk && tk.k === 'punct' && tk.p === ',' && !betweenNon(before, i, c))) {
        if (i > start) parts.push([start, i]);
        start = i + 1;
      }
    }
    const read: Parameters<typeof buildCost>[0][number][] = [];
    const unreadParts: CostPart[] = [];
    let any = false;
    const upToFrom = ([s, e]: [number, number]) => whole(seq(opt(word('and')), many(costPart, opt(word('and')), 1)))(before.slice(s, e), 0, c);
    for (let k = 0; k < parts.length; k++) {
      const [s, e] = parts[k] as [number, number];
      const upTo = (end: number) => whole(seq(opt(word('and')), many(costPart, opt(word('and')), 1)))(before.slice(s, end), 0, c);
      let r = upTo(e);
      // "Sacrifice a red creature, a green creature, and a white creature": what follows the comma is no cost by itself, so it is of the same list.
      if (r && k + 1 < parts.length && !upToFrom(parts[k + 1] as [number, number])) {
        for (let j = k + 1; j < parts.length; j++) { const more = upTo((parts[j] as [number, number])[1]); if (more) { r = more; k = j; break; } }
      }
      // "... from among other artifacts, creatures, and planeswalkers you control": the commas are of the list, not of the cost.
      for (let j = k + 1; !r && j < parts.length; j++) { r = upTo((parts[j] as [number, number])[1]); if (r) k = j; }
      if (r) { read.push(...r.v[1]); any = true; } else unreadParts.push({ k: 'unread', text: sliceText(text, toks, s, e) });
    }
    if (!any && !before.some((tk) => tk.k === 'sym')) return null;
    pieces = buildCost(read);
    pieces = { ...pieces, parts: [...pieces.parts, ...unreadParts] };
  }
  const eff = effectBody(text, toks, c, colon + 1);
  const steps = modes.length > 0 ? underHeader(eff.steps, modes, c) : eff.steps;
  const effect: EffectIR = { steps };
  // "Tap X untapped tokens you control: Add X mana": mana.ts cannot ask which to tap, so it is carried out as any other ability is
  // (it uses the stack, which by the rules a mana ability would not: CR 605.3b), rather than left to a fix.
  const tapsAnyNumber = pieces.parts.some((x) => x.k === 'tapOther' && typeof x.n !== 'number');
  // A cost or an effect that moves a card to or from a library makes it no mana ability (CR 605.1a).
  const library = pieces.parts.some((x) => x.k === 'mill' || x.k === 'toLibrary') || moveLibrary(steps);
  // CR 605.1a: no target, it could add mana as it resolves, and it is no loyalty ability. Whatever else
  // it does happens with it (manaRider.ts). A line with words nobody read is not one the engine runs by itself.
  const mana = loyalty === undefined && steps.some(addsMana) && !hasOwnTarget(effect) && !tapsAnyNumber && !library && !JSON.stringify(effect).includes('"op":"manual"');
  const body: AbilityBody = { kind: 'activated', cost: pieces, effect, mana, timing: loyalty !== undefined || eff.sorcery ? 'sorcery' : 'instant', ...(less ? { less } : {}), ...(exhaust ? { exhaust: true as const } : {}), ...(powerUp ? { powerUp: true as const } : {}), ...(called ? { called } : {}) };
  // As printed the line does not say when: it is read once sameWords.ts has written that out.
  if ((called === 'boast' && !(eff.oncePerTurn && eff.cond)) || (called === 'outlast' && !eff.sorcery)) return null;
  if (powerUp && (mana || loyalty !== undefined || pieces.mana === undefined)) return null;
  if (loyalty !== undefined) {
    // "Activate only if ..." holds of a loyalty ability too (CR 602.5b). Any other limit has no meaning there that the game could keep.
    if (eff.asInstant || eff.during || eff.perTurn !== undefined || eff.onlyOnce || eff.who || eff.inYard || eff.yardToo || eff.suspended) return null;
    return { ...body, loyalty, ...(loyaltyX ? { loyaltyX } : {}), limit: 'oncePerTurn', ...(eff.cond ? { cond: eff.cond } : {}) };
  }
  // Paid for by discarding itself, so it works from hand (CR 113.6).
  if (pieces.parts.some((p) => p.k === 'discard' && p.what.t === 'self')) {
    // A mana ability has no way to be activated from hand, so it is left to the players.
    if (mana) return null;
    body.zone = 'hand';
  }
  // "Reveal ~ from your hand" (CR 113.6): there too.
  const shows = pieces.parts.some((p) => p.k === 'reveal' && p.what.t === 'self');
  if (shows) { if (mana) return null; body.zone = 'hand'; body.shown = true; }
  if (forecast) return shows && !eff.oncePerTurn && !eff.during && eff.perTurn === undefined && !eff.onlyOnce && !eff.who && !eff.cond ? { ...body, limit: 'oncePerTurn', during: ['upkeep'], cond: { c: 'yourTurn' } } : null;
  if (pieces.parts.some((p) => p.k === 'toLibrary' && p.what.t === 'self' && p.from === 'graveyard')) body.zone = 'graveyard';
  // "Remove one or more ...", "exile one or more ...": the X announced is not 0 (CR 107.3a).
  if (pieces.parts.some((p) => 'some' in p && p.some)) { if (mana) return null; body.xMin = 1; }
  if (mana && pieces.parts.some((p) => p.k === 'removeCounters' && p.all)) return null;
  // Paid for by exiling itself from the graveyard, so it works from there (CR 113.6).
  if (/\bexile ~ from your graveyard\b/i.test(text.slice(0, toks[colon]?.from ?? 0))) body.zone = 'graveyard';
  // "Put this card from your hand onto the battlefield": it works from hand (CR 113.6).
  if (/\bput (?:~|this card) from your hand onto the battlefield\b/i.test(outsideQuotes(text))) body.zone = 'hand';
  // "Put ~ onto the battlefield from the command zone": there, and nowhere else (CR 113.6m).
  if (/\bput ~ onto the battlefield from the command zone\b/i.test(outsideQuotes(text))) { if (mana || body.zone !== undefined) return null; body.zone = 'command'; }
  if (eff.inYard) {
    if (body.zone !== undefined && body.zone !== 'graveyard') return null;
    body.zone = 'graveyard';
  }
  if (eff.yardToo) {
    if (body.zone !== undefined || mana) return null;
    body.yardToo = true;
  }
  if (eff.suspended) {
    if (body.zone !== undefined || mana || body.cond !== undefined || eff.cond !== undefined) return null;
    body.zone = 'exile';
    body.cond = { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'time' }, cmp: '>=', b: 1 };
  }
  const limited: AbilityBody = eff.oncePerTurn ? { ...body, limit: 'oncePerTurn' } : body;
  // Of any other ability the words would change nothing, so nobody writes them there.
  if (eff.asInstant && !mana) return null;
  // Nothing counts how often a mana ability was ever activated.
  if (eff.onlyOnce && mana) return null;
  // "Activate only during combat", "only twice each turn", "any player may activate this ability" (CR 602.5b, 602.2).
  const more = { ...(eff.asInstant ? { asInstant: true as const } : {}), ...(eff.during ? { during: eff.during } : {}), ...(eff.perTurn !== undefined ? { perTurn: eff.perTurn } : {}), ...(eff.onlyOnce ? { onlyOnce: true as const } : {}), ...(eff.who ? { who: eff.who } : {}) };
  return { ...(eff.cond ? { ...limited, cond: eff.cond } : limited), ...more };
}

const wholeCostOf = (text: string, c: ParseCtx): boolean => { const toks = lex(text); return toks.length > 0 && whole(wholeCost)(toks, 0, c) !== null; };
/**
 * "{3}, {T} or {U}, {T}: ..." and "{T}, Sacrifice an artifact or discard a nonland card: ...": two costs of which the player
 * pays one (CR 602.1a, 118.12a), read as two abilities, one with each. What says how often it may be activated counts
 * both together, so with such words the line stays unread.
 */
function eitherCost(text: string, toks: readonly Token[], colon: number, c: ParseCtx, modes: readonly string[]): AbilityBody[] | null {
  const end = toks[colon]?.from ?? 0;
  const before = text.slice(0, end);
  if (!/ or /i.test(before) || /^exhaust|^power-up|^forecast|^boast|^outlast/i.test(before)) return null;
  for (let at = before.indexOf(' or '); at > 0; at = before.indexOf(' or ', at + 1)) {
    const [left, right] = [before.slice(0, at), before.slice(at + 4)];
    // Each with its own {T}: two whole costs. Otherwise what comes before the last comma belongs to both.
    const comma = left.lastIndexOf(', ');
    const own = /\{T\}/.test(left) && /\{T\}/.test(right);
    const shared = own || comma < 0 ? '' : left.slice(0, comma + 2);
    const ways = [left, shared + right];
    if (!own && right.includes(',')) continue;
    if (!ways.every((w) => wholeCostOf(w, c))) continue;
    const read = ways.map((w) => { const said = w + text.slice(end); const t = lex(said); return readActivated(said, t, colonAt(t), c, modes); });
    if (read.some((r) => r === null || r.kind !== 'activated' || r.limit !== undefined || r.perTurn !== undefined || r.onlyOnce || r.cost.parts.some((p) => p.k === 'unread'))) return null;
    return read as AbilityBody[];
  }
  return null;
}

/** "... during your turn": the event counts only then; read as the condition "if it's your turn" (CR 603.4). */
const duringTurn: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(alt(lit('during your main phase'), lit('during your main phases'), lit('during one of your main phases')), () => ({ c: 'mainPhase' as const, whose: 'your' as const })),
  map(lit('during your turn'), () => ({ c: 'yourTurn' as const })),
  map(alt(lit("during an opponent's turn"), lit("during each opponent's turn"), lit("during your opponents' turns")), () => ({ c: 'not' as const, cond: { c: 'yourTurn' as const } })),
);
/** "Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you ...,": the condition says which of them the event is about (eventConditions.ts). What follows may not speak of them again. */
const groupTrigger: P<Extract<AbilityIR, { kind: 'triggered' }>['when']> = (t, i, c) => {
  for (let j = i + 1; j < t.length; j++) {
    const tk = t[j];
    if (tk?.k !== 'punct' || tk.p !== ',') continue;
    const by = groupIf(t, j + 1, c);
    if (!by) continue;
    const when = trigger(t.slice(0, j), i, c);
    const v = when && when.i === j ? narrowed(when.v, by.v) : null;
    return v === null || (!seq(punct(','), lit('choose one of them'))(t, by.i, c) && t.slice(by.i).some((x) => x.k === 'word' && ['it', 'its', 'they', 'them', 'their', 'those'].includes(x.w))) ? null : { v, i: by.i };
  }
  return null;
};
/** "Whenever a creature becomes tapped, if it's the first time that creature has become tapped this turn": which of the events it is (CR 603.2h), true for good once it is. */
const firstTapped = seq(punct(','), lit("if it's the first time"), alt(word('it'), lit('that (creature|permanent|artifact|land)')), lit('has become tapped this turn'));
/**
 * "Whenever ..., if this card is in your graveyard, ...", "... is suspended, ...": where the card is says
 * from where the ability works (CR 113.6b), and it does nothing once the card has gone from there (stack.ts
 * asks again as it resolves, CR 603.4). Suspended is in exile with a time counter on it (CR 702.62b). Only of
 * an event that is not about the card itself, and of an ability with no other "if".
 */
function elsewhere(piece: Piece, f: FaceCtx, span: Span, said: string, when: string, where: string): AbilityIR[] {
  // "It" right after is the card just spoken of; with a target or something put aside between, who could say.
  const rest = piece.text.slice(said.length);
  if (/\bits?\b/i.test(rest) && /\b(?:target|token|another|exile (?!it\b))/i.test(rest)) return [unread(span.text, span, 'what "it" is')];
  const [one, ...more] = compilePiece({ ...piece, text: when + ', ' + rest.replace(/\bit\b/gi, '~').replace(/\bits\b/gi, "~'s") }, f);
  if (one?.kind !== 'triggered' || more.length > 0 || one.conf !== 'understood' || one.ifCond || one.zone !== undefined && one.zone !== 'graveyard'
    || [one.when, ...(one.when.or ?? [])].some((w) => w.filter?.nameIsSelf || w.subject)) return [unread(span.text, span, 'where the card must be')];
  if (where.toLowerCase() === 'in your graveyard') return [{ ...one, zone: 'graveyard' }];
  if (one.zone !== undefined) return [unread(span.text, span, 'where the card must be')];
  return [{ ...one, zone: 'exile', ...(where.toLowerCase() === 'suspended' ? { ifCond: { c: 'compare' as const, a: { countersOn: { t: 'self' as const }, kind: 'time' }, cmp: '>=' as const, b: 1 } } : {}) }];
}

/**
 * "Whenever a Mountain you control enters, if you control at least five other Mountains", "whenever a Zombie you control enters, ... for each other Zombie
 * that entered this turn": other than the one that entered, not than the source, which may be none of them (CR 603.4, 608.2h).
 */
function otherThanEntered(body: AbilityBody): AbilityBody {
  if (body.kind !== 'triggered' || body.when.ev !== 'enters' || body.when.or || body.when.oneOrMore || !body.when.filter || body.when.filter.nameIsSelf || body.when.filter.other) return body;
  const { controller: _whose, ...entered } = body.when.filter;
  const same = JSON.stringify(sortFilter(entered));
  const besides = (f: ObjectFilter): ObjectFilter => {
    const { other, ...kind } = f;
    const { controller: _whoever, ...bare } = kind;
    return other && !f.notRef && JSON.stringify(sortFilter(bare)) === same ? sortFilter({ ...kind, notRef: { t: 'it' } }) : f;
  };
  const walk = (x: unknown): unknown => {
    if (typeof x !== 'object' || x === null) return x;
    if (Array.isArray(x)) return x.map(walk);
    const r = x as Record<string, unknown>;
    const f = r.filter as ObjectFilter | undefined;
    // What entered this turn is counted from what was noted of the turn, with a word of its own for "but not it".
    if (r.turned === 'entered' && f && besides(f) !== f) { const { other: _it, ...kind } = f; return { ...r, filter: kind, butIt: true }; }
    const counted = r.c === 'controls' && f ? { ...r, filter: besides(f) } : r;
    return Object.fromEntries(Object.entries(counted).map(([k, v]) => [k, walk(v)]));
  };
  return JSON.stringify(body).includes('"other":true') ? walk(body) as AbilityBody : body;
}

/**
 * "Put a +1/+1 counter on target creature you control if you weren't the starting player. Then that creature deals damage equal to its power ...":
 * the target is spoken of whether or not the condition held, so it is named before the condition is asked (CR 608.2c).
 */
function aimedBeforeIf(body: AbilityBody): AbilityBody {
  if (body.kind !== 'spell') return body;
  const steps = body.effect.steps;
  const at = steps.findIndex((s, i) => {
    const then = s.op === 'if' && !s.otherwise && s.then.steps.length === 1 ? s.then.steps[0] : undefined;
    const next = steps[i + 1];
    return then?.op === 'counters' && then.on.t === 'target' && next?.op === 'damage' && next.from?.t === 'it';
  });
  const first = steps[at];
  const put = first?.op === 'if' ? first.then.steps[0] : undefined;
  if (first?.op !== 'if' || put?.op !== 'counters') return body;
  const now: StepIR[] = [{ op: 'aim', what: put.on }, { ...first, then: { ...first.then, steps: [{ ...put, on: { t: 'it' } }] } }];
  return { ...body, effect: { ...body.effect, steps: [...steps.slice(0, at), ...now, ...steps.slice(at + 1)] } };
}

/**
 * "Whenever equipped creature attacks alone, it gets +1/+1 until end of turn for each other creature you control", "target attacking creature
 * gets +1/+1 for each other attacking creature": other than the one that gets it, not than the source (CR 608.2h). attached: inside such a trigger.
 */
function otherThanPumped(x: unknown, attached: boolean): unknown {
  if (typeof x !== 'object' || x === null) return x;
  if (Array.isArray(x)) return x.map((v) => otherThanPumped(v, attached));
  const r = x as Record<string, unknown>;
  const on = (r.when as { subject?: unknown } | undefined)?.subject === 'attached' || (attached && r.when === undefined);
  const what = r.what as Ref | undefined;
  if (r.op === 'pump' && what && (what.t === 'target' ? what.req.max === 1 : what.t === 'it' && on)) {
    const but = (q: unknown): unknown => {
      if (typeof q !== 'object' || q === null) return q;
      const n = q as { of?: unknown; times?: number; count?: ObjectFilter };
      if (n.times !== undefined) return { ...n, of: but(n.of) };
      if (!n.count?.other || n.count.notRef || !(n.count.types ?? []).includes('creature')) return q;
      const { other: _other, ...rest } = n.count;
      return { ...n, count: sortFilter({ ...rest, notRef: what }) };
    };
    return { ...r, p: but(r.p), t: but(r.t) };
  }
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, otherThanPumped(v, on)]));
}

/**
 * "Each legendary creature you control gets +1/+1 for each other legendary creature you control", "enchanted creature gets +1/+1 for each other
 * creature you control": other than the one that gets it, not than the source, which is none of them (CR 611.3a). What the source is itself
 * ("for each other enchantment", of an Aura) stays other than the source.
 */
function otherThanAffected(given: AbilityBody): AbilityBody {
  const body = JSON.stringify(given).includes('"op":"pump"') ? otherThanPumped(given, false) as AbilityBody : given;
  if (body.kind !== 'static') return body;
  const one = (q: Quantity, kin: ObjectFilter): Quantity => {
    if (typeof q !== 'object') return q;
    if ('times' in q) return { ...q, of: one(q.of, kin) };
    const f = 'count' in q && Object.keys(q).length === 1 ? q.count : 'countersAmong' in q ? q.countersAmong : undefined;
    if (!f || !f.other || (f.zone ?? 'battlefield') !== 'battlefield') return q;
    const { other: _other, ...rest } = f;
    const within = [...(f.types ?? []), ...(f.subtypes ?? [])].every((t) => [...(kin.types ?? []), ...(kin.subtypes ?? [])].some((k) => k === t));
    return !within ? q : { ofEach: 'others', filter: rest, ...('countersAmong' in q ? { counters: q.kind } : {}) };
  };
  return { ...body, mods: body.mods.map((m) => {
    if (!('modify' in m) || m.modify.k !== 'addPT') return m;
    const kin = 'filter' in m.affected ? m.affected.filter : m.affected.t === 'enchanted' || m.affected.t === 'equipped' ? { types: ['creature' as const] } : undefined;
    return kin === undefined ? m : { ...m, modify: { ...m.modify, power: one(m.modify.power, kin), toughness: one(m.modify.toughness, kin) } };
  }) };
}

/** What "it" is or has, which the event answers; nothing about what the instructions did ("if you can't choose an opponent this way"). */
const ofTheEvent = (c: ConditionIR): boolean => (c.c === 'not' ? ofTheEvent(c.cond) : (c.c === 'is' && c.what.t === 'it') || (c.c === 'compare' && JSON.stringify(c).includes('"t":"it"') && !JSON.stringify(c).includes('"bound"')));

const triggerHead = map(seq(alt(groupTrigger, thisWayTrigger(trigger), trigger, stateTrigger), opt(lit("during a turn that isn't theirs")), opt(duringTurn), opt(firstTapped), opt(punct(',')), opt(alt(seq(ifCond, opt(punct(',')), map(seq(), () => false)), seq(eventIf, opt(punct(',')), map(seq(), () => true))))), ([heard, notTheirs, during, first, comma, said]) => {
  const event: typeof heard = notTheirs === undefined ? heard : { ...heard, turn: 'notTheirs' };
  if (first && (event.ev !== 'tapped' || event.or || event.oneOrMore)) return null;
  const when = first ? { ...event, nth: 1 } : event;
  // What only the event can answer is asked only of an event that does (eventConditions.ts).
  const asked = said ? manaOfSource(when, said[0]) : undefined;
  if (said?.[2] && asked && !eventAnswers(when, asked)) return null;
  const cond = asked ? [asked, undefined] as [ConditionIR, undefined] : undefined;
  // "... during your main phase, if you control ..., ...": both must hold.
  const both = during && cond ? [{ c: 'all' as const, conds: [during, cond[0]] }, undefined] as [ConditionIR, undefined] : null;
  return [when, comma, both ?? (during ? [during, undefined] as [ConditionIR, undefined] : cond)] as const;
});

/**
 * "Whenever a player attacks one of your opponents, ... that attacking player ... that opponent": two
 * players in one event. The attacker is "that player" of the ability, the other its defending player (CR 508.1, 506.2).
 */
const attackedHead = alt(lit('whenever a player attacks one of your opponents'), lit('whenever a player attacks one or more of your opponents'), lit('whenever an opponent attacks another one of your opponents'), lit('whenever an opponent attacks another opponent'));
function attackedWords(toks: Token[]): Token[] {
  if (!attackedHead(toks, 0, {} as ParseCtx)) return toks;
  const out: Token[] = [];
  for (let i = 0; i < toks.length; i++) {
    const [a, b, d] = [toks[i], toks[i + 1], toks[i + 2]];
    const w = (x: Token | undefined): string => (x?.k === 'word' ? x.w : '');
    if (a?.k === 'word' && b && w(a) === 'that' && w(b) === 'opponent') { out.push({ ...a, w: 'defending', raw: 'defending' }, { ...b, w: 'player', raw: 'player' } as Token); i += 1; continue; }
    if (a?.k === 'word' && d && (w(a) === 'that' || w(a) === 'the') && w(b) === 'attacking' && w(d) === 'player') { out.push({ ...a, w: 'that', raw: 'that' }, d); i += 2; continue; }
    if (a) out.push(a);
  }
  return out;
}

/** Reads one ability's text (no reminder text) into IR bodies. Never throws. */
function readAbility(written: string, modes: readonly string[], f: FaceCtx, c: ParseCtx): { bodies: AbilityBody[]; why?: string; loose?: boolean } | null {
  // (Two people on one card: "Whenever ~ enter or attack".)
  const text = mendOffer(written).replace(/^(when(?:ever)? ~) (enter|attack|block|die)(?= (?:or|and) |,)/i, '$1 $2s').replace(/^(when(?:ever)? ~ (?:enters|attacks|blocks|dies) or) (attack|block|die)(?=,)/i, '$1 $2s');
  // "As long as ~ is in the command zone or on the battlefield, ..." and the same words as the
  // condition of a trigger: where the ability works (CR 113.6, ir.worksIn), not a condition to check.
  // "At the beginning of your upkeep, if ~ is in the command zone, ...": there alone (CR 113.6b).
  const commandOnly = /(?<=^(?:when|whenever|at) [^.]*?,) if ~ is in the command zone,/i.exec(text);
  if (commandOnly) {
    const r = readAbility(text.slice(0, commandOnly.index) + text.slice(commandOnly.index + commandOnly[0].length), modes, f, c);
    if (!r || r.loose || r.bodies.length === 0 || !r.bodies.every((b) => b.kind === 'triggered' && b.zone === undefined)) return null;
    return { ...r, bodies: r.bodies.map((b) => ({ ...b, zone: 'command' }) as AbilityBody) };
  }
  const fromCommand = /^as long as ~ is in the command zone or on the battlefield, |(?<=^(?:when|whenever|at) [^.]*?,) if ~ is in the command zone or on the battlefield,/i.exec(text);
  if (fromCommand) {
    const r = readAbility(text.slice(0, fromCommand.index) + text.slice(fromCommand.index + fromCommand[0].length), modes, f, c);
    if (!r || r.loose || r.bodies.length === 0 || !r.bodies.every((b) => (b.kind === 'static' || b.kind === 'triggered') && b.zone === undefined)) return null;
    return { ...r, bodies: r.bodies.map((b) => ({ ...b, zone: 'command', alsoIn: ['battlefield'] }) as AbilityBody) };
  }
  const toks = attackedWords(lex(text));
  if (toks.length === 0) return null;
  // "Choose a Background" (CR 702.124k): a rule of deck construction, with nothing to do during play.
  if (/^choose a background\.?$/i.test(text.trim())) return { bodies: [{ kind: 'deckRule', rule: 'chooseBackground' }] };
  // The color of a commander, chosen before the game (CR 607.2p, 903.4b): both sentences or neither.
  if (/^if ~ is your commander, choose a color before the game begins\. ~ is the chosen color\.?$/i.test(text.trim())) return { bodies: [{ kind: 'static', mods: [{ rule: { k: 'commanderColor' } }] }] };
  const opening = openingHand(text, c);
  if (opening) return { bodies: [opening] };
  // Rules about casting the card itself (additional costs, CR 601.2b; "can't be countered"): read
  // whole or not at all, so a cost is never mistaken for an effect.
  const casting = whole(spellRule)(toks, 0, c);
  if (casting) return { bodies: [{ kind: 'static', mods: casting.v.mods, ...(casting.v.cond ? { cond: casting.v.cond } : {}), ...(casting.v.zone ? { zone: casting.v.zone } : {}) }] };
  // A permanent's offer for other spells is no rule about casting itself.
  if (/^as an additional cost to cast \w+ (?:permanent )?spells, you may/i.test(text)) { const offer = whole(lifeForLess)(toks, 0, c); return offer ? { bodies: [{ kind: 'static', mods: offer.v.mods }] } : null; }
  if (/^(?:as an additional cost to cast|~ can't be countered|this spell can't be countered)/i.test(text)) return null;
  // "Whenever ~ enters or attacks", "attacks or blocks", "blocks or becomes blocked": two events, so
  // two abilities with the same effect (CR 603.2).
  // "When ~ enters or the creature it haunts dies" (CR 702.55): from the battlefield, and from exile.
  const haunts = /^when ~ enters or the creature it haunts dies(,.*)$/is.exec(text);
  if (haunts) {
    const [a, b] = ['When ~ enters', 'When the creature ~ haunts dies'].map((head) => readAbility(head + (haunts[1] as string), modes, f, c));
    return a && b && a.bodies.length === 1 && b.bodies.length === 1 && a.bodies[0]?.kind === 'triggered' && b.bodies[0]?.kind === 'triggered' ? { bodies: [a.bodies[0], b.bodies[0]], loose: a.loose === true || b.loose === true } : null;
  }
  // "A creature with deathtouch blocks or becomes blocked by ~, destroy that creature": the same as ~ blocking or becoming
  // blocked by it, told from the other side (CR 509.3b, 509.3d).
  const facing = /^whenever (an? [^,.~]+?) blocks or becomes blocked by ~(?=,)/i.exec(text);
  if (facing) return readAbility('Whenever ~ blocks or becomes blocked by ' + facing[1] + text.slice(facing[0].length), modes, f, c);
  // "Deals combat damage to a player or battle, ... that many ...": the amount is of the one event or the other (CR 510.2).
  const orBattle = /^(whenever [^,.]+? deals? combat damage to a )player or battle(,.*\bthat (?:many|much)\b.*)$/is.exec(text);
  const two = orBattle ? [text, orBattle[1] as string, 'player', 'battle', orBattle[2] as string] : /^(when(?:ever)? [^,.]+?) (enters|attacks|blocks|dies|becomes blocked) or (is turned face up|attacks|blocks|dies|becomes blocked|becomes monstrous|leaves the battlefield|deals combat damage to a player|becomes the target of a spell(?: or ability)?(?: an opponent controls)?)\b(.*)$/is.exec(text);
  if (two) {
    // "Equipped creature blocks or becomes blocked by a creature": it blocks that creature, or becomes blocked by it.
    const by = two[2] === 'blocks' && two[3] === 'becomes blocked' && /^ by /.test(two[4] as string) && !/ ~$/.test(two[1] as string);
    const a = readAbility((two[1] as string).trim() + ' ' + two[2] + (by ? (two[4] as string).slice(3) : two[4]), modes, f, c);
    const b = readAbility((two[1] as string).trim() + ' ' + two[3] + two[4], modes, f, c);
    if (a && b && a.bodies.length === 1 && b.bodies.length === 1 && a.bodies[0]?.kind === 'triggered' && b.bodies[0]?.kind === 'triggered') return { bodies: [a.bodies[0], b.bodies[0]], loose: a.loose === true || b.loose === true };
  }
  // "Whenever another creature dies, or a creature card is put into a graveyard from anywhere other than the battlefield, or a
  // creature card leaves your graveyard", "whenever ~ attacks, blocks, or becomes the target of a spell": one ability for each
  // of the three events, with the same effect (CR 603.2). Not where the effect counts what "this ability" did.
  const three = /\bthis ability\b|only once each turn/i.test(text) ? null
    : /^(when(?:ever)?) ((?:an?|another|you|~) [^,.]+), or ((?:an?|another|you|~) [^,.]+), or ((?:an?|another|you|~) [^,.]+)(,.*)$/is.exec(text)
      ?? /^(when(?:ever)? (?:~|equipped creature|enchanted creature|an? [a-z -]+? you control)) (enters|attacks|blocks|dies|becomes blocked), (attacks|blocks|dies|becomes blocked), or (attacks|blocks|dies|becomes blocked|becomes the target of a spell(?: or ability)?|is put into exile from the battlefield)(,.*)$/is.exec(text);
  if (three) {
    const each = [three[2], three[3], three[4]].map((event) => readAbility(three[1] + ' ' + event + three[5], modes, f, c));
    const bodies = each.flatMap((r) => (r && r.bodies.length === 1 && r.bodies[0]?.kind === 'triggered' ? r.bodies : []));
    return bodies.length === 3 ? { bodies, loose: each.some((r) => r?.loose === true) } : null;
  }
  // "When you cast or cycle ~" (CR 601.2, 702.29c): two abilities, one from the stack and one from where the card went.
  const orCycle = /^when you cast or cycle ~(,.*)$/is.exec(text);
  if (orCycle) {
    const both = ['When you cast ~', 'When you cycle ~'].map((e) => readAbility(e + (orCycle[1] as string), modes, f, c));
    const bodies = both.flatMap((r) => (r && r.bodies.length === 1 && r.bodies[0]?.kind === 'triggered' ? r.bodies : []));
    return bodies.length === 2 ? { bodies, loose: both.some((r) => r?.loose === true) } : null;
  }
  // "As long as this card is in your graveyard, each Human creature you control enters with ...": how others enter, from there (CR 113.6b, 614.12).
  const yardEnters = /^as long as (?:~|this card) is in your graveyard, (?=[^.]* enters? with )/i.exec(text);
  if (yardEnters) {
    const r = readAbility(text.slice(yardEnters[0].length).replace(/^./, (ch) => ch.toUpperCase()), modes, f, c);
    const b = r && r.bodies.length === 1 ? r.bodies[0] : undefined;
    if (r && b?.kind === 'replacement' && b.rep.event === 'enter' && b.rep.apply.k === 'entersWithCounters' && !b.rep.optional && typeof b.rep.match.what === 'object') return { ...r, bodies: [{ ...b, inYard: true }] };
  }
  // "Whenever a creature you control dies while this card is in your graveyard": where the ability works (CR 113.6b).
  const fromYard = /^(whenever [^,.]+?) while (?:~|this card) is in your graveyard(?=,)/i.exec(text);
  if (fromYard) {
    const r = readAbility((fromYard[1] as string) + text.slice(fromYard[0].length), modes, f, c);
    const b = r && r.bodies.length === 1 ? r.bodies[0] : undefined;
    return r && b?.kind === 'triggered' && b.zone === undefined ? { ...r, bodies: [{ ...b, zone: 'graveyard' }] } : null;
  }
  // "Whenever a time counter is removed from this card while it's exiled" (CR 702.62).
  const inExile = /^(when(?:ever)? (?:you remove a time counter from|a time counter is removed from|the last time counter is removed from) ~) while it's exiled(?=,)/i.exec(text);
  if (inExile) {
    const r = readAbility((inExile[1] as string) + text.slice(inExile[0].length), modes, f, c);
    const b = r && r.bodies.length === 1 ? r.bodies[0] : undefined;
    return r && b?.kind === 'triggered' && b.zone === undefined ? { ...r, bodies: [{ ...b, zone: 'exile' }] } : null;
  }
  // "When ~ enters and whenever you cast a noncreature spell, ...", "At the beginning of your upkeep and
  // whenever ...": two abilities with one effect (CR 603.2). Not where the effect counts what "this
  // ability" did: that is one count for both events.
  const joined = /\bthis ability\b|only once each turn/i.test(text) ? null : /^((?:when(?:ever)?|at the beginning of) [^,.]+?) and ((?:whenever|when|at the beginning of) [^,.]+?)(,.*)$/is.exec(text);
  if (joined) {
    const a = readAbility((joined[1] as string) + joined[3], modes, f, c);
    // "When ~ enters and when you sacrifice it": the card itself.
    const second = /^when(?:ever)? ~ /i.test(joined[1] as string) ? (joined[2] as string).replace(/\bit\b/g, '~') : (joined[2] as string);
    const b = !/^when(?:ever)? ~ /i.test(joined[1] as string) && /\b(?:it|they|them)\b/.test(second) ? null : readAbility(cap(second) + joined[3], modes, f, c);
    if (a && b && a.bodies.length === 1 && b.bodies.length === 1 && a.bodies[0]?.kind === 'triggered' && b.bodies[0]?.kind === 'triggered'
      && a.bodies[0].limit === undefined && b.bodies[0].limit === undefined) return { bodies: [a.bodies[0], b.bodies[0]], loose: a.loose === true || b.loose === true };
  }
  // "Whenever ~ attacks for the first time each turn, ...": the event, and the ability triggers only
  // once each turn (CR 603.2h). Only for an event about the card itself, which as a new object
  // (CR 400.7) did nothing earlier in the turn that the ability missed; and with no condition, since
  // a condition that fails the first time would let a later time through. An event about anything
  // else may have happened before the card arrived: the first time is then the event's own to know
  // (TriggerIR.nth, grammar/triggerLimits.ts), and a wording it has no count for is not read.
  const firstTime = /^(when(?:ever)? [^,.]+?) for the first time each turn(?=,)/i.exec(text);
  if (firstTime) {
    const r = readAbility((firstTime[1] as string) + text.slice(firstTime[0].length), modes, f, c);
    const b = r && r.bodies.length === 1 ? r.bodies[0] : undefined;
    if (r && b && b.kind === 'triggered' && !r.loose && !b.ifCond && b.when.more?.crewers === undefined && b.limit === undefined && !b.when.or && b.when.nth === undefined
      && b.when.filter?.nameIsSelf === true) return { bodies: [{ ...b, limit: 'oncePerTurn' }] };
    // Cards of one kind, or any, put into your graveyard: the log of the turn has them (turnFacts.firstIntoGraveyard).
    if (r && b && b.kind === 'triggered' && !r.loose && b.limit === undefined && !b.when.or && b.when.nth === undefined && b.when.ev === 'putIntoGraveyard' && b.when.whose === 'your' && b.when.from === undefined
      && Object.keys(b.when.filter ?? {}).every((k) => k === 'token' || k === 'types')) return { bodies: [{ ...b, when: { ...b.when, nth: 1 } }] };
    // With a condition the event itself is counted: its first attack this turn, whether or not the condition held then.
    if (r && b && b.kind === 'triggered' && !r.loose && b.ifCond && b.limit === undefined && b.when.ev === 'attacks' && !b.when.or && !b.when.oneOrMore && b.when.nth === undefined
      && b.when.filter?.nameIsSelf === true) return { bodies: [{ ...b, when: { ...b.when, nth: 1 } }] };
  }
  // "Whenever another player attacks with ..., they draw a card if none of those creatures attacked you": a fact of the declaration, the same as it triggers and as it resolves.
  const spared = /^(whenever [^,.]+), they ([a-z]+)([^,.]*) if none of those creatures attacked you\.?$/i.exec(text);
  if (spared) {
    const r = readAbility(spared[1] + ', that player ' + spared[2] + 's' + spared[3] + '.', modes, f, c);
    const b = r && r.bodies.length === 1 ? r.bodies[0] : undefined;
    if (r && b && b.kind === 'triggered' && !b.ifCond && b.when.ev === 'attacks') return { ...r, bodies: [{ ...b, ifCond: { c: 'sparedYou' } }] };
  }
  // "At the beginning of your second main phase": a postcombat main phase (CR 505.1a), and the first of them only.
  const secondMain = /^(at the beginning of (?:your|each player's) )second main phase(?=,)/i.exec(text);
  if (secondMain) {
    const r = readAbility((secondMain[1] as string) + 'postcombat main phase' + text.slice(secondMain[0].length), modes, f, c);
    const b = r && r.bodies.length === 1 ? r.bodies[0] : undefined;
    if (r && b && b.kind === 'triggered' && b.limit === undefined) return { ...r, bodies: [{ ...b, when: { ...b.when, firstPostcombat: true } }] };
  }
  // "That creature" after "enlists a creature" is the one tapped, which only enlist's own trigger speaks of.
  if (/^when(?:ever)? [^,]* enlists a creature,.*\b(?:that|enlisted) creature\b/i.test(text)) return null;
  // "Whenever a creature you control attacks, ... the creature that attacked ...": that creature.
  if (/^whenever an? [^,]*\battacks,.*\bthe creature that attacked\b/i.test(text)) return readAbility(text.replace(/\bthe creature that attacked\b/gi, 'that creature'), modes, f, c);
  // "You may exert ~ as it attacks. When you do, ..." (CR 701.43d; grammar/exert.ts).
  const exerting = f.isSpell ? null : exertLine(text);
  if (exerting) {
    const linked = exerting.then === '' ? null : readAbility('Whenever you exert ~, ' + exerting.then, modes, f, c);
    if (exerting.then !== '' && (linked?.bodies.length !== 1 || linked.bodies[0]?.kind !== 'triggered')) return null;
    return { bodies: [{ kind: 'static', mods: [{ rule: { k: 'mayExert', affected: { t: 'self' } } }], ...(exerting.once ? { cond: NOT_EXERTED } : {}) }, ...(linked?.bodies ?? [])], ...(linked?.loose ? { loose: true } : {}) };
  }
  // Fixed idioms first.
  for (const { tpl, p } of TEMPLATES) {
    const r = p(toks, 0, c);
    if (r) {
      const body = tpl.t.build(r.v);
      if (body) return { bodies: [body] };
    }
  }
  // "Create a token at the beginning of your upkeep unless ...": a trigger with its moment written last (grammar/payments.ts).
  const moved = f.isSpell ? null : momentFirst(text);
  if (moved) {
    const r = readAbility(moved, modes, f, c);
    if (r && r.bodies.length === 1 && r.bodies[0]?.kind === 'triggered') return r;
  }
  // Triggered (CR 603).
  // "Whenever a creature blocks this turn, ..." on an instant: no trigger of the card but one it makes (CR 603.7b).
  const th = f.isSpell && /^when(?:ever)? [^,.]* this turn,/i.test(text) ? null : triggerHead(toks, 0, c);
  if (th) {
    const [heard, , asked] = th.v;
    let cond = asked;
    // "That creature" after "whenever you cast a spell that targets a creature" (grammar/eventsWide.ts).
    const when = aboutTarget(heard, toks.slice(th.i));
    if (when === null) return null;
    // "If three or more cards have been exiled with ~, sacrifice it. If you do, return those cards ...": the cards the condition counted (CR 607.2a).
    const counted = cond !== undefined && cond !== null && /"linkedTo":"exiled"/.test(JSON.stringify(cond[0])) && !toks.some((k, i) => i >= th.i && k.k === 'word' && k.w === 'exile');
    const said = counted ? toks.flatMap((k, i): Token[] => (i >= th.i && k.k === 'word' && k.w === 'those' && toks[i + 1]?.k === 'word' && (toks[i + 1] as { w: string }).w === 'cards' ? [{ ...k, w: 'the' }, { ...k, w: 'exiled' }] : [k])) : toks;
    const eff = effectBody(text, said, c, th.i);
    let steps = eff.steps;
    if (modes.length > 0) steps = underHeader(steps, modes, c);
    // "triggers only twice each turn"; "if ..., A. Otherwise, B." (grammar/triggerLimits.ts).
    const limited = takeTriggerLimit(steps);
    // "..., if it has fewer than four +1/+1 counters on it, put one on it. Then ...": an "if" right after the event is asked
    // as it would trigger too, and holds for all that follows (CR 603.4), also when only the instructions knew its words.
    const inner = !cond && modes.length === 0 ? limited.steps[0] : undefined;
    const before = toks[th.i - 1];
    const first = toks[th.i];
    if (inner?.op === 'if' && !inner.otherwise && before?.k === 'punct' && before.p === ',' && first?.k === 'word' && first.w === 'if' && ofTheEvent(inner.cond) && eventAnswers(when, inner.cond)) {
      limited.steps = [...inner.then.steps, ...limited.steps.slice(1)];
      cond = [inner.cond, undefined];
    }
    const either = cond ? ifOtherwise(cond[0], limited.steps) : null;
    steps = either ?? limited.steps;
    // "At the beginning of the end step, sacrifice it": a step is about no object, so the "it" said first is the permanent itself.
    const about = cond ? JSON.stringify(cond[0]) : '';
    if (when.ev === 'step' && !when.or && steps[0] && 'what' in steps[0] && (steps[0] as { what?: Ref }).what?.t === 'it' && !/"attached|"t":"(?!self|linked)/.test(about)) {
      steps = [{ ...steps[0], what: { t: 'self' } } as StepIR, ...steps.slice(1)];
    } else if ((when.ev === 'step' || (when.ev === 'enters' && when.filter?.nameIsSelf)) && !when.or && cond && cond[0].c === 'is' && (cond[0].what.t === 'enchanted' || cond[0].what.t === 'equipped') && steps[0] && 'what' in steps[0] && (steps[0] as { what?: Ref }).what?.t === 'it'
      && (((steps[0].op === 'tap' || steps[0].op === 'untap') && cond[0].what.t === 'enchanted') || (steps[0].what as { noun?: string }).noun !== undefined)) {
      // "..., that creature gains hexproof" names it, whatever is done to it.
      // "..., if enchanted creature is untapped, tap it", "When this Aura enters, if enchanted creature is red, tap it": what the condition spoke of,
      // for an Aura is never tapped for anything. "Destroy it" could be either of them (settleItself.ts hostOrItself).
      steps = [{ ...steps[0], what: cond[0].what } as StepIR, ...steps.slice(1)];
    }
    const optional = steps.length === 1 && steps[0]?.op === 'may' && steps[0].who === 'you' && steps[0].must !== true;
    const plain: AbilityBody = { kind: 'triggered', when, optional, effect: { steps }, ...(when.ev === 'becomesPlotted' || when.subject === 'haunted' || (when.ev === 'counterRemoved' && when.filter?.zone === 'exile') ? { zone: 'exile' as const } : {}) };   // CR 702.170c: the card is in exile
    const body: AbilityBody = eff.oncePerTurn ? { ...plain, limit: 'oncePerTurn' } : limited.limit ? { ...plain, limit: limited.limit } : plain;
    // The comma that ends the event, or its condition (CR 603.1). Without it the words that follow
    // may still be part of the event ("attacks you or a planeswalker you control"): the ability is
    // then kept only when everything after reads whole (finish).
    const closing = toks[th.i - 1];    const loose = !(closing && closing.k === 'punct' && closing.p === ',');
    return { bodies: [cond && !either ? { ...body, ifCond: cond[0] } : body], loose };
  }
  // A land that taps for more (CR 605.1b): no trigger on the stack, so it is read as a rule.
  const bonus = tapBonus(text, c) ?? tapBonusOf(text, c);
  if (bonus) return { bodies: [{ kind: 'static', mods: [{ rule: bonus }] }] };
  // Activated (CR 602).
  const colon = colonAt(toks);
  if (colon > 0) {
    const act = readActivated(text, toks, colon, c, modes);
    const either = act?.kind === 'activated' && act.cost.parts.some((p) => p.k === 'unread') ? eitherCost(text, toks, colon, c, modes) : null;
    if (either) return { bodies: either };
    if (act) return { bodies: [act] };
  }
  // Instant and sorcery bodies (CR 113.3a).
  if (f.isSpell) {
    // "If ~ would be put into a graveyard from anywhere, ...": of the card wherever it is, no part of what the spell does (CR 113.6, 614.1a).
    const moved = /^if ~ would be put into a graveyard from anywhere,/i.test(text) ? whole(entersReplacement)(toks, 0, c)?.v : undefined;
    if (moved?.every((rep) => rep.match.anywhere === 'self')) return { bodies: moved.map((rep) => ({ kind: 'replacement' as const, rep })) };
    const tempted = temptingOffer(text, c);
    if (tempted) return { bodies: [{ kind: 'spell', effect: { steps: tempted } }] };
    // "Choose three. You may choose the same mode more than once" (CR 700.2d): every mode is offered three
    // times over, so each choice of it is a mode of its own with targets of its own, in printed order.
    const repeats = /^choose (two|three|four|five)\. you may choose the same mode more than once\.?$/i.exec(text);
    if (repeats && modes.length > 0) {
      const times = ({ two: 2, three: 3, four: 4, five: 5 } as Record<string, number>)[(repeats[1] as string).toLowerCase()] as number;
      const each = modes.flatMap((m) => Array.from({ length: times }, () => m));
      const step = modalStep('choose three', each, c);
      return { bodies: [{ kind: 'spell', effect: { steps: [step.op === 'modal' ? { ...step, min: times, max: times, repeat: times } : step] } }] };
    }
    // "Choose up to five {P} worth of modes" (CR 700.2i): each mode as many times over as its worth fits into the number.
    const pawed = /^choose up to (three|four|five|six|seven) \{P\} worth of modes\. you may choose the same mode more than once\.?$/i.exec(text);
    const costly = pawed ? modes.map((m) => /^((?:\{P\})+) — (.+)$/s.exec(m)) : [];
    if (pawed && costly.length > 0 && costly.every((m) => m !== null)) {
      const budget = ['three', 'four', 'five', 'six', 'seven'].indexOf((pawed[1] as string).toLowerCase()) + 3;
      const offers = costly.flatMap((m) => { const n = (m[1] as string).length / 3; return Array.from({ length: Math.floor(budget / n) }, () => ({ n, text: m[2] as string })); });
      const step = modalStep('choose three', offers.map((o) => o.text), c);
      return { bodies: [{ kind: 'spell', effect: { steps: [step.op === 'modal' ? { ...step, min: 0, max: budget, worth: offers.map((o) => o.n) } : step] } }] };
    }
    const paid = paidModal(text, modes, c);
    if (paid) return { bodies: paid };
    const m = MODAL.exec(text);
    if (modes.length > 0 && m) {
      const head = m[1] ? effectBody(m[1], lex(m[1]), c).steps : [];
      return { bodies: [{ kind: 'spell', effect: { steps: [...head, modalStep(text, modes, c)] } }] };
    }
    // "X can't be 0.": said of the cost (CR 107.3a).
    const zero = /\s*X can't be 0\./.exec(outsideQuotes(text));
    const rest = zero ? text.slice(0, zero.index) + text.slice(zero.index + zero[0].length) : text;
    const eff = zero ? effectBody(rest, lex(rest), c) : effectBody(text, toks, c);
    if (eff.steps.length > 0 && !eff.steps.every((s) => s.op === 'manual')) return { bodies: [{ kind: 'spell', effect: { steps: eff.steps }, ...(zero ? { xMin: 1 } : {}) }] };
    return null;
  }
  // "If ~ was kicked, it enters with two +1/+1 counters on it and with haste" (CR 702.33e): the ability it has as long as it is that permanent.
  const kickedIn = kickedEntry(text, c);
  if (kickedIn) return { bodies: kickedIn };
  // Replacement: enters tapped / with counters (CR 614.1c).
  // Unleash, as its reminder says it (CR 702.98a): "you may have ~ enter with a +1/+1 counter on it", and what it can't do while it has one.
  const may = mayEnterWith(toks, 0, c);
  if (may) {
    if (may.i >= toks.length) return { bodies: [{ kind: 'replacement', rep: may.v }] };
    const then = seq(punct('.'), word('it'))(toks, may.i, c);
    const rest = then ? whole(staticAbility)([...lex('~'), ...toks.slice(then.i)], 0, c) : null;
    return rest ? { bodies: [{ kind: 'replacement', rep: may.v }, { kind: 'static', mods: rest.v.mods, ...(rest.v.cond ? { cond: rest.v.cond } : {}) }] } : null;
  }
  const rep = whole(entersReplacement)(toks, 0, c);
  if (rep) return { bodies: rep.v.map((r) => ({ kind: 'replacement' as const, rep: r })) };
  if (entersTappedUnless(toks, 0, c)) {
    return { bodies: [{ kind: 'replacement', rep: { event: 'enter', match: { what: 'self' }, apply: { k: 'manual', text: strip(text) } } }],
      why: 'a condition on a replacement effect has no place in the IR yet' };
  }
  // "Legendary spells you cast have cascade": carried out as a trigger for each such spell (grammar/copies.ts).
  const cascading = whole(spellsHaveCascade)(toks, 0, c);
  if (cascading) return { bodies: [cascading.v] };
  // 'The monarch has "Whenever you draw a card, you lose 2 life."': a trigger about that player (grammar/designations.ts).
  const given = whole(playerHasAbility)(toks, 0, c);
  if (given) return { bodies: [given.v] };
  // Static (CR 604).
  const st = whole(staticAbility)(toks, 0, c);
  const several = st ? null : sentencesOfIt(text, c);
  if (several) return { bodies: several };
  if (st) return { bodies: [{ kind: 'static', mods: st.v.mods, ...(st.v.cond ? { cond: st.v.cond } : {}), ...(st.v.zone ? { zone: st.v.zone } : {}) }] };
  const more = staticVariants(text, toks, c);
  return more ? { bodies: more } : null;
}

/**
 * A tempting offer of tokens: you make them; each opponent may make them too, and for each who does you
 * make them again. Read only when all three sentences name the same tokens.
 */
function temptingOffer(text: string, c: ParseCtx): StepIR[] | null {
  const m = /^(?:Tempting offer\s*[—-]\s*)?(Create [^.]+)\. Each opponent may (create [^.]+)\. For each opponent who does, (create [^.]+)\.$/i.exec(text);
  if (!m || (m[1] as string).toLowerCase() !== (m[2] as string).toLowerCase() || m[2] !== m[3]) return null;
  const made = effectBody(m[1] + '.', lex(m[1] + '.'), c).steps;
  const token = made.length === 1 && made[0]?.op === 'token' ? made[0] : null;
  if (!token || token.under !== undefined) return null;
  // Theirs are made at one time, and then yours for all of them (CR 608.2c, 608.2f).
  return [token, { op: 'eachDoes', who: 'eachOpponent', body: { steps: [{ op: 'may', who: 'thatPlayer', body: { steps: [{ ...token, under: 'thatPlayer' }] } }] } }, { op: 'eachDoes', who: 'eachOpponent', did: true, body: { steps: [token] } }];
}

/** What a permanent tapped for mana can be told by as its mana is worked out (mana.ts matchesFilter). */
const TAPPED_FIELDS: readonly string[] = ['types', 'allTypes', 'subtypes', 'supertypes', 'colors', 'token', 'not'];
const symbolsOf = (s: string): ManaType[] => [...s.toUpperCase().matchAll(/[WUBRGC]/g)].map((m) => m[0] as ManaType);
/** The same event of any kind of permanent: "Whenever you tap a creature for mana, add an additional {G}", "Whenever a Forest is tapped for mana, its controller adds ..." (CR 605.1b). */
function tapBonusOf(text: string, c: ParseCtx): Extract<RuleModIR, { k: 'tapBonus' }> | null {
  const m = /^Whenever (?:(you tap|a player taps) (an? [^.]+?) for (mana|\{C\}|mana of the chosen color), (add|that player adds)|(an? [^.]+?) is tapped for (mana|mana of the chosen color), its controller adds) (?:(?:an additional )?((?:\{[WUBRGC]\})+)|(?:an additional )?one mana of (any type that ([^,.]+?) produced|that color))\.?$/i.exec(text);
  if (!m) return null;
  const yours = m[1]?.toLowerCase() === 'you tap';
  if (m[1] !== undefined && yours !== (m[4]?.toLowerCase() === 'add')) return null;
  const said = (m[2] ?? m[5]) as string;
  const of = (m[3] ?? m[6]) as string;
  const toks = lex(said.replace(/^an? /i, ''));
  const f = parseAll(filterPhrase, toks, c);
  if (!f || f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield')) return null;
  const filter = kindOf(f.f);
  if (!Object.keys(filter).every((k) => TAPPED_FIELDS.includes(k)) || !Object.keys(filter.not ?? {}).every((k) => TAPPED_FIELDS.includes(k))) return null;
  // "any type that permanent produced": the word is one for what was tapped.
  if (m[9] !== undefined && !(m[9].toLowerCase() === 'permanent' || new RegExp('\\b' + m[9] + '$', 'i').test(said) || (m[9].toLowerCase() === 'land' && [...(filter.types ?? []), ...(filter.allTypes ?? [])].includes('land')) || (m[9].toLowerCase() === 'land' && (filter.subtypes ?? []).length > 0 && (filter.subtypes ?? []).every((x) => ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].includes(x))))) return null;
  const chosen = /chosen/i.test(of);
  if (chosen !== (m[8]?.toLowerCase() === 'that color')) return null;
  if (/c\}/i.test(of)) return yours && m[7]?.toUpperCase() === '{C}' ? { k: 'tapBonus', on: 'yoursForC', add: ['C'], filter } : null;
  return { k: 'tapBonus', on: yours ? 'yours' : 'each', add: chosen || m[7] === undefined ? 'produced' : symbolsOf(m[7]), filter, ...(chosen ? { chosenColor: true as const } : {}) };
}

function tapBonus(text: string, c: ParseCtx): Extract<RuleModIR, { k: 'tapBonus' }> | null {
  // (The land it says may be the one kind it can enchant: "enchanted Forest".)
  const aura = /^Whenever enchanted (land|Plains|Island|Swamp|Mountain|Forest) is tapped for mana, its controller adds an additional (?:((?:\{[WUBRGC]\})+)(?: for each ([^.]+?) on the battlefield)?|one mana of (any|the chosen) color|(two mana in any combination of colors))\.?$/i.exec(text);
  if (aura) {
    const [, land, symbols, each, one, two] = aura as unknown as (string | undefined)[];
    const kind = land as string;
    const of = /^land$/i.test(kind) ? {} : { of: kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase() };
    if (each === undefined) return { k: 'tapBonus', on: 'enchanted', ...of, add: two ? 'anyTwo' : one?.toLowerCase() === 'any' ? 'anyColor' : one ? [] : symbolsOf(symbols as string), ...(one && one.toLowerCase() !== 'any' ? { chosenColor: true as const } : {}) };
    const f = parseAll(filterPhrase, lex(each), c);
    return f && !f.plural && f.f.zone === undefined && Object.keys(f.f).every((k) => TAPPED_FIELDS.includes(k)) ? { k: 'tapBonus', on: 'enchanted', ...of, add: symbolsOf(symbols as string), each: f.f } : null;
  }
  if (/^Whenever you tap a permanent for \{C\}, add an additional \{C\}\.?$/i.test(text)) return { k: 'tapBonus', on: 'yoursForC', add: ['C'] };
  if (/^Whenever a land's ability causes you to add one or more mana of the chosen color, add an additional one mana of that color\.?$/i.test(text)) return { k: 'tapBonus', on: 'yours', add: 'produced', filter: { types: ['land'] }, chosenColor: true, anyWay: true };
  const kind = /^Whenever you tap an? (Plains|Island|Swamp|Mountain|Forest) for mana, add an additional ((?:\{[WUBRGC]\})+)\.?$/i.exec(text);
  if (kind) return { k: 'tapBonus', on: 'yours', of: (kind[1] as string).charAt(0).toUpperCase() + (kind[1] as string).slice(1).toLowerCase(), add: [...(kind[2] as string).toUpperCase().matchAll(/[WUBRGC]/g)].map((m) => m[0] as ManaType) };
  const each = /^Whenever a player taps an? (land|Plains|Island|Swamp|Mountain|Forest) for mana, that player adds (?:(an additional )?((?:\{[WUBRGC]\})+)|(?:an additional )?one mana of any type that land produced)\.?$/i.exec(text);
  if (each) {
    const of = (each[1] as string).charAt(0).toUpperCase() + (each[1] as string).slice(1).toLowerCase();
    return { k: 'tapBonus', on: 'each', ...(of === 'Land' ? {} : { of }), add: each[3] === undefined ? 'produced' : [...each[3].toUpperCase().matchAll(/[WUBRGC]/g)].map((m) => m[0] as ManaType) };
  }
  return /^Whenever you tap a land for mana, add one mana of any type that land produced\.?$/i.test(text) ? { k: 'tapBonus', on: 'yours', add: 'produced' } : null;
}

/** What a card does from the opening hand (CR 103.6; opening.ts): on the battlefield as the game begins, or revealed for something later. */
function openingHand(text: string, c: ParseCtx): AbilityBody | null {
  if (!/\bopening hand\b/i.test(text)) return null;
  const mine = (rule: Omit<Extract<RuleModIR, { k: 'openingHand' }>, 'k'>): AbilityBody => ({ kind: 'static', zone: 'hand', mods: [{ rule: { k: 'openingHand', ...rule } }] });
  const begins = /^if ~ is in your opening hand( and you're not the starting player)?, you may begin the game with (?:it|~) on the battlefield\.?$/i.exec(text);
  if (begins) return mine(begins[1] === undefined ? {} : { notFirst: true });
  const lucky = /^if ~ is in your opening hand( and you're not the starting player)?, you may begin the game with (?:it|~) on the battlefield with an? ([a-z]+) counter on it(\. if you do, exile a card from your hand)?\.?$/i.exec(text);
  if (lucky) return mine({ ...(lucky[1] === undefined ? {} : { notFirst: true as const }), counter: (lucky[2] as string).toLowerCase(), ...(lucky[3] === undefined ? {} : { exiles: true as const }) });
  const reveals = /^you may reveal ~ from your opening hand\. if you do, (.+)$/i.exec(text)?.[1];
  if (reveals === undefined) return null;
  const moments: [string, TriggerIR][] = [
    ['at the beginning of the first upkeep', { ev: 'step', step: 'upkeep', whose: 'each' }],
    ['at the beginning of your first upkeep', { ev: 'step', step: 'upkeep', whose: 'your' }],
    ['at the beginning of your first main phase of the game', { ev: 'step', step: 'main1', whose: 'your' }],
  ];
  for (const [words, when] of moments) {
    // Said before what is done, or after it.
    const low = reveals.toLowerCase();
    const said = low.startsWith(words + ', ') ? cap(reveals.slice(words.length + 2)) : low.endsWith(' ' + words + '.') ? cap(reveals.slice(0, -words.length - 2)) + '.' : null;
    if (said === null) continue;
    const steps = effectBody(said, lex(said), c).steps;
    if (steps.length === 0 || /"op":"manual"|"t":"(?:self|target|bound)"/.test(JSON.stringify(steps))) return null;
    return mine({ later: { when, effect: { steps } } });
  }
  return null;
}

/** "If ~ was kicked [with its {G} kicker], it enters with ... [and with <keywords or a quoted ability>]" (CR 702.33e-f, 614.1c). */
function kickedEntry(text: string, c: ParseCtx): AbilityBody[] | null {
  const m = /^(if (~ was kicked(?: with its ((?:\{[^}]+\})+) kicker)?), it )(enters with .+?)(?:(?<=counters? on it) and with (.+?))?\.?$/i.exec(text);
  if (!m) return null;
  const cond = whole(condition)(lex(m[2] as string), 0, c)?.v;
  const rep = whole(entersReplacement)(lex('~ ' + (m[4] as string) + '.'), 0, c)?.v;
  if (cond?.c !== 'kicked' || !rep || !rep.every((r) => r.event === 'enter' && r.match.what === 'self' && r.apply.k === 'entersWithCounters')) return null;
  const with_ = m[5] === undefined ? null : whole(staticAbility)(lex('~ has ' + m[5] + '.'), 0, c)?.v;
  if (with_ !== null && (!with_ || with_.cond || with_.zone)) return null;
  return [
    ...rep.map((r): AbilityBody => ({ kind: 'replacement', rep: { ...r, kicked: cond.by ?? '' } })),
    ...(with_ ? [{ kind: 'static' as const, mods: with_.mods, cond }] : []),
  ];
}

/** "Enchanted creature gets +2/+2 as long as it's a Human. Otherwise, it can't attack or block.", "Equipped creature gets +1/+1. As long as it's red, it has trample.": a sentence that goes on with "it". */
const GOES_ON = /\. (?=(?:otherwise, it|as long as [^.]+, (?:it|they also)|it) )/i;
const SUBJECT = /^(?:(?:enchanted|equipped) (?:creature|permanent|land|artifact)|~)(?= )/i;
/** "Creatures you control of the chosen type get +1/+1. As long as ..., they also have vigilance.": such a group. */
const GROUP = /^(?:other )?(?:[a-z]+ )*creatures you control(?: [a-z ]+)?(?= (?:get|have) [^.]+\. as long as [^.]+, they also )/i;
/** The static abilities of such a line (CR 611.3a), each sentence said of the first one's subject; null when one of them does not read whole. */
function sentencesOfIt(text: string, c: ParseCtx): AbilityBody[] | null {
  const subject = (SUBJECT.exec(text) ?? GROUP.exec(text))?.[0];
  if (subject === undefined || text.includes('"')) return null;
  const [first, ...more] = text.replace(/\.$/, '').split(GOES_ON);
  if (first === undefined || more.length === 0 || first.includes('. ')) return null;
  const read = (said: string): StaticRead | null => whole(staticAbility)(lex(said), 0, c)?.v ?? null;
  const start = read(first);
  if (!start || start.zone) return null;
  const out: StaticRead[] = [start];
  const denied = (cond: ConditionIR): ConditionIR => (cond.c === 'not' ? cond.cond : { c: 'not', cond });
  for (const said of more) {
    const last = out[out.length - 1] as StaticRead;
    const other = /^otherwise, it (.+)$/i.exec(said);
    const held = /^as long as ([^,]+), (?:it|they also) (.+)$/i.exec(said);
    const instead = /^it (gets [+-]\d+\/[+-]\d+) instead (as long as .+)$/i.exec(said);
    const it = (v: string): string => subject + ' ' + v.replace(/^gets an additional (?=[+-]\d)/i, 'gets ');
    if (said.includes('. ')) return null;
    if (other) {
      const r = read(it(other[1] as string));
      if (!r || r.cond || r.zone || !last.cond || last.mods.some((m) => 'fits' in m)) return null;
      out.push({ ...r, cond: denied(last.cond) });
    } else if (instead) {
      const r = read(it(instead[1] + ' ' + instead[2]));
      if (!r?.cond || r.zone || last.cond || out.length > 1 || last.mods.length !== 1) return null;
      out[0] = { ...last, cond: denied(r.cond) };
      out.push(r);
    } else if (/\binstead\b/i.test(said)) return null;
    else {
      const r = read(held ? it(held[2] as string) + ' as long as ' + held[1] : it(said.replace(/^it /i, '')));
      if (!r || r.zone) return null;
      out.push(r);
    }
  }
  return out.map((r): AbilityBody => ({ kind: 'static', mods: r.mods, ...(r.cond ? { cond: r.cond } : {}) }));
}

/** A static ability or an enters replacement read whole (CR 604, 614.1c), or null. */
function readStatic(toks: readonly Token[], c: ParseCtx): AbilityBody[] | null {
  const rep = whole(entersReplacement)(toks, 0, c);
  if (rep) return rep.v.map((r) => ({ kind: 'replacement' as const, rep: r }));
  const st = whole(staticAbility)(toks, 0, c);
  return st ? [{ kind: 'static', mods: st.v.mods, ...(st.v.cond ? { cond: st.v.cond } : {}), ...(st.v.zone ? { zone: st.v.zone } : {}) }] : null;
}

/**
 * Static abilities in the shapes the plain grammar does not take whole; each part must read whole
 * or the line stays unread:
 *  - "~ can't block unless you control three or more artifacts": the restriction holds while the
 *    condition does not (CR 611.3a);
 *  - "If enchanted creature is a Warrior, it has lifelink": the condition written first;
 *  - "~ enters tapped and doesn't untap during your untap step": two abilities joined by "and",
 *    the second about the same permanent when it names none.
 */
function staticVariants(text: string, toks: readonly Token[], c: ParseCtx): AbilityBody[] | null {
  // "If you control a creature, damage that would reduce your life total to less than 1 reduces it to 1 instead": for as long as that holds.
  if (/^if [^,.]+, damage that would reduce your life total /i.test(text)) return readStatic(lex(text.replace(/^if /i, 'As long as ')), c);
  for (let u = 1; u < toks.length; u++) {
    const cond = unless(toks, u, c);
    if (!cond || !end(toks, cond.i, c)) continue;
    const left = whole(staticAbility)(toks.slice(0, u), 0, c);
    if (!left || left.v.cond) continue;
    if (!left.v.mods.every((m) => 'rule' in m && ['cantAttack', 'cantBlock', 'mustAttack', 'mustAttackMost', 'doesntUntap'].includes(m.rule.k))) continue;
    return [{ kind: 'static', mods: left.v.mods, cond: cond.v }];
  }
  const first = ifAttached(toks, 0, c);
  const subject = /^if (enchanted [a-z]+|equipped creature) is /i.exec(text)?.[1];
  if (first && subject !== undefined) {
    const said = subject + ' ' + sliceText(text, toks, first.i, toks.length);
    const st = whole(staticAbility)(lex(said), 0, c);
    if (st && !st.v.cond) return [{ kind: 'static', mods: st.v.mods, cond: first.v.cond }];
  }
  const who = affected(toks, 0, c);
  for (let k = 1; k < toks.length - 1; k++) {
    const tk = toks[k] as Token;
    if (tk.k !== 'word' || tk.w !== 'and') continue;
    const left = readStatic(toks.slice(0, k), c);
    if (!left) continue;
    const rest = sliceText(text, toks, k + 1, toks.length);
    // The subject is said again only where it is the whole subject of the first half ("spells with flash you cast cost ..." is about more words than "spells with flash").
    const sameSubject = who !== null && left.every((b) => b.kind !== 'static' || b.mods.every((m) => !('rule' in m) || 'affected' in m.rule));
    const right = readStatic(lex(rest), c) ?? (sameSubject ? readStatic(lex(sliceText(text, toks, 0, who.i) + ' ' + rest), c) : null);
    const held = right && heldToo(text, left, right);
    if (held) return [...left, ...held];
  }
  return null;
}

/** "During your turn, A and B": what is said before both halves holds for both (CR 611.3a). null: the second is no ability that could be held so. */
function heldToo(text: string, left: readonly AbilityBody[], right: AbilityBody[]): AbilityBody[] | null {
  const first = left[0];
  if (!/^(?:during|as long as|for as long as|while|if) /i.test(text)) return right;
  if (first?.kind !== 'static' || !first.cond) return null;
  const { cond } = first;
  return right.every((b) => b.kind === 'static') ? right.map((b) => (b.kind === 'static' ? { ...b, cond: b.cond ? { c: 'all' as const, conds: [cond, b.cond] } : cond } : b)) : null;
}

function spanOf(p: Piece): Span {
  // One of several abilities on a printed line is shown by its own sentence, with the modes and the rider printed under it (CR 700.2).
  return { line: p.line, from: 0, to: p.raw.length, text: p.sentence ? [p.text, ...(p.under ?? [])].join('\n') : p.raw };
}

/** All the abilities of one piece of text. */
/** An ability under a Class's level line: the Class has it only from that level on (CR 717.2a). One this cannot say that of is left by hand. */
function atLevel(a: AbilityIR, level: number): AbilityIR {
  const has: ConditionIR = { c: 'is', what: { t: 'self' }, filter: { designation: ('level' + level) as Designation } };
  if (a.kind === 'static') return { ...a, cond: a.cond ? { c: 'all', conds: [has, a.cond] } : has };
  // Not an "if" of the trigger, which would be asked again as it resolves (CR 603.4): once triggered it no longer needs the Class (CR 113.7a).
  if (a.kind === 'triggered') return a.conf === 'understood' ? { kind: 'static', cond: has, mods: [{ layer: '6', affected: { t: 'self' }, modify: { k: 'addAbilities', abilities: [a] } }], conf: 'understood', span: a.span } : unread(a.span.text, a.span, a.why);
  if (a.kind === 'replacement' && a.conf === 'understood' && a.rep.match.what !== 'self' && a.rep.event !== 'enter') return { ...a, rep: { ...a.rep, unless: a.rep.unless ? { c: 'any', conds: [{ c: 'not', cond: has }, a.rep.unless] } : { c: 'not', cond: has } } };
  return a.kind === 'unread' ? a : unread(a.span.text, a.span, 'a Class level ability the engine cannot hold back until that level');
}

/** "8+ | Flying": a station symbol, N or more charge counters, and the first ability of its part of the text box (CR 722.2). */
const STATION_SYMBOL = /^(\d+)\+\s*\|\s*(\S.*)$/s;
const charged = (n: number): ConditionIR => ({ c: 'compare', a: { countersOn: { t: 'self' }, kind: 'charge' }, cmp: '>=', b: n });

/** A level symbol of a leveler card (CR 711.2), alone on its line, and the power and toughness box printed under it. */
const LEVEL_SYMBOL = /^level (\d+)(?:-(\d+)|\+)$/i;
const SIZE_BOX = /^(\d+)\/(\d+)$/;
/** "Max speed — ..." (CR 702.178a): had only while the player has max speed. */
const MAX_SPEED_LINE = /^max speed\s*[\u2014\u2013-]\s*(.+)$/is;
/** A Case (CR 720.3, 702.169): "To solve — [condition]" and "Solved — [ability]". */
const TO_SOLVE = /^to solve\s*[\u2014\u2013-]\s*(.+?)\.?$/is;
const SOLVED_LINE = /^solved\s*[\u2014\u2013-]\s*(.+)$/is;
const isSolved: ConditionIR = { c: 'is', what: { t: 'self' }, filter: { designation: 'solved' } };
const toSolve = (cond: string): string => 'At the beginning of your end step, if ' + cond.charAt(0).toLowerCase() + cond.slice(1) + ', ~ becomes solved.';
/** CR 720.3a: only a Case that is not solved yet. */
const notYetSolved = (a: AbilityIR): AbilityIR => (a.kind === 'triggered' && a.ifCond ? { ...a, ifCond: { c: 'all', conds: [a.ifCond, { c: 'not', cond: isSolved }] } } : unread(a.kind === 'unread' ? a.text : a.span.text, a.span, 'the condition to solve it was not read'));
const atMaxSpeed: ConditionIR = { c: 'compare', a: { yours: 'speed' }, cmp: '>=', b: 4 };
const levelled = (from: number, to: number | null): ConditionIR => {
  const at: ConditionIR = { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'level' }, cmp: '>=', b: from };
  return to === null ? at : { c: 'all', conds: [at, { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'level' }, cmp: '<=', b: to }] };
};
/** The size box beside a level symbol: base power and toughness while the counters say so (CR 711.2a-b). */
const levelSize = (held: ConditionIR, power: number, toughness: number, span: Span): AbilityIR => ({
  kind: 'static', cond: held, mods: [{ layer: '7b', affected: { t: 'self' }, modify: { k: 'setPT', power, toughness } }], conf: 'understood', span,
});

/** An ability the permanent has only while held is true: beside a station symbol, that many charge counters (CR 722.2a); beside a level symbol, that many level counters (CR 711.2). */
function stationed(a: AbilityIR, held: ConditionIR): AbilityIR {
  if (a.kind === 'unread') return a;
  if (a.kind === 'static') return { ...a, cond: a.cond ? { c: 'all', conds: [held, a.cond] } : held };
  if (a.kind === 'replacement' && a.conf === 'understood' && a.rep.unless === undefined && a.rep.match.what !== 'self') return { ...a, rep: { ...a.rep, unless: { c: 'not', cond: held } } };
  // A static ability gives the permanent the ability; one used from another zone has to ask by itself.
  if (a.kind === 'activated' && a.zone !== undefined && a.zone !== 'battlefield') return { ...a, cond: a.cond ? { c: 'all', conds: [held, a.cond] } : held };
  if (a.kind === 'triggered' && a.zone !== undefined && a.zone !== 'battlefield') return unread(a.span.text, a.span, 'an ability of another zone the engine cannot hold back until then');
  if (a.kind === 'keyword' || a.kind === 'triggered' || a.kind === 'activated') {
    return a.conf === 'understood' ? { kind: 'static', cond: held, mods: [{ layer: '6', affected: { t: 'self' }, modify: { k: 'addAbilities', abilities: [a] } }], conf: 'understood', span: a.span } : unread(a.span.text, a.span, a.why);
  }
  return unread(a.span.text, a.span, 'an ability beside a station or level symbol the engine cannot hold back until then');
}

/** The power and toughness box of a station card (CR 722.2b): a creature with the printed numbers from that many counters on. */
const stationCreature = (n: number, span: Span): AbilityIR => ({
  kind: 'static', cond: charged(n), mods: [{ layer: '4', affected: { t: 'self' }, modify: { k: 'addTypes', supertypes: [], types: ['creature'], subtypes: [] } }], conf: 'understood', span,
});

/**
 * "Each mode must target a different player" (CR 700.2, 601.2c): each mode's one target is a player, and none
 * of the players the modes chosen before it have. An ability with a mode that targets otherwise is not read.
 */
function apartByMode(a: AbilityIR, p: Piece): AbilityIR {
  const effect = 'effect' in a ? (a.effect as EffectIR | undefined) : undefined;
  const modals = effect?.steps.filter((s): s is Extract<StepIR, { op: 'modal' }> => s.op === 'modal') ?? [];
  const mark = (v: unknown, seen: Set<number>): unknown => {
    if (typeof v !== 'object' || v === null) return v;
    if (Array.isArray(v)) return v.map((x) => mark(x, seen));
    const rec = v as Record<string, unknown>;
    if (rec.t !== 'target') return Object.fromEntries(Object.entries(rec).map(([k, x]) => [k, mark(x, seen)]));
    const req = rec.req as TargetReq;
    seen.add(req.what === 'player' && req.min === 1 && req.max === 1 ? rec.i as number : -1);
    return { ...rec, req: { ...req, apart: true } };
  };
  const modal = modals[0];
  if (!effect || !modal || modals.length !== 1) return unread(p.text, spanOf(p));
  const modes = modal.modes.map((m) => { const seen = new Set<number>(); const steps = mark(m.steps, seen) as StepIR[]; return seen.size === 1 && !seen.has(-1) ? { ...m, steps } : null; });
  if (modes.some((m) => m === null)) return unread(p.text, spanOf(p));
  return { ...a, effect: { ...effect, steps: effect.steps.map((s) => (s === modal ? { ...modal, modes: modes as EffectIR[] } : s)) } } as AbilityIR;
}

function compilePiece(p: Piece, f: FaceCtx, override?: LineOverride): AbilityIR[] {
  const span = spanOf(p);
  if (override && 'manual' in override) return [unread(p.text, span, 'marked by hand in the override file')];
  if (override && 'ir' in override) return override.ir.map((a) => ({ ...a, span }));
  const different = p.modes.length > 0 ? /^(.*?)\.? Each mode must target a different player\.?$/i.exec(p.text) : null;
  if (different) return compilePiece({ ...p, text: (different[1] as string) + ' —' }, f, override).map((a) => apartByMode(a, p));
  // "..., you may choose two —": that many of them or none, said as the ability is put on the stack (CR 603.3c).
  const orNone = p.modes.length > 0 ? /^((?:when|whenever|at) .+?, )you may (choose (?:one|two|three) —)$/i.exec(p.text) : null;
  if (orNone) return compilePiece({ ...p, text: (orNone[1] as string) + (orNone[2] as string) }, f, override).map((a) => {
    const modal = a.kind === 'triggered' && !a.optional && a.effect.steps.length === 1 ? a.effect.steps[0] : undefined;
    return a.kind === 'triggered' && modal?.op === 'modal' ? { ...a, effect: { ...a.effect, steps: [{ ...modal, orNone: true as const }] } } : unread(p.text, span);
  });
  let piece = p;
  // "Choose one at random. If you discarded a card this turn, you choose one instead." above the modes of a triggered ability (CR 603.3c).
  const orChosen = p.modes.length > 0 ? /^((?:when|whenever|at) .+?, choose one at random)\. (if .+), you choose one instead\.?$/i.exec(p.text) : null;
  if (orChosen) {
    const said = orChosen[2] as string;
    const toks = lex(said);
    const cond = whole(ifCond)(toks, 0, parseCtxFor(f));
    return compilePiece({ ...p, text: (orChosen[1] as string) + ' —' }, f, override).map((a) => {
      const modal = a.kind === 'triggered' && a.effect.steps.length === 1 ? a.effect.steps[0] : undefined;
      return cond && a.kind === 'triggered' && modal?.op === 'modal' && modal.random ? { ...a, effect: { ...a.effect, steps: [{ ...modal, choosesIf: cond.v }] } } : unread(p.text, span);
    });
  }
  // "Choose one. If you control a commander as you cast this spell, you may choose both instead.": the second sentence of the header says what a line under the modes says.
  const inHeader = p.modes.length > 0 && !p.rider ? /^(.*?choose one)\.\s+(if [^.]+, (?:you may )?choose (?:both|two|any number|one or more)(?: instead)?\.?)$/i.exec(p.text) : null;
  if (inHeader) piece = { ...p, text: (inHeader[1] as string) + ' —', rider: inHeader[2] as string };
  if (override && 'as' in override) {
    const norm = normalizeLine(override.as, { name: f.name, subtypes: f.subtypes, pool: f.pool, typos: f.typos }, p.line);
    piece = { ...p, text: norm.text, reminders: norm.reminders, modes: [] };
    const split = splitAbilities([norm]).pieces;
    if (split.length > 1) return split.flatMap((q) => compilePiece({ ...q, raw: p.raw, line: p.line }, f));
  }
  // "Mobilize X, where X is its power": the number is worked out as the trigger resolves, so it is read as the trigger it stands for (CR 702.181a).
  const mobilized = /^mobilize x, where x is (.+?)\.?$/i.exec(piece.text);
  if (mobilized) piece = { ...piece, text: 'Whenever ~ attacks, create X 1/1 red Warrior creature tokens that are tapped and attacking, where X is ' + (mobilized[1] as string) + '. Sacrifice them at the beginning of the next end step.', reminders: [] };
  // "... where X is Y. It's still a land.": the second sentence says of the first what "in addition to its other types" says (CR 205.1b), where the sentence's own X can reach it.
  const stillLand = /(becomes an? X\/X [^.]*?) until end of turn(, where X is [^.]+)\. It's still a land\./i;
  if (stillLand.test(piece.text)) piece = { ...piece, text: piece.text.replace(stillLand, '$1 in addition to its other card types until end of turn$2.') };
  const leading = /until end of turn, (~ becomes an? X\/X [^.]*?)(, where X is [^.]+)\. It's still a land\./i;
  if (leading.test(piece.text)) piece = { ...piece, text: piece.text.replace(leading, '$1 in addition to its other card types until end of turn$2.') };
  // "..., you may A. If C, instead you may B.": the trigger is read with A, and its effect is then B while C holds and A otherwise (CR 608.2c).
  const upgraded = /^(.*?, )you may ([^.]+)\. (If [^.]+?), instead you may ([^.]+)\.$/i.exec(piece.text);
  if (upgraded) {
    const [, head, small, when, big] = upgraded as unknown as string[];
    const body = when + ', you may ' + big + '. Otherwise, you may ' + small + '.';
    const steps = effectBody(body, lex(body), parseCtxFor(f)).steps;
    const base = compilePiece({ ...piece, text: head + 'you may ' + small + '.' }, f);
    const only = base[0];
    if (base.length === 1 && only && only.kind === 'triggered' && only.conf === 'understood' && !steps.some((s) => s.op === 'manual')) return [{ ...only, optional: false, effect: { steps }, span }];
  }
  // "A card from it with mana value 3 or less": the description goes before "from it".
  piece = { ...piece, text: piece.text.replace(/\b((?:non[a-z]+,? )*card) from it (with mana value \d+ or (?:less|greater))/gi, '$1 $2 from it') };
  // A card whose name joins two says "attack" of itself.
  piece = { ...piece, text: piece.text.replace(/^Whenever ~ attack,/, 'Whenever ~ attacks,') };
  // "Attacks you and/or one or more planeswalkers you control" is one attack on either (CR 508.1).
  piece = { ...piece, text: piece.text.replace(/\battacks you and\/or one or more planeswalkers you control\b/i, 'attacks you or a planeswalker you control') };
  // "Your opponents are dealt combat damage, if any of it was dealt by a Warrior": once, when Warriors deal it.
  // "..., then discard a card unless her additional cost was paid" is the same instruction said with its condition first.
  piece = { ...piece, text: piece.text.replace(/, then ([^.,]+?) unless (?:~'s|~|her|his|its|this spell's) additional cost was paid\./i, ". If ~'s additional cost wasn't paid, $1.") };
  piece = { ...piece, text: piece.text.replace(/\bchoose up to one target creature, then airbend all other creatures\./i, 'Airbend all creatures other than up to one target creature.') };
  // "If that spell is a Lesson, put an additional counter": the same earthbend with one more counter.
  piece = { ...piece, text: piece.text.replace(/\bearthbend (\d+)\. If that spell is (an? \w+), put an additional \+1\/\+1 counter on that land\./i, (_m, n: string, kind: string) => 'if that spell is ' + kind + ', earthbend ' + (Number(n) + 1) + '. Otherwise, earthbend ' + n + '.') };
  piece = { ...piece, text: piece.text.replace(/^Whenever your opponents are dealt combat damage, if any of that damage was dealt by an? ([A-Z][a-z]+),/, 'Whenever one or more $1s deal combat damage to one or more of your opponents,') };
  // "Whenever ..., if this card is in your graveyard, you may return it to ...": from there, which is what makes it trigger there and do nothing elsewhere (CR 113.6b, 603.4).
  piece = { ...piece, text: piece.text.replace(/^((?:When|Whenever|At) [^."]+), if (?:~|this card) is in your graveyard, (you may )?return it to (?=the battlefield|your hand)/, (_m, when: string, may: string | undefined) => when + ', ' + (may ?? '') + 'return ~ from your graveyard to ') };
  // "..., if this card is in your graveyard or on the battlefield, ...": it works from either (CR 113.6b), which is an ability in each.
  const inBoth = /^((?:When|Whenever|At) [^."]+?), if (?:~|this card|this creature) is in your graveyard or on the battlefield, /i.exec(piece.text);
  if (inBoth) {
    const here = compilePiece({ ...piece, text: inBoth[1] + ', ' + piece.text.slice(inBoth[0].length) }, f);
    const there = elsewhere(piece, f, span, inBoth[0], inBoth[1] as string, 'in your graveyard');
    return [...here, ...there].every((a) => a.conf === 'understood') ? [...here, ...there] : [unread(span.text, span, 'where the card must be')];
  }
  // "..., if this card is in your graveyard with a creature card directly above it, ...": where it works from, and a question of its own (CR 404.2, 603.4).
  const below = /^((?:When|Whenever|At) [^."]+?), if (?:~|this card) is in your graveyard with (?:(a creature card directly)|(three) or more creature cards) above it, /i.exec(piece.text);
  if (below) {
    const [one, ...more] = elsewhere(piece, f, span, below[0], below[1] as string, 'in your graveyard');
    if (one?.kind !== 'triggered' || one.conf !== 'understood' || more.length > 0) return one ? [one, ...more] : [];
    return [{ ...one, ifCond: { c: 'where', is: 'above', n: below[2] ? 1 : 3, ...(below[2] ? { directly: true as const } : {}) } }];
  }
  const away = /^((?:When|Whenever|At) [^."]+?), if (?:~|this (?:card|creature)) is (in your graveyard|suspended|exiled), /i.exec(piece.text);
  if (away) return elsewhere(piece, f, span, away[0], away[1] as string, away[2] as string);
  // "Exile a card from your graveyard. You may play the exiled card this turn.": the card the sentence before exiled (CR 608.2c).
  piece = { ...piece, text: piece.text.replace(/\b(exile (?:a|target|the top) [^."]*\. you may (?:play|cast) )the exiled card\b/i, '$1that card')
    // "You may exile a nonland card from among them. Put the rest on the bottom .... Until end of turn, you may cast the exiled card".
    .replace(/\b(you may exile an? [^."]* from among them\. put the rest [^."]*\. (?:until end of turn, )?you may (?:play|cast) )the exiled card\b/i, '$1that card') };
  // "Draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power": the same creature's.
  piece = { ...piece, text: piece.text.replace(/(\bthe sacrificed creature's (?:power|toughness|mana value), then [a-z ]+ equal to )its (?=power|toughness|mana value)/i, "$1the sacrificed creature's ") };
  // "Return target nonland permanent card from your graveyard to your hand. If ..., you may return that nonland permanent card ...": the target, in the same words.
  piece = { ...piece, text: piece.text.replace(/(\btarget ([a-z -]+ card) from your graveyard[^.]*\. If [^.]*\breturn that )\2\b/, '$1card') };
  // "Has mobilize X, where X is its power" (CR 702.181a), written out: the keyword takes only a number.
  piece = { ...piece, text: piece.text.replace(/\b(Equipped creature has menace) and mobilize X, where X is its power\./i, '$1 and "Whenever this creature attacks, create X 1/1 red Warrior creature tokens that are tapped and attacking, where X is this creature\'s power. Sacrifice them at the beginning of the next end step."') };
  // "If you do, repeat this process" (CR 608.2c): read as a draw, then given its real instructions below.
  const again = /^(When ~ enters, (create [^,.]+), then you may exile (two|three|four) cards from your graveyard\. If you do, )repeat this process\.$/i.exec(piece.text);
  if (again) {
    const [whole] = compilePiece({ ...piece, text: again[1] + 'draw a card.' }, f, override);
    const steps = whole?.kind === 'triggered' && whole.conf === 'understood' ? whole.effect.steps : [];
    const [made, may] = steps;
    if (whole?.kind === 'triggered' && steps.length === 2 && made?.op === 'token' && may?.op === 'may') {
      const n = { two: 2, three: 3, four: 4 }[(again[3] as string).toLowerCase() as 'two' | 'three' | 'four'];
      return [{ ...whole, effect: { steps: [made, { ...may, again: n, ifYouDo: { steps: [made] } }] } }];
    }
  }
  // "For each opponent, choose up to one target creature that player controls. ~ deals X damage to each of those creatures."
  piece = { ...piece, text: piece.text.replace(/\bFor each opponent, choose up to one target creature that player controls\. (.+?) deals X damage to each of those creatures\. You create\b/i, 'For each opponent, $1 deals X damage to up to one target creature that player controls. Create') };
  // "Where X is that Saga's mana value": the Saga the event is about.
  if (/final chapter ability of a Saga/i.test(piece.text)) piece = { ...piece, text: piece.text.replace(/\bthat Saga's mana value\b/i, 'its mana value') };
  // "Sacrifice this artifact: It deals 20 damage": with nothing else spoken of, "it" is what was sacrificed.
  piece = { ...piece, text: piece.text.replace(/(\bsacrifice ~[^:"]*: )it deals\b/i, '$1~ deals') };
  // "Except her name is ~ and she has this ability. Then put a +1/+1 counter on her": the card, called him or her.
  if (/\bexcept ~ name is\b/i.test(piece.text)) piece = { ...piece, text: piece.text.replace(/\bexcept ~ name\b/i, 'except its name').replace(/\band ~ has this ability\b/i, 'and it has this ability').replace(/\bcounters? on ~/gi, (m) => m.replace(/~$/, 'it')) };
  // "Its controller may pay 1 life. If they do, they draw a card": "they" is that controller.
  piece = { ...piece, text: piece.text.replace(/(its controller may pay [^.]*\. If they do, )they draw\b/i, '$1its controller draws') };
  // A quoted ability of a creature token that calls itself "this token" says "this creature" (CR 201.4).
  const tokenSelf = /(creature tokens? with "[^"]*?)\bthis token\b/i;
  if (tokenSelf.test(piece.text)) piece = { ...piece, text: piece.text.replace(tokenSelf, '$1this creature') };
  const told = explainedAction(piece.text, piece.reminders, f.book);
  if (told) f.book[told.word] = told.def;
  const c = parseCtxFor(f);
  // "Partner—<word>": two commanders that both have it may lead a deck together (CR 702.124g); commander.ts reads the rule.
  const variant = /^partner\s*—\s*(.+?)\.?$/i.exec(piece.text);
  if (variant) return [{ kind: 'deckRule', rule: 'partner', arg: (variant[1] as string).toLowerCase(), conf: 'understood', span }];
  // "A deck with this commander can have Angel cards of any color identity and any basic land cards": of deck construction only (commander.ts).
  const beside = /^a deck with this commander can have (any land cards|(?:[a-z]+(?: creature)?(?: and [a-z]+)? cards|creature cards with mana value \d+ or greater) of any color identity and any basic land cards)\.?$/i.exec(piece.text);
  if (beside) return [{ kind: 'deckRule', rule: 'otherColors', arg: beside[1] as string, conf: 'understood', span }];
  // CR 702.124m: a rule of deck construction, like "Choose a Background".
  if (/^doctor's companion\.?$/i.test(piece.text)) return [{ kind: 'deckRule', rule: 'doctorsCompanion', conf: 'understood', span }];
  // How many of it a deck may hold (CR 903.5b, 100.2a): commander.ts reads the rule.
  const copies = /^a deck can have (any number of|up to (?:two|three|four|five|six|seven|eight|nine|ten)) cards named ~\.?$/i.exec(piece.text);
  if (copies) return [{ kind: 'deckRule', rule: 'anyNumber', ...(/^any/i.test(copies[1] as string) ? {} : { arg: (copies[1] as string).toLowerCase() }), conf: 'understood', span }];
  // A permanent that may lead a deck though it is no legendary creature (CR 903.3a): commander.ts reads the rule.
  if (/^~ can be your commander\.?$/i.test(piece.text)) return [{ kind: 'deckRule', rule: 'canBeCommander', conf: 'understood', span }];
  // One keyword with its parameter, read whole first: "Partner with Name, Title" has a comma.
  const single = readKnownKeyword(piece.text, c);
  if (single) return [{ kind: 'keyword', ...single, conf: 'understood', span }, ...(single.kw === 'impending' ? [notYetACreature(span)] : [])];
  // CR 702.33b: "Kicker [A] and/or [B]" is two kicker abilities.
  const either = /^kicker ((?:\{[^}]+\})+) and\/or ((?:\{[^}]+\})+)\.?$/i.exec(piece.text);
  if (either) {
    const both = [either[1], either[2]].flatMap((x) => readKnownKeyword('Kicker ' + (x as string), c) ?? []);
    if (both.length === 2) return both.map((k) => ({ kind: 'keyword', ...k, conf: 'understood', span }));
  }
  // Suspend written without its number, and one ability about time counters read whole (grammar/suspend.ts).
  const suspend = readSuspend(piece.text, piece.reminders, c);
  if (suspend) return ['keyword' in suspend ? { kind: 'keyword', ...suspend.keyword, conf: 'understood', span } : finish(suspend.triggered, span)];
  if (enlistLine(piece.text)) return enlistAbilities(span);
  // A keyword line, or a list of them (CR 702.1).
  const inBook = (item: string): boolean => { const k = inventedKeywordName(item); return k !== null && Object.hasOwn(f.book, k.name); };
  const listed = piece.reminders.length === 0 || splitKeywordList(piece.text, (item) => readKnownKeyword(item, c) !== null) !== null;
  const items = listed ? splitKeywordList(piece.text, (item) => readKnownKeyword(item, c) !== null || inBook(item) || fuzzyKeyword(item) !== null || otherKeyword(item) !== null) : null;
  if (items && !(items.length === 1 && otherKeyword(items[0] as string) !== null && piece.reminders.length > 0)) {
    const out: AbilityIR[] = [];
    for (const item of items) {
      const known = readKnownKeyword(item, c);
      if (known) { out.push({ kind: 'keyword', ...known, conf: 'understood', span }, ...(known.kw === 'impending' ? [notYetACreature(span)] : [])); continue; }
      const other = otherKeyword(item);
      if (enlistLine(item)) { out.push(...enlistAbilities(span)); continue; }
      if (other && !inBook(item)) { out.push(unread(strip(item), span, 'the keyword ' + other + ' is not in the engine yet')); continue; }
      const fuzzy = fuzzyKeyword(item);
      if (fuzzy) {
        const k = readKnownKeyword(fuzzy, c);
        if (k) { f.notes.push('read "' + item + '" as "' + fuzzy + '"'); out.push({ kind: 'keyword', ...k, conf: 'understood', span }); continue; }
      }
      const inv = inventedKeywordName(item);
      if (inv && Object.hasOwn(f.book, inv.name)) out.push(...compileDefinition(inv.name, f.book[inv.name] as string, span, f, items.length === 1 ? piece.modes : []));
    }
    if (out.length > 0) return out;
  }
  // "Flying, Siphon": a list with one word nobody explained beside keywords the engine knows. Those
  // still count (CR 702.1); the other word stays unread under its own name.
  const mixed = items === null && piece.reminders.length === 0 ? splitKeywordList(piece.text, (item) => readKnownKeyword(item, c) !== null || /^[A-Za-z][A-Za-z'-]*$/.test(strip(item))) : null;
  if (mixed && mixed.length > 1 && mixed.some((item) => readKnownKeyword(item, c) !== null)) {
    return mixed.map((item): AbilityIR => {
      const known = readKnownKeyword(item, c);
      return known ? { kind: 'keyword', ...known, conf: 'understood', span } : unread(strip(item), span, 'a keyword the engine does not know');
    });
  }
  // "Word: definition", the other way the group explains a keyword it made up.
  const defLine = definitionLine(piece.text);
  if (defLine) {
    if (!Object.hasOwn(f.book, defLine.name)) f.book[defLine.name] = defLine.def;
    return compileDefinition(defLine.name, defLine.def, span, f);
  }
  // A keyword the engine does not know, explained by its reminder text: the reminder is the ability.
  const inv = inventedKeywordName(piece.text);
  if (inv && readKnownKeyword(piece.text, c) === null) {
    const def = piece.reminders.length > 0 ? piece.reminders.join(' ') : Object.hasOwn(f.book, inv.name) ? f.book[inv.name] : undefined;
    if (def !== undefined) {
      if (!Object.hasOwn(f.book, inv.name)) f.book[inv.name] = def;
      return compileDefinition(inv.name, def, span, f, piece.modes);
    }
  }
  // A Saga's chapter: "I, II — effect" (CR 715.2). The numerals arrive as the line's label.
  const chapters = chapterNumbers(piece.label);
  if (chapters) {
    // "I — Stampede! — Other creatures ...": the chapter's own name, which means nothing (CR 207.2c).
    const said = piece.text.replace(/^[A-Z][A-Za-z'!?,. -]{0,40} — (?=[A-Z~])/, '');
    // "I, II, III — Choose one —": the modes under the chapter (CR 700.2).
    const own = effectBody(said, lex(said), c).steps;
    const steps = piece.modes.length > 0 ? underHeader(own, piece.modes, c) : own;
    if (steps.length === 0) return [unread(piece.text, span)];
    return [finish({ kind: 'triggered', when: { ev: 'chapter', chapters }, optional: false, effect: { steps } }, span)];
  }
  // "~ can't be blocked by Walls, and whenever ~ attacks, ...": a static ability and a triggered one
  // written as one sentence are two abilities (CR 113.3); the first must read whole.
  const joined = piece.modes.length === 0 ? /^(.+?),? and ((?:whenever|when|at the beginning of)\b.+)$/i.exec(piece.text) : null;
  // Not inside a quoted ability: 'has "Whenever you cast a spell and whenever you draw a card, ..."' is one line.
  if (joined && (joined[1] as string).split('"').length % 2 === 1 && readStatic(lex(joined[1] as string), c)) {
    const part = (text: string): Piece => ({ line: piece.line, raw: piece.raw, text, reminders: [], modes: [], notes: [] });
    return [...compilePiece(part(joined[1] as string), f), ...compilePiece(part(cap(joined[2] as string)), f)];
  }
  const read = readAbility(piece.text, piece.modes, f, c);
  const shown = piece.modes.length > 0 ? [piece.text, ...piece.modes.map((m) => '• ' + m), ...(piece.rider !== undefined ? [piece.rider] : [])].join('\n') : piece.text;
  const asItEnters = piece.modes.length === 0 ? asWhenItEnters(piece.text) : null;
  const done = (): AbilityIR | null => asItEnters && deedOf(compilePiece({ line: piece.line, raw: piece.raw, text: asItEnters.text, reminders: [], modes: asItEnters.modes, notes: [] }, f), span, asItEnters.orTurnedUp, asItEnters.named, asItEnters.at, asItEnters.others);
  if (!read) return [done() ?? unread(shown, span)];
  const written = piece.modes.length > 0 ? writtenModes(piece) : [];
  const found = read.bodies.map((b) => finish(withRider(withModeTexts(b, written), piece.rider, c), span, read.why, read.loose === true, piece.text));
  const deed = asItEnters && !found.every((a) => isAutomatic(a)) ? done() : null;
  return deed ? [deed] : found;
}

/** "If you control a Plains, you may choose both." under the modes: how many may be chosen while the condition holds. */
const RIDER = /^if (.+?)(?: as you cast (?:~|this spell))?, (you may )?choose (both|two|three|all three|any number|one or more|up to (\w+))(?: instead)?\.?$/i;

/**
 * Puts a line about the number of modes into the modal instruction (StepIR modal.maxIf, CR 700.2).
 * A line that does not read, or modes it has no place among, stays as a step by hand: the ability
 * is then partial, never read as though the line were not there.
 */
function withRider(body: AbilityBody, rider: string | undefined, c: ParseCtx): AbilityBody {
  if (rider === undefined) return body;
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  const m = RIDER.exec(rider.trim());
  const cond = m ? whole(condition)(lex(m[1] as string), 0, c)?.v : undefined;
  const at = body.effect.steps.findIndex((s) => s.op === 'modal');
  const modal = body.effect.steps[at];
  const steps = [...body.effect.steps];
  if (m && cond && modal && modal.op === 'modal' && !modal.maxIf) {
    const how = (m[3] as string).toLowerCase();
    const n = how === 'both' || how === 'two' ? 2 : how.endsWith('three') ? 3 : how === 'any number' || how === 'one or more' ? modal.modes.length : lex(m[4] as string).map((tk) => (tk.k === 'num' ? tk.n : tk.k === 'word' ? tk.n : undefined))[0];
    // "Choose both instead" leaves no choice of fewer; it is said of a spell alone, whose modes are chosen as its costs are (CR 601.2b).
    const must = m[2] === undefined && ['both', 'two', 'three', 'all three'].includes(how);
    if (n !== undefined && n > modal.max && n <= modal.modes.length && (!must || body.kind === 'spell')) {
      steps[at] = { ...modal, maxIf: { cond, max: n, ...(must ? { min: n } : {}) } };
      return { ...body, effect: { steps } } as AbilityBody;
    }
  }
  steps.push({ op: 'manual', text: rider });
  return { ...body, effect: { steps } } as AbilityBody;
}

/** The bullet lines of a piece as the card writes them (reminder text and all), one per mode; [] when they do not line up. */
function writtenModes(piece: Piece): string[] {
  const all = piece.raw.split('\n');
  // Modes without bullets are the lines under the header, the line about their number left out.
  const lines = piece.plainModes
    ? all.slice(1, piece.rider !== undefined ? -1 : undefined).map((l) => l.trim())
    : all.filter((l) => BULLET.test(l)).map((l) => l.replace(BULLET, '').trim());
  return lines.length === piece.modes.length ? lines : [];
}

/** Gives the modal instruction of an ability the words of its modes (StepIR modal.texts): what the prompt shows. */
function withModeTexts(body: AbilityBody, written: readonly string[]): AbilityBody {
  if (written.length === 0 || (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered')) return body;
  const steps = body.effect.steps.map((s): StepIR => {
    if (s.op !== 'modal' || s.modes.length !== written.length) return s;
    // Without the flavour name, and without the additional cost the prompt speaks of itself.
    return { ...s, texts: written.map((w) => (s.costs ? MODE_COST.exec(w)?.[2] ?? modeText(w) : modeText(w))) };
  });
  return { ...body, effect: { steps } } as AbilityBody;
}

const ROMAN: Readonly<Record<string, number>> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };

/** "I", "II, III": the chapter numbers a Saga line starts with (CR 715.2); null for any other label. */
function chapterNumbers(label: string | undefined): number[] | null {
  if (label === undefined) return null;
  const parts = label.split(/\s*,\s*/);
  return parts.every((p) => Object.hasOwn(ROMAN, p)) ? parts.map((p) => ROMAN[p] as number) : null;
}

/** An invented keyword's abilities, read from its definition (for every card that uses the word). */
function compileDefinition(name: string, def: string, span: Span, f: FaceCtx, modes: readonly string[] = []): AbilityIR[] {
  if (f.depth > 2) return [unread(name, span, 'keyword definitions refer to each other')];
  f.notes.push('read the keyword "' + name + '" from its explanation');
  const inner: FaceCtx = { ...f, depth: f.depth + 1 };
  const lines = normalizeText(def, { name: f.name, subtypes: f.subtypes, pool: f.pool, typos: f.typos });
  const pieces = splitAbilities(lines).pieces;
  // Bullet lines under the keyword are the modes its definition speaks of ("Choose one ...").
  const out = pieces.flatMap((p, k) => compilePiece({ ...p, reminders: [], modes: k === 0 && modes.length > 0 ? [...modes] : p.modes }, inner));
  return out.map((a) => ({ ...a, span, why: a.why ? 'keyword ' + name + ': ' + a.why : 'keyword ' + name }));
}

/**
 * An action word a line explains as it uses it: "When ~ enters, loot. (Draw a card, then discard a
 * card. ...)" or "(To loot, draw a card ...)". Only a word the engine has no reading for, and only
 * when its explanation reads whole.
 */
function explainedAction(text: string, reminders: readonly string[], book: KeywordBook): { word: string; def: string } | null {
  if (reminders.length === 0 || text.trim().split(/\s+/).length < 2) return null;
  const said = /^to ([a-z][a-z'-]+),/i.exec(reminders[0] ?? '')?.[1] ?? /([A-Za-z][A-Za-z'-]{2,})[.,]?\s*$/.exec(text)?.[1];
  const word = said?.toLowerCase();
  if (word === undefined || Object.hasOwn(book, word) || KEYWORD_NAMES.includes(word) || RULES_WORDS.has(word)) return null;
  const def = reminders.join(' ');
  if (!effectBody(word, lex(word), PLAIN_CTX_FOR_LEARNING).steps.every((s) => s.op === 'manual')) return null;
  return readAction(def, word, PLAIN_CTX_FOR_LEARNING) === null ? null : { word, def };
}

/** The instructions of each invented keyword action, by book: read once, null when the explanation is no plain effect. */
const ACTIONS = new WeakMap<KeywordBook, Map<string, StepIR[] | null>>();

/** What an action word's explanation says to do ("Draw a card, then discard a card. If ..."); null when it does not read whole. */
function readAction(def: string, word: string, c: ParseCtx): StepIR[] | null {
  const own = def.replace(new RegExp('^to ' + word + ',\\s*', 'i'), '');
  const text = splitAbilities(normalizeText(own, { name: '', subtypes: [] })).pieces.map((p) => p.text.replace(/[.,;]?\s*$/, '.')).join(' ');
  const steps = effectBody(text, lex(text), c).steps;
  return steps.length === 0 || JSON.stringify(steps).includes('"op":"manual"') ? null : steps;
}

function actionSteps(f: FaceCtx, word: string): StepIR[] | null {
  if (f.depth > 2 || !Object.hasOwn(f.book, word)) return null;
  let known = ACTIONS.get(f.book);
  if (!known) { known = new Map(); ACTIONS.set(f.book, known); }
  if (!known.has(word)) {
    // Set first: an explanation that uses its own word reads as nothing.
    known.set(word, null);
    known.set(word, readAction(f.book[word] as string, word, { ownSubtypes: f.pool, compileQuoted: () => [] }));
  }
  return known.get(word) ?? null;
}

function parseCtxFor(f: FaceCtx): ParseCtx {
  return {
    ownSubtypes: f.allSubtypes,
    names: f.names,
    ...(f.links ? { links: f.links } : {}),
    action: (word: string): StepIR[] | null => actionSteps(f, word),
    compileQuoted: (text: string): AbilityIR[] => {
      if (f.depth > 2) return [];
      const inner: FaceCtx = { ...f, depth: f.depth + 1, isSpell: false };
      // A quotation within the quotation stands in single marks ("a token with flying and '{R}: ...'").
      const inside = text.replace(/(^|\s)'(?=[A-Z{])([^']*(?:'[a-z][^']*)*)'(?=$|[\s.,])/g, '$1"$2"');
      const lines = normalizeText(inside, { name: f.name, subtypes: f.subtypes, pool: f.pool, typos: f.typos });
      return splitAbilities(lines).pieces.flatMap((p) => compilePiece(p, inner)).map((a) => ({ ...a, span: { line: 0, from: 0, to: text.length, text } }));
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------------

function typosFrom(file: OverrideFile | null | undefined): TypoRule[] {
  return Object.entries(file?.typos ?? {}).map(([find, replace]) => ({ kind: 'word' as const, find, replace, why: 'override' }));
}

/** One face of a card, read. */
/** How many target slots these instructions use. */
function targetsIn(steps: readonly StepIR[]): number {
  let n = 0;
  JSON.stringify(steps, (_k, v: unknown) => {
    const r = v as { t?: unknown; i?: unknown } | null;
    if (r && typeof r === 'object' && r.t === 'target' && typeof r.i === 'number') n = Math.max(n, r.i + 1);
    return v;
  });
  return n;
}

/**
 * A split card with fuse (CR 702.102, 709), as one spell that chooses one or both of its halves,
 * each with its own cost. Null when either half was not read whole: the card is then read as it
 * stands, and played by hand. Each half is read with the lines of the other left empty, so that a
 * line has the number it has on the card: the override file speaks of lines by it, and so do the notes.
 */
function fused(card: Card, file: OverrideFile | null | undefined, opts: CompileOptions): { abilities: AbilityIR[]; notes: string[] } | null {
  if (card.layout !== 'split' || !/^fuse\b/im.test(card.text)) return null;
  const printed = card.text.split(/\r?\n/);
  let half = 0;
  const halfOf = printed.map((l) => (/^-{3,}\s*$/.test(l) ? (half++, null) : /^fuse\b/i.test(l) ? null : half));
  const texts = Array.from({ length: half + 1 }, (_, h) => printed.map((l, k) => (halfOf[k] === h ? l : '')).join('\n'));
  const costs = card.manaCost.split('//').map((c) => parseManaCost(c.trim()));
  if (texts.length !== 2 || costs.length !== 2) return null;
  const modes: EffectIR[] = [];
  const notes: string[] = [];
  for (const text of texts) {
    const { abilities: read, notes: said } = compileFace({ ...card, layout: 'normal', text }, file, opts);
    if (read.length === 0 || read.some((a) => a.kind !== 'spell' || a.conf !== 'understood')) return null;
    const steps = read.flatMap((a) => (a.kind === 'spell' ? a.effect.steps : []));
    modes.push({ steps: shiftTargets(steps, targetsIn(modes[0]?.steps ?? [])) });
    notes.push(...said);
  }
  const abilities: AbilityIR[] = [{
    kind: 'spell', conf: 'understood', span: { line: 0, from: 0, to: card.text.length, text: card.text },
    effect: { steps: [{ op: 'modal', min: 1, max: 2, modes, costs: costs.map((mana) => (mana ? { mana, parts: [] } : null)), halves: true }] },
  }];
  return { abilities, notes: [...new Set(notes)] };
}

/**
 * A modal spell with entwine (CR 702.42a): the cost for all its modes is kept with the modes. Read only where all is one
 * more than the number said, so that no number between them could be chosen; else the line is left to the players.
 */
function withEntwine<F extends CompiledFace>(face: F): F {
  const line = face.abilities.find((a) => a.kind === 'keyword' && a.kw === 'entwine');
  if (line?.kind !== 'keyword' || !line.cost) return face;
  const cost = line.cost;
  const fits = (s: StepIR | undefined): boolean => s?.op === 'modal' && s.min === s.max && s.modes.length === s.max + 1 && !s.costs && !s.maxIf && !s.random && !s.orNone;
  if (!face.abilities.some((a) => a.kind === 'spell' && fits(a.effect.steps[0]))) {
    const abilities = face.abilities.map((a) => (a === line ? unread(line.span.text, line.span, 'entwine of modes that were not read') : a));
    return { ...face, abilities, summary: 'none' as Confidence };
  }
  return { ...face, abilities: face.abilities.map((a) => (a.kind === 'spell' && fits(a.effect.steps[0]) ? { ...a, effect: { ...a.effect, steps: a.effect.steps.map((s, i) => (i === 0 && s.op === 'modal' ? { ...s, entwine: cost } : s)) } } : a)) };
}

/** Madness on a land: it would be played, not cast (CR 305.9), and what the players mean by that is theirs to do. */
function landsHaveNoMadness<F extends CompiledFace>(face: F, typeLine: string): F {
  const mad = (a: AbilityIR): boolean => a.kind === 'keyword' && (a.kw === 'madness' || a.kw === 'miracle');
  if (!/\bland\b/i.test(typeLine) || !face.abilities.some(mad)) return face;
  return { ...face, abilities: face.abilities.map((a) => (mad(a) ? unread(a.span.text, a.span, 'madness on a land') : a)), summary: 'none' as Confidence };
}

/** Mayhem with no cost is the playing of a land (CR 702.187c): on anything else it says nothing the rules know. */
function mayhemOfLands<F extends CompiledFace>(face: F, typeLine: string): F {
  const bare = (a: AbilityIR): boolean => a.kind === 'keyword' && a.kw === 'mayhem' && a.cost === undefined;
  if (/\bland\b/i.test(typeLine) || !face.abilities.some(bare)) return face;
  return { ...face, abilities: face.abilities.map((a) => (bare(a) ? unread(a.span.text, a.span, 'mayhem with no cost on a card that is no land') : a)), summary: 'none' as Confidence };
}

const OVERLOAD_LINE = /^overload\b/i;

/**
 * A spell with overload (CR 702.96a): its text is read a second time with "each" for "target", which
 * is what it does when that cost was paid. A text that does not read whole that way leaves the
 * overload line by hand, and the spell itself as it reads. So is the text of a card with splice, which
 * an overloaded spell may have as well (CR 702.47b); one that does not read that way is only not spliced onto such a spell (splice.ts).
 */
function withOverload(face: CompiledFace & { notes: string[] }, card: Card, file: OverrideFile | null | undefined, opts: CompileOptions): CompiledFace & { notes: string[] } {
  const at = face.abilities.findIndex((a) => a.kind === 'keyword' && a.kw === 'overload' && a.conf === 'understood');
  const splices = at < 0 && face.abilities.some((a) => a.kind === 'keyword' && a.kw === 'splice' && a.conf === 'understood') && /"t":"target"/.test(JSON.stringify(face.abilities));
  if (at < 0 && !splices) return face;
  const text = card.text.split(/\r?\n/).map((l) => (OVERLOAD_LINE.test(l) ? '' : l.replace(/\btarget\b/g, 'each').replace(/\bTarget\b/g, 'Each'))).join('\n');
  const each = compileFace({ ...card, text }, file, opts).abilities;
  const own = face.abilities.filter((a) => a.kind === 'spell');
  const line = face.abilities[at] as AbilityIR;
  if (own.length === 0 || each.length !== face.abilities.length - (splices ? 0 : 1) || each.some((a) => a.conf !== 'understood') || each.filter((a) => a.kind === 'spell').length !== own.length || /"t":"target"/.test(JSON.stringify(each))) {
    if (splices) return face;
    const abilities = face.abilities.map((a, i) => (i === at ? unread(line.span.text, line.span, 'the text with "each" for "target" was not read') : a));
    return { ...face, abilities, summary: abilities.reduce<Confidence>((acc, a) => minConfidence(acc, a.conf), 'understood') };
  }
  // "Exile each ... card. Copy it. You may cast the copy": any number of the copies, each once (CR 707.12).
  const effects = each.flatMap((a) => (a.kind === 'spell' ? [{ ...a.effect, steps: a.effect.steps.map((s) => (s.op === 'castNow' && s.copy && !s.random ? { ...s, any: true as const } : s)) }] : []));
  return { ...face, abilities: face.abilities.map((a) => (a.kind === 'spell' ? { ...a, overload: effects[own.indexOf(a)] as EffectIR } : a)) };
}

/** The text of a card without its line of that keyword. */
const withoutLine = (text: string, kw: string): string => text.split('\n').filter((l) => !new RegExp('^' + kw + '\\b', 'i').test(l)).join('\n');

/** What a spell cast for its awaken cost does as well (CR 702.113a). */
const awakens = (n: string): string => 'Put ' + (Number(n) === 1 ? 'a +1/+1 counter' : n + ' +1/+1 counters') + ' on target land you control and it becomes a 0/0 Elemental creature with haste in addition to its other types.';

/**
 * Cleave (CR 702.148) and awaken (CR 702.113) are alternative costs that change what the spell does:
 * the card is read twice, as printed and with its text changed (the words in square brackets left out;
 * the land that wakes said last). The second reading's instructions are kept beside the first, marked
 * for that cost. Unless both read whole, the keyword is left to the players, so the cost is never
 * offered for half a reading.
 */
function castTwoWays(card: Card, file: OverrideFile | null | undefined, opts: CompileOptions): (CompiledFace & { notes: string[] }) | null {
  const awaken = /^awaken (\d+) *[\u2014-]/im.exec(card.text)?.[1];
  const way = /^cleave\b/im.test(card.text) ? 'cleave' : awaken !== undefined ? 'awaken' : null;
  if (way === null) return null;
  const rest = withoutLine(card.text, way);
  const printed = way === 'cleave' ? card.text.replace(/[[\]]/g, '') : card.text;
  const other = way === 'cleave' ? rest.replace(/\s*\[[^\]]*\]/g, '') : rest + '\n' + awakens(awaken as string);
  const base = compileFace({ ...card, text: printed }, file, { ...opts, asWay: true });
  const second = compileFace({ ...card, text: other }, file, { ...opts, asWay: true });
  const added = second.abilities.flatMap((a): AbilityIR[] => (a.kind === 'spell' ? [{ ...a, way }] : []));
  const whole = added.length > 0 && second.summary === 'understood' && second.abilities.every((a) => a.kind !== 'unread');
  const abilities = whole ? [...base.abilities, ...added]
    : base.abilities.map((a) => (a.kind === 'keyword' && a.kw === way ? unread(a.span.text, a.span, 'the changed text did not read') : a));
  return { abilities, summary: whole ? base.summary : minConfidence(base.summary, 'none'), notes: base.notes };
}

/** On a card that forages, exiling three cards from your graveyard or sacrificing a Food as a cost is that (CR 701.61a): marked, for "whenever you forage". */
function foraging(abilities: readonly AbilityIR[]): AbilityIR[] {
  const pays = (p: { k?: string; n?: unknown; what?: { t?: string; filter?: ObjectFilter } }): boolean => p.what?.t === 'choose' && ((p.k === 'exile' && p.n === 3 && p.what.filter?.zone === 'graveyard') || (p.k === 'sacrifice' && p.n === 1 && p.what.filter?.subtypes?.join() === 'Food'));
  const mark = (v: unknown): unknown => (Array.isArray(v) ? v.map(mark) : v === null || typeof v !== 'object' ? v
    : Object.fromEntries([...Object.entries(v).map(([k, x]) => [k, mark(x)] as const), ...(pays(v) ? [['forage', true] as const] : [])]));
  return abilities.map((a) => mark(a) as AbilityIR);
}

export function compileFace(printed: Card, file?: OverrideFile | null, opts: CompileOptions = {}): CompiledFace & { notes: string[] } {
  const card = applyCharOverrides(printed, file);
  const twice = opts.asWay ? null : castTwoWays(card, file, opts);
  if (twice) return twice;
  const face = mayhemOfLands(landsHaveNoMadness(withEntwine(inOtherWords(compileFaceAsPrinted(card, file, opts), card, file, opts)), card.typeLine), card.typeLine);
  const done = /\bforag(?:e|ing)\b/i.test(card.text) ? { ...face, abilities: foraging(face.abilities) } : face;
  return /^(?:overload|splice)\b/im.test(card.text) ? withOverload(done, card, file, opts) : done;
}

/** Whether it speaks of the mana spent on a spell outside a "whenever you cast a spell" it hands to something: an emblem (CR 114.2) or a permanent; that one was held to it by itself. */
function ownCastMana(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false;
  if ('bound' in v && v.bound === 'castMana') return true;
  return Object.entries(v).some(([k, x]) => (k === 'abilities' && Array.isArray(x) ? x.some((a: AbilityIR) => !(a.kind === 'triggered' && a.when.ev === 'cast' && !a.when.or && !a.when.oneOrMore) && ownCastMana(a)) : ownCastMana(x)));
}

/** The face read once more in the words the reader knows (sameWords.ts), when that understands more of it; never a card somebody wrote an override for, whose lines are known by their numbers. */
function inOtherWords(face: CompiledFace & { notes: string[] }, card: Card, file: OverrideFile | null | undefined, opts: CompileOptions): CompiledFace & { notes: string[] } {
  const unknown = (f: CompiledFace): number => f.abilities.filter((a) => a.conf !== 'understood').length;
  if (unknown(face) === 0 || cardOverride(file, opts.as ?? card.name)) return face;
  let best = face;
  const seen = new Set([card.text]);
  // Then also with "~" for its own name, which is how those words speak of the card itself.
  for (const said of [card.text, selfSaid(card)]) {
    const text = inKnownWords({ ...card, text: said });
    if (text === said || seen.has(text) || unknown(best) === 0) continue;
    seen.add(text);
    const other = compileFaceAsPrinted({ ...card, text }, file, opts);
    if (unknown(other) < unknown(best)) best = other;
  }
  return best;
}

/** "Create Frame, a legendary ... token" on Frame Core: the name the text itself gives, its own whole name or the short one (CR 111.4). */
function calledInText(card: Card): string {
  const short = card.name.split(card.name.includes(',') ? ',' : ' ')[0] ?? card.name;
  const creates = (name: string): boolean => card.text.toLowerCase().includes('create ' + name.toLowerCase() + ', a');
  return !creates(card.name) && creates(short) ? short : card.name;
}

/**
 * "Creatures you control named ~", "a card named ~", "cards not named ~": anything with the name printed there,
 * whatever the object that has the ability is called by then (CR 201.2, 201.5): a copy of it may have another
 * name (CR 707.9b). A text read alone has no name to put there, and is held to its source's.
 */
function namedAsPrinted<T>(v: T, name: string, called = name): T {
  if (name === '~' || typeof v !== 'object' || v === null) return v;
  if (Array.isArray(v)) return v.map((x) => namedAsPrinted(x, name, called)) as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => (k === 'namedAsSelf' ? ['name', name] : k === 'notSelfName' ? [k, name] : k === 'name' && x === '~' ? [k, called] : [k, namedAsPrinted(x, name, called)]))) as T;
}

function compileFaceAsPrinted(printed: Card, file: OverrideFile | null | undefined, opts: CompileOptions): CompiledFace & { notes: string[] } {
  // A corrected type line changes how the text reads (a spell's text is its effect), CR 205.
  const card = applyCharOverrides(printed, file);
  const halves = fused(card, file, opts);
  if (halves) return { ...halves, summary: 'understood' };
  const tl = parseTypeLine(card.typeLine, card.mainType);
  const book: KeywordBook = { ...lowerKeys(file?.keywords ?? {}), ...(opts.keywords ?? {}) };
  const pool = opts.subtypes ?? poolSubtypes(opts.keywords);
  const f: FaceCtx = {
    name: card.name, isSpell: tl.types.includes('instant') || tl.types.includes('sorcery'), subtypes: tl.subtypes,
    pool, allSubtypes: [...tl.subtypes, ...pool],
    names: opts.names ?? poolNames(opts.keywords),
    book, typos: typosFrom(file), notes: [], depth: 0, links: linkWords(card.text),
  };
  const over: CardOverride | undefined = cardOverride(file, opts.as ?? card.name);
  const lines = normalizeText(card.text, { name: card.name, subtypes: tl.subtypes, pool, typos: f.typos });
  const ignored = new Set(over?.ignore ?? []);
  // A line that asks for a choice of modes is never left out: without it every mode under it would
  // read as an instruction of its own and all of them would be carried out (CR 700.2).
  const header = (l: { line: number; text: string }): boolean => ignored.has(l.line) && MODE_HEADER.test(l.text);
  for (const l of lines) if (header(l)) f.notes.push('line ' + l.line + ' asks for a choice of modes and cannot be left out');
  const kept = lines.filter((l) => !ignored.has(l.line) || header(l));
  const { pieces: sentences, flavour } = splitAbilities(kept, { spell: f.isSpell });
  // Sentences split off one printed line are abilities of their own only when each reads as one.
  // When one of them reads as nothing, the line is one text again, read whole or left by hand (the rule in finish).
  const split: Piece[] = [];
  for (let i = 0; i < sentences.length; i++) {
    const p = sentences[i] as Piece;
    const group = p.parts !== undefined && p.parts > 1 ? sentences.slice(i, i + p.parts) : [p];
    i += group.length - 1;
    let apart = group.length === 1 || over?.lines?.[String(p.line)] !== undefined;
    if (!apart) {
      try { apart = group.every((q) => compilePiece(q, { ...f, notes: [], book: { ...f.book } }).every((a) => a.kind !== 'unread')); } catch { apart = false; }
    }
    if (apart) split.push(...group);
    else {
      // The modes under the line were gathered by its last sentence (split.ts): they stay with the line.
      const { parts: _p, whole, sentence: _s, ...rest } = p;
      const last = group[group.length - 1] as Piece;
      const { line: _l, text: _t, reminders: _r, label: _b, notes: _n, parts: _q, whole: _w, sentence: _e, ...under } = last;
      split.push({ ...rest, ...under, text: whole ?? p.text, reminders: group.flatMap((q) => q.reminders), notes: group.flatMap((q) => q.notes) });
    }
  }
  // Anchor words written as bullets under their header become lines of their own (enterChoice.ts).
  const { pieces, offered } = f.isSpell ? { pieces: split, offered: [] } : expandAnchors(split);
  for (const l of lines) f.notes.push(...l.notes);
  if (flavour.length > 0) f.notes.push('flavour text on line ' + flavour.join(', ') + ' left out');
  const abilities: AbilityIR[] = [];
  const rewritten = new Set<number>();
  /** The piece before, when it gave exactly one triggered or activated ability (the last of abilities). */
  let open: Piece | null = null;
  /** On an instant or sorcery: the piece before, when it gave exactly one instruction list read whole. */
  let openSpell: Piece | null = null;
  /** A Class (CR 716): the level whose abilities the lines now read belong to. */
  let level = 1;
  /** A station card (CR 722): the number of the station symbol the lines now read stand beside, and from how many counters it is a creature. */
  let station: ConditionIR | null = null;
  const leveler = !f.isSpell && over === undefined && pieces.some((p) => /^level up\b/i.test(p.text));
  const symbols = pieces.flatMap((p) => { const m = STATION_SYMBOL.exec(p.text); return m ? [Number(m[1])] : []; });
  // The power and toughness box is beside the symbol the reminder text names; without reminder text, beside the last.
  const said = pieces.flatMap((p) => p.reminders).map((r) => /artifact creature at (\d+)\+/i.exec(r)?.[1]).find((n) => n !== undefined);
  const creatureAt = card.pt === undefined || card.pt === '' || tl.types.includes('creature') || symbols.length === 0 ? null : said !== undefined ? Number(said) : Math.max(...symbols);
  for (const printedPiece of pieces) {
    const symbol = f.isSpell ? null : STATION_SYMBOL.exec(printedPiece.text);
    const fast = f.isSpell ? null : MAX_SPEED_LINE.exec(printedPiece.text);
    const p: Piece = symbol ? { ...printedPiece, text: symbol[2] as string } : fast ? { ...printedPiece, text: fast[1] as string } : printedPiece;
    const solve = f.isSpell ? null : TO_SOLVE.exec(printedPiece.text);
    const solved = f.isSpell || solve ? null : SOLVED_LINE.exec(printedPiece.text);
    if (solve || solved) {
      const held: Piece = { ...printedPiece, text: solve ? toSolve(solve[1] as string) : solved?.[1] as string };
      const read = compilePiece(held, f).map((x) => ({ ...x, span: spanOf(printedPiece) }));
      abilities.push(...read.map((x) => (solve ? notYetSolved(x) : stationed(x, isSolved))));
      open = null;
      continue;
    }
    if (fast) {
      try {
        abilities.push(...compilePiece(p, f).map((x) => stationed({ ...x, span: spanOf(printedPiece) }, atMaxSpeed)));
      } catch (e) {
        abilities.push(unread(printedPiece.text, spanOf(printedPiece), 'compiler error: ' + (e instanceof Error ? e.message : String(e))));
      }
      open = null;
      continue;
    }
    if (symbol) {
      station = charged(Number(symbol[1]));
      open = null;
      if (Number(symbol[1]) === creatureAt) abilities.push(stationCreature(creatureAt, spanOf(p)));
    }
    // A leveler card (CR 711): what is printed under a level symbol is had only with that many level counters.
    const symbolLine: RegExpExecArray | null = leveler ? LEVEL_SYMBOL.exec(printedPiece.text) : null;
    if (symbolLine) { station = levelled(Number(symbolLine[1]), symbolLine[2] === undefined ? null : Number(symbolLine[2])); open = null; continue; }
    const box: RegExpExecArray | null = leveler && station !== null ? SIZE_BOX.exec(printedPiece.text) : null;
    if (box && station !== null) { abilities.push(levelSize(station, Number(box[1]), Number(box[2]), spanOf(p))); continue; }
    const lo = over?.lines?.[String(p.line)];
    const next = !lo && f.subtypes.includes('Class') ? /^((?:\{[^}]+\})+): level ([23])\.?$/i.exec(p.text) : null;
    if (next && Number(next[2]) === level + 1) {
      // "{2}{G}: Level 2": an ability, only as a sorcery and only at the level below (CR 716.2a).
      const [made] = compilePiece({ ...p, text: next[1] + ': You gain 1 life.' }, f);
      if (made?.kind === 'activated') {
        level += 1;
        const has = (n: number): ConditionIR => ({ c: 'is', what: { t: 'self' }, filter: { designation: ('level' + n) as Designation } });
        abilities.push({ ...made, timing: 'sorcery', cond: level === 2 ? { c: 'not', cond: has(2) } : { c: 'all', conds: [has(2), { c: 'not', cond: has(3) }] }, effect: { steps: [{ op: 'designate', what: { t: 'self' }, as: ('level' + level) as Designation }] }, span: spanOf(p) });
        open = null;
        continue;
      }
    }
    // A line the override rewrites is read once, however many abilities the printed line held.
    if (lo) {
      if (rewritten.has(p.line)) continue;
      rewritten.add(p.line);
    }
    try {
      // (A line under an anchor word is not an ability that simply applies: anchors.ts.)
      // ("As ~ enters, choose ..." is read by enterChoice.ts, which also says what a line under an anchor word is.)
      const made = (lo || f.isSpell ? null : enterChoiceLine(p, spanOf(p), offered)) ?? anchoredTo(lo ? compilePiece(p, f, lo) : chosenSentences(p, (q) => compilePiece(q, f)), p.label, offered, card.text).map((a) => ofGiver(a, p.raw, f.name) ?? unread(p.text, spanOf(p), 'the ability it gives names the card that gives it'));
      // On a permanent each line is an ability of its own (CR 113.2c). A line that reads as none,
      // and that begins "Then" or speaks of "that creature" without saying which, goes on from the
      // triggered or activated ability on the line above (CR 608.2c), whatever comes of reading
      // the two together; any other line is left as it was read.
      // (A line that starts as a trigger or has a cost is an ability of its own even when nothing reads it.)
      const ownAbility = /^(?:when|whenever|at the beginning of|as long as)\b/i.test(p.text) || colonAt(lex(p.text)) > 0;
      if (!f.isSpell && !lo && open && made.length === 1 && made[0]?.kind === 'unread' && p.modes.length === 0 && !ownAbility && continues(p.text)) {
        const both: Piece = { ...open, text: open.text.replace(/[.;,]?\s*$/, '.') + ' ' + p.text, raw: open.raw + '\n' + p.raw, reminders: [...open.reminders, ...p.reminders], notes: [] };
        const joined = compilePiece(both, f);
        const one = joined.length === 1 ? joined[0] : undefined;
        if (one && (one.kind === 'triggered' || one.kind === 'activated')) {
          abilities[abilities.length - 1] = one;
          open = both;
          continue;
        }
      }
      // On an instant or sorcery the lines are followed in order as one text (CR 608.2c). A line
      // "If ..., ... instead" (or "... instead if ...", or what is done with "those lands") that reads as nothing alone changes the instruction on the line above:
      // the two are read as one text, and kept only when that reads whole.
      if (f.isSpell && !lo && openSpell && made.length === 1 && made[0] && (made[0].kind === 'unread' || made[0].conf === 'none') && p.modes.length === 0 && goesOnFrom(openSpell.text, p.text) !== null) {
        const both: Piece = { ...openSpell, text: openSpell.text.replace(/[.;,]?\s*$/, '.') + ' ' + (goesOnFrom(openSpell.text, p.text) as string), raw: openSpell.raw + '\n' + p.raw, reminders: [...openSpell.reminders, ...p.reminders], notes: [] };
        const joined = compilePiece(both, f);
        const one = joined.length === 1 ? joined[0] : undefined;
        if (one && one.kind === 'spell' && one.conf === 'understood' && readWholeOrByHand(one)) {
          abilities[abilities.length - 1] = one;
          openSpell = null;
          continue;
        }
      }
      if (station !== null) { const n = station; abilities.push(...made.map((x) => stationed(x, n))); continue; }
      abilities.push(...(level === 1 ? made : made.map((x) => atLevel(x, level))));
      const only = made.length === 1 ? made[0] : undefined;
      openSpell = f.isSpell && !lo && only && only.kind === 'spell' && only.conf === 'understood' && p.modes.length === 0 ? p : null;
      open = !lo && only && (only.kind === 'triggered' || only.kind === 'activated') && p.modes.length === 0 ? p : null;
    } catch (e) {
      // The compiler must never take a card down with it: anything unexpected is read by hand.
      abilities.push(unread(p.text, spanOf(p), 'compiler error: ' + (e instanceof Error ? e.message : String(e))));
      open = null;
      openSpell = null;
    }
  }
  // What speaks of a choice made as the card enters is kept only where that choice is made and followed (enterChoice.ts).
  const settled = settleChoices(markPuts(abilities));
  const whichX = (a: AbilityIR): AbilityIR => byHand(a as AbilityBody, a.span, ['which X is meant'], false);
  // Abilities of one card that speak of each other's exiles and choices (CR 607.2; links.ts).
  // "Enchant player" where the card means a creature by it stays unread (settleDesignations.ts).
  const linked = settleBackup(settleEnchantPlayer(settleFlips(linkFace(settleCastX(settleLinkedX(settled, whichX), opts.castX !== false || opts.asWay === true, whichX)), card)), (a) => unread(a.span.text, a.span, 'backup: an ability printed below is not read'));
  // The guard on the rule in finish: whatever the passes above made of an ability, one with unread words runs nothing.
  const paid = linked.some((a) => a.kind === 'static' && a.mods.some((m) => 'rule' in m && m.rule.k === 'additionalCost' && [m.rule.cost, m.rule.or, m.rule.orToo].some(sacrificeIn)));
  const spellCosts = linked.flatMap((a) => (a.kind === 'static' ? a.mods : [])).flatMap((m) => ('rule' in m && m.rule.k === 'additionalCost' ? [m.rule.cost, m.rule.or, m.rule.orToo].filter((x): x is CostIR => x !== undefined) : []));
  const guarded = linked.map((a) => (readWholeOrByHand(a) ? a : unread(a.span.text, a.span, 'reader guard: instructions beside words that were not read')))
    .map((a) => (paidUnsaid(a, spellCosts) ? unread(a.span.text, a.span, 'which card or permanent given up is meant') : a))
    .map((a) => (whichSacrificed(a, paid) ? unread(a.span.text, a.span, 'which sacrifice "the sacrificed" speaks of') : a))
    // (The noun of "that creature" is a note of the reader's: no finished ability carries it, settleThat.ts.)
    .map((a) => (JSON.stringify(a).includes('"noun":') ? withoutNouns(a) as AbilityIR : a));
  // The lines of an instant or sorcery are one effect (CR 608.2c), and each was read by itself with its
  // targets counted from 0: those of a later line come after those of the lines above (CR 601.2c).
  let used = 0;
  guarded.forEach((a, i) => {
    if (a.kind !== 'spell') return;
    const own = targetsIn(a.effect.steps);
    if (used > 0 && own > 0) guarded[i] = { ...a, effect: { ...a.effect, steps: shiftTargets(a.effect.steps, used) } };
    used += own;
  });
  const summary = guarded.reduce<Confidence>((acc, a) => minConfidence(acc, a.conf), 'understood');
  return { abilities: guarded.map((a) => namedAsPrinted(a, card.name, calledInText(card))), summary, notes: [...new Set(f.notes)] };
}

/** "If this did not put it there": what the ability's moves put onto the battlefield is marked. */
function markPuts(abilities: AbilityIR[]): AbilityIR[] {
  return abilities.map((a) => (a.kind === 'triggered' && JSON.stringify(a.ifCond ?? null).includes('"notPutByMe"')
    ? JSON.parse(JSON.stringify(a).split('"op":"move",').join('"op":"move","markSource":true,')) as AbilityIR : a));
}

function lowerKeys(r: Record<string, string>): KeywordBook {
  const out: KeywordBook = {};
  for (const [k, v] of Object.entries(r)) out[k.trim().toLowerCase()] = v;
  return out;
}

/**
 * Compiles a card (its front face; a Cockatrice back face is its own card entry, pass it as back
 * to read both). Pure: the same card, overrides and options give the same result.
 */
export function compileCard(card: Card, overrides?: OverrideFile | null, opts: CompileOptions & { back?: Card } = {}): CompiledCard {
  // A split, adventurer, omen or preparation card is read as its two parts (halves.ts); the override file knows it by its whole name.
  const two = opts.back ? null : halvesOf(applyCharOverrides(card, overrides));
  const castX = (c: Card, other?: Card): boolean => /x/i.test(c.manaCost + (other?.manaCost ?? '')) || /\{X\}/.test(other?.text ?? '');
  const faces = two ? two.halves.map((h) => compileFace(h, overrides, { ...opts, as: card.name, castX: castX(h) })) : [compileFace(card, overrides, { ...opts, castX: castX(card, opts.back) })];
  if (opts.back) faces.push(compileFace(opts.back, overrides, { ...opts, castX: castX(opts.back, card) }));
  return {
    def: defKey(opts.owner ?? 'builtin', card.name),
    compilerVersion: COMPILER_VERSION,
    faces: faces.map(({ abilities, summary }) => ({ abilities, summary })),
    notes: [...new Set(faces.flatMap((x) => x.notes))],
  };
}

/** Compiles many cards, learning invented keywords from all of them first. */
export function compileCards(cards: readonly Card[], overrides?: OverrideFile | null, opts: CompileOptions = {}): CompiledCard[] {
  const book = learnKeywords(cards, { ...lowerKeys(overrides?.keywords ?? {}), ...(opts.keywords ?? {}) });
  return cards.map((card) => compileCard(card, overrides, { ...opts, keywords: book, subtypes: opts.subtypes ?? learnSubtypes(cards), names: opts.names ?? learnNames(cards) }));
}

/** Reads text alone, as abilities of a nameless permanent ("~" is the card): tests and explain. */
export function compileText(text: string, opts: { isSpell?: boolean; subtypes?: string[]; keywords?: KeywordBook; names?: readonly string[] } = {}): AbilityIR[] {
  const card: Card = {
    name: '~', text, typeLine: opts.isSpell ? 'Instant' : 'Creature' + (opts.subtypes?.length ? ' — ' + opts.subtypes.join(' ') : ''),
    mainType: opts.isSpell ? 'Instant' : 'Creature', manaCost: '', cmc: 0, colors: [], colorIdentity: [], layout: 'normal',
    side: 'front', isToken: false, related: [], printings: [],
  };
  return compileFace(card, null, { ...(opts.keywords ? { keywords: opts.keywords } : {}), ...(opts.names ? { names: opts.names } : {}) }).abilities;
}

/** "The amount of mana spent to cast that spell", after "counter target spell": remembered as it is countered (CR 608.2h). */
function manaOfCountered(body: AbilityBody): AbilityBody {
  if (!('effect' in body) || !JSON.stringify(body.effect).includes('"bound":"castMana"') || (body.kind === 'triggered' && body.when.ev === 'cast')) return body;
  const [first, ...rest] = body.effect.steps;
  if (first?.op !== 'counter' || first.what.t !== 'target' || first.what.req.max !== 1 || rest.some((x) => x.op === 'counter')) return body;
  return { ...body, effect: { ...body.effect, steps: [{ ...first, tellMana: true }, ...rest] } };
}
