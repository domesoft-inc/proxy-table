// Writes a Cockatrice deck file (.cod) as Cockatrice itself writes one.
//
// Ported from Cockatrice (https://github.com/Cockatrice/Cockatrice), licensed GPL-2.0:
//   libcockatrice_deck_list/libcockatrice/deck_list/deck_list.cpp (DeckList::write, Metadata::write,
//     saveToFile_Native)
//   libcockatrice_deck_list/libcockatrice/deck_list/tree/inner_deck_list_node.cpp (writeElement)
//   libcockatrice_deck_list/libcockatrice/deck_list/tree/abstract_deck_list_card_node.cpp (writeElement)
// The element and attribute names, their order and the layout (four-space indent, as Qt's XML writer
// formats it) follow those files. Pure string logic, browser-safe.
import type { DeckEntry, DeckList, DeckZone } from './deck.js';
import { isCommanderZone } from './deck.js';

/** Cockatrice's top-level zones in the order they are written, with the name each carries in the file. */
const BOARDS: readonly [DeckZone, string][] = [
  ['main', 'main'],
  ['side', 'side'],
  ['tokens', 'tokens'],
  ['maybe', 'maybeboard'],
];

/** The name of the nested zone commanders are written in when an entry does not carry its own. */
export const COMMANDER_ZONE_NAME = 'Commander';

/** The board an entry is written under: commanders sit in a zone of their own inside the main deck. */
const boardOf = (entry: DeckEntry): DeckZone => (entry.zone === 'commander' ? 'main' : entry.zone);

/** The deck's own zone an entry is nested in, if any. */
const nestedIn = (entry: DeckEntry): string | undefined => (entry.zone === 'commander' ? (isCommanderZone(entry.customZone) ? entry.customZone : COMMANDER_ZONE_NAME)
  // Another board's group with the commander zone's name would be read back as the commander's.
  : isCommanderZone(entry.customZone) ? entry.customZone + ' group' : entry.customZone);

/** Characters XML 1.0 cannot carry at all. */
const dropUnwritable = (text: string): string => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

/** Text content, escaped as Qt's writer escapes it. */
function escapeText(text: string): string {
  return dropUnwritable(text)
    .replace(/\r\n?/g, '\n')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** An attribute value: white space other than a space is written as a character reference, so it survives reading. */
function escapeAttribute(text: string): string {
  return dropUnwritable(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

function cardLine(entry: DeckEntry, indent: string): string {
  let line = indent + '<card number="' + entry.count + '" name="' + escapeAttribute(entry.name) + '"';
  if (entry.set !== '') line += ' setShortName="' + escapeAttribute(entry.set) + '"';
  if (entry.num !== '') line += ' collectorNumber="' + escapeAttribute(entry.num) + '"';
  if (entry.uuid !== undefined && entry.uuid !== '') line += ' uuid="' + escapeAttribute(entry.uuid) + '"';
  return line + '/>';
}

/**
 * The deck as writeCod writes it and parseCod reads it back: board by board (main, side, tokens,
 * maybeboard), a board's own cards first and then each of its nested zones (the commanders' among
 * the main deck's), names and comments trimmed as the reader trims them.
 * parseCod(writeCod(deck)) equals canonicalDeck(deck).
 */
export function canonicalDeck(deck: DeckList): DeckList {
  const clean: DeckEntry[] = [];
  for (const e of deck.entries) {
    if (e.name.trim() === '' || !(e.count >= 1)) continue;
    const entry: DeckEntry = { name: e.name, set: e.set.trim(), num: e.num.trim(), count: Math.floor(e.count), zone: e.zone };
    if (e.uuid !== undefined && e.uuid.trim() !== '') entry.uuid = e.uuid.trim();
    const nested = nestedIn(e);
    if (nested !== undefined && nested.trim() !== '') entry.customZone = nested;
    clean.push(entry);
  }
  const entries: DeckEntry[] = [];
  for (const [board] of BOARDS) {
    const inBoard = clean.filter((e) => boardOf(e) === board);
    entries.push(...inBoard.filter((e) => e.customZone === undefined));
    const nestedNames = [...new Set(inBoard.flatMap((e) => (e.customZone === undefined ? [] : [e.customZone])))];
    for (const name of nestedNames) entries.push(...inBoard.filter((e) => e.customZone === name));
  }
  const out: DeckList = { name: deck.name.trim(), format: deck.format.trim(), entries };
  if (deck.bannerCard !== undefined && deck.bannerCard.trim() !== '') out.bannerCard = deck.bannerCard;
  const comments = dropUnwritable(deck.comments ?? '').replace(/\r\n?/g, '\n').trim();
  if (comments !== '') out.comments = comments;
  const tags = (deck.tags ?? []).map((tag) => tag.trim()).filter((tag) => tag !== '');
  if (tags.length > 0) out.tags = tags;
  return out;
}

/**
 * A deck as a Cockatrice .cod document: the header fields in Cockatrice's order (lastLoadedTimestamp,
 * deckname, format, bannerCard, comments, tags), then a zone element per board that holds cards, with
 * the deck's own zones (Commander) nested inside their board. Card names are written exactly as given,
 * trailing spaces and all; set, collector number and uuid only where the entry has them.
 */
export function writeCod(deck: DeckList): string {
  const canon = canonicalDeck(deck);
  const textElement = (name: string, value: string): string => '    <' + name + '>' + escapeText(value) + '</' + name + '>';
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<cockatrice_deck version="1">',
    textElement('lastLoadedTimestamp', ''),
    textElement('deckname', canon.name),
    textElement('format', canon.format),
    '    <bannerCard providerId="">' + escapeText(canon.bannerCard ?? '') + '</bannerCard>',
    textElement('comments', canon.comments ?? ''),
  ];
  if (canon.tags === undefined) lines.push('    <tags/>');
  else lines.push('    <tags>', ...canon.tags.map((tag) => '        <tag>' + escapeText(tag) + '</tag>'), '    </tags>');

  for (const [board, boardName] of BOARDS) {
    const inBoard = canon.entries.filter((e) => boardOf(e) === board);
    if (inBoard.length === 0) continue;
    lines.push('    <zone name="' + boardName + '">');
    let open: string | undefined;
    for (const entry of inBoard) {
      if (entry.customZone !== open) {
        if (open !== undefined) lines.push('        </zone>');
        open = entry.customZone;
        if (open !== undefined) lines.push('        <zone name="' + escapeAttribute(open) + '">');
      }
      lines.push(cardLine(entry, open === undefined ? '        ' : '            '));
    }
    if (open !== undefined) lines.push('        </zone>');
    lines.push('    </zone>');
  }
  lines.push('</cockatrice_deck>', '');
  return lines.join('\n');
}

/** At most so many characters, and never half of one that takes two (an emoji): no file can be named so. */
const cutTo = (text: string, most: number): string => text.slice(0, most).replace(/[\ud800-\udbff]$/, '');

/** A file name for a deck: its name without the characters Windows refuses, never empty. */
export function codFileName(deckName: string, extension = 'cod'): string {
  const safe = deckName
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return (safe === '' ? 'deck' : cutTo(safe, 80)) + '.' + extension;
}

/** The `n`th file of that name, "Name (2).cod": a long name gives way, or the number would be cut off again. */
export function numberedCodName(file: string, n: number): string {
  const suffix = ` (${n})`;
  return codFileName(cutTo(file.replace(/\.cod$/i, ''), 80 - suffix.length).trimEnd() + suffix);
}
