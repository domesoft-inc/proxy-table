// Air hockey: drag your mallet, first to seven goals. Against the computer on this screen, or a friend
// through the game server, which runs the puck.
import { BOTS, HAND_SPEED, RINK, botAim, newRink, reach, rinkWinner, runRink, type Point, type Rink } from '@proxytable/shared';
import { button, make } from '../progress/ui.js';
import { openDuel, type DuelGameScreen } from './duel.js';
import type { Machine } from './machine.js';
import { horn, puck, rail } from './sound.js';

const SEND_MS = 45;

/** The table on screen. Each player sees their own end at the bottom. */
function rinkView(seat: () => 0 | 1, moved: (to: Point) => void, machine?: Machine, table?: () => string | undefined): { element: HTMLCanvasElement; paint(rink: Rink): void } {
  const canvas = make('canvas', 'cs-rink');
  canvas.width = RINK.width;
  canvas.height = RINK.height;
  const turn = (p: Point): Point => (seat() === 0 ? p : { x: RINK.width - p.x, y: RINK.height - p.y });
  const point = (e: PointerEvent): void => {
    const box = canvas.getBoundingClientRect();
    const here = { x: ((e.clientX - box.left) / box.width) * RINK.width, y: ((e.clientY - box.top) / box.height) * RINK.height };
    moved(reach(seat(), turn(here)));
  };
  canvas.addEventListener('pointermove', point);
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    point(e);
  });
  if (machine) machine.to = (x, y) => moved(reach(seat(), { x, y }));
  let score = [0, 0];
  /** Where the puck was and which way it went, to hear what it hit. */
  let was: { x: number; y: number; dx: number; dy: number } | null = null;
  return {
    element: canvas,
    paint(rink) {
      const mine = seat();
      const at = ({ x, y }: Point): number[] => [Math.round(x), Math.round(y)];
      const id = table?.();
      machine?.show({ ...(id ? { table: id } : { foe: true }), seat: mine, rink: [...at(rink.puck), ...at(rink.mallets[0]), ...at(rink.mallets[1])], score: rink.score });
      if (rink.score[0] > score[0]!) horn(mine === 0);
      else if (rink.score[1] > score[1]!) horn(mine === 1);
      score = [...rink.score];
      const { x, y } = rink.puck;
      const dx = was ? x - was.x : 0;
      const dy = was ? y - was.y : 0;
      // A turn in its path is a knock: off a mallet if one is beside it, off the rail if not.
      if (was && (dx * was.dx < 0 || dy * was.dy < 0 || (dx * dx + dy * dy > 4 * (was.dx * was.dx + was.dy * was.dy) + 1))) {
        const hard = Math.min(1, Math.hypot(dx, dy) / 20);
        const struck = rink.mallets.some((p) => Math.hypot(p.x - x, p.y - y) < RINK.puck + RINK.mallet + 14);
        struck ? puck(hard) : rail(hard);
      }
      was = { x, y, dx, dy };
      const c = canvas.getContext('2d');
      if (!c) return;
      const { width: w, height: h } = RINK;
      const ice = c.createLinearGradient(0, 0, 0, h);
      ice.addColorStop(0, '#173457');
      ice.addColorStop(0.5, '#1d4672');
      ice.addColorStop(1, '#173457');
      c.fillStyle = ice;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#8fd4ff';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(0, h / 2);
      c.lineTo(w, h / 2);
      c.stroke();
      c.beginPath();
      c.arc(w / 2, h / 2, 62, 0, Math.PI * 2);
      c.stroke();
      // The goals: yours below, theirs above.
      c.fillStyle = '#05070d';
      for (const y of [0, h - 9]) c.fillRect(w / 2 - RINK.goal / 2, y, RINK.goal, 9);
      const mineScore = rink.score[seat()];
      const theirScore = rink.score[1 - seat()]!;
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.font = '900 54px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText(String(theirScore), 40, h / 2 - 20);
      c.fillText(String(mineScore), 40, h / 2 + 60);
      const disc = (p: Point, r: number, colour: string, middle: string): void => {
        const at = turn(p);
        c.shadowColor = colour;
        c.shadowBlur = 16;
        c.fillStyle = colour;
        c.beginPath();
        c.arc(at.x, at.y, r, 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
        c.fillStyle = middle;
        c.beginPath();
        c.arc(at.x, at.y, r * 0.5, 0, Math.PI * 2);
        c.fill();
      };
      disc(rink.mallets[seat()], RINK.mallet, '#ffcf3f', '#a86b00');
      disc(rink.mallets[1 - seat()]!, RINK.mallet, '#ff4d5e', '#8c0f1d');
      disc(rink.puck, RINK.puck, '#f4f7fb', '#9aa7ba');
    },
  };
}

const screen: DuelGameScreen = {
  computer(level, stage, said, won, again, machine) {
    const rink = newRink();
    let target: Point = { x: RINK.width / 2, y: RINK.height - 80 };
    let was = Date.now();
    let time = 0;
    const view = rinkView(() => 0, (to) => void (target = to), machine);
    const rematch = button('cs-spin cs-again', 'Play again', again);
    rematch.hidden = true;
    stage.append(view.element, rematch);
    said.textContent = `Drag your mallet. First to ${RINK.to} wins.`;
    view.paint(rink);
    const timer = setInterval(() => {
      // Left while it was running.
      if (!view.element.isConnected) return clearInterval(timer);
      const now = Date.now();
      const passed = Math.min(0.05, (now - was) / 1000);
      was = now;
      time += passed;
      runRink(rink, passed, [target, botAim(rink, level, time)], [HAND_SPEED, BOTS[level].speed]);
      view.paint(rink);
      const winner = rinkWinner(rink);
      if (winner === null) return;
      clearInterval(timer);
      rematch.hidden = false;
      said.textContent = winner === 0 ? 'You win!' : 'The computer wins.';
      if (winner === 0) won();
    }, 16);
    return () => clearInterval(timer);
  },

  friend(friend, stage, said, machine) {
    let sent = 0;
    const view = rinkView(() => friend.table?.seat ?? 0, (to) => {
      if (friend.table?.phase !== 'playing' || Date.now() - sent < SEND_MS) return;
      sent = Date.now();
      friend.say({ a: 'paddle', x: Math.round(to.x), y: Math.round(to.y) });
    }, machine, () => friend.table?.id);
    if (machine) view.paint(newRink());
    stage.append(view.element);
    return {
      ready: () => ({}),
      show(table) {
        if (table.phase === 'playing') said.textContent = `Drag your mallet. First to ${RINK.to} wins.`;
        if (table.rink) view.paint(table.rink);
        else if (machine) view.paint(newRink());
      },
      rink: (rink) => view.paint(rink),
      stop() {},
    };
  },
};

export function openAirHockey(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  return openDuel(root, onClose, 'airhockey', 'Air Hockey', `Drag your mallet. First to ${RINK.to} goals wins.`, screen, machine);
}
