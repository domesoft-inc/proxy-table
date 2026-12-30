// The card-text compiler (docs/RULES-ENGINE.md section 3.2, step 6): card text to ability IR.
//
// compileCard is pure and versioned. Each ability's confidence is computed from what was read,
// never assumed (section 3.1): a manual step or an unread cost part makes it 'partial'; a target
// phrase that was not understood makes it 'none' (targets are never guessed); a line nothing
// reads is an 'unread' ability with its words kept.
import { settleThat, strip as withoutNouns } from './settleThat.js';
import { anchoredTo, chosenSentences, enterChoiceLine, expandAnchors, settleChoices } from './enterChoice.js';
import type { Card } from '@proxytable/shared';
import { parseManaCost } from '@proxytable/shared';
import type { AbilityIR, CompiledCard, CompiledFace, ConditionIR, Confidence, CostIR, CostPart, Designation, EffectIR, PlayerRef, Quantity, Ref, RuleModIR, Span, StepIR, TargetReq } from '../ir.js';
import type { ManaType } from '../state.js';
import { minConfidence } from '../ir.js';
import { defKey } from '../library.js';
import type { Seat } from '../state.js';
import { parseTypeLine } from '../typeLine.js';
import type { CardOverride, LineOverride, OverrideFile } from '../overrides.js';
import { applyCharOverrides, cardOverride } from '../overrides.js';
import type { Token } from './lexer.js';
import { lex, sliceText } from './lexer.js';
import { costChangeStatic } from './grammar/playerRules.js';
import type { NormContext } from './normalize.js';
import { normalizeLine, normalizeText, stripLabel } from './normalize.js';
import type { Piece } from './split.js';
import { BULLET, MODE_HEADER, continues, splitAbilities, splitKeywordList } from './split.js';
import type { TypoRule } from './typos.js';
import type { P, ParseCtx } from './grammar/kit.js';
import { alt, end, lit, many, map, opt, punct, seq, whole, word } from './grammar/kit.js';
import { cost as wholeCost, costPart, buildCost } from './grammar/cost.js';
import { CAST_NTH, THAT_TARGET, condition, ifAttached, ifCond, unless } from './grammar/condition.js';
import { effectBody } from './grammar/effect.js';
import { mendOffer, momentFirst } from './grammar/payments.js';
import { settleBecome } from './grammar/become.js';
import { settleSpent } from './grammar/spent.js';
import { settleThisWay } from './grammar/thisWay.js';
import { inferZone } from './grammar/laterTimes.js';
import { settleInstead } from './grammar/instead.js';
import { RULES_WORDS } from './grammar/vocab.js';
import { conditionText, effectText } from './explain.js';
import { numberOthers, settleMore } from './settleMore.js';
import { linkFace, linkWords } from './links.js';
import { settleAmount } from './settleAmount.js';
import { settleCast } from './settleCast.js';
import { settleExiled } from './settleExiled.js';
import { settleChance } from './settleChance.js';
import { settleTurns } from './settleTurns.js';
import type { KeywordRead } from './grammar/keyword.js';
import { keywordRead } from './grammar/keyword.js';
import { affected, entersReplacement, entersTappedUnless, spellRule, staticAbility } from './grammar/static.js';
import { namesPlayer, trigger } from './grammar/triggerEvents.js';
import { thisWayTrigger } from './grammar/casts.js';
import { spellsHaveCascade } from './grammar/copies.js';
import { ifOtherwise, takeTriggerLimit, unchosenModes } from './grammar/triggerLimits.js';
import { readSuspend } from './grammar/suspend.js';
import { KEYWORD_IDS } from '../ir.js';
import { KEYWORDS } from '../keywords.js';
import type { AbilityBody } from './templates/table.js';
import { COMPILED_TEMPLATES } from './templates/table.js';
import { betweenNon } from './grammar/filter.js';
import { playerHasAbility, stateTrigger } from './grammar/designations.js';
import { settleDesignations, settleEnchantPlayer } from './settleDesignations.js';

/**
 * Bumped whenever the same text may compile differently. fixtures.node.test.ts pins this number
 * together with a hash of what the invented fixture cards and example lines compile to, so a
 * change of reading that forgets the number fails there.
 */
export const COMPILER_VERSION = 23;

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
function poolSubtypes(book: KeywordBook | undefined): string[] {
  const hidden = book === undefined ? undefined : (book as Record<string, unknown>)[BOOK_SUBTYPES];
  return typeof hidden === 'string' ? hidden.split(',').filter((s) => s !== '') : [];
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
const TOKEN_NAMED = /\btokens? named ([A-Z][\w'’-]*(?: [A-Z][\w'’-]*)*)/g;

/** The names of these cards and of the tokens they say they make (CR 201.2, 111.4), for CompileOptions.names. */
export function learnNames(cards: readonly Card[]): string[] {
  const made = cards.flatMap((c) => [...c.text.matchAll(TOKEN_NAMED)].map((m) => m[1] as string));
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
  /** Reading one of the two texts of an overload or cleave card. */
  asWay?: true;
}

/** What one face is read with. */
interface FaceCtx {
  name: string;
  isSpell: boolean;
  subtypes: string[];
  /** Subtypes of the whole card pool, which read as subtypes in lower case too. */
  pool: readonly string[];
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

/** A keyword the engine knows, read whole ("Ward {2}"), or null. */
function readKnownKeyword(text: string, ctx: ParseCtx): KeywordRead | null {
  return whole(keywordRead)(lex(strip(text)), 0, ctx)?.v ?? null;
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
    const d = distance(t, name);
    if (d > 0 && d <= (name.length >= 10 ? 2 : 1) && best === null) best = name;
  }
  return best;
}

/** "Gloomstep", "Night Watch", "Rally 2", "Toll {2}": a line that looks like one keyword with a parameter. */
const KEYWORD_SHAPE = /^([A-Za-z][A-Za-z'-]*(?: [A-Za-z][A-Za-z'-]*){0,2})(?:\s+(\d+|X|(?:\{[^}]+\})+))?\.?$/;
const NOT_A_KEYWORD = /\b(?:you|your|target|each|draw|add|create|deal|deals|gain|gains|lose|loses|get|gets|has|have|the|a|an|of|to|from|when|whenever|at|if|may|can't|cast|tap|untap|destroy|exile|return|put|sacrifice|discard|scry|surveil|mill|investigate|proliferate|explore|connive|earthbend|airbend|waterbend|amass|populate|transform|choose|flip|equipped|enchanted)\b/i;

/**
 * CR 702 keywords the IR has no KeywordId for yet (see gaps.ts). A list naming one of them is
 * still a keyword list: the others are read, this one is left by hand.
 */
export const OTHER_KEYWORDS: readonly string[] = [
  'suspend',
  'escape', 'spectacle', 'ascend', 'fading', 'bushido', 'afflict', 'annihilator',
  'banding', 'flanking', 'evolve', 'extort', 'dethrone',
  'mentor', 'training', 'battle cry', 'provoke', 'ninjutsu', 'bestow', 'echo', 'emerge', 'entwine', 'evoke',
  'madness', 'morph', 'prowl', 'retrace', 'splice', 'surge', 'transmute', 'unearth',
  'champion', 'delve', 'affinity', 'bloodthirst', 'cipher', 'conspire', 'cumulative upkeep', 'decayed', 'disturb',
  'encore', 'enlist', 'foretell', 'haunt', 'improvise', 'jump-start', 'living weapon', 'modular', 'mutate',
  'outlast', 'phasing', 'poisonous', 'rebound', 'reconfigure', 'ripple', 'scavenge', 'split second', 'sunburst',
  'tribute', 'undaunted', 'backup', 'bargain', 'blitz', 'boast', 'casualty', 'craft', 'daybound', 'disguise',
  'exploit', 'fabricate', 'frenzy', 'graft', 'ravenous', 'compleated', 'islandwalk',
  'swampwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'landwalk', 'level up', 'aftermath', 'embalm', 'eternalize',
  'partner with', 'hexproof from', 'offspring', 'gift', 'impending', 'saddle', 'plot', 'freerunning', 'discover',
];

/** A CR keyword without a KeywordId: its name, or null. */
export function otherKeyword(text: string): string | null {
  const t = strip(text).toLowerCase();
  for (const k of OTHER_KEYWORDS) if (t === k || t.startsWith(k + ' ') || t.startsWith(k + '—') || t.startsWith(k + '-')) return k;
  return null;
}

/** The name of an invented keyword on this line, or null. */
export function inventedKeywordName(text: string): { name: string; param?: string } | null {
  const m = KEYWORD_SHAPE.exec(strip(text));
  if (!m || NOT_A_KEYWORD.test(m[1] as string)) return null;
  // "Suspend- {2}": a hyphen typed after the name is no part of it.
  const name = (m[1] as string).toLowerCase().replace(/-+$/, '');
  if (KEYWORD_NAMES.includes(name)) return null;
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
  for (const card of cards) {
    const tl = parseTypeLine(card.typeLine, card.mainType);
    const ctx: NormContext = { name: card.name, subtypes: tl.subtypes };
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
    else if (s.op === 'delayed') steps(s.body);
    else if (s.op === 'pay') { if (s.then) steps(s.then); if (s.otherwise) steps(s.otherwise); for (const p of s.cost.parts) if (p.k === 'unread') out.push(p.text); }
    else if (s.op === 'if') { if (s.cond.c === 'manual') out.push(s.cond.text); steps(s.then); if (s.otherwise) steps(s.otherwise); }
    else if (s.op === 'grant') { if (quoted) for (const n of s.abilities) out.push(...manualTexts(n)); }
    else if (s.op === 'token') { if (quoted) for (const n of s.spec.abilities) out.push(...manualTexts(n)); }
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
      else if (s.op === 'token') nested(s.spec.abilities);
      else if (s.op === 'may') { walk(s.body); if (s.ifYouDo) walk(s.ifYouDo); if (s.whenYouDo) walk(s.whenYouDo); if (s.ifYouDont) walk(s.ifYouDont); }
      else if (s.op === 'flip') { if (s.win) walk(s.win); if (s.lose) walk(s.lose); }
      else if (s.op === 'modal') s.modes.forEach(walk);
      else if (s.op === 'delayed') walk(s.body);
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
 * The targets of one effect, numbered from 0. What the effect sets up for later, a reflexive
 * "when you do" (CR 603.12) or a delayed trigger (CR 603.7), is a triggered ability of its own
 * whose targets are chosen when it is put on the stack (CR 603.3d): numbered from 0 again.
 */
function numberEffect(effect: EffectIR): EffectIR {
  let next = 0;
  const later = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : numberEffect(e));
  // "Another target creature" after an earlier target of the same effect: not what was chosen for
  // those (CR 115.3, TargetReq.apart). With no target before it, "another" is "other than this permanent".
  const apart = (req: TargetReq): TargetReq => {
    if (next === 0 || req.filter?.other !== true || !/\b(?:another|other) targets?\b|\btarget (?:another|other)\b/i.test(req.text)) return req;
    const { other: _o, ...filter } = req.filter;
    return { ...req, filter, apart: true };
  };
  let last: Ref | null = null;
  const ref = (r: Ref): Ref => {
    if (r.t !== 'target') return numberOthers(r, () => next++);
    // i -1: the reader means the target just numbered again ("copy target spell, then return it").
    if (r.i === -1 && last !== null) return last;
    return last = { ...r, req: apart(r.req), i: next++ };
  };
  const steps = (e: EffectIR): EffectIR => ({ steps: e.steps.map(step) });
  const opt = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : steps(e));
  // "Target player draws ...", "target opponent discards ...": the player is a target like any
  // other (CR 115.1). One phrase, one target: later steps about "target player" mean the same one.
  let playerTarget: Ref | null = null;
  const who = <T extends { who: PlayerRef; whoRef?: Ref }>(s: T): T => {
    if (s.whoRef) return { ...s, whoRef: ref(s.whoRef) };
    if (s.who !== 'targetPlayer' && s.who !== 'targetOpponent') return s;
    if (playerTarget === null) {
      const opponent = s.who === 'targetOpponent';
      playerTarget = { t: 'target', i: next++, req: { what: 'player', players: opponent ? 'opponent' : 'any', min: 1, max: 1, text: opponent ? 'target opponent' : 'target player' } };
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
    switch (s.op) {
      case 'draw': case 'discard': case 'mill': case 'scry': case 'surveil': case 'gainLife': case 'loseLife': case 'playerSacrifices': return who(s);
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
      case 'doubleCounters': return { ...s, on: ref(s.on) };
      case 'phaseOut': case 'changeTarget': case 'colorShield': return { ...s, what: ref(s.what) };
      case 'unattach': return { ...s, from: ref(s.from) };
      case 'tapByControl': return { ...s, each: s.each.map(ref) };
      case 'regenerate': return { ...s, what: ref(s.what) };
      case 'rule': case 'transform': case 'mayCast': case 'castNow': case 'copySpell': return { ...s, what: ref(s.what) };
      case 'combatRule': { const what = ref(s.what); return s.rule.k === 'mustBlock' && s.rule.whom ? { ...s, what, rule: { ...s.rule, whom: ref(s.rule.whom) } } : { ...s, what }; }
      case 'becomeBlocked': return { ...s, what: ref(s.what) };
      case 'prevent': return s.what ? { ...s, what: ref(s.what) } : s;
      case 'damage': return s.from ? { ...s, from: ref(s.from), to: ref(s.to) } : { ...s, to: ref(s.to) };
      case 'exile': { const what = ref(s.what); return s.holder ? { ...s, what, holder: ref(s.holder) } : { ...s, what }; }
      case 'destroy': case 'tap': case 'untap': case 'sacrifice': case 'returnToHand': case 'counter': case 'goad':
        return { ...s, what: ref(s.what) };
      // "Target opponent gains control of target creature": the player first, as the words go.
      case 'control': { const w = s.who === undefined ? s : { ...s, ...who({ who: s.who, whoRef: s.whoRef }) }; return drop({ ...w, what: ref(s.what) }); }
      case 'exchangeControl': { const a = ref(s.a); return s.b === undefined ? { ...s, a } : { ...s, a, b: ref(s.b) }; }
      case 'pump': case 'grant': case 'move': case 'become': return { ...s, what: ref(s.what) };
      case 'counters': return { ...s, on: ref(s.on) };
      case 'impulse': return s.of ? { ...who(s), of: ref(s.of) } : who(s);
      case 'fight': { const a = ref(s.a); return { ...s, a, b: ref(s.b) }; }
      case 'attach': { const what = ref(s.what); return { ...s, what, to: ref(s.to) }; }
      // "Target creature becomes a copy of another target creature": two targets, in the order of the words (CR 115.3).
      case 'becomeCopy': { const what = ref(s.what); return { ...s, what, of: ref(s.of) }; }
      case 'token': {
        const made = s.spec.copyOf ? { ...s, spec: { ...s.spec, copyOf: ref(s.spec.copyOf) } } : s;
        const copied = made.attachTo ? { ...made, attachTo: ref(made.attachTo) } : made;
        if (copied.under !== 'targetPlayer' && copied.under !== 'targetOpponent') return copied;
        const w = who<{ who: PlayerRef; whoRef?: Ref }>({ who: copied.under });
        return w.whoRef ? { ...copied, underRef: w.whoRef } : copied;
      }
      case 'may': return drop({ ...s, body: steps(s.body), ifYouDo: opt(s.ifYouDo), whenYouDo: later(s.whenYouDo), ifYouDont: opt(s.ifYouDont) });
      case 'chooses': case 'loseGame': case 'winGame': case 'playerRule': case 'look': case 'revealUntil': case 'skip': case 'becomeMonarch': case 'cloak': return who(s);
      case 'extraTurn': return drop({ ...who(s), atEndStep: later(s.atEndStep) });
      case 'extraPhase': return s.untap ? { ...s, untap: ref(s.untap) } : s;
      case 'removeFromCombat': case 'suspend': case 'shuffleInto': return { ...s, what: ref(s.what) };
      case 'flip': return drop({ ...s, win: opt(s.win), lose: opt(s.lose) });
      // Each mode is a text of its own: a phrase in one is no phrase of another.
      case 'modal': return { ...s, modes: s.modes.map((m) => { phrases = new Map(); return steps(m); }) };
      case 'delayed': return { ...s, ...(s.on ? { on: ref(s.on) } : {}), body: later(s.body) as EffectIR };
      default: return s;
    }
  };
  return steps(effect);
}

/**
 * A step without the abilities it hands to something else (a token's, or what "gains ..." grants,
 * CR 113.3): those are read on their own, and their words ("that player", "target", X) say
 * nothing about the effect that hands them out.
 */
function ownWords(s: StepIR): string {
  if (s.op === 'grant') return JSON.stringify({ ...s, abilities: [] });
  if (s.op === 'token') return JSON.stringify({ ...s, spec: { ...s.spec, abilities: [] } });
  return JSON.stringify(s);
}

/** True when an effect names a target anywhere (a mana ability has none, CR 605.1a). */
function hasTarget(e: EffectIR): boolean {
  return JSON.stringify(e).includes('"t":"target"');
}

/** Trigger events that say which player "that player" is (triggers.ts binds it). */
const NAMES_A_PLAYER: readonly string[] = ['cast', 'draws', 'gainsLife', 'step', 'mills'];

/**
 * "That player" must be somebody: the player of the trigger event, or a player an earlier
 * instruction targeted. After "return ... to its owner's hand" it is that owner. Anything else is
 * not guessed: the instruction is left to the players.
 */
function settleThatPlayer(body: AbilityBody): AbilityBody {
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  if (!JSON.stringify(body.effect).includes('"thatPlayer"')) return body;
  // (A quick way out only: quoted abilities are left out step by step below.)
  if (body.kind === 'triggered') {
    const w = body.when;
    if ([w, ...(w.or ?? [])].every((e) => NAMES_A_PLAYER.includes(e.ev) || (e.ev === 'dealsDamage' && !e.victim && e.whose !== undefined)
      // "... becomes the target of a spell or ability an opponent controls, ... that player ...": who controls what targets it (CR 115.1).
      || (e.ev === 'becomesTarget' && e.whose !== undefined) || namesPlayer(e))) return body;
  }
  // "Whenever a creature an opponent controls dies, that player ...": that opponent, its controller.
  const theirs = body.kind === 'triggered' && body.when.filter?.controller === 'opponent' && !body.when.oneOrMore && !body.when.or;
  const st: { named: boolean; prev?: StepIR } = { named: false };
  const eff = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : { steps: fix(e.steps) });
  const fix = (steps: readonly StepIR[]): StepIR[] => steps.map((s): StepIR => {
    let out: StepIR = s;
    switch (s.op) {
      case 'may': out = { ...s, body: eff(s.body) as EffectIR, ...(s.ifYouDo ? { ifYouDo: eff(s.ifYouDo) as EffectIR } : {}), ...(s.whenYouDo ? { whenYouDo: eff(s.whenYouDo) as EffectIR } : {}), ...(s.ifYouDont ? { ifYouDont: eff(s.ifYouDont) as EffectIR } : {}) }; break;
      case 'flip': out = { ...s, ...(s.win ? { win: eff(s.win) as EffectIR } : {}), ...(s.lose ? { lose: eff(s.lose) as EffectIR } : {}) }; break;
      case 'if': case 'pay':
        if (s.op === 'pay' && s.who === 'thatPlayer' && !st.named) { out = { op: 'manual', text: cap(effectText({ steps: [s] })) }; break; }
        if (s.op === 'pay' && s.each) {
          // "For each opponent who doesn't, ... that player": the player whose answer it is (effects/counterspells.ts).
          const was = st.named;
          st.named = true;
          out = { ...s, ...(s.then ? { then: eff(s.then) as EffectIR } : {}), ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) };
          st.named = was;
          break;
        }
        out = { ...s, ...(s.then ? { then: eff(s.then) as EffectIR } : {}), ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) } as StepIR; break;
      case 'modal': out = { ...s, modes: s.modes.map((m) => eff(m) as EffectIR) }; break;
      // A delayed trigger for one player's step names that player itself (TriggerIR of).
      case 'delayed': out = s.when.of !== undefined ? s : { ...s, body: eff(s.body) as EffectIR }; break;
      default: {
        const own = ownWords(s);
        // "Choose an opponent. That player ...": the player chosen as the effect resolves.
        if (s.op === 'choosePlayer') st.named = true;
        // "Target player discards a card for each poison counter they have": "they" is the player of this very instruction.
        const ofItself = 'who' in s && (s.who === 'targetPlayer' || s.who === 'targetOpponent');
        if (!st.named && !ofItself && own.includes('"thatPlayer"')) {
          const plain = 'who' in s && s.who === 'thatPlayer' && !own.includes('"controller":"thatPlayer"');
          if (plain && st.prev?.op === 'returnToHand') out = { ...s, who: 'ownerOfIt' } as StepIR;
          // "Tap target creature an opponent controls. Creatures that player controls ...": the controller of that creature.
          else if (st.prev && aboutTheirs(st.prev) && !own.includes('"t":"target"')) out = JSON.parse(JSON.stringify(s).split('"thatPlayer"').join('"controllerOfIt"')) as StepIR;
          else if (plain && theirs && st.prev === undefined) out = { ...s, who: 'controllerOfIt' } as StepIR;
          else out = { op: 'manual', text: cap(effectText({ steps: [s] })) };
        }
        if ('who' in s && (s.who === 'targetPlayer' || s.who === 'targetOpponent')) st.named = true;
        // "~ deals 2 damage to target player. Then that player ...": the one player the first instruction targeted (CR 608.2c).
        if (s.op === 'damage' && st.prev === undefined && s.to.t === 'target' && s.to.req.what === 'player' && s.to.req.max === 1) st.named = true;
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
  if (!words.includes('"couldNot"') && !words.includes('"unpaid"') && !words.includes(THAT_TARGET) && !words.includes(CAST_NTH)) return body;
  const yourCast = body.kind === 'triggered' && body.when.ev === 'cast' && body.when.whose === 'your' && !body.when.or;
  const eff = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : { steps: fix(e.steps) });
  const settle = (cond: Extract<StepIR, { op: 'if' }>['cond'], prev: StepIR | undefined): typeof cond => {
    if (cond.c === 'couldNot') return prev && !NOT_PLAIN.includes(prev.op) ? cond : { c: 'manual', text: "you can't" };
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
      case 'flip': return { ...s, ...(s.win ? { win: eff(s.win) as EffectIR } : {}), ...(s.lose ? { lose: eff(s.lose) as EffectIR } : {}) };
      case 'pay': return { ...s, ...(s.then ? { then: eff(s.then) as EffectIR } : {}), ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) };
      case 'if': return { ...s, cond: settle(s.cond, steps[i - 1]), then: eff(s.then) as EffectIR, ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) };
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

function finish(unsettled: AbilityBody, span: Span, extraWhy?: string, loose = false): AbilityIR {
  // "Enchanted player", "the monarch" and state triggers only where the engine carries them out (settleDesignations.ts).
  const aimed = settleTargeter(unsettled);
  if (aimed === null) return unread(span.text, span, 'which spell or ability is meant');
  const more = settleDesignations(settleMore(settleThatPlayer(aimed), span.text));
  // Dice, random picks, chosen values and divided amounts, checked as a whole (settleChance.ts).
  const cast = more === null ? null : settleCast(more);
  const chance = more === null || cast === null || settleAmount(more) === null || settleExiled(more) === null ? null : settleChance(cast);
  // "Spent to cast it" only where "it" is surely the ability's own source (grammar/spent.ts).
  // And "it becomes" right after the ability spoke of its own source is that source (grammar/become.ts).
  // An extra turn or phase in a sentence of its own after "If you do, ..." (settleTurns.ts).
  // "If you've cast another spell this turn" counts the spell that says it; of a permanent that was not cast nobody could say.
  if (unsettled.kind !== 'spell' && /\bcast another spell this turn\b/i.test(span.text)) return unread(span.text, span, '"another spell" is read only on an instant or sorcery');
  const body = chance === null ? null : settleTurns(settleBecome(settleSpent(chance)), (s) => effectText({ steps: [s] }));
  if (body === null) return unread(span.text, span, 'a description the engine cannot judge here');
  // "That creature", "that land": which earlier thing the words mean (settleThat.ts), once the targets have their numbers.
  const that = settleThat(numberTargets(settleOwnWords(body)));
  const numbered = inferZone(settleThisWay(settleResults(settleInsteadOf(that.body as AbilityBody)), { conditionText, effectText }));
  // "Shares a card type with it" with no target before it speaks of something else, which this reading can't hold.
  const loneShare = (v: unknown): boolean => v !== null && typeof v === 'object'
    && (((v as { t?: unknown }).t === 'target' && (v as { i?: unknown }).i === 0 && (v as { req?: TargetReq }).req?.shareWithPrevious === true) || Object.values(v).some(loneShare));
  if (loneShare(numbered)) return unread(span.text, span, '"shares a card type with it" is read only after another target');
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

function unread(text: string, span: Span, why?: string): AbilityIR {
  return why === undefined ? { kind: 'unread', text, conf: 'none', span } : { kind: 'unread', text, conf: 'none', span, why };
}

// ---------------------------------------------------------------------------------------------
// One ability
// ---------------------------------------------------------------------------------------------

const MODAL = /^(?:(.*?)[,.]?\s+)?choose (one|two|three|one or both|one or more|any number|up to (?:one|two|three))(?: of them)?\s*[—:.-]?\s*$/i;
/** "Choose one and pay the additional cost. If <condition>, cast it without paying the additional cost." (the modes carry the costs). */
const PAID_MODES = /^choose (one|two|three|one or both|one or more|any number) and pay the additional cost\.?(?:\s*if (.+?)[,.]\s*cast (?:it|~|this spell) without paying the additional cost)?\.?$/i;
/** "• Name — {1} — Draw a card.": a mode's flavour name, its additional cost, its text. */
const MODE_COST = /^(?:[^{}—:]{1,40}?\s*—\s*)?((?:\{[^}]+\})+)\s*—\s*(\S.*)$/;
/** "When you cast this spell, copy it." in front of what a mode does. */
const WHEN_CAST = /^when you cast (?:~|this spell), ([^.]+\.)\s+(\S.*)$/i;
const MODE_LABEL = /^[A-Z][\w' -]{1,40}?:\s+(?=[A-Z~])/;

/** The names of the "if you both own and control ..." a meld stands under, however deep, written on it; null when one stands under none. */
function bindMeld<T>(x: T, names: readonly string[] | null): T | null {
  if (typeof x !== 'object' || x === null) return x;
  if (Array.isArray(x)) {
    const list = x.map((y) => bindMeld(y as unknown, names));
    return list.some((y, i) => y === null && x[i] !== null) ? null : list as T;
  }
  const o = x as Record<string, unknown>;
  if (o.op === 'meld') return names ? { ...o, names: [...names] } as T : null;
  const cond = o.op === 'if' ? o.cond as ConditionIR : null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    out[k] = bindMeld(v, k === 'then' && cond?.c === 'ownAll' ? cond.names : names);
    if (out[k] === null && v !== null) return null;
  }
  return out as T;
}

/**
 * What only one kind of ability can say: "meld them" after its own "if you both own and control ..."
 * (CR 712.4a), and the words of power of the spell whose cast triggered it. Anywhere else the words stay by hand.
 */
function settleOwnWords(body: AbilityBody): AbilityBody {
  if (body.kind === 'static' && body.cond && JSON.stringify(body.cond).includes('"c":"ownAll"')) return { ...body, cond: { c: 'manual', text: conditionText(body.cond) } };
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  const owned = body.kind === 'triggered' && body.ifCond?.c === 'ownAll' ? body.ifCond.names : null;
  const cast = body.kind === 'triggered' && body.when.ev === 'cast' && !body.when.or;
  const steps = body.effect.steps.map((s): StepIR => {
    const bound = bindMeld(s, owned);
    return bound === null || (!cast && JSON.stringify(s).includes('"bound":"castWords"')) ? { op: 'manual', text: cap(effectText({ steps: [s] })) } : bound;
  });
  return { ...body, effect: { steps } } as AbilityBody;
}

/** "Choose one —" left as words by the effect grammar, and nothing else: the header of the modes under it. Words before it are kept. */
const modeHeader = (s: StepIR): boolean => s.op === 'manual' && /^choose (?:one|two|three|one or both|one or more|any number|up to (?:one|two|three))(?: of them)?\s*[—:.-]?\s*$/i.test(s.text.trim());

/** The header's own words say how many modes are chosen (CR 700.2). */
function headerWords(steps: readonly StepIR[]): string {
  const head = steps.find(modeHeader);
  return head?.op === 'manual' ? head.text.trim() : 'choose one';
}

/** The least and the most modes to choose of n (CR 700.2). */
function howMany(how: string, n: number): [number, number] {
  if (how.startsWith('up to ')) return [0, howMany(how.slice('up to '.length), n)[1]];
  return how === 'one' ? [1, 1] : how === 'two' ? [2, 2] : how === 'three' ? [3, 3] : how === 'one or both' ? [1, 2] : how === 'one or more' ? [1, n] : [0, n];
}

/** A mode's text without a flavour name in front ("Name — ...", "Name: ..."; CR 207.2c). */
function modeText(t: string): string {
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
  const head = steps.find(modeHeader);
  return unchosenModes([...steps.filter((s) => !modeHeader(s)), modalStep(head?.op === 'manual' ? head.text.trim() : 'choose one', modes, c)]);
}

/** A modal spell whose modes each have an additional cost (CR 601.2b, 700.2); null when the head or a cost does not read. */
function paidModal(head: string, modes: readonly string[], c: ParseCtx): AbilityBody[] | null {
  const m = PAID_MODES.exec(head.trim());
  if (!m || modes.length === 0) return null;
  const [min, max] = howMany((m[1] as string).toLowerCase(), modes.length);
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
const LESS_TO_ACTIVATE = /^((?:[^"]*"[^"]*")*[^"]*?)\s*(?:this ability|~) costs (\{\d+\}) less to activate (if|for each) ([^."]+)\.(?=\s|$)/i;

/** That sentence read as the same cost change said of a spell (grammar/playerRules.ts), or null when it is not read whole. */
function abilityLess(mana: string, how: string, what: string, c: ParseCtx): { n: number; per?: Quantity; cond?: ConditionIR } | null {
  const read = whole(costChangeStatic)(lex('~ costs ' + mana + ' less to cast ' + how + ' ' + what), 0, c)?.v;
  const mod = read?.mods[0];
  if (!read || !mod || !('rule' in mod) || mod.rule.k !== 'costChange') return null;
  const { delta, per } = mod.rule;
  const generic = delta[0];
  if (delta.length !== 1 || generic?.kind !== 'generic') return null;
  return { n: generic.n, ...(per !== undefined ? { per } : {}), ...(read.cond ? { cond: read.cond } : {}) };
}

function readActivated(printed: string, lexed: readonly Token[], colon: number, c: ParseCtx, modes: readonly string[]): AbilityBody | null {
  // "X can't be 0.": the least X that may be announced.
  const zero = /\s*X can't be 0\./.exec(printed);
  if (zero) {
    const text = printed.replace(zero[0], '');
    const body = readActivated(text, lex(text), colon, c, modes);
    return body && body.kind === 'activated' ? { ...body, xMin: 1 } : null;
  }
  const said = LESS_TO_ACTIVATE.exec(printed);
  const less = said ? abilityLess(said[2] as string, said[3] as string, said[4] as string, c) : null;
  if (said && !less) return null;
  const text = said ? (said[1] as string) + printed.slice(said[0].length) : printed;
  const toks = said ? lex(text) : lexed;
  let before = toks.slice(0, colon);
  // "Exhaust — cost: effect": once only (CR 702.177a).
  const lead = before[0];
  const exhaust = lead?.k === 'word' && lead.w === 'exhaust' && before[1]?.k === 'punct';
  if (exhaust) before = before.slice(2);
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
    for (const [s, e] of parts) {
      const slice = before.slice(s, e);
      const r = whole(seq(opt(word('and')), many(costPart, opt(word('and')), 1)))(slice, 0, c);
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
  const mana = loyalty === undefined && steps.length > 0 && steps.every((s) => s.op === 'addMana') && !hasTarget(effect) && !tapsAnyNumber;
  const body: AbilityBody = { kind: 'activated', cost: pieces, effect, mana, timing: loyalty !== undefined || eff.sorcery ? 'sorcery' : 'instant', ...(less ? { less } : {}), ...(exhaust ? { exhaust: true as const } : {}) };
  if (loyalty !== undefined) return { ...body, loyalty, ...(loyaltyX ? { loyaltyX } : {}), limit: 'oncePerTurn' };
  // Paid for by discarding itself, so it works from hand (CR 113.6).
  if (pieces.parts.some((p) => p.k === 'discard' && p.what.t === 'self')) {
    // A mana ability has no way to be activated from hand, so it is left to the players.
    if (mana) return null;
    body.zone = 'hand';
  }
  // Paid for by exiling itself from the graveyard, so it works from there (CR 113.6).
  if (/\bexile ~ from your graveyard\b/i.test(text.slice(0, toks[colon]?.from ?? 0))) body.zone = 'graveyard';
  // "Put this card from your hand onto the battlefield": it works from hand (CR 113.6).
  if (/\bput (?:~|this card) from your hand onto the battlefield\b/i.test(text)) body.zone = 'hand';
  const limited: AbilityBody = eff.oncePerTurn ? { ...body, limit: 'oncePerTurn' } : body;
  // "Activate only during combat", "only twice each turn", "any player may activate this ability" (CR 602.5b, 602.2).
  const more = { ...(eff.during ? { during: eff.during } : {}), ...(eff.perTurn !== undefined ? { perTurn: eff.perTurn } : {}), ...(eff.who ? { who: eff.who } : {}) };
  return { ...(eff.cond ? { ...limited, cond: eff.cond } : limited), ...more };
}

/** "... during your turn": the event counts only then; read as the condition "if it's your turn" (CR 603.4). */
const duringTurn: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(alt(lit('during your main phase'), lit('during your main phases'), lit('during one of your main phases')), () => ({ c: 'mainPhase' as const, whose: 'your' as const })),
  map(lit('during your turn'), () => ({ c: 'yourTurn' as const })),
  map(alt(lit("during an opponent's turn"), lit("during each opponent's turn"), lit("during your opponents' turns")), () => ({ c: 'not' as const, cond: { c: 'yourTurn' as const } })),
);
const triggerHead = map(seq(alt(thisWayTrigger(trigger), trigger, stateTrigger), opt(lit("during a turn that isn't theirs")), opt(duringTurn), opt(punct(',')), opt(seq(ifCond, opt(punct(','))))), ([heard, notTheirs, during, comma, cond]) => {
  const when: typeof heard = notTheirs === undefined ? heard : ({ ...heard, turn: 'notTheirs' } as typeof heard);
  // "... during your main phase, if you control ..., ...": both must hold.
  const both = during && cond ? [{ c: 'all' as const, conds: [during, cond[0]] }, undefined] as [ConditionIR, undefined] : null;
  return [when, comma, both ?? (during ? [during, undefined] as [ConditionIR, undefined] : cond)] as const;
});

/** Reads one ability's text (no reminder text) into IR bodies. Never throws. */
function readAbility(written: string, modes: readonly string[], f: FaceCtx, c: ParseCtx): { bodies: AbilityBody[]; why?: string; loose?: boolean } | null {
  const text = mendOffer(written);
  // "As long as ~ is in the command zone or on the battlefield, ..." and the same words as the
  // condition of a trigger: where the ability works (CR 113.6, ir.worksIn), not a condition to check.
  const fromCommand = /^as long as ~ is in the command zone or on the battlefield, |(?<=^(?:when|whenever|at) [^.]*?,) if ~ is in the command zone or on the battlefield,/i.exec(text);
  if (fromCommand) {
    const r = readAbility(text.slice(0, fromCommand.index) + text.slice(fromCommand.index + fromCommand[0].length), modes, f, c);
    if (!r || r.loose || r.bodies.length === 0 || !r.bodies.every((b) => (b.kind === 'static' || b.kind === 'triggered') && b.zone === undefined)) return null;
    return { ...r, bodies: r.bodies.map((b) => ({ ...b, zone: 'command', alsoIn: ['battlefield'] }) as AbilityBody) };
  }
  const toks = lex(text);
  if (toks.length === 0) return null;
  // "Choose a Background" (CR 702.124k): a rule of deck construction, with nothing to do during play.
  if (/^choose a background\.?$/i.test(text.trim())) return { bodies: [{ kind: 'deckRule', rule: 'chooseBackground' }] };
  // Rules about casting the card itself (additional costs, CR 601.2b; "can't be countered"): read
  // whole or not at all, so a cost is never mistaken for an effect.
  const casting = whole(spellRule)(toks, 0, c);
  if (casting) return { bodies: [{ kind: 'static', mods: casting.v.mods, ...(casting.v.cond ? { cond: casting.v.cond } : {}), ...(casting.v.zone ? { zone: casting.v.zone } : {}) }] };
  if (/^(?:as an additional cost to cast|~ can't be countered|this spell can't be countered)/i.test(text)) return null;
  // "Whenever ~ enters or attacks", "attacks or blocks", "blocks or becomes blocked": two events, so
  // two abilities with the same effect (CR 603.2).
  const two = /^(when(?:ever)? [^,.]+?) (enters|attacks|blocks|dies|becomes blocked) or (attacks|blocks|dies|becomes blocked|leaves the battlefield|deals combat damage to a player)\b(.*)$/is.exec(text);
  if (two) {
    const a = readAbility(two[1] + ' ' + two[2] + two[4], modes, f, c);
    const b = readAbility(two[1] + ' ' + two[3] + two[4], modes, f, c);
    if (a && b && a.bodies.length === 1 && b.bodies.length === 1 && a.bodies[0]?.kind === 'triggered' && b.bodies[0]?.kind === 'triggered') return { bodies: [a.bodies[0], b.bodies[0]], loose: a.loose === true || b.loose === true };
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
    if (r && b && b.kind === 'triggered' && !r.loose && !b.ifCond && b.limit === undefined && !b.when.or && b.when.nth === undefined
      && b.when.filter?.nameIsSelf === true) return { bodies: [{ ...b, limit: 'oncePerTurn' }] };
  }
  // "At the beginning of your second main phase": a postcombat main phase (CR 505.1a), and the first of them only.
  const secondMain = /^(at the beginning of (?:your|each player's) )second main phase(?=,)/i.exec(text);
  if (secondMain) {
    const r = readAbility((secondMain[1] as string) + 'postcombat main phase' + text.slice(secondMain[0].length), modes, f, c);
    const b = r && r.bodies.length === 1 ? r.bodies[0] : undefined;
    if (r && b && b.kind === 'triggered' && b.limit === undefined) return { ...r, bodies: [{ ...b, when: { ...b.when, firstPostcombat: true } }] };
  }
  // Fixed idioms first.
  for (const tpl of COMPILED_TEMPLATES) {
    const r = whole(tpl.p)(toks, 0, c);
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
  const th = triggerHead(toks, 0, c);
  if (th) {
    const [when, , cond] = th.v;
    const eff = effectBody(text, toks, c, th.i);
    let steps = eff.steps;
    if (modes.length > 0) steps = underHeader(steps, modes, c);
    // "triggers only twice each turn"; "if ..., A. Otherwise, B." (grammar/triggerLimits.ts).
    const limited = takeTriggerLimit(steps);
    const either = cond ? ifOtherwise(cond[0], limited.steps) : null;
    steps = either ?? limited.steps;
    const optional = steps.length === 1 && steps[0]?.op === 'may' && steps[0].who === 'you';
    const plain: AbilityBody = { kind: 'triggered', when, optional, effect: { steps } };
    const body: AbilityBody = eff.oncePerTurn ? { ...plain, limit: 'oncePerTurn' } : limited.limit ? { ...plain, limit: limited.limit } : plain;
    // The comma that ends the event, or its condition (CR 603.1). Without it the words that follow
    // may still be part of the event ("attacks you or a planeswalker you control"): the ability is
    // then kept only when everything after reads whole (finish).
    const closing = toks[th.i - 1];    const loose = !(closing && closing.k === 'punct' && closing.p === ',');
    return { bodies: [cond && !either ? { ...body, ifCond: cond[0] } : body], loose };
  }
  // A land that taps for more (CR 605.1b): no trigger on the stack, so it is read as a rule.
  const bonus = tapBonus(text);
  if (bonus) return { bodies: [{ kind: 'static', mods: [{ rule: bonus }] }] };
  // Activated (CR 602).
  const colon = colonAt(toks);
  if (colon > 0) {
    const act = readActivated(text, toks, colon, c, modes);
    if (act) return { bodies: [act] };
  }
  // Instant and sorcery bodies (CR 113.3a).
  if (f.isSpell) {
    const tempted = temptingOffer(text, c);
    if (tempted) return { bodies: [{ kind: 'spell', effect: { steps: tempted } }] };
    // "Choose three. You may choose the same mode more than once" (CR 700.2d): every mode is offered three
    // times over, so each choice of it is a mode of its own with targets of its own, in printed order.
    const repeats = /^choose (two|three)\. you may choose the same mode more than once\.?$/i.exec(text);
    if (repeats && modes.length > 0) {
      const times = repeats[1]?.toLowerCase() === 'two' ? 2 : 3;
      const each = modes.flatMap((m) => Array.from({ length: times }, () => m));
      const step = modalStep('choose ' + repeats[1], each, c);
      return { bodies: [{ kind: 'spell', effect: { steps: [step.op === 'modal' ? { ...step, repeat: times } : step] } }] };
    }
    const paid = paidModal(text, modes, c);
    if (paid) return { bodies: paid };
    const m = MODAL.exec(text);
    if (modes.length > 0 && m) {
      const head = m[1] ? effectBody(m[1], lex(m[1]), c).steps : [];
      return { bodies: [{ kind: 'spell', effect: { steps: [...head, modalStep(text, modes, c)] } }] };
    }
    const eff = effectBody(text, toks, c);
    if (eff.steps.length > 0 && !eff.steps.every((s) => s.op === 'manual')) return { bodies: [{ kind: 'spell', effect: { steps: eff.steps } }] };
    return null;
  }
  // Replacement: enters tapped / with counters (CR 614.1c).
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
  return [token, { op: 'pay', who: 'eachOpponent', cost: { parts: [] }, each: true, then: { steps: [{ ...token, under: 'thatPlayer' }, token] } }];
}

function tapBonus(text: string): Extract<RuleModIR, { k: 'tapBonus' }> | null {
  const aura = /^Whenever enchanted land is tapped for mana, its controller adds an additional ((?:\{[WUBRGC]\})+)\.?$/i.exec(text);
  if (aura) return { k: 'tapBonus', on: 'enchanted', add: [...(aura[1] as string).toUpperCase().matchAll(/[WUBRGC]/g)].map((m) => m[0] as ManaType) };
  const kind = /^Whenever you tap an? (Plains|Island|Swamp|Mountain|Forest) for mana, add an additional ((?:\{[WUBRGC]\})+)\.?$/i.exec(text);
  if (kind) return { k: 'tapBonus', on: 'yours', of: (kind[1] as string).charAt(0).toUpperCase() + (kind[1] as string).slice(1).toLowerCase(), add: [...(kind[2] as string).toUpperCase().matchAll(/[WUBRGC]/g)].map((m) => m[0] as ManaType) };
  return /^Whenever you tap a land for mana, add one mana of any type that land produced\.?$/i.test(text) ? { k: 'tapBonus', on: 'yours', add: 'produced' } : null;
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
  for (let u = 1; u < toks.length; u++) {
    const cond = unless(toks, u, c);
    if (!cond || !end(toks, cond.i, c)) continue;
    const left = whole(staticAbility)(toks.slice(0, u), 0, c);
    if (!left || left.v.cond) continue;
    if (!left.v.mods.every((m) => 'rule' in m && (m.rule.k === 'cantAttack' || m.rule.k === 'cantBlock'))) continue;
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
    if (right) return [...left, ...right];
  }
  return null;
}

function spanOf(p: Piece): Span {
  // One of several abilities on a printed line is shown by its own sentence, with the modes and the rider printed under it (CR 700.2).
  return { line: p.line, from: 0, to: p.raw.length, text: p.sentence ? [p.text, ...(p.under ?? [])].join('\n') : p.raw };
}

/** All the abilities of one piece of text. */
/** An ability under a Class's level line: it has it only from that level on (CR 716.2). One this cannot say that of is left by hand. */
function atLevel(a: AbilityIR, level: number): AbilityIR {
  const has: ConditionIR = { c: 'is', what: { t: 'self' }, filter: { designation: ('level' + level) as Designation } };
  if (a.kind === 'static') return { ...a, cond: a.cond ? { c: 'all', conds: [has, a.cond] } : has };
  if (a.kind === 'triggered') return { ...a, ifCond: a.ifCond ? { c: 'all', conds: [has, a.ifCond] } : has };
  return a.kind === 'unread' ? a : unread(a.span.text, a.span, 'a Class level ability the engine cannot hold back until that level');
}

function compilePiece(p: Piece, f: FaceCtx, override?: LineOverride): AbilityIR[] {
  const span = spanOf(p);
  if (override && 'manual' in override) return [unread(p.text, span, 'marked by hand in the override file')];
  if (override && 'ir' in override) return override.ir.map((a) => ({ ...a, span }));
  let piece = p;
  // "Choose one. If you control a commander as you cast this spell, you may choose both instead.": the second sentence of the header says what a line under the modes says.
  const inHeader = p.modes.length > 0 && !p.rider ? /^(.*?choose one)\.\s+(if .+, you may choose both(?: instead)?\.?)$/i.exec(p.text) : null;
  if (inHeader) piece = { ...p, text: (inHeader[1] as string) + ' —', rider: inHeader[2] as string };
  if (override && 'as' in override) {
    const norm = normalizeLine(override.as, { name: f.name, subtypes: f.subtypes, typos: f.typos }, p.line);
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
  piece = { ...piece, text: piece.text.replace(/^Whenever your opponents are dealt combat damage, if any of that damage was dealt by an? ([A-Z][a-z]+),/, 'Whenever one or more $1s deal combat damage to an opponent,') };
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
  // One keyword with its parameter, read whole first: "Partner with Name, Title" has a comma.
  const single = readKnownKeyword(piece.text, c);
  if (single) return [{ kind: 'keyword', ...single, conf: 'understood', span }];
  // Suspend written without its number, and one ability about time counters read whole (grammar/suspend.ts).
  const suspend = readSuspend(piece.text, piece.reminders, c);
  if (suspend) return ['keyword' in suspend ? { kind: 'keyword', ...suspend.keyword, conf: 'understood', span } : finish(suspend.triggered, span)];
  // A keyword line, or a list of them (CR 702.1).
  const inBook = (item: string): boolean => { const k = inventedKeywordName(item); return k !== null && Object.hasOwn(f.book, k.name); };
  const listed = piece.reminders.length === 0 || splitKeywordList(piece.text, (item) => readKnownKeyword(item, c) !== null) !== null;
  const items = listed ? splitKeywordList(piece.text, (item) => readKnownKeyword(item, c) !== null || inBook(item) || fuzzyKeyword(item) !== null || otherKeyword(item) !== null) : null;
  if (items && !(items.length === 1 && otherKeyword(items[0] as string) !== null && piece.reminders.length > 0)) {
    const out: AbilityIR[] = [];
    for (const item of items) {
      const known = readKnownKeyword(item, c);
      if (known) { out.push({ kind: 'keyword', ...known, conf: 'understood', span }); continue; }
      const other = otherKeyword(item);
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
  // A Saga's chapter: "I, II — effect" (CR 714.2). The numerals arrive as the line's label.
  const chapters = chapterNumbers(piece.label);
  if (chapters && piece.modes.length === 0) {
    const steps = effectBody(piece.text, lex(piece.text), c).steps;
    if (steps.length === 0) return [unread(piece.text, span)];
    return [finish({ kind: 'triggered', when: { ev: 'chapter', chapters }, optional: false, effect: { steps } }, span)];
  }
  // "~ can't be blocked by Walls, and whenever ~ attacks, ...": a static ability and a triggered one
  // written as one sentence are two abilities (CR 113.3); the first must read whole.
  const joined = piece.modes.length === 0 ? /^(.+?),? and ((?:whenever|when|at the beginning of)\b.+)$/i.exec(piece.text) : null;
  if (joined && readStatic(lex(joined[1] as string), c)) {
    const part = (text: string): Piece => ({ line: piece.line, raw: piece.raw, text, reminders: [], modes: [], notes: [] });
    return [...compilePiece(part(joined[1] as string), f), ...compilePiece(part(cap(joined[2] as string)), f)];
  }
  const read = readAbility(piece.text, piece.modes, f, c);
  const shown = piece.modes.length > 0 ? [piece.text, ...piece.modes.map((m) => '• ' + m), ...(piece.rider !== undefined ? [piece.rider] : [])].join('\n') : piece.text;
  if (!read) return [unread(shown, span)];
  const written = piece.modes.length > 0 ? writtenModes(piece) : [];
  return read.bodies.map((b) => finish(withRider(withModeTexts(b, written), piece.rider, c), span, read.why, read.loose === true));
}

/** "If you control a Plains, you may choose both." under the modes: how many may be chosen while the condition holds. */
const RIDER = /^if (.+?)(?: as you cast (?:~|this spell))?, you may choose (both|two|three|all three|any number|up to (\w+))(?: instead)?\.?$/i;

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
    const how = (m[2] as string).toLowerCase();
    const n = how === 'both' || how === 'two' ? 2 : how.endsWith('three') ? 3 : how === 'any number' ? modal.modes.length : lex(m[3] as string).map((tk) => (tk.k === 'num' ? tk.n : tk.k === 'word' ? tk.n : undefined))[0];
    if (n !== undefined && n > modal.max && n <= modal.modes.length) {
      steps[at] = { ...modal, maxIf: { cond, max: n } };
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

/** "I", "II, III": the chapter numbers a Saga line starts with (CR 714.2); null for any other label. */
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
  const lines = normalizeText(def, { name: f.name, subtypes: f.subtypes, typos: f.typos });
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
    ownSubtypes: [...f.subtypes, ...f.pool],
    names: f.names,
    ...(f.links ? { links: f.links } : {}),
    action: (word: string): StepIR[] | null => actionSteps(f, word),
    compileQuoted: (text: string): AbilityIR[] => {
      if (f.depth > 2) return [];
      const inner: FaceCtx = { ...f, depth: f.depth + 1, isSpell: false };
      const lines = normalizeText(text, { name: f.name, subtypes: f.subtypes, typos: f.typos });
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

/** The same instructions with every target slot moved up by n. */
const shiftTargets = (steps: StepIR[], n: number): StepIR[] => JSON.parse(JSON.stringify(steps, (_k, v: unknown) => {
  const r = v as { t?: unknown; i?: unknown } | null;
  return r && typeof r === 'object' && r.t === 'target' && typeof r.i === 'number' ? { ...r, i: r.i + n } : v;
})) as StepIR[];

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
 * Overload and cleave (CR 702.96, 702.148): the card is read twice, as printed and with its text
 * changed ("target" made "each"; the words in square brackets left out). The second reading's
 * instructions are kept beside the first, marked for that cost. Unless both read whole, the
 * keyword is left to the players, so the cost is never offered for half a reading.
 */
function textChanged(card: Card, file: OverrideFile | null | undefined, opts: CompileOptions): (CompiledFace & { notes: string[] }) | null {
  const way = /(?:^|\n)overload\b/i.test(card.text) ? 'overload' : /(?:^|\n)cleave\b/i.test(card.text) ? 'cleave' : null;
  if (way === null) return null;
  const lines = card.text.split('\n');
  const keyword = new RegExp('^' + way + '\\b', 'i');
  const rest = lines.filter((l) => !keyword.test(l)).join('\n');
  const printed = way === 'cleave' ? card.text.replace(/[[\]]/g, '') : card.text;
  const other = way === 'cleave' ? rest.replace(/\s*\[[^\]]*\]/g, '') : rest.replace(/\btarget\b/gi, 'each');
  const base = compileFace({ ...card, text: printed }, file, { ...opts, asWay: true });
  const second = compileFace({ ...card, text: other }, file, { ...opts, asWay: true });
  const added = second.abilities.flatMap((a): AbilityIR[] => (a.kind === 'spell' ? [{ ...a, way }] : []));
  const whole = added.length > 0 && second.summary === 'understood' && second.abilities.every((a) => a.kind !== 'unread');
  const abilities = whole ? [...base.abilities, ...added]
    : base.abilities.map((a) => (a.kind === 'keyword' && a.kw === way ? unread(a.span.text, a.span, 'the changed text did not read') : a));
  return { abilities, summary: whole ? base.summary : minConfidence(base.summary, 'none'), notes: base.notes };
}

/**
 * Spree and tiered (CR 702.172, 702.183) say in one word what is otherwise written "choose ... and
 * pay the additional cost", with a cost in front of each mode.
 */
function paidModeKeywords(text: string): string {
  // Dragonforce, the group's own keyword: one mode and its additional cost, which a Dragon or a Dragonborn waives.
  const force = /^dragonforce(?:[ \t]*\([^)]*\))?[ \t]*$/im.exec(text);
  if (force) {
    return text.replace(force[0], 'Choose one and pay the additional cost. If you control a Dragon or a Dragonborn, cast this spell without paying the additional cost.')
      .replace(/^\+[ \t]*(?=\{)/gm, '• ');
  }
  const head = /^(spree|tiered)(?:[ \t]*\([^)]*\))?[ \t]*$/im.exec(text);
  if (!head) return text;
  const how = (head[1] as string).toLowerCase() === 'spree' ? 'one or more' : 'one';
  return text.replace(head[0], 'Choose ' + how + ' and pay the additional cost.').replace(/^\+[ \t]*(?=\{)/gm, '• ');
}

/**
 * Keywords that are a short way of writing whole abilities, written out (CR 702): the reader then
 * reads those, and a part it cannot carry out leaves them to the players as any text does.
 */
function writtenOut(text: string, card: Card): string {
  const own = /^(echo|cumulative upkeep|unearth|transmute|eternalize|modular)\b[ \t]*[—-]?[ \t]*([^(\n]*?)[ \t]*(\([^)]*\))?[ \t]*$/gim;
  return text.replace(own, (line: string, word: string, rest: string) => {
    const cost = rest.replace(/\.$/, '').trim();
    const symbols = /^(?:\{[^}]+\})+$/.test(cost);
    const life = /^pay (\d+) life$/i.exec(cost);
    switch (word.toLowerCase()) {
      case 'echo': return symbols ? 'At the beginning of your upkeep, pay the echo ' + cost + '.' : line;
      case 'cumulative upkeep': return symbols || life ? 'At the beginning of your upkeep, pay the cumulative upkeep ' + (life ? 'pay ' + life[1] + ' life' : cost) + '.' : line;
      case 'unearth': return symbols ? cost + ': Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step. If it would leave the battlefield, exile it instead of putting it anywhere else. Activate only as a sorcery.' : line;
      case 'transmute': return symbols ? cost + ', Discard this card: Search your library for a card with mana value ' + card.cmc + ', reveal it, put it into your hand, then shuffle. Activate only as a sorcery.' : line;
      case 'eternalize': {
        const sub = card.typeLine.split('—')[1]?.trim() ?? '';
        return symbols ? cost + ", Exile this card from your graveyard: Create a token that's a copy of this card, except it's a 4/4 black Zombie " + sub + ' creature in addition to its other types and it has no mana cost. Activate only as a sorcery.' : line;
      }
      case 'modular': return /^\d+$/.test(cost) ? '~ enters with ' + cost + ' +1/+1 counter' + (cost === '1' ? '' : 's') + ' on it.\nWhen ~ dies, you may put a +1/+1 counter on target artifact creature for each +1/+1 counter on ~.' : line;
      default: return line;
    }
  });
}

/**
 * Ways a card says a thing that the reader knows in other words. Each pair means exactly the same
 * (CR 608.2c), so nothing is read that the card does not say.
 */
const SAME_AS: readonly [RegExp, string][] = [
  // "That creature" is the one the Aura was on as it left.
  [/(attach [^.\n]+? to it\. When [^,\n]+? leaves the battlefield, )that creature's controller sacrifices it\./g, '$1sacrifice enchanted creature by its controller.'],
  [/For each opponent who can't, you draw a card\./g, "You draw a card for each opponent who can't."],
  // Affinity given to spells is the cost reduction it stands for (CR 702.41a).
  [/^(.+?) spells you cast have affinity for Auras\./gm, '$1 spells you cast cost {1} less to cast for each Aura you control.'],
  // Where the spell goes as it resolves is all the first sentence says; said last, the rest still happens.
  // Names are not "~" yet here: one thing that is not a target, spoken of before the players do anything.
  [/^Exile ((?:this (?:spell|card|sorcery|instant)|[A-Z](?:(?! all | each )[^.])*))\. (Each player discards their hand), then returns (up to \w+ cards from their graveyard to their hand)\.$/gm, '$2. Each player returns $3. Exile $1.'],
  [/^Create a (.+) creature token for each creature put into your graveyard from the battlefield this turn\./gm, 'Create X $1 creature tokens, where X is the number of creatures put into your graveyard from the battlefield this turn.'],
  [/to the battlefield under its owner's control( at the beginning of the next end step)\. If it enters as a creature, it enters with an additional \+1\/\+1 counter on it\./g, "to the battlefield under its owner's control with a +1/+1 counter on it if it's a creature$1."],
  [/has protection from the chosen color\. This effect doesn't remove this Aura\./g, 'has protection from the chosen color but not from this Aura.'],
  [/^When (this creature|~|[^.]+?) enters and whenever an opponent draws a card except the first one they draw in each of their draw steps, (.+)$/gm, 'When $1 enters, $2\nWhenever an opponent draws a card except the first one they draw in each of their draw steps, $2'],
  [/(leaves the battlefield)\. Tap that creature as it phases in this way\./g, '$1, tapped as it phases in.'],
  [/For each 1 damage prevented this way, create an? ([^.]*?creature) token( with [^.]+)?\./g, 'When damage is prevented this way, create that many $1 tokens$2.'],
  // The discarded card is in that graveyard: saying so again adds nothing.
  [/(\bdiscards? a card, (?:you may )?)exile (?:it|that card) from (?:your|their) graveyard/g, '$1exile it'],
  [/\b([Tt]arget [^.,']*?|[Tt]hat creature)'s controller sacrifices it\. That player may\b/g, 'sacrifice $1 by its controller. Its controller may'],
  [/\b([Tt]arget [^.,']*?|[Tt]hat creature)'s controller sacrifices it\b/g, 'sacrifice $1 by its controller'],
  [/\bchoose a color\. add an amount of mana of that color\b/gi, 'Add an amount of mana of a chosen color'],
  // "As this creature transforms into <its back face>, you get an emblem": as it turns to that face.
  [/\bAs this creature transforms into [^"\n]+?, (you get an emblem)/g, 'Whenever this creature transforms to its back face, $1'],
  [/\breveal the top card of your library\. If you do, counter that spell if it has the same mana value as the revealed card\b/g, 'reveal the top card of your library to counter that spell if their mana values match'],
  [/\bChoose any number of target opponents\. (Create X [^.]*?), where X is the number of creatures those opponents control\b/g, '$1, where X is the number of creatures controlled by any number of target opponents'],
  [/^If you would lose the game, instead shuffle your hand, your graveyard, and all permanents you own into your library, then draw seven cards and your life total becomes 20\.$/gm, 'You start over instead of losing the game.'],
  [/\b(Return each Aura card from your graveyard to the battlefield)\. Only creatures can be enchanted this way\./g, '$1 on creatures only.'],
  // A card exiled face down that somebody may look at and play.
  [/\blook at the top card of their library, then exile it face down\. For as long as it remains exiled, you may play it, and mana of any type can be spent to cast that spell\./g, "exile the top card of that player's library face down. You may play that card for as long as it remains exiled, and mana of any type can be spent to cast it."],
  [/\bits controller looks at the top card of that opponent's library and exiles it face down\. They may play that card for as long as it remains exiled\. Mana of any type can be spent to cast a spell this way\./g, "its controller exiles the top card of that player's library face down. They may play that card for as long as it remains exiled, and mana of any type can be spent to cast it."],
  [/\bexiles the top card of their library face down\. You may look at and play those cards for as long as they remain exiled, and (?:you may spend mana as though it were mana of any color to cast those spells|mana of any type can be spent to cast (?:them|those spells))\./g, 'exiles the top card of their library face down. You may play those cards for as long as they remain exiled, and mana of any type can be spent to cast them.'],
  // Leaving the battlefield unattaches it too, and only the other words can still see what it was on.
  [/^Whenever (~|this Equipment) becomes unattached from a permanent, sacrifice that permanent\.$/gim, 'Whenever $1 becomes unattached from a permanent, sacrifice that permanent.\nWhen $1 leaves the battlefield, sacrifice equipped creature.'],
  [/\bTempting offer — (?=Search your library for a land card)/g, ''],
  [/\bwith mana value X or less( from your graveyard to the battlefield), where X is (?:this creature|~)'s power\./g, "with mana value no more than its own power$1."],
  // The graveyard of the player just dealt damage.
  [/(combat damage to a player, exile up to that many target cards from) their graveyard/g, "$1 that player's graveyard"],
  [/\b(search your library for an Aura card with) mana value less than or equal to that Aura and with a different name than (each Aura you control, put that card onto the battlefield attached to)/g, '$1 mana value no more than the entering permanent with a name unlike $2'],
  // What an ability put there does not set it off again.
  [/\bif it wasn't put onto the battlefield with this ability, (you may put a permanent card with )equal or lesser mana value( from your hand)/g, 'if this did not put it there, $1mana value no more than the entering permanent$2'],
  // Reconfigure (CR 702.151): attach and unattach as a sorcery, and no creature while attached.
  [/^Reconfigure ((?:\{[^}]+\})+)(?: \([^)\n]*\))?$/gm, "$1: Attach ~ to another target creature you control. Activate only as a sorcery.\n$1: Unattach ~. Activate only as a sorcery.\nAs long as ~ is attached to a creature, ~ isn't a creature."],
  // A copy that enters with one more counter: the counter is put on it as it is made.
  [/(\bcreate a token that's a copy of [^.\n]*?), except it enters with an additional \+1\/\+1 counter on it/gi, '$1. Put a +1/+1 counter on it'],
  // A die says how far down (CR 706.2).
  [/(into its owner's library) just beneath the top X cards of that library, where X is the result/gi, '$1 beneath the rolled number of cards'],
  // Bargain (CR 702.166) is an optional additional cost. Not a kicker: nothing that asks for a kicked spell sees it.
  [/^Bargain(?: \([^)\n]*\))?$/gm, 'As an additional cost to cast this spell, you may sacrifice an artifact, enchantment, or token.'],
  [/\b(~|this spell) was bargained\b/gi, "$1's additional cost was paid"],
  [/\bit was bargained\b/g, "its additional cost was paid"],
  [/\bwas bargained\b/g, "'s additional cost was paid"],
  // The counter goes on as the card is exiled.
  [/\bexile it with a stash counter on it\b/gi, 'exile it and put a stash counter on it'],
  // Companion (CR 702.139a) only says which decks may offer the card from outside the game.
  [/^Companion \u2014 [^\n]*$/gm, 'This card has a companion condition.'],
  // Said of one condition, so read as two abilities.
  [/^(As long as [^,\n]+? is attached to a creature, )([^,\n]+?) can't be attacked and has ("[^\n]*")$/gm, "$1$2 can't be attacked.\n$1$2 has $3"],
  [/(Attach (?!target\b|up to\b|an? |all |each |any )[^.\n]+? to up to one target creature you control\. Put a \+1\/\+1 counter on )that creature\b/g, '$1equipped creature'],
  // One cost, whose commas do not part it from anything.
  [/counters from among other artifacts, creatures, and planeswalkers you control/g, 'counters from among other artifacts creatures and planeswalkers you control'],
  // A card type chosen as it enters is one word of eight, with a line under each.
  [/^As (~|[^\n]+?) enters, choose a card type\.\nYou and creatures you control have protection from the chosen card type\.$/gm, 'As $1 enters, choose Artifact, Creature, Enchantment, Instant, Land, Planeswalker, Sorcery, or Battle.\nArtifact — You and creatures you control have protection from artifacts.\nCreature — You and creatures you control have protection from creatures.\nEnchantment — You and creatures you control have protection from enchantments.\nInstant — You and creatures you control have protection from instants.\nLand — You and creatures you control have protection from lands.\nPlaneswalker — You and creatures you control have protection from planeswalkers.\nSorcery — You and creatures you control have protection from sorceries.\nBattle — You and creatures you control have protection from battles.'],
  // A basic land type chosen as it enters is one word of five, with a line under each.
  [/^As (~|[^\n]+?) enters, choose a basic land type\.\n(~|[^\n]+?) is the chosen type in addition to its other types\.$/gm, 'As $1 enters, choose Plains, Island, Swamp, Mountain, or Forest.\nPlains — $2 is a Plains in addition to its other types.\nIsland — $2 is an Island in addition to its other types.\nSwamp — $2 is a Swamp in addition to its other types.\nMountain — $2 is a Mountain in addition to its other types.\nForest — $2 is a Forest in addition to its other types.'],
  [/^(As an additional cost to cast (?:~|this spell), you may sacrifice any number of nonland permanents)\. (?:~|This spell) costs (\{1\}) less to cast for each permanent sacrificed this way\.$/gim, '$1, each taking $2 off.'],
  // What a paired pair both have, said of the two as a group.
  [/^As long as [^,\n]+? is paired with another creature, each of those creatures has ("[^\n]*")$/gm, 'Creatures paired by ~ have $1'],
  // A Spacecraft's lines that work from so many charge counters up (CR 702.184b, 721.2).
  [/^1\+ \| (Whenever an opponent discards a card), they lose 3 life\.$/gm, 'As long as ~ has one or more charge counters on it, ~ has "$1, that player loses 3 life."'],
  [/^8\+ \| Flying, deathtouch\nWhenever (?:~|this Spacecraft) attacks, ([^\n]*)$/gm, 'As long as ~ has eight or more charge counters on it, ~ is an artifact creature with flying and deathtouch.\nAs long as ~ has eight or more charge counters on it, ~ has "Whenever ~ attacks, $1"'],
  // Prevention that deals what it stopped back to where it came from (CR 615.5).
  [/Prevent all damage that would be dealt to you and planeswalkers you control this turn by sources you don't control\. If damage from a creature source is prevented this way, [^.\n]+? deals that much damage to that creature\. If damage from a noncreature source is prevented this way, [^.\n]+? deals that much damage to the source's controller\./g, "Prevent all damage sources you don't control would deal to you and your planeswalkers this turn and send it back."],
  // A Vehicle can't become crewed for a first time twice: the limit of once each turn says the same (CR 702.122).
  [/^(Whenever [^,\n]+? becomes crewed) for the first time each turn, ([^\n]*)$/gm, '$1, $2 This ability triggers only once each turn.'],
  [/(target nonlegendary creature that crewed) it this turn/g, '$1 ~ this turn'],
  // An attack of yours setting off the attacker's own ability.
  [/Whenever a creature you control attacking causes a triggered ability of that creature to trigger, put a quest counter on [^.\n]+?\. Then if it has four or more quest counters on it, you may copy that ability\./g, 'Whenever an attacking ability of a creature you control triggers, put a quest counter on ~. Then if ~ has four or more quest counters on it, you may copy that ability.'],
  // The change of what the Aura enchants is part of returning the card (the animate step).
  [/^(When [^,\n]+? enters), if it's on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with [^"\n]+?\." Return/gm, '$1, return'],
  // Two events, each an ability of its own with the same effect (CR 603.2).
  [/^When a player casts a spell or a creature attacks, (.+)$/gm, 'Whenever a player casts a spell, $1\nWhenever a creature attacks, $1'],
  [/(an opponent owns enters(?: the battlefield)? under your control, )they lose/g, '$1its owner loses'],
  // Both arrive under your control; one after the other here, where the card has them arrive together.
  [/exile up to one target creature you own, then search your library for a basic land card\. Put both cards onto the battlefield under your control, then shuffle\./g, 'exile up to one target creature you own. Return that card to the battlefield under your control. Search your library for a basic land card, put it onto the battlefield, then shuffle.'],
  // "One or more creatures ... to one or more players": the engine triggers once for all of them as it is.
  [/combat damage to one or more players/g, 'combat damage to a player'],
  // Each source that damages it is a damage event of its own, so this is "is dealt damage", once per source.
  [/Whenever a source deals damage to (this creature|~), that source's controller/g, 'Whenever $1 is dealt damage, that source\'s controller'],
  // "if that player has ..., they lose 2 life": "they" is that player.
  [/(\bif that player has [^,.]*), they lose\b/g, '$1, that player loses'],
  // "Choose a color. Add one mana of that color for each charge counter on ~": so much mana of any one color (CR 106.4).
  [/Choose a color\. Add one mana of that color for each (\w+) counter on (this artifact|~)\./g, 'Add X mana of any one color, where X is the number of $1 counters on $2.'],
  // "Exile this Vehicle and four other ...": two things paid.
  [/\bExile (this Vehicle|this artifact|this creature) and (\w+) other\b/g, 'Exile $1, Exile $2 other'],
  // "Create a token ... That token gains haste": the one just made, which "it" also says.
  [/([Cc]reate a token[^\n]*?\. )That token gains\b/g, '$1It gains'],
  [/\bproliferate twice\b/g, 'proliferate, then proliferate'],
  // "mills X cards. If ~ ..., that player mills twice that many cards instead": one mill or the other (CR 614.1a).
  [/(Target player) mills X cards\. If (this spell|~) (was cast from a graveyard), that player mills twice that many cards instead\./g, 'If $2 $3, $1 mills double X cards. Otherwise, $1 mills X cards.'],
  // "It's still a Cave land": the land types are kept either way (CR 205.1b).
  [/\bit's still a (?:Cave|Gate|Desert) land\b/gi, "It's still a land"],
  [/\bif it was a permanent card\b/gi, "if it's a permanent card"],
  // Convoke given to spells as they are cast (CR 702.51a) is a keyword the spells on the stack have.
  [/\bspells you cast have convoke\b/g, 'spells you control have convoke'],
  // "Whenever X and whenever Y" triggers on either (CR 603.2).
  [/\b(Whenever you cast a spell from exile) and whenever (a permanent you control enters from exile,)/g, '$1 or $2'],
  [/(target creatures\. )They gain\b/g, '$1Those creatures gain'],
  // What may become a creature stays a land (CR 205.1b): said after the offer, it adds nothing.
  [/(you may have it become a [^.]*? until end of turn\.) It's still a land\./gi, '$1'],
  [/\bRemove an (\w+) counter from (~|this land) and return it to its owner's hand:/g, "Remove an $1 counter from $2, Return $2 to its owner's hand:"],
  [/\b(Whenever an opponent casts a spell), if it's not their turn,( you)? /g, "$1 during a turn that isn't theirs, "],
  [/\band you create\b/g, 'and create'],
  // "An enchanted creature" is any creature with an Aura on it, not the one the source enchants.
  [/\b([Aa]n) enchanted (creature|permanent)( you control)?\b/g, "a $2$3 that's enchanted"],
  [/\band you draw an additional card\b/g, 'and draw a card'],
  // Only a land is basic, so "nonbasic" said first of the list leaves the same things (CR 205.4a).
  [/\btarget artifact, enchantment, or nonbasic land\b/g, 'target nonbasic land, artifact, or enchantment'],
  // "That player" after destroying an opponent's permanent is its controller.
  [/\b(Destroy target [^.]*? an opponent controls\. )That player may search\b/g, '$1Its controller may search'],
  // Affinity for Auras is this reduction of generic mana (CR 702.41a).
  [/^Enchantment spells you cast have affinity for Auras\.$/gm, 'Enchantment spells you cast cost {1} less to cast for each Aura you control.'],
  [/\b(dies or )is put into exile\b(?! from)/g, '$1is exiled'],
  [/^Equip legendary creature ((?:\{[^}\n]*\})+)$/gm, '$1: Attach this Equipment to target legendary creature you control. Activate only as a sorcery.'],
  // Each creature once, and then each Vehicle that is not one: the same total (CR 208).
  [/^(As long as enchanted permanent is a creature, it gets \+1\/\+1) for each creature and\/or Vehicle you control\.$/gm, '$1 for each creature you control.\nEnchanted permanent gets +1/+1 for each noncreature Vehicle you control as long as enchanted permanent is a creature.'],
  [/^You may cast artifact spells and colorless spells from the top of your library\.$/gm, 'You may cast artifact spells from the top of your library.\nYou may cast colorless spells from the top of your library.'],
  [/^During your turn, your opponents can't cast spells or activate abilities of artifacts, creatures, or enchantments\.$/gm, "Your opponents can't cast spells during your turn.\nYour opponents can't activate abilities of artifacts, creatures, or enchantments during your turn."],
  // What was spent on a spell never changes, so this "if" says which spells trigger it (CR 603.4).
  [/\b(Whenever an opponent casts a spell), if no mana was spent to cast it, counter that spell\b/g, '$1 that no mana was spent to cast, counter that spell'],
  // One ability with an "instead" is two, each usable only when the other is not (CR 602.5).
  [/^\{T\}: Add (\{[WUBRGC]\})\. If you played a land this turn, add (\{[WUBRGC]\}) instead\.$/gm, "{T}: Add $1. Activate only if you haven't played a land this turn.\n{T}: Add $2. Activate only if you played a land this turn."],
  [/\b(Choose a creature type\. Draw a card for each (?:creature|permanent) you control) of that type\b/g, '$1 of the chosen type'],
  [/\b(Choose a creature type\. Creatures you control) of that type\b/g, '$1 of the chosen type'],
  [/\bequal to 1 plus (the number of card types among cards in (?:your graveyard|your opponents' graveyards|all graveyards))/g, 'equal to $1 plus 1'],
  // A Blood token has no colour, so a colour it becomes is the same added or set (CR 105.3).
  [/\b(target Blood token you control becomes a 2\/2 black Bat creature with flying and haste in addition to its other) types\b/g, '$1 colors and types'],
  [/^Choose target creature\. (You lose \d+ life\. Until end of turn, )that creature gains\b/g, '$1target creature gains'],
  // Sacrificing none draws none, so "If you do" adds nothing (CR 608.2c).
  [/\b([Ss]acrifice any number of [^.]+?)\. (?:If you do, )?[Dd]raw that many cards\./g, '$1, then draw that many cards.'],
  [/\bEach land and Ally you control has\b/g, 'Lands and Allies you control have'],
  // "If C, instead do X." is "If C, do X instead." (CR 608.2c), for a search that ends in its shuffle.
  [/\b(If [^.]+?), instead (search [^.]+?, put them onto the battlefield tapped, then shuffle)\./g, '$1, $2 instead.'],
  [/\b(If [^.]+?), (search [^.]+?) instead, (put them onto the battlefield tapped, then shuffle)\./g, '$1, $2, $3 instead.'],
  [/\bthe upkeep of enchanted (creature|permanent|land)'s controller\b/g, "enchanted $1's controller's upkeep"],
  [/^(This creature gets [+-]\d+\/[+-]\d+ for each (?:Aura|Equipment)(?: you control)? attached) to it\b/g, '$1 to this creature'],
  [/\bThe "legend rule"/g, 'The legend rule'],
  [/\bat the beginning of the next turn's upkeep\b/gi, 'at the beginning of the next upkeep'],
  [/^You, planeswalkers you control, and other creatures you control have hexproof\./gim, 'You have hexproof.\nPlaneswalkers you control and other creatures you control have hexproof.'],
  [/(?<!(?:Enchanted|Equipped) [^.\n]*)\bhas hexproof unless it's attacking\./g, 'has hexproof as long as ~ isn\'t attacking.'],
  [/^Choose target artifact or enchantment\. Its owner shuffles it into their library\./gm, 'The owner of target artifact or enchantment shuffles it into their library.'],
  [/\bProliferate twice\./g, 'Proliferate, then proliferate.'],
  [/^You may cast ([A-Za-z]+) spells and ([A-Za-z]+) spells as though they had flash\./gm, 'You may cast $1 spells as though they had flash.\nYou may cast $2 spells as though they had flash.'],
  [/\bCommanders you control (have|get)\b/g, 'Commander permanents you control $1'],
  [/then shuffle and put the card on top/gi, 'then shuffle and put that card on top'],
  [/^Each other player discards a card\./gm, 'Each opponent discards a card.'],
  [/destroy all creatures you don't control and all planeswalkers you don't control/gi, "destroy all creatures and planeswalkers you don't control"],
  [/^If you control two or more other lands, (this land|~) enters tapped\./gim, '$1 enters tapped unless you control one or fewer other lands.'],
  [/(\b[Ww]henever a player casts [^,.]*), they (lose|gain) /g, '$1, that player $2s '],
  [/\+1\/\+1 counters on (him|her)\./g, '+1/+1 counters on it.'],
  [/^(When (?:this creature|this artifact|this enchantment|this permanent|~) enters(?: the battlefield)?), if it was kicked,/gm, '$1, if ~ was kicked,'],
  [/protection from (white|blue|black|red|green) and from (white|blue|black|red|green)/gi, 'protection from $1 and protection from $2'],
];

/** Rebound (CR 702.88a) is something a spell does as it finishes resolving: said after its instructions. */
function reboundLast(text: string): string {
  const m = /^(?:Rebound(?: \([^)]*\))?\n([^\n]+)|([^\n]+)\nRebound(?: \([^)]*\))?)$/.exec(text);
  return m ? (m[1] ?? m[2]) + ' Then this spell rebounds.' : text;
}

/**
 * Awaken N (CR 702.113a) is read as an optional additional cost of what the awaken cost has over the mana cost, and
 * the counters as what a spell that paid it does too. Not a kicker: nothing that asks for a kicked spell sees it.
 */
function awakened(text: string, manaCost: string): string {
  return text.replace(/^Awaken (\d+) *[—-] *((?:\{[^}]+\})+)(?: \([^)\n]*\))?$/m, (line, n: string, cost: string) => {
    const printed = manaCost.toUpperCase().match(/[WUBRGC]|\d+/g) ?? [];
    const left = [...cost.matchAll(/\{([^}]+)\}/g)].map((m) => (m[1] as string).toUpperCase());
    let generic = 0;
    for (const symbol of printed) {
      const at = left.indexOf(symbol);
      if (/^\d+$/.test(symbol)) generic += Number(symbol);
      else if (at >= 0) left.splice(at, 1);
      else return line;
    }
    const extra = left.map((s) => {
      if (!/^\d+$/.test(s)) return '{' + s + '}';
      const rest = Math.max(0, Number(s) - generic);
      return rest > 0 ? '{' + rest + '}' : '';
    }).join('');
    const count = ['', 'a', 'two', 'three', 'four', 'five', 'six'][Number(n)];
    if (!count || extra === '') return line;
    return 'As an additional cost to cast this spell, you may pay ' + extra + '.\nIf this spell\'s additional cost was paid, put ' + count + ' +1/+1 counter' + (Number(n) > 1 ? 's' : '') + ' on target land you control and it becomes a 0/0 Elemental creature with haste in addition to its other types.';
  });
}

function sameWords(text: string): string {
  return SAME_AS.reduce((t, [from, to]) => t.replace(from, to), text);
}

export function compileFace(printed: Card, file?: OverrideFile | null, opts: CompileOptions = {}): CompiledFace & { notes: string[] } {
  // A corrected type line changes how the text reads (a spell's text is its effect), CR 205.
  const card = applyCharOverrides(printed, file);
  const halves = fused(card, file, opts);
  if (halves) return { ...halves, summary: 'understood' };
  const tl = parseTypeLine(card.typeLine, card.mainType);
  const book: KeywordBook = { ...lowerKeys(file?.keywords ?? {}), ...(opts.keywords ?? {}) };
  const f: FaceCtx = {
    name: card.name, isSpell: tl.types.includes('instant') || tl.types.includes('sorcery'), subtypes: tl.subtypes,
    pool: opts.subtypes ?? poolSubtypes(opts.keywords),
    names: opts.names ?? poolNames(opts.keywords),
    book, typos: typosFrom(file), notes: [], depth: 0, links: linkWords(card.text),
  };
  const over: CardOverride | undefined = cardOverride(file, card.name);
  if (f.isSpell && !opts.asWay) {
    const changed = textChanged(card, file, opts);
    if (changed) return changed;
  }
  const lines = normalizeText(sameWords(writtenOut(reboundLast(paidModeKeywords(awakened(card.text, card.manaCost))), card)), { name: card.name, subtypes: tl.subtypes, typos: f.typos });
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
  for (const p of pieces) {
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
      const made = (lo || f.isSpell ? null : enterChoiceLine(p, spanOf(p), offered)) ?? anchoredTo(lo ? compilePiece(p, f, lo) : chosenSentences(p, (q) => compilePiece(q, f)), p.label, offered, card.text);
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
      // "If ..., ... instead" that reads as nothing alone changes the instruction on the line above:
      // the two are read as one text, and kept only when that reads whole.
      if (f.isSpell && !lo && openSpell && made.length === 1 && made[0] && (made[0].kind === 'unread' || made[0].conf === 'none') && p.modes.length === 0 && /^if\b.*\binstead\.?$/i.test(p.text.trim())) {
        const both: Piece = { ...openSpell, text: openSpell.text.replace(/[.;,]?\s*$/, '.') + ' ' + p.text, raw: openSpell.raw + '\n' + p.raw, reminders: [...openSpell.reminders, ...p.reminders], notes: [] };
        const joined = compilePiece(both, f);
        const one = joined.length === 1 ? joined[0] : undefined;
        if (one && one.kind === 'spell' && one.conf === 'understood' && readWholeOrByHand(one)) {
          abilities[abilities.length - 1] = one;
          openSpell = null;
          continue;
        }
      }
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
  const settled = settleChoices(markPuts(backup(abilities)));
  // Abilities of one card that speak of each other's exiles and choices (CR 607.2; links.ts).
  // "Enchant player" where the card means a creature by it stays unread (settleDesignations.ts).
  const linked = settleEnchantPlayer(linkFace(settled));
  // The guard on the rule in finish: whatever the passes above made of an ability, one with unread words runs nothing.
  const guarded = linked.map((a) => (readWholeOrByHand(a) ? a : unread(a.span.text, a.span, 'reader guard: instructions beside words that were not read')))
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
  return { abilities: guarded, summary, notes: [...new Set(f.notes)] };
}

/** "If this did not put it there": what the ability's moves put onto the battlefield is marked. */
function markPuts(abilities: AbilityIR[]): AbilityIR[] {
  return abilities.map((a) => (a.kind === 'triggered' && JSON.stringify(a.ifCond ?? null).includes('"notPutByMe"')
    ? JSON.parse(JSON.stringify(a).split('"op":"move",').join('"op":"move","markSource":true,')) as AbilityIR : a));
}

/**
 * Backup N (CR 702.165): as the creature enters, counters on target creature; if that is another one,
 * it also has the abilities printed below the keyword until end of turn. Left as it was read when one
 * of those is not understood.
 */
function backup(abilities: AbilityIR[]): AbilityIR[] {
  const at = abilities.findIndex((a) => /^Backup \d+\b/i.test(a.span.text));
  const first = abilities[at];
  if (!first) return abilities;
  const rest = abilities.slice(at + 1);
  if (rest.some((a) => a.conf !== 'understood')) return abilities;
  const n = Number(/\d+/.exec(first.span.text)?.[0]);
  const req: TargetReq = { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' };
  const it: Ref = { t: 'target', i: 0, req };
  const made: AbilityIR = {
    kind: 'triggered', conf: 'understood', span: first.span, optional: false, when: { ev: 'enters', filter: { nameIsSelf: true } },
    effect: { steps: [{ op: 'counters', kind: '+1/+1', n, on: it }, { op: 'if', cond: { c: 'is', what: it, filter: { other: true } }, then: { steps: [{ op: 'grant', what: it, abilities: rest, dur: 'untilEOT' }] } }] },
  };
  return [...abilities.slice(0, at), made, ...rest];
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
/**
 * An adventurer card or a prepared creature (CR 715) as a deck database writes it: one card with
 * both halves' text, types and costs, the text parted by a line of three dashes. null for any
 * other card.
 */
export function twoParts(card: Card): { front: Card; back: Card } | null {
  const layout = card.layout.trim().toLowerCase();
  const texts = card.text.split(/\n[ \t]*---[ \t]*\n/);
  // A Room (CR 709.5): each half is a door, with the Room's own type line.
  if (/\bRoom\b/.test(card.typeLine)) {
    const halves = card.name.split(' // ');
    const prices = card.manaCost.split(' // ');
    if (texts.length !== 2 || halves.length !== 2 || prices.length !== 2) return null;
    const door = (i: 0 | 1): Card => ({ ...card, layout: 'room', name: i === 0 ? card.name : halves[1] as string, text: (texts[i] as string).trim(), manaCost: prices[i] as string });
    return { front: door(0), back: door(1) };
  }
  if (layout !== 'adventure' && layout !== 'prepare') return null;
  const names = card.name.split(' // ');
  const types = card.typeLine.split(' // ');
  const costs = card.manaCost.split(' // ');
  if (texts.length !== 2 || names.length !== 2 || types.length !== 2 || costs.length !== 2) return null;
  const spell = types[1] as string;
  return {
    front: { ...card, text: (texts[0] as string).trim(), typeLine: types[0] as string, manaCost: costs[0] as string },
    back: { ...card, name: names[1] as string, text: (texts[1] as string).trim(), typeLine: spell, mainType: spell.startsWith('Instant') ? 'Instant' : 'Sorcery', manaCost: costs[1] as string, pt: undefined },
  };
}

export function compileCard(card: Card, overrides?: OverrideFile | null, opts: CompileOptions & { back?: Card } = {}): CompiledCard {
  const faces = [compileFace(card, overrides, opts)];
  if (opts.back) faces.push(compileFace(opts.back, overrides, opts));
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

