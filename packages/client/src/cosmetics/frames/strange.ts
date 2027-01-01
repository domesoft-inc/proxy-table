// Borders that should not exist.
import { border, around, rail, sweep, poly, dot, sparkle, text, edge, frac, TAU } from './kit.js';

export const constellation = border('constellation', 'Star Chart', 'rare', 'Stars join into constellations as they drift.', (p) => {
  const { c, r, u, s, rand } = p;
  rail(p, 1.5, 1, '#5c6fbb');
  const pts = Array.from({ length: 22 }, (_, i) => edge(r, i / 22 + s * 0.012, -(3 + rand[i]! * 16) * u));
  c.strokeStyle = 'rgba(160,190,255,0.45)';
  c.lineWidth = 0.5 * u;
  c.beginPath();
  pts.forEach((pt, i) => {
    if (i % 5 === 0) c.moveTo(pt.x, pt.y);
    else c.lineTo(pt.x, pt.y);
  });
  c.stroke();
  pts.forEach((pt, i) => sparkle(c, pt.x, pt.y, (2.4 + Math.sin(s * 3 + i) * 1.4 + (i % 7 ? 0 : 3)) * u, '#eef3ff'));
});

export const tentacle = border('tentacle', 'From Below', 'epic', 'Suckered arms curl up from under the card.', (p, under) => {
  const { u, r, s } = p;
  for (let k = 0; k < 6; k++) {
    const side = k % 2 ? 1 : -1;
    let x = side > 0 ? r.x + r.width - 4 * u : r.x + 4 * u;
    let y = r.y + r.height * (0.2 + Math.floor(k / 2) * 0.34);
    for (let i = 0; i < 16; i++) {
      const curl = Math.sin(s * 1.6 + k + i * 0.22) * 0.9 + (i / 16) ** 2 * 3 * side * (k < 2 ? -1 : 1);
      x += Math.cos(curl * 0.8) * side * 2.3 * u * (1 - i / 30);
      y += Math.sin(curl) * 2.3 * u;
      dot(under, x, y, (6 - i * 0.32) * u, '#6b2d8f');
      if (i % 2 === 0) dot(under, x, y + 2 * u, (2 - i * 0.1) * u, '#e7a6ff');
    }
  }
  rail(p, 1.5, 2.4, '#3a154f');
});

export const eyes = border('watchers', 'The Watchers', 'legendary', 'Dozens of eyes open in the dark, and they follow you.', (p) => {
  const { c, u, s, rand } = p;
  rail(p, 4, 11, 'rgba(12,4,22,0.9)');
  around(p, 14, 5, (i) => {
    const open = Math.min(1, Math.max(0, Math.sin(s * 0.9 + rand[i]! * TAU) * 3));
    if (open <= 0) return;
    c.fillStyle = i % 3 ? '#ffe3f1' : '#e8fdff';
    c.beginPath();
    c.ellipse(0, 0, 4.6 * u, 2.8 * u * open, 0, 0, TAU);
    c.fill();
    dot(c, Math.sin(s * 2 + i) * 1.4 * u, 0, 1.7 * u * open, i % 3 ? '#c4004f' : '#006d7a');
  });
});

export const hologram = border('hologram', 'First Edition Holo', 'legendary', 'A rainbow sheen slides across the whole frame.', (p) => {
  const { c, r, u, s } = p;
  const shift = Math.sin(s * 0.8) * r.width;
  rail(p, 2.5, 7, sweep(p, ['#ff9ad5', '#ffe29a', '#9affc8', '#9ad0ff', '#d79aff', '#ff9ad5'], shift));
  rail(p, 6.4, 0.8, '#fff');
  c.globalCompositeOperation = 'lighter';
  const x = r.x + frac(s * 0.25) * r.width * 1.8 - r.width * 0.4;
  poly(c, 1, [x, r.y, x + 14 * u, r.y, x - 16 * u, r.y + r.height, x - 30 * u, r.y + r.height].map((v, i) => (i % 2 ? v : Math.min(r.x + r.width, Math.max(r.x, v)))), 'rgba(255,255,255,0.14)');
});

export const blackhole = border('accretion', 'Accretion Disc', 'legendary', 'Matter spirals round your card and never escapes.', (p, under) => {
  const { r, u, s, rand } = p;
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  under.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 90; i++) {
    const a = rand[i]! * TAU + s * (0.5 + rand[i + 40]! * 1.4);
    const d = 1 + rand[i + 70]! * 0.26;
    under.strokeStyle = `hsla(${24 + rand[i]! * 30} 100% ${55 + rand[i + 9]! * 30}% / 0.8)`;
    under.lineWidth = (0.6 + rand[i + 5]! * 1.6) * u;
    under.beginPath();
    under.ellipse(cx, cy, r.width * 0.55 * d, r.height * 0.52 * d, 0, a, a + 0.35);
    under.stroke();
  }
  rail(p, 1.5, 2.6, '#000');
  rail(p, 3.4, 0.8, '#ffb347');
});

export const ghostly = border('haunted', 'Haunted', 'rare', 'Little ghosts bob around the edges saying boo.', (p) => {
  const { c, r, u, s } = p;
  rail(p, 1.5, 2, '#7a86b8', [8, 4]);
  for (let i = 0; i < 4; i++) {
    const b = edge(r, i / 4 + s * 0.05, -12 * u);
    const y = b.y + Math.sin(s * 3 + i * 2) * 3 * u;
    c.fillStyle = 'rgba(235,240,255,0.88)';
    c.beginPath();
    c.arc(b.x, y, 7 * u, Math.PI, TAU);
    c.lineTo(b.x + 7 * u, y + 9 * u);
    for (let k = 2; k >= -3; k--) c.lineTo(b.x + k * 2.33 * u, y + (k % 2 ? 6 : 9) * u);
    c.fill();
    dot(c, b.x - 2.6 * u, y - u, 1.3 * u, '#20243a');
    dot(c, b.x + 2.6 * u, y - u, 1.3 * u, '#20243a');
    dot(c, b.x, y + 3 * u, (1 + Math.max(0, Math.sin(s * 2 + i))) * u, '#20243a');
  }
});

export const dice = border('lucky', 'High Roller', 'rare', 'Felt, chips and a pair of dice that keep rolling.', (p) => {
  const { c, r, u, s } = p;
  rail(p, 3, 9, '#0d5c35');
  around(p, 16, 3, (i) => {
    dot(c, 0, 0, 3.6 * u, ['#d7263d', '#1b4dd1', '#111', '#eee'][i % 4]!);
    dot(c, 0, 0, 1.8 * u, '#f3e9c8');
  }, s * 0.015);
  const faces = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  for (const [i, x] of [r.x - 4 * u, r.x + r.width + 4 * u].entries()) {
    c.save();
    c.translate(x, r.y - 8 * u);
    c.rotate(Math.sin(s * 3 + i) * 0.5);
    poly(c, u, [-8, -8, 8, -8, 8, 8, -8, 8], '#fff', '#111');
    text(c, faces[Math.floor(s * 3 + i * 3) % 6]!, 0, u, 17 * u, '#111');
    c.restore();
  }
});

export const heartbeat = border('heartbeat', 'Clutch Pulse', 'epic', 'A heart monitor races round the card.', (p) => {
  const { c, r, u, s } = p;
  rail(p, 2, 6, '#1a0508');
  c.shadowColor = '#ff2b4d';
  c.shadowBlur = 8 * u;
  c.strokeStyle = '#ff4d68';
  c.lineWidth = 1.4 * u;
  c.beginPath();
  for (let i = 0; i <= 90; i++) {
    const at = s * 0.2 - 0.4 + (i / 90) * 0.4;
    const beat = frac(at * 9);
    const jump = beat > 0.4 && beat < 0.5 ? 11 : beat > 0.5 && beat < 0.58 ? -5 : 0;
    const b = edge(r, at, -(2 + jump) * u);
    if (i === 0) c.moveTo(b.x, b.y);
    else c.lineTo(b.x, b.y);
  }
  c.stroke();
  text(c, '♥', r.x + r.width / 2, r.y - 10 * u, (12 + Math.max(0, Math.sin(s * 8)) * 4) * u, '#ff4d68');
});

export const portalRing = border('rift-gate', 'Rift Gate', 'epic', 'Squares of another dimension rotate behind you.', (p, under) => {
  const { r, u, s } = p;
  under.translate(r.x + r.width / 2, r.y + r.height / 2);
  for (let i = 0; i < 5; i++) {
    under.save();
    under.rotate(Math.sin(s * 0.6 + i * 0.5) * 0.22);
    under.strokeStyle = `hsla(${255 + i * 22} 90% 66% / ${1 - i * 0.16})`;
    under.lineWidth = 1.6 * u;
    const w = r.width / 2 + (3 + i * 4) * u;
    const h = r.height / 2 + (3 + i * 4) * u;
    under.strokeRect(-w, -h, w * 2, h * 2);
    under.restore();
  }
  rail(p, 1.5, 2.4, '#b48cff');
});

export const meme = border('certified', 'Certified', 'common', 'Stamps of approval that absolutely nobody asked for.', (p) => {
  const { c, r, u, s } = p;
  rail(p, 2, 4, '#ffdd00');
  rail(p, 2, 4, '#111', [6, 6]);
  const stamp = (x: number, y: number, word: string, turn: number): void => {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    const k = 1 + Math.max(0, Math.sin(s * 4 + turn * 9)) * 0.12;
    c.scale(k, k);
    poly(c, u, [-19, -6, 19, -6, 19, 6, -19, 6], '#d7263d', '#fff', 1.2);
    text(c, word, 0, 0, 8 * u, '#fff');
    c.restore();
  };
  stamp(r.x + 14 * u, r.y - 5 * u, 'CERTIFIED', -0.22);
  stamp(r.x + r.width - 14 * u, r.y + r.height + 5 * u, 'W CARD', -0.18);
});

export const STRANGE = [constellation, tentacle, eyes, hologram, blackhole, ghostly, dice, heartbeat, portalRing, meme];
