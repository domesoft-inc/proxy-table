// The Wheel of Fortune: one free spin a day, for rolls or a chest.
import { WHEEL_PRIZES, dayOf } from '@proxytable/shared';
import { act, changeLocal, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { n, openRoom, type Room } from './room.js';
import { jingle, tick } from './sound.js';

const SPIN_MS = 4500;
const EACH = 360 / WHEEL_PRIZES.length;

export function openWheel(root: HTMLElement, onClose: () => void): void {
  let spinning = false;
  let turned = 0;
  const wheel = make('div', 'cs-wheel');
  wheel.append(...WHEEL_PRIZES.map((prize, i) => {
    const label = make('span', 'cs-wedge', prize === 'chest' ? '🎁' : String(prize));
    label.setAttribute('style', `transform: rotate(${(i + 0.5) * EACH}deg)`);
    return label;
  }));
  const stand = make('div', 'cs-stand-wheel');
  stand.append(wheel, make('i', 'cs-pointer'), make('i', 'cs-hub'));
  const spinButton = button('cs-spin cs-wheelspin', 'Spin', () => void spin());

  const extras = profileState().test
    ? [button('st-btn cs-test', 'Test: allow another spin', () => changeLocal((p) => void delete p.wheelDay))]
    : [];
  const room: Room = openRoom(root, onClose, {
    game: 'wheel',
    title: 'Wheel of Fortune',
    pays: [['Smallest', '10 rolls'], ['Biggest', '500 rolls'], ['🎁', 'a chest']],
    footnote: 'One free spin a day. A chest goes to your Inventory.',
    extras,
    draw() {
      spinButton.disabled = spinning || profile().wheelDay === dayOf(Date.now());
      spinButton.textContent = spinButton.disabled && !spinning ? 'Come back tomorrow' : 'Spin';
    },
  });
  room.said.textContent = 'Your free spin of the day.';
  room.play.append(stand, spinButton);
  room.draw();

  async function spin(): Promise<void> {
    if (spinning) return;
    spinning = true;
    const came = await act({ k: 'wheel' });
    const at = came.wheel;
    if (at === undefined) {
      spinning = false;
      room.said.textContent = came.reason ?? 'That spin did not go through.';
      return room.draw();
    }
    const prize = WHEEL_PRIZES[at]!;
    const won = prize === 'chest' ? 0 : prize;
    room.hidden = won;
    room.said.textContent = 'Round and round…';
    room.draw();
    const land = (): void => {
      spinning = false;
      room.hidden = 0;
      room.said.textContent = prize === 'chest' ? 'You won a chest! It is in your Inventory.' : `You won ${n(prize)} Pizza Rolls!`;
      jingle(prize === 500 || prize === 'chest');
      room.draw();
    };
    // Five turns and then on to where the place won comes under the pointer.
    turned = turned - (turned % 360) + 360 * 6 - (at + 0.5) * EACH;
    const still = motionLevel() !== 'full';
    wheel.setAttribute('style', `transform: rotate(${turned}deg); transition: ${still ? 'none' : `transform ${SPIN_MS}ms cubic-bezier(0.15, 0.8, 0.2, 1)`}`);
    if (still) return land();
    // Clicks that come further apart as it slows.
    for (let t = 0, gap = 80; t < SPIN_MS - 300; t += gap, gap *= 1.09) room.after(t, tick);
    room.after(SPIN_MS, land);
  }
}
