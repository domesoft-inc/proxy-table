// The host's controls for the computer player, in a rules room before the start: seat it, choose its
// deck (his own until you say otherwise, botDecks.ts), how well it plays and whether it talks. Its deck
// goes to the server for its seat, just as yours goes for yours. docs/COMPUTER-PLAYER.md.
import { LIMITS, type BotOptions, type BotInfo, type BotLevel, type BotMsg, type ClientMsg, type Playmat, type PlayerView } from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import { chunkCards, deckCardData } from '../net/rulesCards.js';
import { BOT_NAME, forgetDeck, manners, ownDeck, ownMat, recentDecks, rememberDeck, type OwnDeck } from './botDecks.js';
import { DeckPicker } from './deckPicker.js';
import { botLinesForGame, hasBotLines } from './botLines.js';
import { h, setText } from './dom.js';
import { heading } from './lobbyKit.js';
import { deckChoice, type DeckSelection } from './lobbyModel.js';
import { evilKnown, loadEvil } from '../data/evilList.js';
import { summaryEvil } from './evilShare.js';


export { BOT_NAME };

export const LEVELS: readonly { level: BotLevel; title: string; line: string }[] = [
  { level: 'gentle', title: 'Gentle', line: 'Misses things. For a first look at a new deck.' },
  { level: 'steady', title: 'Steady', line: 'Plays as well as it can.' },
];

export type BotMatMsg = Extract<ClientMsg, { t: 'playmat'; seat: number }>;

/** The messages that give the computer player in `seat` this deck. */
export function deckMessages(seat: number, deck: DeckSelection, index: CardIndex): BotMsg[] {
  const { cards, commanders } = deckChoice(deck.summary, deck.commanders);
  const give = (msg: Extract<BotMsg, { op: 'give' }>['msg']): BotMsg => ({ t: 'bot', op: 'give', seat, msg });
  return [
    ...chunkCards(deckCardData({ cards, commanders }, index).cards).map((chunk, i) => give({ t: 'rulesCards', cards: chunk, ...(i === 0 ? { reset: true } : {}) })),
    // Everyone may know how evil a computer player's deck is, whatever the host shares of their own.
    { t: 'bot', op: 'give', seat, evil: summaryEvil(deck.summary, deck.commanders, index).score, msg: { t: 'deck', cards, commanders } },
  ];
}

export interface BotPanelOptions {
  index: CardIndex;
  /** The host's own deck in force; null while there is none. */
  mine(): DeckSelection | null;
  send(m: BotMsg | BotMatMsg): void;
  /** Finds him a deck of his own; tests give their own. */
  own?: (who: string) => Promise<OwnDeck | null>;
  mat?: (who: string) => Promise<Playmat>;
}

export interface BotPanel {
  element: HTMLElement;
  /** `bots` undefined: the server does not say, so it has no computer player to offer. */
  update(view: PlayerView, bots: readonly BotInfo[] | undefined, connected: boolean, options?: BotOptions): void;
  /** The waiting room is gone: a deck or mat still being looked for goes nowhere. */
  destroy(): void;
}

/**
 * The deck a row's computer player is to play, as one value, so that its parts cannot disagree.
 * Whether it has reached the server is not part of it (`sent`).
 */
type RowDeck =
  /** Nothing yet: one of his own is looked for as soon as the server can be told of it. */
  | { k: 'unset' }
  /** He had a deck before this page was opened (a reload): it is left alone. */
  | { k: 'kept' }
  /** One of his own is being looked for. */
  | { k: 'searching' }
  /** There was none of his own to be had; `failed`: what looks for one could not be loaded. */
  | { k: 'none'; failed: boolean }
  /** One the player brings. */
  | { k: 'his'; own: OwnDeck }
  /** The host's, whichever that is. */
  | { k: 'copy' }
  /** Picked for him. */
  | { k: 'chosen'; selection: DeckSelection };

interface Row {
  element: HTMLElement;
  /** It has left the table: a deck it was offered and never played is not remembered as played. */
  gone(): void;
  update(info: BotInfo, hasDeck: boolean, connected: boolean): void;
}

const OPTIONS_KEY = 'proxytable.botOptions';
const OPTIONS = [
  ['personalities', 'Personalities'],
  ['chat', 'Bot chat'],
  ['cosmetics', 'Bot cosmetics'],
] as const;
/** The choices saved on this computer: only the ones there are, whatever else has been written there. */
function keptOptions(): Partial<BotOptions> {
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as Record<string, unknown> | null;
    const kept: Partial<BotOptions> = {};
    for (const [key] of OPTIONS) {
      const on = saved?.[key];
      if (typeof on === 'boolean') kept[key] = on;
    }
    return kept;
  } catch {
    return {};
  }
}
function keepOptions(options: Partial<BotOptions>): void {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
  } catch {
    // Only a convenience.
  }
}

export function createBotPanel(options: BotPanelOptions): BotPanel {
  const { index, send } = options;
  // For the score that goes with each deck: there by the time the host has picked one.
  void loadEvil();
  const findMat = options.mat ?? ((who: string) => ownMat(who, index, Math.random));
  /** Decks offered and turned down since this page opened: not offered again straight away, and not kept as played. */
  const passed: string[] = [];
  /** Work begun here must not reach the next room through the same connection. */
  let closed = false;
  const find = options.own ?? ((who: string) => ownDeck({ who, index, dice: Math.random, recent: recentDecks(), passed }));
  /** By name, since seats move down when one is freed. */
  const rows = new Map<string, Row>();
  const list = h('div.ptl-bots');
  const add = h('button.ptl-btn.ptl-bot-add', { type: 'button', onclick: () => send({ t: 'bot', op: 'add' }) });
  const hint = h('p.ptl-hint');
  const boxes = OPTIONS.map(([key, label]) => {
    const input = h('input', { type: 'checkbox', checked: true });
    input.addEventListener('change', () => {
      keepOptions({ ...keptOptions(), [key]: input.checked });
      send({ t: 'bot', op: 'options', [key]: input.checked });
    });
    return { key, input, row: h('label', null, input, label) };
  });
  const switches = h('div.ptl-bot-options', { hidden: true }, ...boxes.map((b) => b.row));
  /** The host's last choices have been told to this room. */
  let restored = false;
  /** This room has been given the group's own lines. */
  let linesSent = false;
  const element = h('section.ptl-card.ptl-botcard', { hidden: true }, heading('Computer player'), hint, list, add, switches);

  function makeRow(name: string): Row {
    const they = manners(name);
    let seat = -1;
    let deck: RowDeck = { k: 'unset' };
    /** A search for a deck of his own is still running, whichever deck is his by now. */
    let looking = false;
    /** Its mat has been seen to since it sat down: looked for, or left as it was with a deck that is kept. */
    let dressed = false;
    /** The deck last sent, so that each goes once. */
    let sent: DeckSelection | null = null;
    let online = false;
    /** Gives him another deck. A deck of his own that is not the one being played after all is not remembered as played. */
    const choose = (next: RowDeck): void => {
      if (deck.k === 'his') {
        forgetDeck(deck.own.key);
        passed.unshift(deck.own.key);
      }
      deck = next;
    };
    const playing = h('p.ptl-bot-deck');
    const copy = h('button.ptl-btn.ptl-bot-copy', { type: 'button' }, 'Copy my deck');
    const picker = new DeckPicker(index, (selection, byPlayer) => {
      if (!selection || !byPlayer) return;
      choose({ k: 'chosen', selection });
      deal(online);
    });
    const another = h('button.ptl-btn.ptl-bot-own', { type: 'button' }, `Another of ${they.his} own`);
    another.addEventListener('click', () => {
      choose({ k: 'unset' });
      other.open = false;
      deal(online);
    });
    const other = h('details.ptl-bot-decks', null, h('summary', null, 'Choose another deck'), picker.element);
    other.addEventListener('toggle', () => void (other.open && picker.inForce === null && picker.open()));
    copy.addEventListener('click', () => {
      choose({ k: 'copy' });
      other.open = false;
      deal(online);
    });
    const line = h('span.ptl-hint');
    const level = h('select', { 'aria-label': `How well ${name} plays` }, ...LEVELS.map((l) => h('option', { value: l.level }, l.title)));
    level.addEventListener('change', () => send({ t: 'bot', op: 'set', seat, level: level.value as BotLevel }));
    const talks = h('input', { type: 'checkbox' });
    talks.addEventListener('change', () => send({ t: 'bot', op: 'set', seat, quiet: !talks.checked }));
    const open = h('input', { type: 'checkbox' });
    open.addEventListener('change', () => send({ t: 'bot', op: 'set', seat, open: open.checked }));
    const opens = h('label.ptl-bot-open', { title: `Someone watching can look over ${they.his} shoulder. The players at the table cannot, but one of them could watch in a second window.` }, open, ` Watchers see ${they.his} hand`);
    const remove = h('button.ptl-btn.ghost.ptl-bot-remove', { type: 'button', onclick: () => send({ t: 'bot', op: 'remove', seat }) }, 'Remove');

    let dealt = 0;
    /** Sends the deck it should have, when it does not have it. */
    function deal(connected: boolean): void {
      if (deck.k === 'kept') {
        setText(playing, `${name} has a deck.`);
        return;
      }
      // The search begins at once, so from here on the deck is 'searching'.
      if (deck.k === 'unset' && connected) void look();
      const now: RowDeck = deck;
      const want = now.k === 'his' ? now.own.selection : now.k === 'copy' ? options.mine() : now.k === 'chosen' ? now.selection : null;
      setText(
        playing,
        now.k === 'copy'
          ? want ? `Playing a copy of your deck, ${want.summary.name}` : `Choose your deck and ${they.he} plays a copy of it.`
          : now.k === 'chosen'
            ? `Playing ${now.selection.summary.name}`
            : now.k === 'his' ? `Playing ${now.own.about}` : now.k === 'none' ? now.failed ? `What puts ${they.his} decks together could not be loaded. Choose one for ${they.him}.` : `${name} could not put a deck together from these cards. Choose one for ${they.him}.` : `Choosing ${they.his} deck…`,
      );
      copy.hidden = now.k === 'copy';
      another.disabled = !connected || looking;
      if (!connected || want === null || want === sent) return;
      sent = want;
      // The scores first: without them the deck's own would come out too low.
      const mine = ++dealt;
      const give = (): void => {
        if (closed || mine !== dealt || rows.get(name)?.element !== element) return;
        // The connection went meanwhile: sent once it is back.
        if (!online) { sent = null; return; }
        for (const m of deckMessages(seat, want, index)) send(m);
      };
      if (evilKnown()) give();
      else void loadEvil().then(give);
    }

    async function look(): Promise<void> {
      deck = { k: 'searching' };
      looking = true;
      // Let the words be drawn first: going through thirty thousand cards takes a moment.
      await new Promise((done) => setTimeout(done, 30));
      let failed = false;
      const [found] = await Promise.all([
        find(name).catch((error: unknown) => {
          console.error('A deck for the computer player could not be looked for.', error);
          failed = true;
          return null;
        }),
        loadEvil(),
      ]);
      // While he looked the host gave him another deck, or sent him away: this one is not his.
      if (closed) return;
      looking = false;
      if (rows.get(name)?.element !== element) return;
      if (deck.k === 'searching') {
        deck = found ? { k: 'his', own: found } : { k: 'none', failed };
        if (found) rememberDeck(found.key);
      }
      // Otherwise "Another of his own" was greyed out for the search, and is offered again.
      deal(online);
    }

    const element = h(
      'div.ptl-bot',
      null,
      h('div.ptl-bot-top', null, h('strong', null, name), h('span.ptl-spacer'), remove),
      h('div.ptl-bot-settings', null, h('label', null, 'Plays ', level), line, h('label.ptl-bot-talks', null, talks, ' Makes remarks'), opens),
      playing,
      h('div.ptl-actions', null, another, copy),
      other,
    );

    return {
      element,
      gone: () => choose({ k: 'unset' }),
      update(info, hasDeck, connected) {
        seat = info.seat;
        online = connected;
        if (hasDeck && sent === null && deck.k === 'unset') deck = { k: 'kept' };
        // A server that does not send `open` cannot lay a mat for it either.
        if (connected && !dressed && info.open !== undefined) {
          dressed = true;
          if (deck.k !== 'kept') void findMat(name).then((mat) => !closed && rows.get(name)?.element === element && send({ t: 'playmat', seat, mat }), () => {});
        }
        level.value = info.level;
        setText(line, LEVELS.find((l) => l.level === info.level)?.line ?? '');
        talks.checked = !info.quiet;
        open.checked = info.open === true;
        opens.hidden = info.open === undefined;
        for (const control of [level, talks, open, remove, copy]) control.disabled = !connected;
        // A server that restarted has lost it.
        if (!connected && !hasDeck) {
          sent = null;
          dressed = false;
        }
        deal(connected);
      },
    };
  }

  return {
    element,
    destroy() {
      closed = true;
    },
    update(view, bots, connected, chosen) {
      switches.hidden = !chosen || !bots?.length;
      if (chosen && connected && view.seat === 0 && !restored) {
        restored = true;
        const kept = keptOptions();
        if (OPTIONS.some(([key]) => kept[key] !== undefined && kept[key] !== chosen[key])) send({ ...kept, t: 'bot', op: 'options' });
      }
      if (!linesSent && chosen && connected && view.seat === 0 && bots?.length && hasBotLines()) {
        linesSent = true;
        void botLinesForGame().then((text) => {
          if (text && !closed) send({ t: 'bot', op: 'lines', text });
        });
      }
      for (const box of boxes) {
        if (chosen) box.input.checked = chosen[box.key];
        box.input.disabled = !connected;
      }
      // The game has begun: a deck or mat still being looked for is too late, whatever comes next.
      if (view.started) closed = true;
      element.hidden = bots === undefined || view.seat !== 0 || view.started;
      if (element.hidden || bots === undefined) return;
      const names = new Map(bots.map((b) => [view.players.find((p) => p.seat === b.seat)?.name ?? BOT_NAME, b]));
      for (const [name, row] of [...rows]) {
        if (names.has(name)) continue;
        row.gone();
        row.element.remove();
        rows.delete(name);
      }
      for (const [name, info] of names) {
        let row = rows.get(name);
        if (!row) {
          row = makeRow(name);
          rows.set(name, row);
          list.append(row.element);
        }
        row.update(info, view.players.find((p) => p.seat === info.seat)?.hasDeck === true, connected);
      }
      const full = view.players.length >= LIMITS.maxPlayers;
      add.hidden = full;
      add.disabled = !connected;
      setText(add, bots.length === 0 ? `Play against ${BOT_NAME}` : 'Add another computer player');
      setText(hint, bots.length === 0 ? 'Short a player? The computer can take a seat, alone against you or as the fourth.' : 'A game counts for XP, Pizza Rolls and challenges when at least two people play it. Alone against computer players it is practice.');
    },
  };
}
