// Prism foil: a bevel of cut crystal facets that change colour as the light moves, gems at the
// corners, a rainbow sheen sweeping the face, and shards in orbit.
import { rng, roundedRect } from '../fx.js';
import type { FrameCosmetic, FrameEffect, Rect } from '../types.js';
import { TAU, addSparkle, corners, edge, frac, strokeBox } from './common.js';

function create(card: Rect): FrameEffect {
  const { x, y, width: w, height: h } = card;
  const u = w / 100;
  const radius = 4 * u;
  const random = rng(7);
  const shards = Array.from({ length: 12 }, (_, i) => ({ s: i / 12 + random() * 0.04, out: 9 + random() * 11, size: 2.2 + random() * 3, spin: (random() - 0.5) * 2.4, phase: random() * TAU }));
  const glitter = Array.from({ length: 14 }, () => ({ s: random(), inset: random() * 7 - 2, phase: random(), speed: 0.35 + random() * 0.45 }));
  // Facet joints round the card, evenly spaced along each side.
  const joints: number[] = [];
  const around = (w + h) * 2;
  let start = 0;
  for (const [length, count] of [[w, 8], [h, 11], [w, 8], [h, 11]] as const) {
    for (let i = 0; i < count; i++) joints.push((start + (length * i) / count) / around);
    start += length;
  }

  const facet = (ctx: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  return {
    draw(under, over, t) {
      const s = t / 1000;
      const hue = (at: number): number => Math.round(frac(at + s * 0.07) * 360);

      under.save();
      under.globalCompositeOperation = 'lighter';
      const tint = under.createLinearGradient(x, y, x + w, y + h);
      for (let i = 0; i <= 4; i++) tint.addColorStop(i / 4, `hsla(${hue(i / 4)},100%,60%,0.05)`);
      under.strokeStyle = tint;
      for (let i = 1; i <= 5; i++) {
        under.lineWidth = i * 5 * u;
        strokeBox(under, card, 0, 6 * u);
      }
      for (const shard of shards) {
        const p = edge(card, shard.s + s * 0.035);
        const out = (shard.out + Math.sin(s * 1.4 + shard.phase) * 3) * u;
        const size = shard.size * u;
        under.save();
        under.translate(p.x + p.nx * out, p.y + p.ny * out);
        under.rotate(shard.phase + s * shard.spin);
        const h0 = hue(shard.s);
        under.fillStyle = `hsla(${h0},100%,68%,0.85)`;
        under.beginPath();
        under.moveTo(0, -size * 1.7);
        under.lineTo(size * 0.7, 0);
        under.lineTo(0, size * 1.1);
        under.closePath();
        under.fill();
        under.fillStyle = `hsla(${(h0 + 60) % 360},100%,82%,0.7)`;
        under.beginPath();
        under.moveTo(0, -size * 1.7);
        under.lineTo(-size * 0.7, 0);
        under.lineTo(0, size * 1.1);
        under.closePath();
        under.fill();
        under.restore();
      }
      under.restore();

      over.save();
      over.lineJoin = 'round';
      // The sheen: a slanted band crossing the face, faint enough to read through.
      const sweep = frac(s / 3.4) * 2.6 - 0.8;
      over.save();
      roundedRect(over, x, y, w, h, radius);
      over.clip();
      over.globalCompositeOperation = 'lighter';
      const cx = x + sweep * w;
      const cy = y + sweep * h;
      const span = 0.3 * w;
      const g = over.createLinearGradient(cx - span, cy - span * 0.5, cx + span, cy + span * 0.5);
      g.addColorStop(0, 'rgba(255,0,120,0)');
      g.addColorStop(0.2, 'rgba(255,60,140,0.09)');
      g.addColorStop(0.35, 'rgba(255,220,60,0.1)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.2)');
      g.addColorStop(0.65, 'rgba(60,255,200,0.1)');
      g.addColorStop(0.8, 'rgba(90,120,255,0.09)');
      g.addColorStop(1, 'rgba(160,60,255,0)');
      over.fillStyle = g;
      over.fillRect(x, y, w, h);
      over.restore();

      // Two rows of facets meeting on a ridge.
      over.strokeStyle = 'rgba(255,255,255,0.55)';
      over.lineWidth = Math.max(0.35, 0.3 * u);
      const light = s * 1.7;
      const n = joints.length;
      const shade = (at: number, k: number): string => {
        const l = 52 + 30 * Math.sin(at * TAU * 3 - light + k * 2.1);
        return `hsl(${hue(at + (k % 2) * 0.08)},92%,${Math.round(l)}%)`;
      };
      for (let i = 0; i < n; i++) {
        const a = joints[i]!;
        const b = i + 1 < n ? joints[i + 1]! : 1;
        const mid = (a + b) / 2;
        const oa = edge(card, a, -1.8 * u);
        const ob = edge(card, b === 1 ? 0 : b, -1.8 * u);
        const ia = edge(card, a, 5.6 * u);
        const ib = edge(card, b === 1 ? 0 : b, 5.6 * u);
        const om = edge(card, mid, -1.8 * u);
        const im = edge(card, mid, 5.6 * u);
        facet(over, oa.x, oa.y, ob.x, ob.y, im.x, im.y, shade(a, i));
        facet(over, oa.x, oa.y, im.x, im.y, ia.x, ia.y, shade(a, i + 1));
        facet(over, ob.x, ob.y, ib.x, ib.y, im.x, im.y, shade(b, i + 2));
        over.fillStyle = 'rgba(255,255,255,0.5)';
        over.fillRect(om.x - 0.4 * u, om.y - 0.4 * u, 0.8 * u, 0.8 * u);
      }
      corners(over, card, (corner) => {
        const c = 4 * u;
        const r = 7.5 * u;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          const b = ((i + 1) / 8) * TAU;
          const l = Math.round(58 + 30 * Math.sin(a * 2 - light * 1.5 + corner));
          facet(over, c, c, c + Math.cos(a) * r, c + Math.sin(a) * r, c + Math.cos(b) * r, c + Math.sin(b) * r, `hsl(${hue(corner / 4 + i * 0.035)},95%,${l}%)`);
        }
        over.fillStyle = 'rgba(255,255,255,0.85)';
        over.beginPath();
        over.moveTo(c, c - r * 0.45);
        over.lineTo(c + r * 0.45, c);
        over.lineTo(c, c + r * 0.45);
        over.lineTo(c - r * 0.45, c);
        over.closePath();
        over.fill();
      });

      over.globalCompositeOperation = 'lighter';
      over.fillStyle = '#ffffff';
      over.beginPath();
      for (const spark of glitter) {
        const blink = Math.max(0, Math.sin(frac(spark.phase + s * spark.speed) * TAU)) ** 6;
        const p = edge(card, spark.s, spark.inset * u);
        addSparkle(over, p.x, p.y, blink * 7 * u);
      }
      over.fill();
      over.restore();
    },
  };
}

export const prism: FrameCosmetic = {
  kind: 'frame',
  id: 'frame-prism-foil',
  name: 'Prismatic Foil',
  rarity: 'epic',
  blurb: 'Cut-crystal facets, a sweeping rainbow sheen and shards in orbit.',
  create,
};
