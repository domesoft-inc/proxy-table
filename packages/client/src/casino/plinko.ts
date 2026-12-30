// Plinko: a ball falls through the pegs into a slot. The profile works out the whole fall and pays
// before the screen shows it.
import { PEGS, PLINKO, PLINKO_FRAME_S, PLINKO_PAYS, PLINKO_SLOTS, type Drop } from '@proxytable/shared';
import { act } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { blip, chips, jingle, ping, plop, womp } from './sound.js';

/** A place on the table, in per cent of the board. */
const left = (x: number): number => (x / PLINKO.width) * 100;
const top = (y: number): number => (y / PLINKO.height) * 100;

export function openPlinko(root: HTMLElement, onClose: () => void): void {
  let falling = false;
  let fall: ReturnType<typeof setInterval> | undefined;
  const board = make('div', 'cs-plinko');
  const pegs = PEGS.map(({ x, y }) => {
    const peg = make('i', 'cs-peg');
    peg.setAttribute('style', `left: ${left(x)}%; top: ${top(y)}%`);
    return peg;
  });
  const slots = PLINKO_PAYS.map((pays, i) => {
    const slot = make('b', 'cs-slot', `${pays}×`);
    slot.setAttribute('style', `left: ${((i + 0.5) / PLINKO_SLOTS) * 100}%; width: ${100 / PLINKO_SLOTS}%`);
    return slot;
  });
  const ball = make('div', 'cs-ball');
  ball.hidden = true;
  board.append(...pegs, ...slots, ball);

  const bets = betRow(() => room.draw());
  const dropButton = button('cs-spin cs-drop', 'Drop', () => void drop());
  bets.element.append(dropButton);

  const room: Room = openRoom(root, onClose, {
    game: 'plinko',
    title: 'Plinko',
    pays: [['Far edges', '2.5× bet'], ['Next to them', '1.4× bet'], ['Then', '0.8× bet'], ['Near the middle', '0.4× bet'], ['Dead centre', '0.3× bet']],
    footnote: 'A real falling ball: where it lands is what you win. The middle is likeliest.',
    draw() {
      bets.draw();
    },
  });
  room.said.textContent = 'Pick a bet and drop the ball.';
  room.play.append(board, bets.element);
  room.draw();

  const place = (x: number, y: number): void => ball.setAttribute('style', `left: ${left(x)}%; top: ${top(y)}%; width: ${left(PLINKO.ballR * 2)}%`);

  function land(result: Drop, bet: number): void {
    plop();
    falling = false;
    room.hidden = 0;
    slots[result.slot]!.classList.add('hit');
    room.said.textContent = result.win > bet ? `You won ${n(result.win)} Pizza Rolls!` : `${n(result.win)} of your ${n(bet)} back.`;
    if (result.win >= bet * 3) jingle(result.slot === 0 || result.slot === PLINKO_SLOTS - 1);
    else if (result.win > bet) blip();
    else womp();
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
    const end = result.path.at(-1)!;
    if (motionLevel() !== 'full') {
      place(end.x, end.y);
      return land(result, bet);
    }
    chips(2);
    plop();
    let i = 0;
    place(result.path[0]!.x, result.path[0]!.y);
    fall = setInterval(() => {
      // Left while it was falling.
      if (!board.isConnected) return clearInterval(fall);
      const at = result.path[++i];
      if (!at) {
        clearInterval(fall);
        return land(result, bet);
      }
      place(at.x, at.y);
      if (at.peg >= 0) {
        ping(at.y / end.y);
        const peg = pegs[at.peg]!;
        peg.classList.add('lit');
        room.after(160, () => peg.classList.remove('lit'));
      }
    }, PLINKO_FRAME_S * 1000);
  }
}
