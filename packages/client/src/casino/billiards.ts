// Eight-ball: against a friend through the game server, or two players taking turns on this screen.
// This is the table seen from above; the game itself is poolDesk.ts.
import './casino.css';
import { BALL_R, POCKETS, TABLE, freeSpot } from '@proxytable/shared';
import { button, make } from '../progress/ui.js';
import { COLOURS, openDesk, reachOf, type PoolFace, type PoolTable, type Spot } from './poolDesk.js';

/** Canvas pixels for one table unit, and the rail round the cloth. */
const S = 5;
const RAIL = 44;
const WIDTH = TABLE.width * S + RAIL * 2;
const HEIGHT = TABLE.height * S + RAIL * 2;

export function openBilliards(root: HTMLElement, onClose: () => void): void {
  const page = make('div', 'pg-page cs-scene cs-billiards-room');
  const body = make('div', 'cs-pool');
  const head = make('div', 'pg-head');
  head.append(
    button('st-btn', '← Back', () => {
      desk.leave();
      page.remove();
      onClose();
    }),
    make('h1', 'cs-neon', 'Billiards'),
    make('span'),
  );
  page.append(head, body);
  root.append(page);
  const desk = openDesk(body, fromAbove);
}

function fromAbove(table: PoolTable): PoolFace {
  let aim: Spot | null = null;
  const canvas = make('canvas', 'cs-table');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.setAttribute('aria-label', 'The billiards table');
  const draw2d = canvas.getContext?.('2d') ?? null;
  const power = make('input', 'cs-power');
  power.type = 'range';
  power.min = '5';
  power.max = '100';
  power.value = '60';
  power.setAttribute('aria-label', 'Strength of the shot');
  power.addEventListener('input', () => {
    tell();
    paint();
  });
  const strength = make('label', 'cs-controls');
  strength.append(make('span', 'cs-label', 'STRENGTH'), power);
  const spotOf = (e: MouseEvent): Spot => {
    const box = canvas.getBoundingClientRect();
    return { x: (((e.clientX - box.left) / box.width) * WIDTH - RAIL) / S, y: (((e.clientY - box.top) / box.height) * HEIGHT - RAIL) / S };
  };
  canvas.addEventListener('pointermove', (e) => {
    aim = spotOf(e as PointerEvent);
    tell();
    if (!table.rolling) paint();
  });
  canvas.addEventListener('click', (e) => {
    if (!table.myShot()) return;
    aim = spotOf(e as MouseEvent);
    if (table.placing()) return table.put(aim);
    const cue = table.cue();
    if (!cue) return;
    const way = { x: aim.x - cue.x, y: aim.y - cue.y };
    if (Math.hypot(way.x, way.y) >= 0.5) table.strike(way, Number(power.value) / 100);
  });

  function tell(): void {
    const cue = table.placing() ? aim : table.cue();
    if (!aim || !cue) return;
    table.aiming({ x: cue.x, y: cue.y, dx: aim.x - cue.x, dy: aim.y - cue.y, pull: Number(power.value) / 100 });
  }

  function ball(n: number, x: number, y: number): void {
    const c = draw2d!;
    const px = RAIL + x * S;
    const py = RAIL + y * S;
    const r = BALL_R * S;
    const colour = COLOURS[n > 8 ? n - 8 : n]!;
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath();
    c.arc(px + 3, py + 4, r, 0, Math.PI * 2);
    c.fill();
    c.save();
    c.beginPath();
    c.arc(px, py, r, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = n > 8 ? '#f7f3e6' : colour;
    c.fillRect(px - r, py - r, r * 2, r * 2);
    if (n > 8) {
      c.fillStyle = colour;
      c.fillRect(px - r, py - r * 0.55, r * 2, r * 1.1);
    }
    // Lit from above and to the left.
    const shine = c.createRadialGradient(px - r * 0.35, py - r * 0.4, 1, px, py, r * 1.1);
    shine.addColorStop(0, 'rgba(255,255,255,0.75)');
    shine.addColorStop(0.3, 'rgba(255,255,255,0.08)');
    shine.addColorStop(1, 'rgba(0,0,0,0.45)');
    c.fillStyle = shine;
    c.fillRect(px - r, py - r, r * 2, r * 2);
    c.restore();
    if (n > 0) {
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(px, py, r * 0.48, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#111';
      c.font = `bold ${Math.round(r * 0.66)}px Arial`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(n), px, py + 0.5);
    }
  }

  /** The line of the shot, up to the first thing it would reach, and the cue behind the ball. */
  function aimLine(cue: Spot, at2: Spot, pull: number): void {
    const c = draw2d!;
    const dx = at2.x - cue.x;
    const dy = at2.y - cue.y;
    const far = Math.sqrt(dx * dx + dy * dy);
    if (far < 0.5) return;
    const ux = dx / far;
    const uy = dy / far;
    const reach = reachOf(table.state!.balls, cue, ux, uy).far;
    const at = (d: number): [number, number] => [RAIL + (cue.x + ux * d) * S, RAIL + (cue.y + uy * d) * S];
    c.strokeStyle = 'rgba(255,255,255,0.7)';
    c.lineWidth = 2;
    c.setLineDash([8, 7]);
    c.beginPath();
    c.moveTo(...at(BALL_R));
    c.lineTo(...at(Math.max(BALL_R, reach)));
    c.stroke();
    c.setLineDash([]);
    c.beginPath();
    c.arc(...at(Math.max(0, reach)), BALL_R * S, 0, Math.PI * 2);
    c.stroke();
    // The cue draws further back the harder the shot.
    const back = BALL_R + 1 + pull * 14;
    c.lineCap = 'round';
    for (const [from, to, width, colour] of [[back, back + 80, 9, '#c99a55'], [back, back + 3, 9, '#e9f2ff'], [back + 52, back + 80, 11, '#3a1c08']] as const) {
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(...at(-from));
      c.lineTo(...at(-to));
      c.stroke();
    }
  }

  function paint(): void {
    const c = draw2d;
    const { state, rolling } = table;
    if (!c || !state) return;
    const wood = c.createLinearGradient(0, 0, 0, HEIGHT);
    wood.addColorStop(0, '#8a5526');
    wood.addColorStop(0.5, '#4d2a0e');
    wood.addColorStop(1, '#2a1404');
    c.fillStyle = wood;
    c.fillRect(0, 0, WIDTH, HEIGHT);
    const cloth = c.createRadialGradient(WIDTH / 2, HEIGHT / 2, 60, WIDTH / 2, HEIGHT / 2, WIDTH / 2);
    cloth.addColorStop(0, '#1fa15d');
    cloth.addColorStop(1, '#0b5a34');
    c.fillStyle = '#0a4327';
    c.fillRect(RAIL - 10, RAIL - 10, TABLE.width * S + 20, TABLE.height * S + 20);
    c.fillStyle = cloth;
    c.fillRect(RAIL, RAIL, TABLE.width * S, TABLE.height * S);
    c.fillStyle = '#f6e3a6';
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      for (const y of [RAIL / 2, HEIGHT - RAIL / 2]) c.fillRect(RAIL + (i * TABLE.width * S) / 8 - 3, y - 3, 6, 6);
    }
    for (const p of POCKETS) {
      c.fillStyle = '#c9972f';
      c.beginPath();
      c.arc(RAIL + p.x * S, RAIL + p.y * S, p.r * S + 4, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#050505';
      c.beginPath();
      c.arc(RAIL + p.x * S, RAIL + p.y * S, p.r * S, 0, Math.PI * 2);
      c.fill();
    }
    if (rolling) {
      for (let i = 0; i < 16; i++) if (!Number.isNaN(rolling.at[i * 2]!)) ball(i, rolling.at[i * 2]!, rolling.at[i * 2 + 1]!);
      return;
    }
    state.balls.forEach((b, i) => {
      if (i > 0 && !b.down) ball(i, b.x, b.y);
    });
    const { theirs } = table;
    if (theirs) {
      ball(0, theirs.x, theirs.y);
      return aimLine(theirs, { x: theirs.x + theirs.dx, y: theirs.y + theirs.dy }, theirs.pull);
    }
    const cue = table.cue();
    if (table.placing() && aim && freeSpot(state.balls, aim.x, aim.y)) ball(0, aim.x, aim.y);
    else if (cue) {
      ball(0, cue.x, cue.y);
      if (table.myShot() && aim) aimLine(cue, aim, Number(power.value) / 100);
    }
  }

  return { picture: canvas, controls: strength, how: { place: 'Click the cloth to put the cue ball down.', shoot: 'point and click.' }, paint };
}
