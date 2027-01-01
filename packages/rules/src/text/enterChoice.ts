// Choices made as a permanent enters (CR 614.12), read from card text:
//
//   "As ~ enters, choose a color."            a colour, a creature type ("two creature types"),
//   "As ~ enters, choose a card name."        a card name, a player, an opponent,
//   "As ~ enters, choose Dawn or Dusk."       or one of the anchor words the card offers,
//
// and what the rest of the card says about the choice: "of the chosen type", "of the chosen
// color", "with the chosen name" (grammar/filterMore.ts), "the chosen player" (grammar/player.ts),
// "one mana of the chosen color" (grammar/mana.ts), "spells you cast that target the chosen player"
// (grammar/playerRules.ts), and the lines under an anchor word ("Dawn — ...", "• Dawn — ..."),
// which are abilities the permanent has only while that word was chosen (CR 614.12b; AbilityIR
// onlyIfWord). The engine side is chosen.ts and enterChoice.ts.
//
// "When ~ enters, choose Dawn or Dusk." is what some cards write for the same thing. The words make
// it a triggered ability (CR 603.1), so it is read as one: the word is chosen as it resolves, and
// the lines under the words wait for it.
//
// Nothing is guessed: a line that speaks of a choice the card is not seen to make, or speaks of it
// where the engine could not look it up, is left for its controller to confirm (partial).
import { KNOWN_SUBTYPES } from './grammar/vocab.js';
import { isCreatureType } from '../creatureTypes.js';
import type { Color } from '@proxytable/shared';
import type { AbilityIR, CostPart, ReplacementOutcome, Span } from '../ir.js';
import { namesObjects } from '../ir.js';
import { CHOSEN_CARD_TYPES, landTypesToChoose } from '../chosen.js';
import { anchored } from './anchors.js';
import { nameKindOf, nameKindText } from './grammar/searchTheirs.js';
import type { Piece } from './split.js';

type Choice = Extract<ReplacementOutcome, { k: 'chooseAsEnters' }>;

const COLOR_LETTER: Readonly<Record<string, Color>> = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
/** "~ enters tapped. As it enters, choose a color." is two abilities on one line. */
const TAPPED_THEN_CHOOSE = /^(~ enters(?: the battlefield)? tapped\.)\s+(as (?:~|it) enters,? choose .*)$/i;

const HEAD = /^(as|when) (?:~|it) enters(?: the battlefield)?,? choose\s+(.*?)\s*[.:—–-]*\s*$/i;
// (The last "choose" of the line: a card's own name may hold the word.)
const RAW_OPTIONS = /^.*\bchoose\s+(.*?)\s*[.:—–-]*\s*$/i;
const WORD = /^[A-Z][\w'’-]*(?: (?:[A-Z][\w'’-]*|and|of|the|&))*$/;
const LABELLED = /^(.+?)\s*(?:—|–|:|\s-(?=\s))\s*(\S.*)$/;
const NUMBER: Readonly<Record<string, number>> = { a: 1, one: 1, two: 2, three: 3 };


/** A choice that is not between words: "a color", "two creature types", "a card name", "a player", "an opponent". */
function plainChoice(body: string): Choice | null {
  const b = body.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/^(?:a|one) colou?r$/.test(b)) return { k: 'chooseAsEnters', of: 'color' };
  const except = /^a colou?r other than (white|blue|black|red|green)$/.exec(b);
  if (except) return { k: 'chooseAsEnters', of: 'color', except: COLOR_LETTER[except[1] as string] as Color };
  // ("creatures types" is a slip for "creature types".)
  const types = /^(a|one|two|three) creatures? types?$/.exec(b);
  if (types) {
    const n = NUMBER[types[1] as string] ?? 1;
    return n === 1 ? { k: 'chooseAsEnters', of: 'creatureType' } : { k: 'chooseAsEnters', of: 'creatureType', n };
  }
  if (b === 'a card type') return { k: 'chooseAsEnters', of: 'cardType', options: [...CHOSEN_CARD_TYPES] };
  // "A basic land type", "a land type" (CR 305.6, 205.3i): kept as a type, which "of the chosen type" asks for.
  if (b === 'a basic land type') return { k: 'chooseAsEnters', of: 'cardType', options: landTypesToChoose(true) };
  if (b === 'a basic land type at random') return { k: 'chooseAsEnters', of: 'cardType', options: landTypesToChoose(true), random: true };
  if (b === 'a land type') return { k: 'chooseAsEnters', of: 'cardType', options: landTypesToChoose(false) };
  const but = /^a card type other than (\w+)(?: or (\w+))?$/.exec(b);
  if (but) return { k: 'chooseAsEnters', of: 'cardType', options: CHOSEN_CARD_TYPES.filter((x) => x !== but[1] && x !== but[2]) };
  // "Choose artifact, creature, enchantment, instant, or sorcery": one of the card types named.
  const named = b.split(/\s*,\s*(?:or\s+)?|\s+or\s+/);
  if (named.length > 1 && new Set(named).size === named.length && named.every((x) => CHOSEN_CARD_TYPES.includes(x))) return { k: 'chooseAsEnters', of: 'cardType', options: named };
  // "Choose Elemental, Elf, or Faerie": creature types, only those (CR 205.3m).
  const kinds = body.trim().split(/\s*,\s*(?:or\s+)?|\s+or\s+/);
  if (kinds.length > 1 && new Set(kinds).size === kinds.length && kinds.every((x) => KNOWN_SUBTYPES.includes(x) && isCreatureType(x))) return { k: 'chooseAsEnters', of: 'creatureType', options: kinds };
  const name = nameKindOf(b);
  if (name) return { k: 'chooseAsEnters', of: 'cardName', ...name };
  if (b === 'two players') return { k: 'chooseAsEnters', of: 'player', n: 2 };
  if (b === 'a player') return { k: 'chooseAsEnters', of: 'player' };
  if (b === 'an opponent') return { k: 'chooseAsEnters', of: 'opponent' };
  return null;
}

/** "Dawn or Dusk", "Dawn, Dusk, or Night": the words, as written; null for anything else. */
function wordOptions(written: string): string[] | null {
  const items = written.split(/\s*,\s*(?:or\s+)?|\s+or\s+/).map((x) => x.trim());
  if (items.length < 2 || items.length > 9 || !items.every((x) => WORD.test(x))) return null;
  return new Set(items.map((x) => x.toLowerCase())).size === items.length ? items : null;
}

interface Head { how: 'as' | 'when'; choice: Choice }

/**
 * The line that asks for the choice, read from the piece's first line (the words as the card writes them: its own
 * name may be among them). labels: the words other lines stand under. Card types that each have a line of their own
 * are anchor words like any others (CR 614.12b): what stands under a word not chosen does not apply.
 */
function headOf(p: Piece, labels: readonly string[]): Head | null {
  const m = HEAD.exec(p.text);
  if (!m) return null;
  const how = (m[1] as string).toLowerCase() as 'as' | 'when';
  const plain = how === 'as' ? plainChoice(m[2] as string) : null;
  if (plain && !(plain.of === 'cardType' && (plain.options ?? []).every((o) => labels.some((x) => same(x, o))))) return { how, choice: plain };
  const raw = RAW_OPTIONS.exec((p.raw.split('\n')[0] ?? '').trim());
  const options = raw ? wordOptions(raw[1] as string) : null;
  return options ? { how, choice: { k: 'chooseAsEnters', of: 'word', options } } : null;
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The pieces of a face with anchor words laid out: a header whose words are bullets under it
 * ("• Dawn — ...") becomes the header and one labelled piece for each bullet, as when the card
 * writes them on lines of their own. offered: the words of the headers that can be followed, that
 * is, whose every word labels a line of the card and whose bullets all carry one of the words.
 */
export function expandAnchors(pieces: readonly Piece[]): { pieces: Piece[]; offered: string[] } {
  const out: Piece[] = [];
  const offered: string[] = [];
  const headers: { options: string[]; from: number }[] = [];
  const labels = pieces.flatMap((p) => (p.label === undefined ? [] : [p.label]));
  for (const p of pieces) {
    const head = headOf(p, labels);
    const options = head && head.choice.of === 'word' ? head.choice.options ?? [] : null;
    if (!options) { out.push(p); continue; }
    if (p.modes.length === 0) { headers.push({ options, from: out.length }); out.push(p); continue; }
    // Bullets: each must be "Word — text" with one of the words, and every word must have one.
    const rawLines = p.raw.split('\n');
    const made: Piece[] = [];
    for (let k = 0; k < p.modes.length; k++) {
      const rawLine = (rawLines.length === p.modes.length + 1 ? rawLines[k + 1] as string : p.modes[k] as string).replace(/^\s*(?:•|\*|-(?=\s))\s*/, '');
      const label = LABELLED.exec(rawLine)?.[1];
      const rest = LABELLED.exec(p.modes[k] as string)?.[2];
      const word = label === undefined ? undefined : options.find((o) => same(o, label));
      if (word === undefined || rest === undefined) break;
      made.push({ line: p.line, raw: rawLines.length === p.modes.length + 1 ? rawLines[k + 1] as string : '• ' + p.modes[k], text: cap(rest), reminders: [], label: word, modes: [], notes: [] });
    }
    if (made.length !== p.modes.length || p.rider !== undefined || !options.every((o) => made.some((q) => q.label === o))) { out.push(p); continue; }
    const { rider: _rider, plainModes: _plain, ...rest } = p;
    out.push({ ...rest, raw: rawLines[0] ?? p.raw, modes: [] }, ...made);
    offered.push(...options);
  }
  for (const h of headers) {
    if (h.options.every((o) => out.some((q, i) => i !== h.from && q.label !== undefined && same(q.label, o)))) offered.push(...h.options);
  }
  return { pieces: out, offered };
}

/**
 * The ability of a line that asks for a choice as the permanent enters, or null when the line is
 * not one this file reads. offered: the anchor words that can be followed (expandAnchors).
 */
export function enterChoiceLine(p: Piece, span: Span, offered: readonly string[]): AbilityIR[] | null {
  if (p.modes.length > 0) return null;
  const head = headOf(p, offered);
  if (!head) return null;
  const c = head.choice;
  if (c.of === 'word' && !(c.options ?? []).every((o) => offered.some((x) => same(x, o)))) return null;
  // CR 614.12: a replacement effect of the permanent's own entering.
  if (head.how === 'as') return [{ kind: 'replacement', rep: { event: 'enter', match: { what: 'self' }, apply: c }, conf: 'understood', span }];
  // "When ~ enters, choose Dawn or Dusk.": a triggered ability (CR 603.1); the source remembers the word (chance.ts).
  return [{
    kind: 'triggered', when: { ev: 'enters', filter: { nameIsSelf: true } }, optional: false,
    effect: { steps: [{ op: 'chooseValue', of: 'word', options: [...(c.options ?? [])], remember: true }] }, conf: 'understood', span,
  }];
}

/**
 * The abilities read from a line under an anchor word: each exists only while its word was chosen
 * (CR 614.12b). A word the card offers in a way this file could not follow keeps the line partial
 * (anchors.ts), as does an ability that would have to work before the choice is made.
 */
export function anchoredTo(made: AbilityIR[], label: string | undefined, offered: readonly string[], cardText: string): AbilityIR[] {
  const word = label === undefined ? undefined : offered.find((o) => same(o, label));
  if (word === undefined) return anchored(made, label, cardText);
  return made.map((a): AbilityIR => {
    if (a.kind === 'unread') return a;
    // How the permanent itself enters is settled before any word is chosen; a deck rule is not about a permanent at all.
    const early = (a.kind === 'replacement' && a.rep.event === 'enter' && (a.rep.match.what === undefined || a.rep.match.what === 'self')) || a.kind === 'deckRule'
      || ((a.kind === 'static' || a.kind === 'activated' || a.kind === 'triggered') && a.zone !== undefined && a.zone !== 'battlefield');
    if (early && a.conf === 'understood') return { ...a, conf: 'partial', why: 'this ability is under the anchor word "' + word + '", which is chosen only once the permanent has entered' };
    return { ...a, onlyIfWord: word };
  });
}

/**
 * What a line reads as; when it reads as nothing, speaks of a choice and is two or more sentences
 * ("Creatures you control of the chosen type get +1/+1. Creatures your opponents control of the
 * chosen type get -1/-1."), each sentence on its own, kept only if every one is a static ability
 * read whole: two static abilities written on one line are two abilities all the same (CR 113.3d).
 */
export function chosenSentences(p: Piece, read: (q: Piece) => AbilityIR[]): AbilityIR[] {
  const two = p.modes.length === 0 ? TAPPED_THEN_CHOOSE.exec(p.text) : null;
  if (two) {
    const [first, second] = [two[1] as string, two[2] as string].map((text): Piece => ({ ...p, text, reminders: [], notes: [] })) as [Piece, Piece];
    return [...read(first), ...(enterChoiceLine(second, { line: p.line, from: 0, to: p.raw.length, text: p.raw }, []) ?? read(second))];
  }
  const whole = read(p);
  if (whole.length !== 1 || whole[0]?.kind !== 'unread' || p.modes.length > 0 || !/\bthe chosen\b/i.test(p.text)) return whole;
  const sentences = p.text.split(/(?<=\.)\s+(?=[A-Z~])/).map((s) => s.trim()).filter((s) => s !== '');
  if (sentences.length < 2 || sentences.some((s) => /^(?:it|they|that|those|then|otherwise)\b/i.test(s))) return whole;
  const each = sentences.map((s) => read({ ...p, text: s, reminders: [], notes: [] }));
  return each.every((abs) => abs.length > 0 && abs.every((a) => a.kind === 'static' && a.conf === 'understood')) ? each.flat() : whole;
}

type Kind = Choice['of'];
type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Whether anything under v speaks of a choice of these kinds. */
function speaksOf(v: unknown, into: Set<Kind>): Set<Kind> {
  if (Array.isArray(v)) { for (const x of v) speaksOf(x, into); return into; }
  if (!isRec(v)) { if (v === 'chosenPlayer' || v === 'otherChosen') into.add('player'); return into; }
  if (v.chosenType === true || ((v.k === 'addTypes' || v.k === 'setTypes') && v.chosen === true)) into.add('creatureType');
  if (v.chosenColor === true || (v.choices === 'chosenColor' && v.noted !== true)) into.add('color');
  if (v.chosenName === true) into.add('cardName');
  if (v.targetsChosenPlayer === true || v.chosenSide === true || (typeof v.ev === 'string' && (v.player === 'chosen' || v.player === 'eitherChosen'))) into.add('player');
  for (const [k, x] of Object.entries(v)) if (k !== 'span') speaksOf(x, into);
  return into;
}
const speaks = (v: unknown): boolean => speaksOf(v, new Set()).size > 0;

/**
 * Whether every mention of the choice in a stands where the engine looks it up from the source:
 * who a continuous effect of a static ability affects (layers.ts), the spells of a cost change or
 * of a "can't cast" (playerRules.ts), the event and the "if" of a triggered ability (triggers.ts)
 * and the instructions of an effect (effects/context.ts). Not the condition of a static ability,
 * a rule about attacking or blocking, a cost, or a replacement effect.
 */
function placed(a: AbilityIR): boolean {
  // A count of what the chosen player has is asked from the source (statics.ts quantityPrinted).
  const countedOf = (v: unknown): unknown => JSON.parse(JSON.stringify(v).replaceAll(',"of":{"t":"player","p":"chosenPlayer"}', ''));
  switch (a.kind) {
    case 'static':
      if (speaks(a.cond)) return false;
      return a.mods.every((m) => {
        // Protection from the chosen colour is put in as the grant is made (statics.ts).
        if (!('rule' in m) && m.modify.k === 'addAbilities' && m.modify.abilities.every((x) => x.kind === 'keyword' && x.kw === 'protection' && x.filter?.chosenColor === true)) return true;
        // "Enchanted land is the chosen type" (statics.ts).
        if (!('rule' in m) && m.modify.k === 'setTypes' && m.modify.chosen && 't' in m.affected && m.affected.t === 'enchanted') return true;
        if (!('rule' in m)) return (!speaks(countedOf(m.modify)) || givesChosenProtection(m.modify) || (m.modify.k === 'addTypes' && 't' in m.affected && m.affected.t === 'self') || ((m.modify.k === 'addTypes' || m.modify.k === 'setTypes') && 'filter' in m.affected) || ((m.modify.k === 'setColors' || m.modify.k === 'addColors') && m.modify.chosenColor === true)) && !('filter' in m.affected && speaksOf(m.affected, new Set()).has('player'));
        if (m.rule.k === 'costChange') return !speaks(m.rule.per) && !speaksOf(m.rule.spells, new Set()).has('player') && m.rule.who !== 'chosenPlayer';
        // The top card, or a card of a graveyard, that may be cast (castWays.ts asks from the source).
        if (m.rule.k === 'castFrom') return !speaks({ ...m.rule, cards: null }) && !speaksOf(m.rule.cards, new Set()).has('player');
        if (m.rule.k === 'playerCant' && m.rule.what === 'activate') return [...speaksOf(m.rule, new Set())].join() === 'cardName';
        // The name a player has protection from is asked of the source (playerRules.ts qualityFits).
        if (m.rule.k === 'playerCant' && m.rule.what === 'protected') return [...speaksOf(m.rule, new Set())].join() === 'cardName';
        // "Activated abilities of sources with the chosen name cost {2} more" (costs.ts abilitiesLess asks from the source).
        if (m.rule.k === 'abilitiesLess') return [...speaksOf(m.rule, new Set())].join() === 'cardName' && !speaks(m.rule.n);
        if (m.rule.k === 'maxHandSize') return !speaks(m.rule.n);
        if (m.rule.k === 'playerCant') return m.rule.what === 'cast' && m.rule.who !== 'chosenPlayer';
        // Mana of the chosen colour gives more of it (mana.ts asks the source).
        if (m.rule.k === 'tapBonus') return !speaks({ ...m.rule, chosenColor: undefined });
        return !speaks(m.rule);
      });
    case 'triggered': {
      const { effect: _effect, ...event } = a;
      // "Whenever the chosen player ...": the event's own player is asked from the source (enchantPlayer.ts eventPlayerIs).
      return !speaksOf({ ...event, when: { ...a.when, player: undefined } }, new Set()).has('player');
    }
    // The color its mana must have is asked from the source (costs.ts genericOf).
    case 'activated': return !speaks({ ...a.cost, only: undefined, parts: a.cost.parts.map(chosenOf) }) && !speaks(a.cond);
    case 'spell': return true;
    // What enters, as the permanent that made the choice sees it (replace.ts).
    case 'replacement': if (countsOnce(a)) return true; return !speaks({ ...a, rep: { ...a.rep, match: null } }) && (!speaks(a.rep.match) || ((a.rep.event === 'enter' || (a.rep.event === 'triggerFires' && !speaks(a.rep.match.cause)) || a.rep.event === 'damage') && (a.rep.event === 'damage' || !speaksOf(a.rep.match, new Set()).has('player'))));
    default: return !speaks(a);
  }
}

/** A part of a cost paid with "a creature of the chosen type": what it can be is asked with its source (costs.ts candidatesFor). */
const chosenOf = (p: CostPart): unknown => (namesObjects(p) && p.what.t === 'choose' ? { ...p, what: null } : p);
/** "As ~ enters, choose a creature type. ~ enters with a counter on it for each creature you control of the chosen type": counted once the choice is made (replace.ts enteringAfterChoice). */
const countsOnce = (a: Extract<AbilityIR, { kind: 'replacement' }>): boolean => a.rep.event === 'enter' && a.rep.match.what === 'self' && a.rep.apply.k === 'entersWithCounters' && !a.rep.optional
  && [...speaksOf(a, new Set())].join() === 'creatureType' && !speaks({ ...a, rep: { ...a.rep, apply: null } });

/** Protection from the chosen color: the quality is looked up as the ability is given (statics.ts chosenQuality). */
const givesChosenProtection = (m: unknown): boolean => isRec(m) && m.k === 'addAbilities' && Array.isArray(m.abilities) && m.abilities.every((x) => isRec(x) && x.kind === 'keyword' && (x.kw === 'protection' || x.kw === 'landwalkOf') || !speaks(x));

/** Whether an effect asks for a creature type as it resolves (StepIR chooseValue). */
const asksType = (a: AbilityIR): boolean => /"op":"chooseValue","of":"(creatureType|cardName|color)"/.test(JSON.stringify(a)) && a.kind !== 'replacement';

/**
 * Whether everything a triggered or activated ability says of a choice comes after the one
 * instruction that makes it (CR 608.2d), in no target (those are chosen before, CR 601.2c), and of
 * that kind of thing.
 */
function choosesFirst(a: AbilityIR): boolean {
  if (a.kind !== 'triggered' && a.kind !== 'activated') return false;
  const { effect, ...around } = a;
  const text = JSON.stringify(effect);
  const made = [...text.matchAll(/"op":"chooseValue","of":"(creatureType|cardName|color)"/g)];
  const [one] = made;
  if (made.length !== 1 || !one || speaks(around) || text.includes('"op":"addMana"') || text.includes('"chosen":true')) return false;
  let aimed = false;
  JSON.stringify(effect, (k, v: unknown) => { if (k === 'req' && speaks(v)) aimed = true; return v; });
  if (aimed || [...speaksOf(effect, new Set())].some((k) => k !== one[1])) return false;
  const first = text.search(/"chosen(?:Type|Color|Name)":true/);
  return first < 0 || first > (one.index ?? 0);
}

/** What a spell has chosen by its first instruction, as it resolves: a creature type or a card name (CR 608.2d). */
function chosenAtFirst(a: AbilityIR): Kind[] {
  const first = a.kind === 'spell' ? a.effect.steps[0] : undefined;
  // Its targets are chosen before that (CR 601.2c): one "of the chosen color" can't be told.
  let aimed = false;
  JSON.stringify(a, (k, v: unknown) => { if (k === 'req' && speaks(v)) aimed = true; return v; });
  if (aimed) return [];
  return first?.op === 'chooseValue' && (first.of === 'creatureType' || first.of === 'cardName' || first.of === 'color') ? [first.of] : [];
}

/** The kinds of choice the abilities of a face make as its permanent enters. */
function made(abilities: readonly AbilityIR[]): Set<Kind> {
  const out = new Set<Kind>();
  for (const a of abilities) {
    // "As ~ enters, look at an opponent's hand, then choose any card name" (enterDeed.ts).
    if (a.kind === 'replacement' && a.conf === 'understood' && a.rep.apply.k === 'asEnters' && a.rep.apply.effect.steps.some((s) => s.op === 'chooseValue' && s.kept)) out.add('cardName');
    if (a.kind === 'replacement' && a.conf === 'understood' && a.rep.apply.k === 'asEnters' && a.rep.apply.effect.steps.some((s) => s.op === 'choosePlayer' && s.kept)) out.add('player');
    if (a.kind === 'triggered' && a.conf === 'understood' && a.when.ev === 'enters' && a.when.filter?.nameIsSelf && a.effect.steps.some((s) => s.op === 'choosePlayer' && s.same)) out.add('player');
    // A spell that chooses a creature type as its first instruction, as it resolves (CR 608.2d).
    for (const k of chosenAtFirst(a)) out.add(k);
    if (a.kind === 'replacement' && a.conf === 'understood' && a.rep.apply.k === 'chooseAsEnters' && a.onlyIfWord === undefined) {
      out.add(a.rep.apply.of);
      // "The chosen player" is also a chosen opponent.
      if (a.rep.apply.of === 'opponent') out.add('player');
      // "Of the chosen type" is said of a card type as well (chosen.ts chosenFits).
      if (a.rep.apply.of === 'cardType') out.add('creatureType');
    }
  }
  return out;
}

/**
 * The last word on a face's abilities that speak of a choice: kept as read only when the face is
 * seen to make that choice as it enters and the mention stands where the engine can look it up;
 * otherwise partial, for its controller to confirm or carry out by hand.
 */
export function settleChoices(abilities: readonly AbilityIR[]): AbilityIR[] {
  if (!abilities.some((a) => a.kind !== 'unread' && (speaks(a) || asksType(a)))) return [...abilities];
  const have = made(abilities);
  return abilities.map((a): AbilityIR => {
    if (a.kind === 'unread' || a.conf !== 'understood') return a;
    // An ability writes what it chose into the instructions after the choice (chosen.ts pinChosen); a mana ability runs none of that.
    if (a.kind !== 'spell' && asksType(a) && !choosesFirst(a)) return { ...a, conf: 'partial', why: 'something is chosen as this resolves, which the engine does not follow here' };
    if (a.kind !== 'spell' && asksType(a)) return a;
    const needs = [...speaksOf(a, new Set())];
    if (needs.length === 0) return a;
    // "Choose a creature type. ...": a spell makes the choice itself as it resolves, before it speaks of it.
    const itself = new Set<Kind>(chosenAtFirst(a));
    if (!needs.every((k) => have.has(k) || itself.has(k))) return { ...a, conf: 'partial', why: 'this speaks of a choice the engine does not see the card make as it enters' };
    if (!placed(a)) return { ...a, conf: 'partial', why: 'this speaks of the choice made as the card entered in a place where the engine does not follow it yet' };
    return a;
  });
}

const NUMBER_WORDS = ['zero', 'a', 'two', 'three', 'four', 'five'];

/** "As ~ enters, choose a color.", in the words this file reads back. */
export function enterChoiceText(c: Choice): string {
  const colorName = c.except === undefined ? undefined : Object.keys(COLOR_LETTER).find((k) => COLOR_LETTER[k] === c.except);
  const what = c.of === 'color' ? 'a color' + (colorName ? ' other than ' + colorName : '')
    : c.of === 'creatureType' ? (c.options ? c.options.slice(0, -1).join(', ') + ', or ' + c.options[c.options.length - 1] : (c.n ?? 1) === 1 ? 'a creature type' : (NUMBER_WORDS[c.n ?? 1] ?? String(c.n)) + ' creature types')
    : c.of === 'cardType' ? ((c.options ?? []).length === CHOSEN_CARD_TYPES.length ? 'a card type' : c.options?.join() === landTypesToChoose(true).join() ? 'a basic land type' : c.options?.join() === landTypesToChoose(false).join() ? 'a land type' : (c.options ?? []).slice(0, -1).join(', ') + ', or ' + (c.options ?? [])[(c.options ?? []).length - 1])
    : c.of === 'cardName' ? nameKindText(c.kind) : c.of === 'player' ? ((c.n ?? 1) === 1 ? 'a player' : (NUMBER_WORDS[c.n ?? 1] ?? String(c.n)) + ' players') : c.of === 'opponent' ? 'an opponent'
    : (c.options ?? []).length > 2 ? (c.options ?? []).slice(0, -1).join(', ') + ', or ' + (c.options ?? [])[(c.options ?? []).length - 1] : (c.options ?? []).join(' or ');
  return 'As ~ enters, choose ' + what + (c.random ? ' at random' : '');
}
