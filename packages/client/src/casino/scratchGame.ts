// Scratching a card, apart from how it looks: the room (scratch.ts) and the counter in the 3D hall
// (floor/playScratch.ts) both play this one. The profile settles a card at the first scratch and pays
// at once; the rest of the scratching only shows what it was.
import { CARDS_KEPT, SCRATCH_THEMES, SCRATCH_TIERS, dropCard, type ActionResult, type ScratchCard } from '@proxytable/shared';
import { act, changeLocal, profile, profileState } from '../progress/profile.js';
import { button } from '../progress/ui.js';
import { itemById } from '../store/catalog.js';
import { blip, deal, jingle, uncover, womp } from './sound.js';

export const nameOf = (card: ScratchCard): string => `${SCRATCH_TIERS[card.tier]!.name}${card.theme ? ` · ${SCRATCH_THEMES[card.theme].label}` : ''}`;

export interface ScratchFace {
  /** A card under fresh silver, or an empty table. */
  lay(card: ScratchCard | null): void;
  /** What is under the silver, once the card is settled. */
  under(cells: readonly string[]): void;
  /** A place is clear and may be seen. */
  open(place: number): void;
  /** Every place is; these are the winning ones. */
  done(winning: readonly number[]): void;
  /** Takes the silver off one place. */
  clear(place: number): void;
  say(text: string): void;
  /** The purse and the buttons. Calls `follow` first. */
  draw(): void;
}

export interface ScratchGame {
  readonly card: ScratchCard | null;
  /** Places still under silver. */
  readonly covered: number;
  /** A win already paid but not yet shown. */
  readonly hidden: number;
  /** Settled, and not yet all shown. */
  readonly halfway: boolean;
  /** The first touch of the silver. */
  begin(): Promise<void>;
  /** A place was rubbed clear. */
  rubbed(place: number): void;
  /** Scratches one place without rubbing. */
  scratch(place: number): void;
  put(card: ScratchCard | null): void;
  /** Keeps up with the profile: lays the best card when there is none. */
  follow(): void;
  /** The kinds waiting beside the card on the table, rarest first. */
  waiting(): ScratchCard[][];
}

export function scratchGame(face: ScratchFace): ScratchGame {
  let card: ScratchCard | null = null;
  let came: ActionResult['scratched'] | null = null;
  let asking = false;
  /** Places rubbed clear before the answer came. */
  const wanted = new Set<number>();
  const shown = new Set<number>();
  let hidden = 0;
  /** Told apart from the card before, so a late answer is not laid on the next one. */
  let laid = 0;

  function put(chosen: ScratchCard | null): void {
    card = chosen;
    came = null;
    laid += 1;
    asking = false;
    hidden = 0;
    wanted.clear();
    shown.clear();
    face.lay(chosen);
    if (!chosen) return;
    deal();
    face.say('Match three. Drag to scratch!');
  }

  function reveal(place: number): void {
    if (!came || shown.has(place)) return;
    uncover(shown.size);
    shown.add(place);
    face.open(place);
    if (shown.size < 9) return;
    const { prize, win, item, cells } = came;
    const winning = prize === 'money' ? '💰' : prize === 'item' ? '🎁' : '';
    face.done(cells.flatMap((icon, i) => (icon === winning ? [i] : [])));
    hidden = 0;
    face.say(prize === 'money' ? `You won ${win.toLocaleString('en-US')} Pizza Rolls!` : prize === 'item' ? `You won ${itemById(item!)?.name ?? 'a chest item'}! It is in your Inventory.` : 'No three alike.');
    if (prize === 'item') jingle(true);
    else if (win) blip();
    else womp();
    face.draw();
  }

  /** The first scratch settles the card: what is under the silver is laid there and paid. */
  let settling: Promise<void> = Promise.resolve();
  function begin(): Promise<void> {
    if (!card || came || asking) return settling;
    asking = true;
    const mine = laid;
    settling = act({ k: 'scratch', card: card.id }).then((answer) => {
      if (mine !== laid) return;
      asking = false;
      if (!answer.scratched) return face.say(answer.reason ?? 'That did not go through.');
      came = answer.scratched;
      hidden = came.win;
      face.under(came.cells);
      face.draw();
      for (const at of wanted) reveal(at);
    });
    return settling;
  }

  return {
    get card() { return card; },
    get covered() { return 9 - shown.size; },
    get hidden() { return hidden; },
    get halfway() { return !!came && shown.size < 9; },
    begin,
    rubbed(place) {
      wanted.add(place);
      reveal(place);
    },
    scratch(place) {
      face.clear(place);
      wanted.add(place);
      void begin().then(() => reveal(place));
    },
    put,
    follow() {
      const cards = profile().scratchCards ?? [];
      // The card on the table has gone (scratched in another window).
      if (card && !came && !asking && !cards.some((c) => c.id === card!.id)) card = null;
      if (!card) put(cards.length ? cards.reduce((best, c) => (c.tier > best.tier ? c : best)) : null);
      if (!card) face.say('No cards. Play a game of Magic to win some.');
    },
    waiting() {
      const kinds = new Map<string, ScratchCard[]>();
      for (const c of profile().scratchCards ?? []) if (c.id !== card?.id) kinds.set(nameOf(c), [...(kinds.get(nameOf(c)) ?? []), c]);
      return [...kinds.values()].sort((a, b) => b[0]!.tier - a[0]!.tier);
    },
  };
}

/** The pile: one button for each kind waiting. */
export const pileOf = (game: ScratchGame, drawAgain: () => void): HTMLElement[] => game.waiting().map((same) => {
  const pick = button('cs-stub', `${nameOf(same[0]!)}${same.length > 1 ? ` ×${same.length}` : ''}`, () => {
    game.put(same[0]!);
    drawAgain();
  });
  pick.setAttribute('style', `--tier: ${SCRATCH_TIERS[same[0]!.tier]!.color}`);
  // Not while a card is half scratched.
  pick.disabled = game.halfway;
  return pick;
});

/** Cards to try it out with, for the test profile only. */
export function testDrops(): HTMLElement[] {
  if (!profileState().test) return [];
  const grant = (count: number, themed = false): void => changeLocal((p) => {
    const at = `test-${Date.now()}`;
    const cards = Array.from({ length: count }, (_, i) => {
      const dropped = dropCard(`${at}-${i}`, Math.random);
      if (themed) dropped.theme ??= (['magic', 'scrolls', 'hoops', 'usa'] as const)[Math.floor(Math.random() * 4)]!;
      return dropped;
    });
    p.scratchCards = [...(p.scratchCards ?? []), ...cards].slice(-CARDS_KEPT);
  });
  return [
    button('st-btn cs-test', 'Test: drop 10 cards', () => grant(10)),
    button('st-btn cs-test', 'Test: drop a themed card', () => grant(1, true)),
  ];
}
