// The Wheel of Fortune: pay to spin, for times your bet or a chest.
import { FEATURED_ODDS, WHEEL_BETS, WHEEL_PRIZES, canWin, featuredEnds, featuredItem, winFeatured, wonFeatured } from '@proxytable/shared';
import { act, changeLocal, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import type { Machine } from './machine.js';
import { picture } from './pictures.js';
import { showPrize, prizeCard } from './prize.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { blip, chips, crowd, flick, jingle, whirl, womp } from './sound.js';

export const SPIN_MS = 4500;
const EACH = 360 / WHEEL_PRIZES.length;
const FACE = (prize: (typeof WHEEL_PRIZES)[number]): string => (prize === 'chest' ? '' : prize === 'featured' ? '★' : prize === 0.5 ? '½×' : `${prize}×`);

export function openWheel(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  const open = new AbortController();
  let spinning = false;
  let turned = 0;
  const wheel = make('div', 'cs-wheel');
  wheel.append(...WHEEL_PRIZES.map((prize, i) => {
    const label = make('span', 'cs-wedge', FACE(prize));
    if (prize === 'chest') label.append(picture('🎁', 'small', 'Chest'));
    label.setAttribute('style', `transform: rotate(${(i + 0.5) * EACH}deg)`);
    return label;
  }));
  // Red and purple in turn, and gold for the star, the last place.
  const star = (WHEEL_PRIZES.length - 1) * EACH;
  const slices = WHEEL_PRIZES.slice(0, -1).map((_, i) => `${i % 2 ? '#3a1b7a' : '#b4122b'} ${i * EACH}deg ${(i + 1) * EACH}deg`);
  const face = `background: conic-gradient(${slices.join(', ')}, #f2b41c ${star}deg 360deg)`;
  wheel.setAttribute('style', face);
  const stand = make('div', 'cs-stand-wheel');
  stand.append(wheel, make('i', 'cs-pointer'), make('i', 'cs-hub'));
  const spinButton = button('cs-spin cs-wheelspin', 'Spin', () => void spin());

  const bets = betRow(() => room.draw(), WHEEL_BETS);
  bets.element.append(spinButton);
  const prizes = prizeCard(FEATURED_ODDS, { canWin, won: wonFeatured, item: featuredItem, ends: featuredEnds }, () => profile(), () => spinning);
  const extras = profileState().test
    ? [
      button('st-btn cs-test', 'Test: win the featured item', () => void spin(true)),
      button('st-btn cs-test', 'Test: put the prize back', () => {
        changeLocal((p) => void delete p.featuredWon);
        room.draw();
      }),
    ]
    : [];
  const room: Room = openRoom(root, () => {
    open.abort();
    onClose();
  }, {
    game: 'wheel',
    title: 'Wheel of Fortune',
    pays: [['5×', 'once round'], ['2×', 'four places'], ['1×', 'your bet back'], ['½×', 'half back'], ['0×', 'nothing'], [[picture('🎁', 'small', 'Chest')], 'a chest']],
    footnote: 'At least 50 a spin. A chest, or the featured item, goes to your Inventory.',
    side: prizes.element,
    extras,
    draw() {
      bets.draw();
      prizes.draw();
      spinButton.disabled = spinning;
    },
  });
  room.said.textContent = 'Pick a bet, then press the space bar or Spin.';
  // Whatever button was clicked last, the space bar spins.
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.ctrlKey || e.altKey || e.metaKey || e.target instanceof HTMLInputElement || root.querySelector('.cs-win')) return;
    e.preventDefault();
    if (!e.repeat) void spin();
  }, { signal: open.signal });
  addEventListener('keyup', (e) => {
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement && !root.querySelector('.cs-win')) e.preventDefault();
  }, { signal: open.signal });
  room.play.append(stand, bets.element);
  room.draw();
  let spins = 0;
  machine?.show({ turned, spin: 0, times: 0 });

  /** `rigged`: the testing screen's button, which stops on the star and hands the item over for nothing. */
  async function spin(rigged = false): Promise<void> {
    if (spinning) return;
    if (rigged && wonFeatured(profile(), Date.now())) {
      room.said.textContent = 'Already won. The next prize comes when the countdown ends.';
      return;
    }
    spinning = true;
    const bet = bets.bet;
    let came: { wheel?: number; featured?: string; reason?: string };
    if (rigged) {
      const now = Date.now();
      const { id } = featuredItem(now);
      changeLocal((p) => winFeatured(p, now));
      came = { wheel: WHEEL_PRIZES.indexOf('featured'), featured: id };
    } else came = await act({ k: 'wheel', bet });
    if (room.closed) return;
    const at = came.wheel;
    if (at === undefined) {
      spinning = false;
      room.said.textContent = came.reason ?? 'That spin did not go through.';
      return room.draw();
    }
    const prize = WHEEL_PRIZES[at]!;
    const won = typeof prize === 'number' ? bet * prize : 0;
    room.hidden = won;
    room.said.textContent = 'Round and round…';
    room.draw();
    const land = (): void => {
      // A chest or the item counts as much as the best of the numbers.
      machine?.show({ turned, spin: spins, times: typeof prize === 'number' ? prize : 5 });
      spinning = false;
      room.hidden = 0;
      if (came.featured) {
        room.said.textContent = 'You won the featured item! It is in your Inventory.';
        jingle(true);
        crowd();
        showPrize(root, came.featured);
        return room.draw();
      }
      room.said.textContent = prize === 'chest' ? 'You won a chest! It is in your Inventory.' : won > bet ? `You won ${n(won)} Pizza Rolls!` : won ? `${n(won)} of your ${n(bet)} back.` : 'Nothing this time.';
      if (prize === 5 || prize === 'chest') jingle(true);
      else if (won > bet) blip();
      else if (won < bet) womp();
      room.draw();
    };
    // Five turns and then on to where the place won comes under the pointer.
    turned = turned - (turned % 360) + 360 * 6 - (at + 0.5) * EACH;
    machine?.show({ turned, spin: ++spins, times: 0 });
    const still = motionLevel() !== 'full';
    wheel.setAttribute('style', `${face}; transform: rotate(${turned}deg); transition: ${still ? 'none' : `transform ${SPIN_MS}ms cubic-bezier(0.15, 0.8, 0.2, 1)`}`);
    if (still) return land();
    // Clicks that come further apart as it slows.
    chips(2);
    whirl(SPIN_MS / 1000);
    for (let t = 0, gap = 70; t < SPIN_MS - 300; t += gap, gap *= 1.09) room.after(t, flick);
    room.after(SPIN_MS, land);
  }
  return room.leave;
}
