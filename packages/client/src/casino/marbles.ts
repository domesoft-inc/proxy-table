// Marble Race: pick how many marbles and how long, back one of them, and watch. The stake is taken
// at the start; the physics decides the winner; the profile pays when it is over.
import { BETS, MARBLE_LENGTHS, MOST_MARBLES, marblePays, type MarbleLength } from '@proxytable/shared';
import { act, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { STEP, makeRace, step, type Race } from './marbleSim.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { jingle, thunk, tick } from './sound.js';

const WIDE = 640;
const HIGH = 480;
const QUICK = [2, 10, 100, 1000, 1_000_000];
const hue = (i: number): string => `hsl(${(i * 137.5) % 360} 78% 58%)`;
const short = (x: number): string => (x >= 1_000_000 ? `${x / 1_000_000}M` : x >= 1000 ? `${x / 1000}K` : String(x));

export function openMarbles(root: HTMLElement, onClose: () => void): void {
  let length: MarbleLength = 'short';
  let racing = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const field = (label: string, value: string): [HTMLElement, HTMLInputElement] => {
    const box = make('label', 'cs-field');
    const input = make('input');
    input.type = 'number';
    input.min = '1';
    input.value = value;
    input.addEventListener('input', () => room.draw());
    box.append(make('span', 'cs-label', label), input);
    return [box, input];
  };
  const [manyBox, many] = field('MARBLES', '10');
  const [mineBox, mine] = field('YOUR MARBLE', '1');
  many.min = '2';
  const whole = (input: HTMLInputElement): number => Math.floor(Number(input.value) || 0);
  const marbles = (): number => Math.max(2, Math.min(MOST_MARBLES, whole(many)));
  const picked = (): number => Math.max(1, Math.min(marbles(), whole(mine)));

  const quick = QUICK.map((count) => button('st-btn cs-bet', short(count), () => {
    many.value = String(count);
    room.draw();
  }));
  const lengths = MARBLE_LENGTHS.map((l) => button('st-btn cs-bet cs-length', `${l.name} ${l.seconds}s`, () => {
    length = l.id;
    room.draw();
  }));
  const bets = betRow(() => room.draw());
  const go = button('cs-spin cs-race', 'Race', () => void start());
  bets.element.append(go);

  const top = make('div', 'cs-controls');
  top.append(manyBox, ...quick);
  const second = make('div', 'cs-controls');
  second.append(mineBox, ...lengths);
  const prize = make('b', 'cs-prize');
  const standing = make('p', 'cs-standing');
  const canvas = make('canvas', 'cs-marbles');
  canvas.width = WIDE;
  canvas.height = HIGH;

  const room: Room = openRoom(root, onClose, {
    game: 'marbles',
    title: 'Marble Race',
    pays: MARBLE_LENGTHS.map((l) => [`${l.name} race, about ${l.seconds} seconds`, `${l.share}× each marble`] as const),
    footnote: 'A win pays your bet × the marbles × the figure above: two marbles, short, is 1.8× your bet. Leaving during a race loses the bet.',
    draw() {
      const count = marbles();
      bets.draw();
      quick.forEach((b, i) => b.setAttribute('aria-pressed', String(QUICK[i] === count)));
      lengths.forEach((b, i) => b.setAttribute('aria-pressed', String(MARBLE_LENGTHS[i]!.id === length)));
      for (const control of [many, mine, ...quick, ...lengths]) control.disabled = racing;
      go.disabled = racing || profile().rolls < bets.bet;
      prize.textContent = `1 in ${n(count)} · a win pays ${n(marblePays(bets.bet, count, length))} Pizza Rolls`;
    },
  });
  room.play.append(top, second, prize, canvas, standing, bets.element);
  room.said.textContent = 'Back a marble and start the race.';
  room.draw();

  /** The course around the leader, with your marble marked. */
  function paint(race: Race, yours: number): void {
    const g = canvas.getContext?.('2d');
    if (!g) return;
    const scale = WIDE / race.width;
    const view = HIGH / scale;
    const from = Math.max(-view * 0.35, Math.min(race.finish - view * 0.7, race.y[race.leader]! - view * 0.6));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#10202c';
    g.fillRect(0, 0, WIDE, HIGH);
    g.setTransform(scale, 0, 0, scale, 0, -from * scale);
    g.lineCap = 'round';
    g.fillStyle = '#f4ecd8';
    for (let x = 0; x < race.width; x += 24) g.fillRect(x, race.finish + ((x / 24) % 2) * 8, 24, 8);
    const near = (y: number): boolean => y > from - 120 && y < from + view + 120;
    g.fillStyle = '#e8b64a';
    for (const p of race.pegs) {
      if (!near(p.y)) continue;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = '#7fa7c4';
    g.lineWidth = 6;
    for (const s of race.ramps) {
      if (!near(s.y1)) continue;
      g.beginPath();
      g.moveTo(s.x1, s.y1);
      g.lineTo(s.x2, s.y2);
      g.stroke();
    }
    g.strokeStyle = '#ff6b4a';
    g.lineWidth = 8;
    for (const s of race.spinners) {
      if (!near(s.y)) continue;
      const turn = s.phase + s.speed * race.time;
      g.beginPath();
      g.moveTo(s.x - Math.cos(turn) * s.half, s.y - Math.sin(turn) * s.half);
      g.lineTo(s.x + Math.cos(turn) * s.half, s.y + Math.sin(turn) * s.half);
      g.stroke();
    }
    const marble = (i: number, colour: string): void => {
      g.fillStyle = colour;
      g.beginPath();
      g.arc(race.x[i]!, race.y[i]!, race.r, 0, Math.PI * 2);
      g.fill();
      if (race.count > 200) return;
      g.fillStyle = 'rgba(255,255,255,.55)';
      g.beginPath();
      g.arc(race.x[i]! - race.r * 0.32, race.y[i]! - race.r * 0.32, race.r * 0.28, 0, Math.PI * 2);
      g.fill();
    };
    if (race.count <= 200) {
      for (let i = 0; i < race.count; i++) if (i !== yours && near(race.y[i]!)) marble(i, hue(i));
    } else {
      // A crowd is a few dots wide on screen: squares, a colour at a time, are far quicker to draw.
      const r = race.r;
      for (let shade = 0; shade < 8; shade++) {
        g.fillStyle = hue(shade);
        for (let i = shade; i < race.count; i += 8) {
          if (near(race.y[i]!)) g.fillRect(race.x[i]! - r * 0.89, race.y[i]! - r * 0.89, r * 1.78, r * 1.78);
        }
      }
    }
    marble(yours, '#ffd75e');
    // A white ring and a pointer, big enough to find in a crowd.
    const x = race.x[yours]!;
    const y = Math.max(from + 40, Math.min(from + view - 12, race.y[yours]!));
    g.strokeStyle = '#fff';
    g.lineWidth = 3 / Math.min(1, scale);
    g.beginPath();
    g.arc(x, race.y[yours]!, race.r + 3, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#fff';
    g.font = `bold ${14 / scale}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillText('YOU ▼', x, y - race.r - 8 / scale);
  }

  async function start(): Promise<void> {
    if (racing) return;
    racing = true;
    const bet = bets.bet;
    const count = marbles();
    const yourNumber = picked();
    many.value = String(count);
    mine.value = String(yourNumber);
    const came = await act({ k: 'marbleStart', bet, marbles: count, length });
    const taken = profile().marbleRace;
    if (!came.ok || !taken) {
      racing = false;
      room.said.textContent = came.reason ?? 'That did not go through.';
      return room.draw();
    }
    const id = profile().casinoStats?.marbles?.plays ?? 0;
    const race = makeRace(count, MARBLE_LENGTHS.find((l) => l.id === length)!.seconds, Math.random);
    // In a crowd too big to race, each marble on the course is a pack, and yours is in one of them.
    const packed = count > race.count;
    const yours = packed ? Math.floor(Math.random() * race.count) : yourNumber - 1;
    room.said.textContent = packed ? `Each marble you see is a pack of about ${n(Math.round(count / race.count))}. Yours is in the gold one.` : 'And they’re off!';
    room.draw();
    let clicks = 0;

    const stand = (): void => {
      let place = 1;
      for (let i = 0; i < race.count; i++) if (race.y[i]! > race.y[yours]!) place += 1;
      standing.textContent = `${packed ? 'Your pack' : `Marble ${n(yourNumber)}`}: ${n(place)} of ${n(race.count)} · ${Math.round(Math.min(1, race.lead / race.finish) * 100)}% run`;
    };

    const finish = async (): Promise<void> => {
      clearInterval(timer);
      const winner = race.winner ?? race.leader;
      // A pack that wins has a photo finish among its own, so the chance stays one in the whole field.
      const won = winner === yours && (!packed || Math.random() < race.count / count);
      paint(race, yours);
      stand();
      await act({ k: 'marbleEnd', race: id, won });
      racing = false;
      if (won) {
        room.said.textContent = `Your marble wins! You won ${n(marblePays(bet, count, taken.length))} Pizza Rolls.`;
        jingle(count >= 10);
      } else {
        room.said.textContent = winner === yours ? 'Your pack got there first, but another marble in it took the photo finish.' : packed ? 'Another pack got there first.' : `Marble ${n(winner + 1)} wins. Better luck next race.`;
        thunk(0);
      }
      room.draw();
    };

    const advance = (steps: number): void => {
      for (let i = 0; i < steps && race.winner === null; i++) step(race);
    };
    if (motionLevel() !== 'full') {
      while (race.winner === null && race.time < race.seconds * 4) advance(120);
      return finish();
    }
    let was = Date.now();
    paint(race, yours);
    timer = setInterval(() => {
      // Left while they were running.
      if (!canvas.isConnected) return clearInterval(timer);
      const now = Date.now();
      // At most four steps a frame: a machine that cannot keep up runs the race in slow motion, smoothly.
      advance(Math.max(1, Math.min(4, Math.round((now - was) / 1000 / STEP))));
      was = now;
      if (++clicks % 40 === 0) tick();
      paint(race, yours);
      stand();
      if (race.winner !== null || race.time > race.seconds * 4) void finish();
    }, 16);
  }
}
