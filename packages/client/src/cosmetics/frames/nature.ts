// Borders grown, hatched and washed ashore.
import { border, around, rail, sweep, poly, dot, edge, frac, TAU } from './kit.js';

export const sakura = border('sakura', 'Sakura Branch', 'epic', 'A blossoming branch that sheds petals down your card.', (p) => {
  const { c, r, u, s, rand } = p;
  c.strokeStyle = '#5b3726';
  c.lineWidth = 3.2 * u;
  c.beginPath();
  c.moveTo(r.x - 6 * u, r.y + r.height * 0.5);
  c.bezierCurveTo(r.x - 10 * u, r.y, r.x + r.width * 0.3, r.y - 12 * u, r.x + r.width + 8 * u, r.y - 2 * u);
  c.stroke();
  const flower = (x: number, y: number, size: number, turn: number): void => {
    for (let k = 0; k < 5; k++) dot(c, x + Math.cos(turn + (k * TAU) / 5) * size, y + Math.sin(turn + (k * TAU) / 5) * size, size * 0.72, '#ffb7d0');
    dot(c, x, y, size * 0.5, '#e8467c');
  };
  for (const [x, y] of [[-7, 62], [-6, 30], [2, 4], [22, -7], [46, -9], [70, -7], [96, -3]] as const) flower(r.x + x * u, r.y + y * u, (3 + rand[Math.abs(x) % 160]! * 2) * u, x + s * 0.2);
  for (let i = 0; i < 14; i++) {
    const k = frac(rand[i]! + s * (0.08 + rand[i + 14]! * 0.08));
    const x = r.x - 10 * u + rand[i + 28]! * (r.width + 20 * u) + Math.sin(s * 2 + i) * 5 * u;
    c.save();
    c.translate(x, r.y + k * (r.height + 15 * u));
    c.rotate(s * 2 + i);
    poly(c, u, [0, -3, 2, 0, 0, 3, -2, 0], `rgba(255,183,208,${1 - k * 0.6})`);
    c.restore();
  }
});

export const ivy = border('ivy', 'Overgrown', 'common', 'Ivy that creeps all the way round.', (p) => {
  const { c, u, s } = p;
  rail(p, 2, 1.6, '#3c6b2a', [9, 3]);
  around(p, 34, 2, (i) => {
    const flip = i % 2 ? 1 : -1;
    c.rotate(flip * (0.8 + Math.sin(s * 1.5 + i) * 0.15));
    poly(c, u, [0, 0, 3.5, 2, 2.5, 6, 0, 8.5, -2.5, 6, -3.5, 2], i % 3 ? '#4f9a35' : '#77c04a', '#2c5a1c', 0.5);
  });
});

export const coral = border('coral', 'Coral Reef', 'rare', 'Branching coral, drifting bubbles and one nosy fish.', (p) => {
  const { c, r, u, s, rand } = p;
  c.lineWidth = 2.6 * u;
  for (let i = 0; i < 9; i++) {
    const x = r.x + (i / 8) * r.width;
    const y = r.y + r.height + 3 * u;
    c.strokeStyle = ['#ff7a5c', '#ff5fa2', '#ffb14e'][i % 3]!;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.sin(s + i) * 2 * u, y - (10 + rand[i]! * 8) * u);
    c.moveTo(x, y - 5 * u);
    c.lineTo(x + 6 * u, y - 13 * u);
    c.moveTo(x, y - 7 * u);
    c.lineTo(x - 5 * u, y - 14 * u);
    c.stroke();
  }
  rail(p, 1.5, 2, sweep(p, ['#35d0d0', '#1f6fb0']));
  for (let i = 0; i < 16; i++) {
    const k = frac(rand[i + 20]! + s * 0.14);
    const x = i % 2 ? r.x - 5 * u : r.x + r.width + 5 * u;
    c.strokeStyle = `rgba(200,245,255,${1 - k})`;
    c.lineWidth = 0.7 * u;
    c.beginPath();
    c.arc(x + Math.sin(s * 3 + i) * 3 * u, r.y + r.height * (1 - k), (1 + rand[i + 40]! * 2.4) * u, 0, TAU);
    c.stroke();
  }
  const fx = r.x - 14 * u + frac(s * 0.12) * (r.width + 28 * u);
  poly(c, 1, [fx + 6 * u, r.y - 6 * u, fx, r.y - 10 * u, fx - 6 * u, r.y - 6 * u, fx - 11 * u, r.y - 10 * u, fx - 11 * u, r.y - 2 * u, fx - 6 * u, r.y - 6 * u, fx, r.y - 2 * u], '#ffa62b');
  dot(c, fx + 2 * u, r.y - 7 * u, 0.9 * u, '#111');
});

export const bamboo = border('bamboo', 'Bamboo Grove', 'common', 'Jointed bamboo lashed at the corners.', (p) => {
  const { c, r, u, s } = p;
  for (const x of [r.x - 4 * u, r.x + r.width + 4 * u]) {
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i % 2 ? '#8fb83a' : '#a9cf4b';
      c.fillRect(x - 3 * u, r.y - 6 * u + (i * (r.height + 12 * u)) / 6, 6 * u, (r.height + 12 * u) / 6 - u);
    }
  }
  for (const y of [r.y - 3 * u, r.y + r.height + 3 * u]) {
    c.fillStyle = '#7c9e2e';
    c.fillRect(r.x - 9 * u, y - 2.5 * u, r.width + 18 * u, 5 * u);
  }
  around(p, 6, 7, (i) => {
    c.rotate(Math.sin(s * 1.8 + i) * 0.3);
    poly(c, u, [0, 0, 3, 7, 0, 16, -3, 7], '#5c8a2a');
  });
});

export const serpent = border('serpent', 'Coiled Serpent', 'legendary', 'A scaled snake slithers round your card, tongue out.', (p) => {
  const { c, r, u, s } = p;
  const head = s * 0.09;
  for (let i = 56; i >= 0; i--) {
    const b = edge(r, head - i * 0.011, -(3 + Math.sin(i * 0.5 - s * 6) * 2.4) * u);
    const size = (5.6 - i * 0.08) * u;
    dot(c, b.x, b.y, size, i % 4 < 2 ? '#2fae5b' : '#1c7a41');
    if (i % 3 === 0) dot(c, b.x, b.y, size * 0.35, '#ffd23f');
  }
  const h = edge(r, head + 0.008, -3 * u);
  const next = edge(r, head + 0.03, -3 * u);
  c.translate(h.x, h.y);
  c.rotate(Math.atan2(next.y - h.y, next.x - h.x));
  if (Math.sin(s * 7) > 0.3) poly(c, u, [6, -0.6, 14, -0.6, 17, -3, 15, 0, 17, 3, 14, 0.6, 6, 0.6], '#ff3355');
  poly(c, u, [-4, -6, 6, -4, 10, 0, 6, 4, -4, 6], '#38c46a', '#145c30');
  dot(c, 3 * u, -2.5 * u, 1.4 * u, '#ffe600');
  dot(c, 3 * u, 2.5 * u, 1.4 * u, '#ffe600');
});

export const paws = border('paws', 'Zoomies', 'common', 'Muddy paw prints trotting round the edge.', (p) => {
  const { c, u, s } = p;
  rail(p, 1.5, 2, '#c78b4f');
  around(p, 18, 6, (i) => {
    c.globalAlpha = 0.25 + 0.75 * Math.max(0, 1 - frac(s * 0.5 - i / 18) * 2.2);
    c.translate((i % 2 ? 3 : -3) * u, 0);
    c.rotate(Math.PI / 2);
    dot(c, 0, 1 * u, 2.8 * u, '#f2c48d');
    for (let k = -1; k <= 1; k++) dot(c, k * 3 * u, -3 * u + Math.abs(k) * u, 1.3 * u, '#f2c48d');
  });
});

export const swamp = border('swamp', 'Bog Dweller', 'rare', 'Murk, lily pads and something that blinks back.', (p) => {
  const { c, r, u, s } = p;
  rail(p, 3, 7, '#2e3d1f');
  around(p, 40, 4, (i) => dot(c, 0, 0, (2 + Math.sin(s + i * 2) * 1) * u, '#56702f'));
  for (const [x, y] of [[0.1, 1], [0.8, 1], [0, 0.3], [1, 0.62]] as const) {
    c.fillStyle = '#6fb23c';
    c.beginPath();
    c.arc(r.x + x * r.width, r.y + y * r.height, 8 * u, 0.5, TAU);
    c.lineTo(r.x + x * r.width, r.y + y * r.height);
    c.fill();
  }
  const open = frac(s * 0.3) < 0.92;
  for (const dx of [-8, 8]) {
    const x = r.x + r.width / 2 + dx * u;
    dot(c, x, r.y - 6 * u, 5 * u, '#56702f');
    if (open) {
      dot(c, x, r.y - 7 * u, 2.8 * u, '#ffe23f');
      dot(c, x, r.y - 7 * u, 1.2 * u, '#111');
    }
  }
});

export const dragonScale = border('dragon-scale', 'Wyrm Hide', 'epic', 'Overlapping scales, two horns and a slow ember-red sheen.', (p) => {
  const { c, r, u, s } = p;
  around(p, 44, 0, (i) => {
    const sheen = 26 + Math.max(0, Math.sin(s * 2 - i * 0.28)) * 30;
    poly(c, u, [-4, -1, -3, 4, 0, 8, 3, 4, 4, -1], `hsl(${350 + (i % 3) * 8} 65% ${sheen}%)`, '#2a060a', 0.6);
  });
  for (const side of [-1, 1]) {
    const x = r.x + r.width / 2 + side * 38 * u;
    poly(c, 1, [x - side * 8 * u, r.y, x + side * 12 * u, r.y - 22 * u, x + side * 6 * u, r.y - 6 * u, x + side * 4 * u, r.y + u], '#e8dcc2', '#5a4a30', u);
  }
});

export const honey = border('honey', 'Queen Bee', 'rare', 'Honeycomb, slow drips and a bee doing laps.', (p) => {
  const { c, r, u, s } = p;
  around(p, 30, 2, (i) => poly(c, u, [-4, -2.3, 0, -4.6, 4, -2.3, 4, 2.3, 0, 4.6, -4, 2.3], i % 3 ? '#f7a81b' : '#ffd25a', '#8a5300'));
  for (let i = 0; i < 5; i++) {
    const x = r.x + (i + 0.5) * (r.width / 5);
    const len = (4 + Math.abs(Math.sin(s * 0.8 + i * 2)) * 11) * u;
    c.fillStyle = '#f7a81bdd';
    c.fillRect(x - 1.4 * u, r.y + r.height, 2.8 * u, len);
    dot(c, x, r.y + r.height + len, 2.4 * u, '#f7a81bdd');
  }
  const b = edge(r, s * 0.13, -(10 + Math.sin(s * 8) * 3) * u);
  c.translate(b.x, b.y);
  dot(c, -2 * u, -4 * u, 3 * u, '#ffffffaa');
  dot(c, 2 * u, -4 * u, 3 * u, '#ffffffaa');
  c.fillStyle = '#ffd23f';
  c.beginPath();
  c.ellipse(0, 0, 6 * u, 4 * u, 0, 0, TAU);
  c.fill();
  c.fillStyle = '#1c1300';
  c.fillRect(-2 * u, -4 * u, 1.6 * u, 8 * u);
  c.fillRect(1.4 * u, -3.6 * u, 1.6 * u, 7.2 * u);
});

export const NATURE = [sakura, ivy, coral, bamboo, serpent, paws, swamp, dragonScale, honey];
