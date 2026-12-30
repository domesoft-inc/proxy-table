// The Wheel of Fortune: pay to spin, for times your bet or a chest.
import { WHEEL_BETS, WHEEL_PRIZES } from '@proxytable/shared';
import { act } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { picture } from './pictures.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { blip, chips, flick, jingle, whirl, womp } from './sound.js';

const SPIN_MS = 4500;
const EACH = 360 / WHEEL_PRIZES.length;
const FACE = (prize: (typeof WHEEL_PRIZES)[number]): string => (prize === 'chest' ? '' : prize === 0.5 ? '½×' : `${prize}×`);

export function openWheel(root: HTMLElement, onClose: () => void): void {
  let spinning = false;
  let turned = 0;
  const wheel = make('div', 'cs-wheel');
  wheel.append(...WHEEL_PRIZES.map((prize, i) => {
    const label = make('span', 'cs-wedge', FACE(prize));
    if (prize === 'chest') label.append(picture('🎁', 'small', 'Chest'));
    label.setAttribute('style', `transform: rotate(${(i + 0.5) * EACH}deg)`);
    return label;
  }));
  const stand = make('div', 'cs-stand-wheel');
  stand.append(wheel, make('i', 'cs-pointer'), make('i', 'cs-hub'));
  const spinButton = button('cs-spin cs-wheelspin', 'Spin', () => void spin());

  const bets = betRow(() => room.draw(), WHEEL_BETS);
  bets.element.append(spinButton);
  const room: Room = openRoom(root, onClose, {
    game: 'wheel',
    title: 'Wheel of Fortune',
    pays: [['5×', 'once round'], ['2×', 'four places'], ['1×', 'your bet back'], ['½×', 'half back'], ['0×', 'nothing'], [[picture('🎁', 'small', 'Chest')], 'a chest']],
    footnote: 'At least 50 a spin. A chest goes to your Inventory.',
    draw() {
      bets.draw();
      spinButton.disabled = spinning;
    },
  });
  room.said.textContent = 'Pick a bet and spin the wheel.';
  room.play.append(stand, bets.element);
  room.draw();

  async function spin(): Promise<void> {
    if (spinning) return;
    spinning = true;
    const bet = bets.bet;
    const came = await act({ k: 'wheel', bet });
    const at = came.wheel;
    if (at === undefined) {
      spinning = false;
      room.said.textContent = came.reason ?? 'That spin did not go through.';
      return room.draw();
    }
    const prize = WHEEL_PRIZES[at]!;
    const won = prize === 'chest' ? 0 : bet * prize;
    room.hidden = won;
    room.said.textContent = 'Round and round…';
    room.draw();
    const land = (): void => {
      spinning = false;
      room.hidden = 0;
      room.said.textContent = prize === 'chest' ? 'You won a chest! It is in your Inventory.' : won > bet ? `You won ${n(won)} Pizza Rolls!` : won ? `${n(won)} of your ${n(bet)} back.` : 'Nothing this time.';
      if (prize === 5 || prize === 'chest') jingle(true);
      else if (won > bet) blip();
      else if (won < bet) womp();
      room.draw();
    };
    // Five turns and then on to where the place won comes under the pointer.
    turned = turned - (turned % 360) + 360 * 6 - (at + 0.5) * EACH;
    const still = motionLevel() !== 'full';
    wheel.setAttribute('style', `transform: rotate(${turned}deg); transition: ${still ? 'none' : `transform ${SPIN_MS}ms cubic-bezier(0.15, 0.8, 0.2, 1)`}`);
    if (still) return land();
    // Clicks that come further apart as it slows.
    chips(2);
    whirl(SPIN_MS / 1000);
    for (let t = 0, gap = 70; t < SPIN_MS - 300; t += gap, gap *= 1.09) room.after(t, flick);
    room.after(SPIN_MS, land);
  }
}
