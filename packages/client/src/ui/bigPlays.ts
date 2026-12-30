// Two things that are easy to miss: a card another player plays is held up large for a moment, and
// the card you have just drawn glows in your hand until you touch it or your turn passes. Both are
// worked out from what this screen is shown anyway.
import type { ClientMsg, PlayerView } from '@proxytable/shared';
import { newLogLines, typeSlot } from '../audio/events.js';
import { getPref, setPref } from '../prefs.js';
import './bigPlays.css';
import { cardArt } from './cardFace.js';
import { h } from './dom.js';
import { registerSettingsSection } from './settingsDialog.js';
import { registerTableFeature } from './tableFeatures.js';
import { viewerOf, type CardLookup } from './viewModel.js';

const PREF = 'bigPlays';
const SHOWN_MS = 2400;
/** More arriving at once is a board being set up or caught up with, not a play. */
const MOST = 3;

export interface Play {
  name: string;
  seat: number;
  iid: string;
}

interface StackSpell {
  id: string;
  kind: string;
  controller: number;
  source: { name: string } | null;
}

const undone = (lines: readonly string[]): boolean => lines.some((l) => l.endsWith('undoes their last action'));

/** Spells already held up, by stack id and by who is casting what, so one is not shown twice. */
const spellKey = (seat: number, name: string): string => `${seat} ${name}`;

export function plays(prev: PlayerView | null, next: PlayerView, stack: readonly StackSpell[], index: CardLookup, casting: Map<string, number> = new Map()): Play[] {
  if (!prev?.started || !next.started || undone(newLogLines(prev.log, next.log))) return [];
  const found: Play[] = [];
  for (const item of stack) {
    if (item.kind !== 'spell' || !item.source || casting.has(item.id)) continue;
    casting.set(item.id, 1);
    const key = spellKey(item.controller, item.source.name);
    casting.set(key, (casting.get(key) ?? 0) + 1);
    found.push({ name: item.source.name, seat: item.controller, iid: item.id });
  }
  const was = new Set(prev.players.flatMap((p) => p.zones.battlefield.map((c) => c.iid)));
  for (const p of next.players) {
    for (const card of p.zones.battlefield) {
      if (was.has(card.iid) || card.token || card.faceDown || !card.ref) continue;
      const key = spellKey(p.seat, card.ref.name);
      const waiting = casting.get(key) ?? 0;
      if (waiting > 0) casting.set(key, waiting - 1);
      else if (typeSlot(card, index) !== 'land') found.push({ name: card.ref.name, seat: p.seat, iid: card.iid });
    }
  }
  return found.length > MOST ? [] : found.filter((f) => f.seat !== next.seat);
}

export function drawnCards(prev: PlayerView | null, next: PlayerView): string[] {
  if (!prev?.started || !next.started || prev.seat !== next.seat) return [];
  const lines = newLogLines(prev.log, next.log);
  if (undone(lines) || lines.some((l) => l.includes(' mulligans ('))) return [];
  const before = viewerOf(prev);
  const after = viewerOf(next);
  if (!before || !after || after.libraryCount >= before.libraryCount) return [];
  const had = new Set([...prev.hand, ...prev.looking].map((c) => c.iid));
  return next.hand.filter((c) => !had.has(c.iid)).map((c) => c.iid);
}

registerSettingsSection({
  id: 'bigPlays',
  title: 'Big plays',
  group: 'display',
  order: 31,
  render(body) {
    const input = h('input', { type: 'checkbox', checked: getPref(PREF, true) });
    input.addEventListener('change', () => setPref(PREF, input.checked));
    body.append(h('label', null, input, ' Show a card large for a moment when someone else plays it'));
  },
});

const passes = (msg: ClientMsg): boolean => msg.t === 'passTurn';

registerTableFeature(({ root }, ui) => {
  const casting = new Map<string, number>();
  const fresh = new Set<string>();
  let hadPriority = false;
  let shown: HTMLElement | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hide = (): void => {
    clearTimeout(timer);
    shown?.remove();
    shown = undefined;
  };
  const holdUp = (found: readonly Play[], view: PlayerView): void => {
    hide();
    shown = h(
      'div.big-plays',
      { ariaLive: 'polite' },
      ...found.map((play) => {
        // In the printing its owner plays it in.
        // The card itself when it is on the table, the spell's own printing when it is on the stack,
        // and never another card's of the same name.
        const card = view.players.flatMap((p) => p.zones.battlefield).find((c) => c.iid === play.iid);
        const printed = ui.rules?.printOf(play.iid, play.name);
        const ref = card?.ref ?? (printed && printed.set !== '' ? { name: play.name, ...printed } : { name: play.name, set: '', num: '' });
        const who = view.players.find((p) => p.seat === play.seat)?.name ?? 'Someone';
        return h('figure.big-play', null, h('div.big-play-card.card', null, cardArt(ref, ui.index.findCard(ref), ui.images)), h('figcaption', null, `${who} plays ${play.name}`));
      }),
    );
    root.append(shown);
    timer = setTimeout(hide, SHOWN_MS);
  };

  const slotOf = (iid: string): HTMLElement | null => root.querySelector<HTMLElement>(`.hand-slot [data-iid="${iid}"]`);
  const unmark = (iid: string): void => {
    fresh.delete(iid);
    slotOf(iid)?.classList.remove('just-drawn');
  };
  const mark = (): void => {
    for (const iid of fresh) {
      const card = slotOf(iid);
      if (!card || card.classList.contains('just-drawn')) continue;
      card.classList.add('just-drawn');
      for (const type of ['pointerenter', 'pointerdown']) card.addEventListener(type, () => unmark(iid), { once: true });
    }
  };

  return {
    sent(msg) {
      if (passes(msg)) for (const iid of [...fresh]) unmark(iid);
    },
    update(view, previous) {
      const found = plays(previous, view, ui.rules?.view?.stack ?? [], ui.index, casting);
      if (found.length > 0 && getPref(PREF, true)) holdUp(found, view);
      const passed = previous?.turn?.activeSeat === view.seat && view.turn?.activeSeat !== view.seat;
      const priority = ui.rules?.view?.turn.priority === view.seat;
      const gaveUp = hadPriority && !priority;
      hadPriority = priority;
      if (passed || gaveUp) for (const iid of [...fresh]) unmark(iid);
      const drawn = drawnCards(previous, view);
      if (drawn.length > 0) {
        for (const iid of [...fresh]) unmark(iid);
        for (const iid of drawn) fresh.add(iid);
      }
      for (const iid of fresh) if (!view.hand.some((c) => c.iid === iid)) fresh.delete(iid);
      mark();
    },
    destroy: hide,
  };
});
