// Splitting normalised lines into abilities (docs/RULES-ENGINE.md section 3.2, step 2).
//
//  - One line is one ability (CR 113.2c: paragraph breaks separate abilities), except:
//  - a bullet line ("• Draw a card.") is a mode of the ability above it (CR 700.2);
//  - a line wrapped mid-sentence (it starts in lower case and the line above did not end a
//    sentence, or the line above ends in a word that no sentence ends with) is joined to the line above;
//  - a second trigger sentence on one line ("... . When ~ dies, ...") starts a new ability;
//  - a quotation alone on its line, with or without an attribution, is flavour, not rules;
//  - on an instant or sorcery (SplitOptions.spell), whose lines are one effect carried out in
//    order (CR 608.2c): the lines under a "Choose one —" that has no bullets are its modes, and a
//    line that begins "Then" or speaks of "that creature" / "that player" without saying which
//    goes on from the line above;
//  - "If you control a Plains, you may choose both." under a list of modes belongs to the list
//    (Piece.rider).
// Keyword lists ("Flying, haste") are split by splitKeywordList, which the compiler calls once
// it knows the items are keywords. Quoted granted abilities stay inside their ability: the lexer
// makes each one a single token, read by a nested parse (grammar/kit.ts compileQuoted).
import type { NormLine } from './normalize.js';

export interface Piece {
  /** 1-based line of the card text where the ability starts. */
  line: number;
  /** The original wording, for display (several lines for a wrapped or modal ability). */
  raw: string;
  text: string;
  reminders: string[];
  label?: string;
  /** Bullet lines under it, for "Choose one —". */
  modes: string[];
  notes: string[];
  /** The modes were written without bullets, one line each (the lines of raw after the first). */
  plainModes?: true;
  /** A line after the modes that says how many may be chosen ("If ..., you may choose both."). */
  rider?: string;
  /** On the first of the abilities one printed line was split into: how many they are, and the line's whole text. */
  parts?: number;
  whole?: string;
  /** One of several abilities written on the same printed line: it is shown by its own sentence. */
  sentence?: true;
  /** The printed lines under it as they were written (bullets, modes without bullets, a rider): its text has none of them. */
  under?: string[];
}

export interface SplitOptions {
  /** The text is an instant's or sorcery's: its lines are the instructions of one effect (CR 608.2c). */
  spell?: boolean;
}

/** A line that ends by asking for a choice of modes: "Choose one —", "When ~ enters, choose two —", "Choose up to two —" (CR 700.2). */
export const MODE_HEADER = /(?:^|[\s,.:])choose (?:(?:one|two|three|one or both|one or more|any number)\b[^.•]*|up to (?:one|two|three|that many)(?: of them)?\s*)—\s*$/i;
/** A line about the number of modes itself: never a mode. */
const MODE_RIDER = /\byou may choose (?:both|two|three|all three|more|any number|up to \w+)\b/i;
const BACK_REFERENCE = /\b(?:that|those) (creature|player|permanent)s?\b/i;

/**
 * True when a line of a spell goes on from the line above: it begins "Then", or it speaks of "that
 * creature", "that player" or "that permanent" and nothing in the line says which one.
 */
export function continues(text: string): boolean {
  if (/^then\b/i.test(text)) return true;
  const m = BACK_REFERENCE.exec(text);
  if (!m) return false;
  const before = text.slice(0, m.index).toLowerCase();
  const noun = (m[1] as string).toLowerCase();
  const said = noun === 'player' ? /\b(?:players?|opponents?|controllers?|owners?)\b/ : noun === 'creature' ? /\bcreatures?\b/ : /\b(?:permanents?|creatures?|artifacts?|enchantments?|lands?)\b/;
  // "~ deals 2 damage to any target. If ..., that creature can't be regenerated": the target says it.
  return !said.test(before) && !/\bany target\b/.test(before);
}

export interface SplitResult { pieces: Piece[]; flavour: number[] }

/** A line that rolls one die, and a row of the results table under it: "1-13 | ...", "20 | ...", "15+ | ...". */
const ROLLS = /\broll (?:a|an|one|two) (?:d\d+|[\w-]+-sided die)\b/i;
const TABLE_ROW = /^(\d+\s*(?:[-–—]\s*\d+|\+)?)\s*\|\s*(\S.*)$/;
export const BULLET = /^\s*(?:•|\*|-(?=\s))\s*/;
const QUOTE_LINE = /^"[^"]*"\s*(?:[—-]?\s*[A-Z~][\w .'~-]*)?$/;
// A second trigger sentence, or "~ enters tapped ..." written after a mana ability on the same line.
// Not "When ... this turn, ...": that sets up a delayed trigger and belongs to the effect before it (CR 603.7b).
const NEW_TRIGGER = /(?<=[.!])\s+(?=(?:When(?!\s+you\s+do|\s+damage\s+is\s+prevented\s+this\s+way)|Whenever|At the beginning of(?!\s+that\s+(?:turn's\s+end\s+step|combat)\b))\b(?![^.,]*\bthis turn,)|~ enters tapped\b)/;

/** On an instant or sorcery, its own rule about being countered after what it does: it works while the spell waits on the stack (CR 113.6), so it is no instruction. */
const OWN_COUNTER_RULE = /(?<=[.!])\s+(?=(?:If [^.,]+, )?(?:~|this spell) can't be countered(?: (?:if|as long as) [^.,]+)?\.?$)/i;
/**
 * A line that ends in one of these words goes on in the next, whatever that starts with ("you gain" / "1 life", "create a 1/1 white" /
 * "Soldier creature token"). Only words no sentence ends with: many homemade cards leave out the full stop.
 */
const GOES_ON = /(?:\b(?:an?|the|of|to|from|with|and|or|your|their|its|(?<!any )target|another|gains?|loses?|draws?|creates?|puts?|deals?|discards?|gets?|has|have|is|are|whenever|when|if|until)|\bcreates? [\w ]{1,30}? [\dXx]+\/[\dXx]+(?: (?:white|blue|black|red|green|colorless))*)$/i;

/**
 * A trigger sentence that speaks of the sentence before it ("When you sacrifice an Aura this way",
 * "When that mana is spent to cast ...", "When its power becomes 3 this way", "At the beginning of
 * the next end step"): reflexive or linked (CR 603.7, 603.12), so it is no ability of its own and
 * stays with its printed line. Only the event, up to its comma, is looked at.
 */
const LINKED_SENTENCE = /^(?:when|whenever|at the beginning of)\b[^,.]*?\b(?:this way|this mana|that (?:mana|creature|card|land|permanent|spell|player|token|artifact|enchantment|aura|equipment|turn|many|much)|those|it|its|you do|they do|does|the next|your next|their next)\b/i;

/** The sentences of one line that are abilities of their own: a linked sentence goes on from the one before. */
function ownSentences(parts: readonly string[]): string[] {
  const out: string[] = [];
  for (const p of parts) {
    // ("Whenever you cast a spell this way" has a reading of its own: only spells cast by the permission before it, grammar/casts.ts.)
    if (out.length > 0 && LINKED_SENTENCE.test(p) && !/^whenever you cast [^,.]*\bthis way,/i.test(p)) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out;
}

/** Lines into abilities. */
export function splitAbilities(lines: readonly NormLine[], opts: SplitOptions = {}): SplitResult {
  const pieces: Piece[] = [];
  const flavour: number[] = [];
  /** The piece whose modes are being gathered from lines without bullets. */
  let gathering: Piece | null = null;
  for (const l of lines) {
    const text = l.text;
    if (text === '') {
      // A line of reminder text alone explains the line above it, as a keyword's reminder does.
      const last = pieces[pieces.length - 1];
      if (last && l.reminders.length > 0) last.reminders.push(...l.reminders);
      continue;
    }
    if (QUOTE_LINE.test(text) && l.reminders.length === 0) { flavour.push(l.line); continue; }
    const last = pieces[pieces.length - 1];
    // A results table under "roll a d20:" (CR 706.3): each row belongs to the ability that rolls
    // (CR 706.3b). The row's numbers are kept between bars for the reader (grammar/chance.ts rollTable).
    const row = last && last.modes.length === 0 && ROLLS.test(last.text) ? TABLE_ROW.exec(text) : null;
    if (row && last) {
      last.text = last.text.replace(/\s*$/, '') + ' | ' + (row[1] as string).replace(/\s+/g, '') + ' | ' + (row[2] as string);
      last.raw += '\n' + l.raw;
      last.reminders.push(...l.reminders);
      last.notes.push(...l.notes);
      gathering = null;
      continue;
    }
    if (BULLET.test(text) && last) {
      last.modes.push(text.replace(BULLET, ''));
      last.raw += '\n' + l.raw;
      (last.under ??= []).push(l.raw);
      gathering = null;
      continue;
    }
    // "If you control a Plains, you may choose both." after the modes: about the list, not a mode or an ability.
    if (last && last.modes.length > 0 && last.rider === undefined && MODE_RIDER.test(text)) {
      last.rider = text;
      last.raw += '\n' + l.raw;
      (last.under ??= []).push(l.raw);
      gathering = null;
      continue;
    }
    // Modes written without bullets under "Choose one —" (CR 700.2): each line is a mode, not an
    // instruction of its own; a line wrapped in the middle of a sentence goes on with its mode.
    if (gathering && gathering === last) {
      // "Then ..." under modes without bullets: part of the last mode, or done after whichever was
      // chosen? The words do not say, so it is neither: the players carry it out (Piece.rider).
      if (last.modes.length > 0 && continues(text)) {
        last.rider = text;
        last.raw += '\n' + l.raw;
        (last.under ??= []).push(l.raw);
        gathering = null;
        continue;
      }
      const open = last.modes.length > 0 && /^[a-z]/.test(text) && !/[.:"!]$/.test(last.modes[last.modes.length - 1] as string);
      if (open) last.modes[last.modes.length - 1] += ' ' + text;
      else last.modes.push(text);
      last.plainModes = true;
      last.raw += '\n' + l.raw;
      (last.under ??= []).push(l.raw);
      continue;
    }
    if (opts.spell && last && last.modes.length === 0 && !/^as an additional cost\b/i.test(last.text) && continues(text)) {
      last.text = last.text.replace(/[.;,]?\s*$/, '.') + ' ' + text;
      last.raw += '\n' + l.raw;
      last.reminders.push(...l.reminders);
      last.notes.push(...l.notes);
      continue;
    }
    if (last && last.modes.length === 0 && (GOES_ON.test(last.text) || (/^[a-z]/.test(text) && !/[.:"!]$/.test(last.text) && !/^(?:at the beginning of each|flying|haste|vigilance|trample|reach|menace|lifelink|deathtouch|defender|indestructible|hexproof|shroud|flash|prowess|first strike|double strike|ward|equip|crew)\b/i.test(text)))) {
      last.text += ' ' + text;
      last.raw += '\n' + l.raw;
      last.reminders.push(...l.reminders);
      continue;
    }
    const parts = ownSentences(text.split(NEW_TRIGGER).flatMap((p) => (opts.spell ? p.split(OWN_COUNTER_RULE) : [p])).map((p) => p.trim()).filter((p) => p !== ''));
    parts.forEach((p, k) => {
      const piece: Piece = { line: l.line, raw: l.raw, text: p, reminders: k === 0 ? [...l.reminders] : [], modes: [], notes: k === 0 ? [...l.notes] : [] };
      if (k === 0 && l.label !== undefined) piece.label = l.label;
      if (k === 0 && parts.length > 1) { piece.parts = parts.length; piece.whole = text; }
      if (parts.length > 1) piece.sentence = true;
      pieces.push(piece);
    });
    const made = pieces[pieces.length - 1];
    gathering = opts.spell && made && parts.length === 1 && MODE_HEADER.test(text) ? made : null;
  }
  return { pieces, flavour };
}

/**
 * The items of a keyword list ("Flying, vigilance, ward {2}", "Menace and haste"), or null when
 * any item is not a keyword by isKeyword. Commas inside braces do not split.
 */
export function splitKeywordList(text: string, isKeyword: (item: string) => boolean): string[] | null {
  const body = text.replace(/[.;]\s*$/, '').trim();
  if (body === '') return null;
  // "Equip—Pay {3} or remove a counter from ~": either cost, so an equip ability for each (CR 702.6a, 702.6e).
  const either = /^equip\s*[—–-]\s*pay ((?:\{[^}]*\})+) or (.+)$/i.exec(body);
  if (either) {
    const two = ['Equip ' + either[1], 'Equip—' + either[2]];
    return two.every(isKeyword) ? two : null;
  }
  const items: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of body) {
    if (ch === '{') depth++;
    if (ch === '}') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) { items.push(cur); cur = ''; continue; }
    cur += ch;
  }
  items.push(cur);
  const out = items.flatMap((x) => x.trim().replace(/^and\s+/i, '').split(/\s+and\s+(?=[a-z])/i)).map((x) => x.trim()).filter((x) => x !== '');
  if (out.length === 0) return null;
  return out.every(isKeyword) ? out : null;
}
