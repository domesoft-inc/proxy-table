// Plinko: balls fall through the pegs into slots, one at a time or many at once. The profile works
// out each whole fall and pays before the screen shows it.
import { PEGS, PLINKO, PLINKO_FRAME_S, PLINKO_PAYS, PLINKO_SLOTS, type Drop } from '@proxytable/shared';
import { act, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import type { Machine } from './machine.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { blip, chips, jingle, ping, plop, womp } from './sound.js';

/** How many one press can drop. */
const BATCHES = [1, 5, 10, 25];
/** As many as are on the board, or waiting to be, at once. */
const MOST_BALLS = 100;
/** Between the balls of a batch, so that they do not fall as one. */
const APART_MS = 110;

/** A place on the table, in per cent of the board. */
const left = (x: number): number => (x / PLINKO.width) * 100;
const top = (y: number): number => (y / PLINKO.height) * 100;

/** What the board in the hall shows: each ball's number and place, and how many have landed and where the last did. */
export interface PlinkoLook { balls: number[][]; hits: number[] }

export function openPlinko(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  interface Ball { id: number; result: Drop; bet: number; step: number; element: HTMLElement }
  let balls: Ball[] = [];
  /** Asked for and not yet let go. */
  let waiting = 0;
  let fall: ReturnType<typeof setInterval> | undefined;
  let many = BATCHES[0]!;
  /** What has been staked and won since the board was last still, and on how many balls. */
  let run = { balls: 0, staked: 0, won: 0 };
  /** One ball is paid for at a time, in the order asked. */
  let queue: Promise<void> = Promise.resolve();
  let pinged = 0;
  let dropped = 0;
  let hits = [0, 0];
  const tell = (): void => machine?.show({
    balls: balls.map(({ id, result, step }) => {
      const { x, y } = result.path[Math.min(step, result.path.length - 1)]!;
      return [id, Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    }),
    hits,
  } satisfies PlinkoLook);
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
  board.append(...pegs, ...slots);

  const bets = betRow(() => room.draw());
  const dropButton = button('cs-spin cs-drop', 'Drop', () => drop(many));
  bets.element.append(dropButton);
  const counts = BATCHES.map((count) => button('st-btn cs-bet', String(count), () => {
    many = count;
    room.draw();
  }));
  const batch = make('div', 'cs-controls');
  batch.append(make('span', 'cs-label', 'BALLS'), ...counts);

  const room: Room = openRoom(root, onClose, {
    game: 'plinko',
    title: 'Plinko',
    pays: [['Far edges', '2.5× bet'], ['Next to them', '1.4× bet'], ['Then', '0.8× bet'], ['Near the middle', '0.4× bet'], ['Dead centre', '0.3× bet']],
    footnote: 'Real falling balls: where each lands is what it wins. The middle is likeliest. Each ball costs one bet; press Drop as often as you like.',
    draw() {
      bets.draw();
      counts.forEach((b, i) => b.setAttribute('aria-pressed', String(BATCHES[i] === many)));
      dropButton.textContent = many > 1 ? `Drop ${many}` : 'Drop';
    },
  });
  room.said.textContent = 'Pick a bet and drop a ball.';
  room.play.append(board, batch, bets.element);
  room.draw();
  tell();

  const place = (ball: Ball, x: number, y: number): void => ball.element.setAttribute('style', `left: ${left(x)}%; top: ${top(y)}%; width: ${left(PLINKO.ballR * 2)}%`);

  /** The purse holds back what is still falling, and the stats wait with it. */
  function held(): void {
    room.hidden = balls.reduce((sum, b) => sum + b.result.win, 0);
    room.hold = balls.length > 0 || waiting > 0;
    room.draw();
  }

  function land(ball: Ball): void {
    const { result, bet } = ball;
    ball.element.remove();
    balls = balls.filter((b) => b !== ball);
    hits = [hits[0]! + 1, result.slot];
    tell();
    plop();
    run.won += result.win;
    const slot = slots[result.slot]!;
    slot.classList.add('hit');
    room.after(700, () => slot.classList.remove('hit'));
    if (result.win >= bet * 2) jingle(result.slot === 0 || result.slot === PLINKO_SLOTS - 1);
    else if (result.win > bet) blip();
    else if (run.balls === 1) womp();
    const still = balls.length + waiting;
    if (still) room.said.textContent = `${n(still)} still falling… ${n(run.won)} won so far.`;
    else if (run.balls === 1) room.said.textContent = result.win > bet ? `You won ${n(result.win)} Pizza Rolls!` : `${n(result.win)} of your ${n(bet)} back.`;
    else room.said.textContent = run.won > run.staked ? `${n(run.balls)} balls: you won ${n(run.won)} Pizza Rolls for ${n(run.staked)}!` : `${n(run.balls)} balls: ${n(run.won)} of your ${n(run.staked)} back.`;
    if (!still) run = { balls: 0, staked: 0, won: 0 };
    held();
  }

  /** Moves every ball on a frame. */
  function frame(): void {
    // Left while they were falling.
    if (!board.isConnected) return clearInterval(fall);
    for (const ball of [...balls]) {
      const at = ball.result.path[++ball.step];
      if (!at) {
        land(ball);
        continue;
      }
      place(ball, at.x, at.y);
      if (at.peg < 0) continue;
      // Many balls would be a din: a ping at most every so often.
      if (Date.now() - pinged > 45) {
        pinged = Date.now();
        ping(at.y / ball.result.path.at(-1)!.y);
      }
      const peg = pegs[at.peg]!;
      peg.classList.add('lit');
      room.after(160, () => peg.classList.remove('lit'));
    }
    tell();
    if (!balls.length) {
      clearInterval(fall);
      fall = undefined;
    }
  }

  async function release(bet: number): Promise<void> {
    // The profile has already paid for the balls still falling, which the player has not seen yet.
    // Too little even with those: act looks at the saved profile first, which another window may have added to.
    const { rolls } = profile();
    const unseen = balls.reduce((sum, b) => sum + b.result.win, 0);
    const came = rolls >= bet && rolls - unseen < bet ? { reason: 'Not enough Pizza Rolls for that bet.' } : await act({ k: 'plinko', bet });
    waiting -= 1;
    if (room.closed) return;
    const result = 'drop' in came ? came.drop : undefined;
    if (!result) {
      // No money, or no profile: what was still to come is dropped from the list.
      room.said.textContent = came.reason ?? 'That did not go through.';
      if (!balls.length && !waiting) run = { balls: 0, staked: 0, won: 0 };
      return held();
    }
    run.balls += 1;
    run.staked += bet;
    const ball: Ball = { id: ++dropped, result, bet, step: 0, element: make('div', 'cs-ball') };
    balls.push(ball);
    board.append(ball.element);
    held();
    if (motionLevel() !== 'full') {
      const end = result.path.at(-1)!;
      place(ball, end.x, end.y);
      return land(ball);
    }
    plop();
    place(ball, result.path[0]!.x, result.path[0]!.y);
    fall ??= setInterval(frame, PLINKO_FRAME_S * 1000);
  }

  function drop(count: number): void {
    const bet = bets.bet;
    const added = Math.min(count, MOST_BALLS - balls.length - waiting);
    if (added <= 0) return;
    waiting += added;
    room.hold = true;
    if (motionLevel() === 'full') chips(2);
    room.said.textContent = 'Falling…';
    for (let i = 0; i < added; i++) {
      queue = queue.then(async () => {
        // Left the room: nothing more is staked.
        if (!board.isConnected) return;
        await release(bet);
        if (i < added - 1 && motionLevel() === 'full') await new Promise((done) => setTimeout(done, APART_MS));
      });
    }
  }
  return () => room.leave();
}
