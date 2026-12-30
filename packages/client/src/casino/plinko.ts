// Plinko: a pizza roll bounces down the pegs into a slot. The profile drops it and pays before the
// screen shows the way down.
import { PLINKO_PAYS, PLINKO_ROWS, type Drop } from '@proxytable/shared';
import { act } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { blip, jingle, thunk, tick } from './sound.js';

const STEP_MS = 260;
/** Half the way between two slots, in per cent of the board's width. */
const HALF = 100 / PLINKO_PAYS.length / 2;
/** How far down the board a row of pegs is, in per cent. */
const down = (row: number): number => 8 + (row * 78) / PLINKO_ROWS;
/** Where across the board a ball is after `row` rows with `rights` of them to the right. */
const across = (row: number, rights: number): number => 50 + (2 * rights - row) * HALF;

export function openPlinko(root: HTMLElement, onClose: () => void): void {
  let falling = false;
  const board = make('div', 'cs-plinko');
  for (let row = 0; row < PLINKO_ROWS; row++) {
    for (let k = 0; k <= row; k++) {
      const peg = make('i', 'cs-peg');
      peg.setAttribute('style', `left: ${across(row, k)}%; top: ${down(row)}%`);
      board.append(peg);
    }
  }
  const slots = PLINKO_PAYS.map((pays, i) => {
    const slot = make('b', 'cs-slot', `${pays}×`);
    slot.setAttribute('style', `left: ${across(PLINKO_ROWS, i)}%; width: ${HALF * 2}%`);
    return slot;
  });
  const ball = make('div', 'cs-ball');
  ball.hidden = true;
  board.append(...slots, ball);

  const bets = betRow(() => room.draw());
  const dropButton = button('cs-spin cs-drop', 'Drop', () => void drop());
  bets.element.append(dropButton);

  const room: Room = openRoom(root, onClose, {
    game: 'plinko',
    title: 'Plinko',
    pays: [['Far edges', '13× bet'], ['Next to them', '3× bet'], ['Then', '1.3× bet'], ['Near the middle', '0.7× bet'], ['Dead centre', '0.4× bet']],
    footnote: 'The roll bounces left or right at each peg. The middle is likeliest.',
    draw() {
      bets.draw();
    },
  });
  room.said.textContent = 'Pick a bet and drop a roll.';
  room.play.append(board, bets.element);
  room.draw();

  const place = (row: number, rights: number): void => ball.setAttribute('style', `left: ${across(row, rights)}%; top: ${down(row) - 5}%`);

  function land(result: Drop, bet: number): void {
    falling = false;
    room.hidden = 0;
    slots[result.slot]!.classList.add('hit');
    room.said.textContent = result.win > bet ? `You won ${n(result.win)} Pizza Rolls!` : `${n(result.win)} of your ${n(bet)} back.`;
    if (result.win >= bet * 3) jingle(result.slot === 0 || result.slot === PLINKO_ROWS);
    else if (result.win > bet) blip();
    else thunk(0);
    room.draw();
  }

  async function drop(): Promise<void> {
    if (falling) return;
    falling = true;
    const bet = bets.bet;
    const came = await act({ k: 'plinko', bet });
    const result = came.drop;
    if (!result) {
      falling = false;
      room.said.textContent = came.reason ?? 'That did not go through.';
      return;
    }
    room.hidden = result.win;
    room.draw();
    for (const slot of slots) slot.classList.remove('hit');
    room.said.textContent = 'Falling…';
    ball.hidden = false;
    if (motionLevel() !== 'full') {
      place(PLINKO_ROWS, result.slot);
      return land(result, bet);
    }
    let rights = 0;
    place(0, 0);
    result.path.forEach((right, i) => {
      if (right) rights++;
      const at = rights;
      room.after(STEP_MS * (i + 1), () => {
        place(i + 1, at);
        tick();
        if (i + 1 === PLINKO_ROWS) land(result, bet);
      });
    });
  }
}
