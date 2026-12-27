// Playtest table (`?demo=playtest` on the Vite dev server): a three-player rules game, run in the
// page, set up so that each change can be tried at once. You are Ann. Bob and Cam only ever give
// the default answer. Demo mode only: production builds drop it.
import type { Card, CardRef } from '@proxytable/shared';
import { createRoomClient } from '../net/roomClient.js';
import { deckCardData } from '../net/rulesCards.js';
import { h } from '../ui/dom.js';
import { adaptView, deckRefs, tokenEntries } from '../ui/rules/adapter.js';
import { RulesController } from '../ui/rules/controller.js';
import { Overrides, renderTable } from '../ui/table.js';
import { demoIndex } from './demoCards.js';
import { LocalRulesRoom, seededRng } from './localRulesRoom.js';
import { defaultMove } from './rulesDemo.js';
import { tableHands } from './tableHands.js';

const BOT_DELAY_MS = 500;

const made = (name: string, typeLine: string, manaCost: string, text: string, pt?: string): Card & { mainType: string } => ({
  name,
  typeLine,
  mainType: typeLine.split(' ')[0]!,
  manaCost,
  text,
  cmc: 0,
  colors: ['R'],
  colorIdentity: ['R'],
  layout: 'normal',
  side: 'front',
  isToken: false,
  related: [],
  printings: [{ set: 'DMO', num: '' }],
  isCustom: false,
  ...(pt ? { pt } : {}),
}) as Card & { mainType: string };

export const playtestCards = [
  made('Test Spark', 'Instant', '{R}', 'Kicker {2}\nTest Spark deals 3 damage to any target. If this spell was kicked, it deals 5 damage instead.'),
  made('Test Crossroads', 'Sorcery', '{1}{R}', 'Choose one —\n• Test Crossroads deals 2 damage to any target.\n• You gain 4 life.'),
  made('Test Surge', 'Sorcery', '{X}{R}', 'Test Surge deals X damage to any target.'),
  made('Test Skyrider', 'Creature — Bird', '{2}{R}', 'Flying', '2/2'),
];

const ref = (name: string): CardRef => ({ name, set: 'DMO', num: '' });

export function startPlaytest(root: HTMLElement, images: (ref: CardRef) => Promise<string | null>): void {
  const index = demoIndex();
  for (const card of playtestCards) (index.byName as Map<string, unknown>).set(card.name, card);
  const room = new LocalRulesRoom({ rng: seededRng(11) });
  const cardData = (d: { cards: readonly CardRef[]; commanders: readonly CardRef[] }) => deckCardData(d, index).cards;
  const deck = (commander: string) => {
    const commanders = [ref(commander)];
    const cards = [...commanders, ...playtestCards.map((c) => ref(c.name)), ...Array.from({ length: 30 }, () => ref('Mountain'))];
    return { cards, commanders };
  };
  const mine = deck('Captain Ilsa Vane');
  const you = createRoomClient(room.connect('Ann'), mine, undefined, { cardData });
  const bots = [
    createRoomClient(room.connect('Bob'), deck('Old Rootmother'), undefined, { cardData }),
    createRoomClient(room.connect('Cam'), deck('Old Rootmother'), undefined, { cardData }),
  ];
  const rules = new RulesController(you, { card: (name) => index.byName.get(name) });

  // The bots wait until the table is laid out.
  let ready = false;
  for (const bot of bots) {
    const botRules = new RulesController(bot, {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    bot.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const v = bot.rules.view;
        if (!ready || !v || v.result || !v.waiting.some((w) => w.seat === v.viewer)) return;
        const move = defaultMove(v);
        if (move) botRules.act(move);
      }, BOT_DELAY_MS);
    });
  }

  const overrides = new Overrides(null);
  const tokenEntry = tokenEntries(index);
  const draw = (): void => {
    const roomView = you.view;
    const sv = you.rules.view;
    if (!roomView || !sv || !ready) {
      root.replaceChildren(h('p.pad', null, 'Laying out the playtest table…'));
      return;
    }
    const shown = adaptView(roomView, sv, { refs: deckRefs(sv.viewer, mine.cards), tax: rules.tax, commanderSeats: rules.commanderSeats, tokenEntry });
    renderTable(shown, { index, overrides, root, images, title: 'Playtest · no server', send: (m) => void you.send(m), rules });
  };
  you.onChange(draw);
  draw();

  /** Keeps every hand, then puts the cards where the things to try need them. */
  const layOut = (): void => {
    const { fix, lay, clearLog } = tableHands(room);
    const lands = (n: number): string[] => Array.from({ length: n }, () => 'Mountain');
    lay(0, [...lands(8), 'Test Skyrider'], ['Test Spark', 'Test Crossroads', 'Test Surge', 'Mountain']);
    lay(1, [...lands(2), 'Test Skyrider'], lands(4));
    lay(2, lands(2), lands(4));
    fix(0, { op: 'life', seat: 2, set: 3 });
    clearLog();
    ready = true;
    room.broadcast();
  };
  // Decks are in once their card data and deck messages have gone through; then start and lay out.
  setTimeout(() => {
    you.send({ t: 'start' });
    setTimeout(layOut, 100);
  }, 100);
}
