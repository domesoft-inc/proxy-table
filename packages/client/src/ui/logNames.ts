// Card names in the table log, each made into something to point at: the enlarged card shows as it
// does for a card on the table (hoverZoom.ts). A line holds only what everyone may read, so a name
// found in it is never a hidden card. Names come from this player's own cards and the table.
import type { CardRef, CardView } from '@proxytable/shared';
import { setCardInfo } from './cards.js';
import { h } from './dom.js';
import type { Ui } from './uiTypes.js';

export interface Part {
  text: string;
  /** Set when this part is a card's name. */
  card?: true;
}

/** The longest card name looked for. */
const LONGEST = 80;
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** A line cut into plain text and card names: at each word, the longest name that starts there. */
export function findNames(text: string, known: (name: string) => boolean): Part[] {
  const starts = (i: number): boolean => WORD_CHAR.test(text[i] ?? '') && !WORD_CHAR.test(text[i - 1] ?? '');
  const ends = (j: number): boolean => WORD_CHAR.test(text[j - 1] ?? '') ? !WORD_CHAR.test(text[j] ?? '') : true;
  const parts: Part[] = [];
  let plain = 0;
  for (let i = 0; i < text.length; i++) {
    if (!starts(i)) continue;
    for (let j = Math.min(text.length, i + LONGEST); j > i; j--) {
      if (!ends(j) || !known(text.slice(i, j))) continue;
      if (i > plain) parts.push({ text: text.slice(plain, i) });
      parts.push({ text: text.slice(i, j), card: true });
      plain = j;
      i = j - 1;
      break;
    }
  }
  if (plain < text.length) parts.push({ text: text.slice(plain) });
  return parts;
}

/**
 * Whose card a name in a line means: the player named right before it ("Bea's Test Bear"), else the
 * last player the line has named, who is the one acting. Null when the line names nobody.
 */
function meant(before: string, players: ReadonlyMap<string, number>): number | null {
  let found: number | null = null;
  let at = -1;
  for (const [name, seat] of players) {
    const i = before.lastIndexOf(name);
    if (i < 0) continue;
    if (before.endsWith(name + "'s ")) return seat;
    if (i > at) [at, found] = [i, seat];
  }
  return found;
}

/** The printings seen so far: by card name ("" for anyone's), and by seat and name. */
export type SeenPrints = Map<string, CardRef>;

const seenKey = (seat: number | null | '', name: string): string => (seat ?? '') + ':' + name;

/**
 * Remembers the printing of every card in sight, so that a line written while its card was still on
 * the way (a spell being cast), or after it has gone, can show it too.
 */
export function notePrints(seen: SeenPrints, ui: Pick<Ui, 'view' | 'rules'>): void {
  const note = (seat: number, ref: CardRef): void => {
    seen.set(seenKey(seat, ref.name), ref);
    seen.set(seenKey('', ref.name), ref);
  };
  for (const item of ui.rules?.view?.stack ?? []) {
    if (!item.source) continue;
    const ref = { name: item.source.name, ...ui.rules!.printOf(item.id, item.source.name) };
    if (ref.set !== '') note(item.controller, ref);
  }
  for (const player of ui.view.players) {
    for (const zone of Object.values(player.zones ?? {}) as CardView[][]) {
      for (const card of zone) if (card.ref && !card.faceDown) note(player.seat, card.ref);
    }
  }
}

/**
 * For one drawing of the log: turns a line into text and name spans. A card on the table gives its
 * own printing, so that the same picture comes up: that of the player the line means, when players
 * have different ones. Players' names are left alone.
 */
export function nameLinker(ui: Pick<Ui, 'index' | 'view' | 'rules'>, seen: SeenPrints = new Map()): (text: string) => (string | HTMLElement)[] {
  notePrints(seen, ui);
  const players = new Map(ui.view.players.map((p) => [p.name, p.seat]));
  const known = (name: string): boolean => !players.has(name) && (seen.has(seenKey('', name)) || ui.index?.byName.has(name) === true);
  return (text) =>
    findNames(text, known).map((part, i, parts) => {
      if (!part.card) return part.text;
      const seat = meant(parts.slice(0, i).map((p) => p.text).join(''), players);
      const el = h('span.log-card', null, part.text);
      const show = (): void => {
        const ref = seen.get(seenKey(seat, part.text)) ?? seen.get(seenKey('', part.text)) ?? { name: part.text, set: '', num: '' };
        setCardInfo(el, { card: { iid: `log:${part.text}`, ref, faceDown: false } as CardView, zone: 'battlefield', mine: false });
      };
      show();
      // Asked again when pointed at: more may be known by then. This runs before the enlarged card reads it.
      el.addEventListener('pointerover', show);
      return el;
    });
}
