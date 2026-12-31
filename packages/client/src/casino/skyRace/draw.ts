// Paints the Sky Race: clouds, black shapes, the racers with their names, and whoever leads shown big
// at the foot of the picture.
import { barAt, discAt, discR } from '../marbleSim.js';
import type { Race } from '../marbleSim.js';
import { RACERS } from './racers.js';

/** The picture is upright, like a phone's. Twice the size it is measured in, to be sharp. */
export const PAGE_WIDE = 600;
export const PAGE_HIGH = 1000;
const SHARP = 2;

export function createSkyPainter(canvas: HTMLCanvasElement): { paint(race: Race, banner: string, mine: number): void } {
  canvas.width = PAGE_WIDE * SHARP;
  canvas.height = PAGE_HIGH * SHARP;
  const g = canvas.getContext?.('2d') ?? null;
  const faces = RACERS.map((r) => {
    const img = new Image();
    img.src = r.art;
    return img;
  });
  let camera = -260;

  const cloud = (x: number, y: number, s: number): void => {
    for (const [dx, dy, r] of [[0, 0, 34], [36, 8, 26], [-36, 10, 24], [14, -16, 26], [-14, -10, 22]] as const) {
      g!.beginPath();
      g!.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2);
      g!.fill();
    }
  };
  const label = (text: string, x: number, y: number, size: number, colour = '#fff'): void => {
    g!.font = `900 ${size}px "Segoe UI", system-ui, sans-serif`;
    g!.textAlign = 'center';
    g!.lineJoin = 'round';
    g!.lineWidth = size / 4;
    g!.strokeStyle = '#111';
    g!.strokeText(text, x, y);
    g!.fillStyle = colour;
    g!.fillText(text, x, y);
  };
  const face = (i: number, x: number, y: number, size: number): void => {
    const img = faces[i]!;
    if (img.complete && img.naturalWidth) g!.drawImage(img, x - size / 2, y - size / 2, size, size);
    else {
      g!.fillStyle = RACERS[i]!.colour;
      g!.beginPath();
      g!.arc(x, y, size * 0.4, 0, Math.PI * 2);
      g!.fill();
    }
  };

  return {
    paint(race, banner, mine) {
      if (!g) return;
      // Follows the leader, a little behind, so that a change of lead does not jerk the picture.
      const want = Math.max(-260, Math.min(race.finish - 560, race.y[race.leader]! - 420));
      camera += (want - camera) * 0.12;
      g.setTransform(SHARP, 0, 0, SHARP, 0, 0);
      const sky = g.createLinearGradient(0, 0, 0, PAGE_HIGH);
      sky.addColorStop(0, '#ff9fcf');
      sky.addColorStop(0.6, '#ffc4de');
      sky.addColorStop(1, '#ffe3ef');
      g.fillStyle = sky;
      g.fillRect(0, 0, PAGE_WIDE, PAGE_HIGH);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      // Far clouds go by slower than the course.
      for (let i = 0; i < 9; i++) {
        const y = ((i * 263 - camera * 0.3) % 1400 + 1400) % 1400 - 200;
        cloud((i * 217 + 90) % 640, y, 0.8 + ((i * 7) % 5) / 4);
      }

      g.save();
      g.translate(0, -camera);
      const seen = (y: number): boolean => y > camera - 250 && y < camera + PAGE_HIGH + 250;
      g.strokeStyle = '#14101c';
      g.lineCap = 'round';
      g.lineWidth = 11;
      for (const bar of race.bars) {
        if (!seen(bar.y)) continue;
        const at = barAt(bar, race.time);
        g.beginPath();
        g.moveTo(at.x1, at.y1);
        g.lineTo(at.x2, at.y2);
        g.stroke();
      }
      g.fillStyle = '#14101c';
      for (const d of race.discs) {
        if (!seen(d.y)) continue;
        const [x, y] = discAt(d, race.time);
        g.beginPath();
        g.arc(x, y, discR(d, race.time), 0, Math.PI * 2);
        g.fill();
      }
      // The finish: chequers.
      for (let row = 0; row < 3; row++) for (let i = 0; i < 20; i++) {
        g.fillStyle = (i + row) % 2 ? '#fff' : '#14101c';
        g.fillRect(i * 30, race.finish + row * 30, 30, 30);
      }
      // The leader last, on top of the rest.
      const order = Array.from({ length: race.count }, (_, i) => i).sort((a, b) => race.y[a]! - race.y[b]!);
      for (const i of order) {
        const x = race.x[i]!;
        const y = race.y[i]!;
        if (!seen(y)) continue;
        face(i, x, y, race.r * 2.7);
        label(RACERS[i]!.name, x, i % 2 ? y - race.r - 9 : y + race.r + 18, 13, i === mine ? '#ffe45c' : '#fff');
      }
      g.restore();

      // Who is singing.
      const lead = race.leader;
      const beat = 1 + 0.06 * Math.abs(Math.sin(race.time * 7));
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.beginPath();
      g.arc(PAGE_WIDE / 2, PAGE_HIGH - 92, 78, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 6;
      g.strokeStyle = RACERS[lead]!.colour;
      g.stroke();
      face(lead, PAGE_WIDE / 2, PAGE_HIGH - 98, 138 * beat);
      label(`♪ ${RACERS[lead]!.name} ♫`, PAGE_WIDE / 2, PAGE_HIGH - 14, 26);
      // How far the leader has got.
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(20, 16, PAGE_WIDE - 40, 10);
      g.fillStyle = RACERS[lead]!.colour;
      g.fillRect(20, 16, (PAGE_WIDE - 40) * Math.max(0, Math.min(1, race.lead / race.finish)), 10);
      if (banner) label(banner, PAGE_WIDE / 2, PAGE_HIGH * 0.4, banner.length < 4 ? 130 : 46);
    },
  };
}
