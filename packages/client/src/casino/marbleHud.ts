// The broadcast graphics over a marble race: the running order, the course at a glance, what part is
// being raced and the big words. All in screen pixels; `u` is how big to draw them.
import type { Race } from './marbleSim.js';
import type { Sprite } from './marbleArt.js';

export interface Hud {
  g: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** Where the course starts across the screen. */
  left: number;
  race: Race;
  /** What marble `i` is called, its colour and its picture. */
  name(i: number): string;
  colour(i: number): string;
  icon(i: number): Sprite;
  /** The backed marbles, yours first. */
  backers: readonly { marble: number; colour: string }[];
  /** The part of the course in the middle of the screen. */
  section: { title: string; hue: number } | null;
  /** Each part of the course in its own colour. */
  hueOf(kind: Race['sections'][number]['kind']): number;
}

const FONT = '"Segoe UI", system-ui, sans-serif';
const TURN = Math.PI * 2;

/** A dark glass panel with a lit top edge. */
function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, hue: number): void {
  const glass = g.createLinearGradient(0, y, 0, y + h);
  glass.addColorStop(0, 'rgba(34,30,64,0.86)');
  glass.addColorStop(1, 'rgba(10,9,24,0.82)');
  g.fillStyle = glass;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
  g.strokeStyle = `hsla(${hue},100%,72%,0.5)`;
  g.lineWidth = 1.5;
  g.stroke();
}

/** The first `many` marbles, in order. */
function order(race: Race, many: number): number[] {
  const top: number[] = [];
  for (let i = 0; i < race.count; i++) {
    let at = top.length;
    while (at > 0 && race.y[top[at - 1]!]! < race.y[i]!) at--;
    if (at < many) {
      top.splice(at, 0, i);
      if (top.length > many) top.pop();
    }
  }
  return top;
}

const PLACE_COLOURS = ['#ffd75e', '#dfe7f5', '#e29a5b'];

export function drawHud(hud: Hud): void {
  const { g, w, h, left, race, backers } = hud;
  g.save();
  g.textBaseline = 'middle';
  // Small enough to sit beside the course where there is room, over its edge where there is not.
  const u = Math.max(0.55, Math.min(2.6, h / 820, w / 1100));
  const hue = hud.section?.hue ?? 45;

  // ---- the running order ----
  const many = Math.min(race.count, h / u > 620 ? 8 : 5);
  const top = order(race, many);
  const row = 34 * u;
  const boardW = Math.max(150 * u, Math.min(230 * u, left - 24 * u));
  const boardH = 46 * u + top.length * row;
  const x = 14 * u;
  const y = 14 * u;
  panel(g, x, y, boardW, boardH, 16 * u, hue);
  g.textAlign = 'left';
  g.fillStyle = `hsl(${hue},100%,80%)`;
  g.font = `900 ${13 * u}px ${FONT}`;
  g.fillText('RUNNING ORDER', x + 14 * u, y + 20 * u);
  const front = race.y[top[0]!]!;
  top.forEach((i, place) => {
    const at = y + 38 * u + place * row + row / 2;
    const mine = backers.some((b) => b.marble === i);
    if (mine) {
      g.fillStyle = 'rgba(255,215,94,0.16)';
      g.beginPath();
      g.roundRect(x + 6 * u, at - row / 2 + 1, boardW - 12 * u, row - 2, 9 * u);
      g.fill();
    }
    g.fillStyle = PLACE_COLOURS[place] ?? '#8f97b8';
    g.font = `900 ${17 * u}px ${FONT}`;
    g.fillText(String(place + 1), x + 14 * u, at);
    const icon = hud.icon(i);
    if (icon) g.drawImage(icon, x + 34 * u, at - 12 * u, 24 * u, 24 * u);
    g.fillStyle = mine ? hud.colour(i) : '#eef1ff';
    g.font = `800 ${15 * u}px ${FONT}`;
    g.fillText(hud.name(i), x + 66 * u, at, boardW - 118 * u);
    // How far behind the one in front, in lengths of a marble.
    const behind = Math.round((front - race.y[i]!) / (race.r * 2));
    g.textAlign = 'right';
    g.fillStyle = '#8f97b8';
    g.font = `700 ${12 * u}px ${FONT}`;
    g.fillText(place ? `+${behind}` : 'LEAD', x + boardW - 14 * u, at);
    g.textAlign = 'left';
  });

  // ---- the course, top to bottom ----
  const railX = w - 40 * u;
  const railY = 22 * u;
  const railH = h - 44 * u;
  panel(g, railX - 14 * u, railY - 8 * u, 40 * u, railH + 16 * u, 18 * u, hue);
  const down = (at: number): number => railY + Math.max(0, Math.min(1, at / race.finish)) * railH;
  for (const s of race.sections) {
    g.fillStyle = `hsla(${hud.hueOf(s.kind)},90%,62%,0.75)`;
    g.fillRect(railX + 3 * u, down(s.y), 6 * u, Math.max(1, down(s.y + s.height) - down(s.y) - 2 * u));
  }
  g.fillStyle = '#fff';
  for (let k = 0; k < 4; k++) g.fillRect(railX - 6 * u + k * 6 * u, railY + railH - (k % 2 ? 0 : 4 * u), 6 * u, 4 * u);
  const dot = (i: number, size: number, ring: string): void => {
    g.fillStyle = hud.colour(i);
    g.strokeStyle = ring;
    g.lineWidth = 2 * u;
    g.beginPath();
    g.arc(railX + 6 * u, down(race.y[i]!), size * u, 0, TURN);
    g.fill();
    g.stroke();
  };
  dot(race.leader, 7, '#fff');
  for (const b of backers) dot(b.marble, 6, b.colour);

  // ---- what is being raced now, and how much is run ----
  const share = Math.max(0, Math.min(1, race.lead / race.finish));
  const tagW = Math.min(360 * u, w - boardW - 110 * u);
  if (tagW > 130 * u) {
    const tagX = Math.max(boardW + 30 * u, (w - tagW) / 2);
    panel(g, tagX, 14 * u, tagW, 52 * u, 26 * u, hue);
    g.textAlign = 'center';
    g.fillStyle = '#fff';
    g.font = `900 ${19 * u}px ${FONT}`;
    g.fillText(hud.section?.title ?? 'THE START', tagX + tagW / 2, 34 * u, tagW - 36 * u);
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.fillRect(tagX + 26 * u, 51 * u, tagW - 52 * u, 5 * u);
    const bar = g.createLinearGradient(tagX, 0, tagX + tagW, 0);
    bar.addColorStop(0, '#5ff2ff');
    bar.addColorStop(1, '#ff5fa8');
    g.fillStyle = bar;
    g.fillRect(tagX + 26 * u, 51 * u, (tagW - 52 * u) * share, 5 * u);
  }
  g.restore();
}

/** The big words across the middle: the count, GO, the winner. `age` is how long they have been up. */
export function drawBanner(g: CanvasRenderingContext2D, w: number, h: number, words: string, age: number): void {
  const short = words.length <= 3;
  const size = short ? h * 0.3 : Math.min(h * 0.12, w * 0.075);
  // Slams in from large, then settles.
  const pop = 1 + 0.8 * Math.max(0, 1 - age / 0.22) ** 2;
  g.save();
  g.translate(w / 2, h * 0.46);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (short) {
    g.strokeStyle = `rgba(255,215,94,${Math.max(0, 0.9 - age)})`;
    g.lineWidth = size * 0.045;
    g.beginPath();
    g.arc(0, 0, size * (0.6 + age * 0.9), 0, TURN);
    g.stroke();
  } else {
    const band = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    band.addColorStop(0, 'rgba(8,6,20,0)');
    band.addColorStop(0.5, 'rgba(8,6,20,0.85)');
    band.addColorStop(1, 'rgba(8,6,20,0)');
    g.fillStyle = band;
    g.fillRect(-w / 2, -size * 0.95, w, size * 1.9);
    g.fillStyle = '#ffd75e';
    g.fillRect(-w * 0.3, -size * 0.95, w * 0.6, Math.max(2, size * 0.04));
    g.fillRect(-w * 0.3, size * 0.91, w * 0.6, Math.max(2, size * 0.04));
  }
  g.scale(pop, pop);
  g.font = `900 italic ${size}px ${FONT}`;
  g.lineJoin = 'round';
  g.lineWidth = size * 0.14;
  g.strokeStyle = '#2a0f3f';
  g.strokeText(words, 0, 0, (w - 60) / pop);
  g.lineWidth = size * 0.05;
  g.strokeStyle = '#ff5fa8';
  g.strokeText(words, 0, 0, (w - 60) / pop);
  const gold = g.createLinearGradient(0, -size / 2, 0, size / 2);
  gold.addColorStop(0, '#ffffff');
  gold.addColorStop(0.45, '#ffe58a');
  gold.addColorStop(0.55, '#ffb52e');
  gold.addColorStop(1, '#ffdf7a');
  g.fillStyle = gold;
  g.fillText(words, 0, 0, (w - 60) / pop);
  g.restore();
}
