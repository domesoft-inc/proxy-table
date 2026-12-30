// Scratch cards: won by playing Magic, scratched here. The profile settles a card at the first
// scratch and pays at once; the rest of the scratching only shows what it was.
import { CARDS_KEPT, CASINO_LEVEL, ITEM_CHANCE, MAX_DROPS, MONEY_CHANCE, SCORE_PER_CARD, SCRATCH_THEMES, SCRATCH_TIERS, THEMED_CHANCE, dropCard, type ActionResult, type ScratchCard } from '@proxytable/shared';
import { act, changeLocal, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { itemById } from '../store/catalog.js';
import { foil } from './foil.js';
import { picture, pictureName, preloadPictures } from './pictures.js';
import { n, openRoom, type Room } from './room.js';
import { blip, deal, jingle, rasp, uncover, womp } from './sound.js';

const nameOf = (card: ScratchCard): string => `${SCRATCH_TIERS[card.tier]!.name}${card.theme ? ` · ${SCRATCH_THEMES[card.theme].label}` : ''}`;
const inHundred = (chance: number): string => `${+(chance * 100).toFixed(1)} in 100`;

export function openScratch(root: HTMLElement, onClose: () => void): void {
  preloadPictures();
  /** The card on the table, and what it came to once the first place has been scratched. */
  let card: ScratchCard | null = null;
  let came: ActionResult['scratched'] | null = null;
  let asking = false;
  /** Places rubbed clear before the answer came. */
  const wanted = new Set<number>();
  let covered = 9;
  /** Told apart from the card before, so a late answer is not laid on the next one. */
  let laid = 0;

  const ticket = make('div', 'cs-ticket');
  const title = make('b', 'cs-title');
  const grid = make('div', 'cs-cells');
  const cells = Array.from({ length: 9 }, (_, i) => button('cs-cell', '', () => clear(i)));
  grid.append(...cells);
  const silver = foil(() => void settle(), (i) => {
    wanted.add(i);
    reveal(i);
  });
  const area = make('div', 'cs-area');
  area.append(grid, silver.element);
  ticket.append(title, area);
  const all = button('cs-bet cs-all', 'Scratch all', () => cells.forEach((_, i) => clear(i)));
  const next = button('cs-spin cs-next', 'Next card', () => {
    put(null);
    room.draw();
  });
  const pile = make('div', 'cs-pile');

  const extras = profileState().test
    ? [
      button('st-btn cs-test', 'Test: drop 10 cards', () => grant(10)),
      button('st-btn cs-test', 'Test: drop a themed card', () => grant(1, true)),
    ]
    : [];
  function grant(count: number, themed = false): void {
    changeLocal((p) => {
      const at = `test-${Date.now()}`;
      const cards = Array.from({ length: count }, (_, i) => {
        const dropped = dropCard(`${at}-${i}`, Math.random);
        if (themed) dropped.theme ??= (['magic', 'scrolls', 'hoops', 'usa'] as const)[Math.floor(Math.random() * 4)]!;
        return dropped;
      });
      p.scratchCards = [...(p.scratchCards ?? []), ...cards].slice(-CARDS_KEPT);
    });
  }

  const room: Room = openRoom(root, onClose, {
    game: 'scratch',
    title: 'Scratch Cards',
    pays: [
      [[picture('💰', 'small', ''), make('span', '', 'Pizza Rolls (any card)')], inHundred(MONEY_CHANCE)],
      [[picture('🎁', 'small', ''), make('span', '', 'Cosmetic (any card)')], inHundred(ITEM_CHANCE * THEMED_CHANCE)],
      ['Themed cards dropped', inHundred(THEMED_CHANCE)],
    ],
    footnote: `From level ${CASINO_LEVEL}, finish a game of Magic to earn cards: one for winning and one for every ${SCORE_PER_CARD} points of match score, up to ${MAX_DROPS}. Thirty rarities: the rarer the card, the more rolls it pays.`,
    extras,
    draw() {
      const waiting = profile().scratchCards ?? [];
      // The card on the table has gone (scratched in another window).
      if (card && !came && !asking && !waiting.some((c) => c.id === card!.id)) card = null;
      if (!card && waiting.length) put(rarest(waiting));
      else if (!card) put(null);
      ticket.hidden = !card;
      all.hidden = !card || covered === 0;
      next.hidden = !card || covered > 0 || waiting.length === 0;
      // The pile: one button for each kind waiting, rarest first.
      const kinds = new Map<string, ScratchCard[]>();
      for (const c of waiting) if (c.id !== card?.id) kinds.set(nameOf(c), [...(kinds.get(nameOf(c)) ?? []), c]);
      pile.replaceChildren(...[...kinds.values()].sort((a, b) => b[0]!.tier - a[0]!.tier).map((same) => {
        const pick = button('cs-stub', `${nameOf(same[0]!)}${same.length > 1 ? ` ×${same.length}` : ''}`, () => {
          put(same[0]!);
          room.draw();
        });
        pick.setAttribute('style', `--tier: ${SCRATCH_TIERS[same[0]!.tier]!.color}`);
        // Not while a card is half scratched.
        pick.disabled = !!came && covered > 0;
        return pick;
      }));
      if (!card) room.said.textContent = 'No cards. Play a game of Magic to win some.';
    },
  });
  room.play.append(ticket, all, next, pile);
  room.draw();

  function rarest(cards: readonly ScratchCard[]): ScratchCard {
    return cards.reduce((best, c) => (c.tier > best.tier ? c : best));
  }

  /** Lays a card on the table under fresh silver, or clears it. */
  function put(chosen: ScratchCard | null): void {
    card = chosen;
    came = null;
    covered = 9;
    laid += 1;
    asking = false;
    wanted.clear();
    room.hold = false;
    silver.cover();
    silver.element.hidden = false;
    cells.forEach((cell, i) => {
      cell.replaceChildren();
      cell.className = 'cs-cell';
      cell.setAttribute('aria-label', `Scratch place ${i + 1}`);
    });
    if (!chosen) return;
    deal();
    const tier = SCRATCH_TIERS[chosen.tier]!;
    ticket.setAttribute('style', `--tier: ${tier.color}`);
    title.replaceChildren(make('span', '', nameOf(chosen)), picture('💰', 'small', ''), make('span', '', n(tier.rolls)));
    room.said.textContent = 'Match three. Drag to scratch!';
  }

  /** Scratches one place without dragging. */
  function clear(i: number): void {
    silver.clear(i);
    wanted.add(i);
    void settle().then(() => reveal(i));
  }

  function reveal(i: number): void {
    const cell = cells[i]!;
    if (!came || cell.classList.contains('open')) return;
    cell.classList.add('open');
    cell.setAttribute('aria-label', pictureName(came.cells[i]!));
    uncover(9 - covered);
    if (--covered > 0) return;
    silver.element.hidden = true;
    const { prize, win, item, cells: icons } = came;
    const winning = prize === 'money' ? '💰' : prize === 'item' ? '🎁' : '';
    cells.forEach((c, at) => {
      if (icons[at] === winning) c.classList.add('hit');
    });
    room.hidden = 0;
    room.hold = false;
    room.said.textContent = prize === 'money' ? `You won ${n(win)} Pizza Rolls!` : prize === 'item' ? `You won ${itemById(item!)?.name ?? 'a chest item'}! It is in your Inventory.` : 'No three alike.';
    if (prize === 'item') jingle(true);
    else if (win) blip();
    else womp();
    room.draw();
  }

  /** The first scratch settles the card: what is under the silver is laid there and paid. */
  let settling: Promise<void> = Promise.resolve();
  function settle(): Promise<void> {
    if (!card || came || asking) return settling;
    asking = true;
    const mine = laid;
    settling = act({ k: 'scratch', card: card.id }).then((answer) => {
      if (mine !== laid) return;
      asking = false;
      if (!answer.scratched) {
        room.said.textContent = answer.reason ?? 'That did not go through.';
        return;
      }
      came = answer.scratched;
      cells.forEach((cell, at) => cell.replaceChildren(picture(came!.cells[at]!, '', '')));
      room.hidden = came.win;
      room.hold = true;
      room.draw();
      for (const at of wanted) reveal(at);
    });
    return settling;
  }
}
