// Borders made by hand: metal, paper, stone and thread.
import { border, around, rail, sweep, poly, dot, sparkle, text, edge, frac, TAU } from './kit.js';

export const clockwork = border('clockwork', 'Clockwork', 'epic', 'Brass gears mesh at every corner.', (p) => {
  const { c, r, u, s } = p;
  rail(p, 2, 5, sweep(p, ['#d8a85a', '#6d4a1c', '#e8c37c', '#5a3b14']));
  around(p, 26, 2, () => dot(c, 0, 0, 0.9 * u, '#2e1d07'));
  const gear = (x: number, y: number, radius: number, teeth: number, turn: number): void => {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    const pts: number[] = [];
    for (let i = 0; i < teeth * 4; i++) {
      const d = i % 4 < 2 ? radius : radius * 0.76;
      pts.push(Math.cos((i / (teeth * 4)) * TAU) * d, Math.sin((i / (teeth * 4)) * TAU) * d);
    }
    poly(c, u, pts, '#c9973f', '#553610');
    dot(c, 0, 0, radius * 0.3 * u, '#3b2508');
    c.restore();
  };
  gear(r.x, r.y, 14, 9, s);
  gear(r.x + r.width, r.y + r.height, 16, 10, s);
  gear(r.x + r.width, r.y, 9, 7, -s * 1.5);
  gear(r.x, r.y + r.height, 10, 8, -s * 1.4);
});

export const chalk = border('chalk', 'Chalk Talk', 'common', 'A coach’s play, scribbled round your card.', (p) => {
  const { c, r, u, s, rand } = p;
  const step = Math.floor(s * 5);
  c.strokeStyle = 'rgba(245,245,235,0.85)';
  c.lineWidth = 1.1 * u;
  for (let k = 0; k < 2; k++) {
    c.beginPath();
    for (let i = 0; i <= 60; i++) {
      const b = edge(r, i / 60, -(2 + k * 3 + rand[(i + step + k * 61) % 160]! * 2.4) * u);
      if (i === 0) c.moveTo(b.x, b.y);
      else c.lineTo(b.x, b.y);
    }
    c.stroke();
  }
  for (const [x, y] of [[-10, 30], [110, 90]] as const) {
    c.beginPath();
    c.arc(r.x + x * u, r.y + y * u, 5 * u, 0, TAU);
    c.stroke();
  }
  text(c, '✕', r.x + 112 * u, r.y + 30 * u, 13 * u, '#fff');
  text(c, '✕', r.x - 11 * u, r.y + 100 * u, 13 * u, '#fff');
});

export const origami = border('origami', 'Folded Paper', 'rare', 'Crisp paper folds that breathe.', (p) => {
  const { c, u, s } = p;
  around(p, 28, 1, (i) => {
    const h = 7 + Math.sin(s * 2 + i * 0.7) * 3;
    poly(c, u, [-6, 0, 0, h, 0, 0], `hsl(${(i * 13) % 360} 75% 72%)`);
    poly(c, u, [6, 0, 0, h, 0, 0], `hsl(${(i * 13) % 360} 60% 52%)`);
  });
  rail(p, 1, 1.4, '#fff');
});

export const stained = border('stained-glass', 'Cathedral Glass', 'epic', 'Jewel panes lit from behind.', (p) => {
  const { c, u, s } = p;
  rail(p, 4, 11, '#141017');
  around(p, 26, 4, (i) => {
    const hue = [350, 215, 45, 140, 280][i % 5]!;
    poly(c, u, [-4.2, -4, 4.2, -4, 3, 4, -3, 4], `hsl(${hue} 80% ${42 + Math.sin(s * 1.5 + i) * 16}%)`, '#141017', 1.2);
  });
  around(p, 4, 9, () => {
    dot(c, 0, 0, 6 * u, '#141017');
    dot(c, 0, 0, 4 * u, '#ffd86b');
  }, 0);
});

export const stitched = border('stitched', 'Patchwork', 'common', 'Quilted squares held with fat stitches.', (p) => {
  const { c, u, s } = p;
  around(p, 30, 2, (i) => poly(c, u, [-4.5, -4.5, 4.5, -4.5, 4.5, 4.5, -4.5, 4.5], ['#e76f51', '#2a9d8f', '#e9c46a', '#8ab17d', '#6d597a'][i % 5]!));
  rail(p, 2, 1.1, '#fffaf0', [3.5, 3]);
  around(p, 8, 2, (i) => {
    dot(c, 0, 0, 3 * u, '#fffaf0');
    c.rotate(s + i);
    c.fillStyle = '#555';
    c.fillRect(-1.6 * u, -0.4 * u, 3.2 * u, 0.8 * u);
  });
});

export const runestone = border('runestone', 'Rune Stone', 'rare', 'Cut granite with runes that wake one by one.', (p) => {
  const { c, u, s } = p;
  rail(p, 3, 10, '#4a4f5a');
  rail(p, 7.6, 1, '#2b2f38');
  rail(p, -1.6, 1, '#777e8c');
  const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃ';
  around(p, 24, 3, (i) => {
    const lit = Math.max(0, Math.sin(s * 2 - (i * TAU) / 24));
    text(c, runes[i % runes.length]!, 0, 0, 7 * u, `rgb(${110 + lit * 80},${140 + lit * 115},${160 + lit * 95})`);
  });
});

export const swords = border('armory', 'Armory', 'epic', 'Crossed blades guard the corners of a riveted steel frame.', (p) => {
  const { c, r, u, s } = p;
  rail(p, 2.5, 6, sweep(p, ['#eef2f7', '#7b8494', '#cfd6e0', '#4c5362']));
  around(p, 18, 2.5, () => dot(c, 0, 0, 1.4 * u, '#333a47'));
  for (const [x, y, turn] of [[r.x, r.y, -0.8], [r.x + r.width, r.y, 0.8]] as const) {
    c.save();
    c.translate(x, y);
    for (const a of [turn, -turn]) {
      c.save();
      c.rotate(a);
      poly(c, u, [-2.2, 10, -2.2, -20, 0, -27, 2.2, -20, 2.2, 10], '#e8eef8', '#59616f', 0.6);
      poly(c, u, [-7, 10, 7, 10, 7, 13, -7, 13], '#c9973f');
      c.restore();
    }
    c.restore();
  }
  const k = frac(s * 0.35);
  sparkle(c, r.x + r.width * k, r.y - 2.5 * u, 9 * u * Math.sin(k * Math.PI), '#fff');
});

export const royal = border('royal', 'Royal Velvet', 'legendary', 'Crimson velvet, ermine trim and a floating crown.', (p) => {
  const { c, r, u, s } = p;
  rail(p, 4, 10, '#8e0f2e');
  rail(p, 9, 1.6, '#ffd35a');
  rail(p, -1, 1.6, '#ffd35a');
  around(p, 22, 4, (i) => {
    dot(c, 0, 0, 2.6 * u, '#fffaf2');
    if (i % 2) dot(c, 0, 0, 0.9 * u, '#222');
  });
  const cx = r.x + r.width / 2;
  const y = r.y - (14 + Math.sin(s * 2) * 2) * u;
  poly(c, 1, [cx - 16 * u, y + 7 * u, cx - 18 * u, y - 9 * u, cx - 8 * u, y - 2 * u, cx, y - 13 * u, cx + 8 * u, y - 2 * u, cx + 18 * u, y - 9 * u, cx + 16 * u, y + 7 * u], '#ffd35a', '#7a5200', u);
  for (const dx of [-8, 0, 8]) dot(c, cx + dx * u, y + 3 * u, 2 * u, dx ? '#2a7fff' : '#e0143c');
});

export const barbed = border('barbed', 'Keep Out', 'common', 'Twisted wire with barbs. Nobody is blocking this.', (p) => {
  const { c, r, u, s } = p;
  for (const phase of [0, Math.PI]) {
    c.strokeStyle = phase ? '#8c939e' : '#c9ced6';
    c.lineWidth = 1.2 * u;
    c.beginPath();
    for (let i = 0; i <= 160; i++) {
      const b = edge(r, i / 160, -(3 + Math.sin(i * 0.9 + phase) * 2.2) * u);
      if (i === 0) c.moveTo(b.x, b.y);
      else c.lineTo(b.x, b.y);
    }
    c.stroke();
  }
  around(p, 14, 3, (i) => {
    c.rotate(Math.sin(s + i) * 0.1);
    c.strokeStyle = '#e8ecf2';
    c.lineWidth = u;
    c.beginPath();
    c.moveTo(-4 * u, -4 * u);
    c.lineTo(4 * u, 4 * u);
    c.moveTo(4 * u, -4 * u);
    c.lineTo(-4 * u, 4 * u);
    c.stroke();
  });
});

export const CRAFT = [clockwork, chalk, origami, stained, stitched, runestone, swords, royal, barbed];
