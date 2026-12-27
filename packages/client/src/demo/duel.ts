// Watch-only duel (`?demo=duel` on the Vite dev server): three computer players, run in the page.
// You watch from Ann's side; Cam falls after a couple of turns and the board closes up.
import type { Action, SeatView } from '@proxytable/rules';
import type { CardRef } from '@proxytable/shared';
import { createRoomClient } from '../net/roomClient.js';
import { emitServerMessage } from '../net/serverBus.js';
import { deckCardData } from '../net/rulesCards.js';
import { h } from '../ui/dom.js';
import { adaptView, deckRefs, tokenEntries } from '../ui/rules/adapter.js';
import { RulesController } from '../ui/rules/controller.js';
import { Overrides, renderTable, tableNotice } from '../ui/table.js';
import { demoIndex } from './demoCards.js';
import { LocalRulesRoom, seededRng } from './localRulesRoom.js';
import { playtestCards } from './playtest.js';
import { defaultMove } from './rulesDemo.js';
import { tableHands } from './tableHands.js';

/** Slow enough to follow an attack; passing is quick, so the turns keep coming. */
const ATTACK_MS = 2000;
const PASS_MS = 250;

/** A bot's move: every creature attacks whoever has the least life; anything else takes the default. */
function fight(v: SeatView): Action | null {
  const p = v.myPrompt;
  if (p?.body.k !== 'attackers') return defaultMove(v);
  const life = (seat: number): number => v.players[seat]?.life ?? Infinity;
  const attacks = p.body.options.flatMap((o) => {
    const players = o.targets.flatMap((t) => ('player' in t ? [t.player] : []));
    const weakest = [...players].sort((a, b) => life(a) - life(b))[0];
    return weakest === undefined ? [] : [{ id: o.id, target: { player: weakest } }];
  });
  return { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks } };
}

export function startDuel(root: HTMLElement, images: (ref: CardRef) => Promise<string | null>): void {
  const index = demoIndex();
  for (const card of playtestCards) (index.byName as Map<string, unknown>).set(card.name, card);
  const room = new LocalRulesRoom({ rng: seededRng(11) });
  const cardData = (d: { cards: readonly CardRef[]; commanders: readonly CardRef[] }) => deckCardData(d, index).cards;
  const ref = (name: string): CardRef => ({ name, set: 'DMO', num: '' });
  const many = (name: string, n: number): string[] => Array.from({ length: n }, () => name);
  const deck = (commander: string) => ({ cards: [commander, ...many('Test Skyrider', 3), ...many('Mountain', 30)].map(ref), commanders: [ref(commander)] });
  const bots = ['Ann', 'Bob', 'Cam'].map((name, i) => createRoomClient(room.connect(name), deck(i === 0 ? 'Captain Ilsa Vane' : 'Old Rootmother'), undefined, { cardData }));
  const watcher = createRoomClient(room.connect('You', { spectate: true }), null);
  const rules = new RulesController(watcher, { card: (name) => index.byName.get(name) });

  let ready = false;
  for (const bot of bots) {
    const botRules = new RulesController(bot, {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    bot.onChange(() => {
      clearTimeout(timer);
      const view = bot.rules.view;
      timer = setTimeout(() => {
        const v = bot.rules.view;
        if (!ready || !v || v.result || !v.waiting.some((w) => w.seat === v.viewer)) return;
        const move = fight(v);
        if (move) botRules.act(move);
      }, view?.myPrompt?.body.k === 'attackers' ? ATTACK_MS : PASS_MS);
    });
  }

  const overrides = new Overrides(null);
  const tokenEntry = tokenEntries(index);
  /** Whose side is watched; a click on a name plate changes it. */
  let side = 0;
  const names = ['Ann', 'Bob', 'Cam'];
  const draw = (): void => {
    const roomView = watcher.view;
    const sv = watcher.rules.view;
    if (!roomView || !sv || !ready) {
      root.replaceChildren(h('p.pad', null, 'Setting up the duel…'));
      return;
    }
    // As a real room does for a computer player: its hand goes to whoever watches its side.
    const hand = room.game.handOf(side).objects as typeof sv.hand;
    const shown = adaptView(roomView, { ...sv, hand }, { seat: side, refs: deckRefs(sv.viewer, []), tax: rules.tax, commanderSeats: rules.commanderSeats, tokenEntry });
    renderTable(shown, {
      index, overrides, root, images, rules, spectating: true, pov: { name: names[side]!, shared: true }, onPickSeat: (seat) => {
        if (seat !== null) side = seat;
        draw();
      }, title: 'Watching a computer duel',
      send: () => tableNotice('You are watching this game.', root),
    });
  };
  watcher.onChange(draw);
  draw();

  setTimeout(() => {
    bots[0]!.send({ t: 'start' });
    setTimeout(() => {
      const { fix, lay, clearLog } = tableHands(room);
      lay(0, [...many('Mountain', 3), ...many('Test Skyrider', 2)], many('Mountain', 3));
      lay(1, [...many('Mountain', 3), 'Test Skyrider'], many('Mountain', 3));
      lay(2, [...many('Mountain', 3), 'Test Skyrider'], many('Mountain', 3));
      fix(0, { op: 'life', seat: 1, set: 14 });
      fix(0, { op: 'life', seat: 2, set: 6 });
      clearLog();
      ready = true;
      (['forest', 'ember', 'nebula'] as const).forEach((id, seat) => emitServerMessage({ t: 'playmat', seat, mat: { kind: 'preset', id, fit: 'cover' } }, () => false));
      room.broadcast();
    }, 100);
  }, 100);
}
