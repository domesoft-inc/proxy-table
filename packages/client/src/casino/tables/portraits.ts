// The guests of Mystery Guest, painted from what they look like: every trait shows, and nothing else
// could be taken for one.
import { PARTIES, type PartyId } from '@proxytable/shared/tables';
import { fitText } from '../floor/paint.js';

type G = CanvasRenderingContext2D;
export const FACE_W = 320;
export const FACE_H = 400;
const TAU = Math.PI * 2;
const dot = (g: G, x: number, y: number, rx: number, fill: string, ry = rx, turn = 0): void => {
  g.fillStyle = fill;
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, TAU);
  g.fill();
};
const stroke = (g: G, colour: string, width: number, draw: () => void): void => {
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  draw();
  g.stroke();
};
const area = (g: G, fill: string, draw: () => void): void => {
  g.fillStyle = fill;
  g.beginPath();
  draw();
  g.closePath();
  g.fill();
};
const box = (g: G, fill: string, x: number, y: number, w: number, h: number, r = 0): void => {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};
/** Lighter above, darker below. */
function shade(g: G, top: string, low: string, y1: number, y2: number): CanvasGradient {
  const it = g.createLinearGradient(0, y1, 0, y2);
  it.addColorStop(0, top);
  it.addColorStop(1, low);
  return it;
}
const X = FACE_W / 2;

// ---- the ball ------------------------------------------------------------------------------------

const HAIR: Record<string, readonly [string, string]> = { black: ['#3a3442', '#17131d'], red: ['#d8552a', '#98300f'], blond: ['#f6d877', '#cf9c33'], blue: ['#4f9cf0', '#2459b8'] };
const COAT: Record<string, readonly [string, string]> = { ruby: ['#d2384a', '#7d1526'], jade: ['#2fae74', '#0f5b3b'], violet: ['#9a5ae0', '#4a2390'] };
const SKINS = ['#f7d3b2', '#e7b48c', '#c98a5e', '#9a6240', '#6f4430'];
function ball(g: G, is: Record<string, string>, k: number): void {
  const [light, dark] = HAIR[is.hair!]!;
  const [cloth, fold] = COAT[is.coat!]!;
  const skin = SKINS[k % SKINS.length]!;
  const hair = shade(g, light, dark, 60, 300) as never as string;
  // What hangs behind the head.
  if (is.cut === 'long') area(g, hair, () => {
    g.moveTo(70, 130);
    g.bezierCurveTo(46, 210, 52, 290, 62, 322);
    g.lineTo(258, 322);
    g.bezierCurveTo(268, 290, 274, 210, 250, 130);
  });
  if (is.cut === 'curly') for (let i = 0; i < 15; i++) {
    const a = Math.PI * (0.86 + (i / 14) * 1.28);
    dot(g, X + Math.cos(a) * 88, 158 + Math.sin(a) * 88, 32, hair);
  }
  if (is.cut === 'plaits') for (const side of [-1, 1]) for (let i = 0; i < 5; i++) {
    dot(g, X + side * (88 + i * 3), 190 + i * 30, 19 - i * 1.4, hair, 17);
    stroke(g, dark, 3, () => g.arc(X + side * (88 + i * 3), 184 + i * 30, 12, 0.3, 2.8));
    if (i === 4) box(g, '#ffd23f', X + side * 100 - 12, 320, 24, 9, 4);
  }
  // Coat, collar and neck.
  area(g, shade(g, cloth, fold, 280, 400) as never as string, () => {
    g.moveTo(22, 400);
    g.bezierCurveTo(26, 320, 90, 292, 128, 284);
    g.lineTo(192, 284);
    g.bezierCurveTo(230, 292, 294, 320, 298, 400);
  });
  box(g, skin, 134, 250, 52, 52, 14);
  box(g, 'rgba(70, 20, 20, 0.22)', 134, 258, 52, 20, 10);
  area(g, '#fff8ea', () => {
    g.moveTo(128, 284);
    g.lineTo(X, 326);
    g.lineTo(192, 284);
    g.lineTo(206, 312);
    g.lineTo(X, 352);
    g.lineTo(114, 312);
  });
  for (let i = 0; i < 2; i++) dot(g, X, 364 + i * 24, 6, '#ffd98a');
  // Head.
  for (const side of [-1, 1]) dot(g, X + side * 82, 182, 15, skin, 21);
  dot(g, X, 172, 82, skin, 98);
  for (const side of [-1, 1]) dot(g, X + side * 48, 208, 17, 'rgba(226, 84, 84, 0.25)', 12);
  // Hair over the brow.
  if (is.cut === 'curly') for (let i = 0; i < 8; i++) dot(g, X - 70 + i * 20, 98 - Math.sin((i / 7) * Math.PI) * 18, 22, hair);
  else area(g, hair, () => {
    g.moveTo(74, 176);
    g.bezierCurveTo(62, 62, 128, 54, X, 56);
    g.bezierCurveTo(206, 54, 258, 68, 246, 176);
    g.bezierCurveTo(240, 134, 222, 116, 190, 112);
    g.bezierCurveTo(150, 128, 100, 118, 74, 176);
  });
  // Eyes.
  const brow = is.mood === 'frown' ? 9 : is.mood === 'gasp' ? -6 : 0;
  if (is.eyes === 'mask') {
    area(g, '#2a1440', () => {
      g.moveTo(74, 152);
      g.bezierCurveTo(108, 128, 140, 146, X, 156);
      g.bezierCurveTo(180, 146, 212, 128, 246, 152);
      g.bezierCurveTo(244, 196, 214, 212, 178, 196);
      g.bezierCurveTo(168, 186, 152, 186, 142, 196);
      g.bezierCurveTo(106, 212, 76, 196, 74, 152);
    });
    stroke(g, '#ffd23f', 5, () => {
      g.moveTo(80, 156);
      g.bezierCurveTo(108, 134, 140, 150, X, 160);
      g.bezierCurveTo(180, 150, 212, 134, 240, 156);
    });
  }
  for (const side of [-1, 1]) {
    dot(g, X + side * 36, 172, 16, '#ffffff', 14);
    dot(g, X + side * 36 + 2, 173, 8, '#3b2a1c');
    dot(g, X + side * 36 + 5, 169, 3, '#ffffff');
    if (is.eyes !== 'mask') stroke(g, dark, 7, () => {
      g.moveTo(X + side * 20, 148 + brow);
      g.quadraticCurveTo(X + side * 38, 136 + brow * 0.2, X + side * 56, 148 - brow * 0.5);
    });
  }
  if (is.eyes === 'glasses') {
    for (const side of [-1, 1]) stroke(g, '#20242e', 7, () => g.arc(X + side * 36, 173, 27, 0, TAU));
    stroke(g, '#20242e', 7, () => {
      g.moveTo(X - 9, 170);
      g.lineTo(X + 9, 170);
    });
  }
  if (is.eyes === 'monocle') {
    stroke(g, '#e0a521', 7, () => g.arc(X + 36, 173, 27, 0, TAU));
    stroke(g, '#e0a521', 3, () => {
      g.moveTo(X + 62, 180);
      g.bezierCurveTo(X + 96, 230, X + 60, 280, X + 74, 330);
    });
  }
  stroke(g, 'rgba(90, 40, 20, 0.5)', 5, () => {
    g.moveTo(X, 184);
    g.quadraticCurveTo(X + 14, 206, X - 4, 210);
  });
  // Beard, mouth, moustache.
  if (is.lip === 'beard') area(g, hair, () => {
    g.moveTo(82, 196);
    g.bezierCurveTo(88, 290, 126, 312, X, 314);
    g.bezierCurveTo(194, 312, 232, 290, 238, 196);
    g.bezierCurveTo(222, 224, 196, 214, X, 214);
    g.bezierCurveTo(124, 214, 98, 224, 82, 196);
  });
  if (is.mood === 'gasp') {
    dot(g, X, 244, 15, '#6b1a22', 18);
    dot(g, X, 254, 9, '#e2606a', 7);
  } else if (is.mood === 'smile') {
    area(g, '#7c1b25', () => {
      g.moveTo(126, 232);
      g.quadraticCurveTo(X, 246, 194, 232);
      g.quadraticCurveTo(X, 284, 126, 232);
    });
    area(g, '#ffffff', () => {
      g.moveTo(134, 236);
      g.quadraticCurveTo(X, 248, 186, 236);
      g.quadraticCurveTo(X, 260, 134, 236);
    });
  } else stroke(g, '#7c1b25', 8, () => {
    g.moveTo(132, 254);
    g.quadraticCurveTo(X, 228, 188, 254);
  });
  if (is.lip === 'moustache') area(g, hair, () => {
    g.moveTo(X, 216);
    g.bezierCurveTo(186, 208, 208, 236, 226, 214);
    g.bezierCurveTo(222, 250, 180, 244, X, 228);
    g.bezierCurveTo(140, 244, 98, 250, 94, 214);
    g.bezierCurveTo(112, 236, 134, 208, X, 216);
  });
  // On the head.
  if (is.top === 'tophat') {
    box(g, '#1b1826', 94, 6, 132, 78, 8);
    box(g, '#c9a14a', 94, 60, 132, 16);
    box(g, '#1b1826', 64, 74, 192, 16, 8);
  }
  if (is.top === 'crown') {
    area(g, shade(g, '#ffe27a', '#d8941a', 18, 92) as never as string, () => {
      for (const [x, y] of [[88, 92], [80, 30], [118, 62], [160, 14], [202, 62], [240, 30], [232, 92]] as const) g.lineTo(x, y);
    });
    for (const [x, c] of [[112, '#e0362e'], [160, '#2f8de0'], [208, '#e0362e']] as const) dot(g, x, 79, 8, c);
  }
  if (is.top === 'flower') {
    for (let i = 0; i < 6; i++) dot(g, 226 + Math.cos((i / 6) * TAU) * 21, 92 + Math.sin((i / 6) * TAU) * 21, 16, '#ff86b8');
    dot(g, 226, 92, 13, '#ffe27a');
  }
}

// ---- the lagoon ----------------------------------------------------------------------------------

const HIDE: Record<string, readonly [string, string]> = { green: ['#8fd15a', '#3f8a34'], purple: ['#b585ea', '#6236a8'], orange: ['#ffab52', '#d0601a'], teal: ['#58d8cf', '#18868c'] };
function lagoon(g: G, is: Record<string, string>, k: number): void {
  const [light, dark] = HIDE[is.skin!]!;
  const hide = shade(g, light, dark, 60, 400) as never as string;
  if (is.ears === 'big') for (const side of [-1, 1]) {
    area(g, dark, () => {
      g.moveTo(X + side * 84, 150);
      g.quadraticCurveTo(X + side * 170, 70, X + side * 150, 176);
      g.quadraticCurveTo(X + side * 136, 226, X + side * 84, 216);
    });
    area(g, '#ff9fb4', () => {
      g.moveTo(X + side * 92, 168);
      g.quadraticCurveTo(X + side * 148, 116, X + side * 138, 174);
      g.quadraticCurveTo(X + side * 128, 204, X + side * 92, 202);
    });
  }
  if (is.top === 'fin') area(g, '#ff6f61', () => {
    for (const [x, y] of [[104, 92], [112, 30], [140, 52], [162, 8], [184, 52], [210, 32], [216, 92]] as const) g.lineTo(x, y);
  });
  if (is.top === 'horns') for (const side of [-1, 1]) area(g, '#f4e6c2', () => {
    g.moveTo(X + side * 40, 88);
    g.quadraticCurveTo(X + side * 60, 20, X + side * 104, 14);
    g.quadraticCurveTo(X + side * 92, 66, X + side * 82, 110);
  });
  if (is.top === 'antennae') for (const side of [-1, 1]) {
    stroke(g, dark, 8, () => {
      g.moveTo(X + side * 24, 90);
      g.quadraticCurveTo(X + side * 30, 40, X + side * 64, 28);
    });
    dot(g, X + side * 68, 26, 15, '#ffe27a');
  }
  area(g, hide, () => {
    g.moveTo(24, 400);
    g.bezierCurveTo(40, 318, 70, 306, 78, 250);
    g.bezierCurveTo(38, 120, 90, 66, X, 64);
    g.bezierCurveTo(230, 66, 282, 120, 242, 250);
    g.bezierCurveTo(250, 306, 280, 318, 296, 400);
  });
  dot(g, X, 392, 74, 'rgba(255, 255, 230, 0.3)', 66);
  if (is.marks === 'spots') for (const [x, y, r] of [[92, 196, 15], [226, 206, 17], [110, 102, 12], [206, 98, 14], [62, 360, 15], [258, 352, 17], [240, 160, 9], [84, 232, 8]] as const) dot(g, x, y, r, 'rgba(40, 20, 50, 0.42)', r * 0.85);
  if (is.marks === 'stripes') for (const side of [-1, 1]) for (const [y, long] of [[116, 44], [150, 38], [216, 36], [344, 58], [376, 64]] as const) stroke(g, 'rgba(40, 20, 50, 0.5)', 12, () => {
    const edge = y > 300 ? 116 : 84;
    g.moveTo(X + side * edge, y);
    g.quadraticCurveTo(X + side * (edge - long / 2), y + 10, X + side * (edge - long), y + 2);
  });
  const many = { one: [0], two: [-1, 1], three: [-1, 0, 1] }[is.eyes!]!;
  for (const side of many) {
    const r = many.length === 1 ? 46 : many.length === 2 ? 33 : 25;
    const [x, y] = [X + side * (many.length === 3 ? 56 : 44), many.length === 3 && !side ? 134 : 162];
    dot(g, x, y, r + 5, dark);
    dot(g, x, y, r, '#fffef2');
    dot(g, x + 3, y + 3, r * 0.52, ['#e0362e', '#d89b1c', '#2f6ad0'][k % 3]!);
    dot(g, x + 3, y + 3, r * 0.27, '#140c18', r * 0.42);
    dot(g, x + r * 0.28, y - r * 0.26, r * 0.15, '#ffffff');
  }
  const jaw = (): void => {
    g.moveTo(98, 238);
    g.quadraticCurveTo(X, 262, 222, 238);
    g.quadraticCurveTo(206, 300, X, 300);
    g.quadraticCurveTo(114, 300, 98, 238);
  };
  area(g, '#4a1224', jaw);
  if (is.mouth === 'fangs') for (const [x, h] of [[114, 30], [136, 18], [160, 20], [184, 18], [206, 30]] as const) area(g, '#fffbe6', () => {
    const y = 241 + Math.sin(((x - 98) / 124) * Math.PI) * 9;
    g.moveTo(x - 10, y);
    g.lineTo(x + 10, y);
    g.lineTo(x, y + h);
  });
  if (is.mouth === 'tongue') {
    box(g, '#ff6f8f', X - 24, 272, 48, 64, 24);
    stroke(g, '#c83f63', 4, () => {
      g.moveTo(X, 282);
      g.lineTo(X, 318);
    });
  }
  if (is.wears === 'bowtie') {
    for (const side of [-1, 1]) area(g, '#e8344a', () => {
      g.moveTo(X, 354);
      g.lineTo(X + side * 54, 328);
      g.lineTo(X + side * 54, 382);
    });
    dot(g, X, 355, 13, '#a3152c');
  }
  if (is.wears === 'shells') for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.12 + (i / 8) * 0.76);
    const [x, y] = [X + Math.cos(a) * 98, 318 + Math.sin(a) * 44];
    dot(g, x, y, 13, i % 2 ? '#fff0d8' : '#ffb7c8');
    stroke(g, 'rgba(120, 60, 60, 0.6)', 2, () => {
      for (const d of [-6, 0, 6]) {
        g.moveTo(x, y + 9);
        g.lineTo(x + d, y - 8);
      }
    });
  }
}

// ---- the robots ----------------------------------------------------------------------------------

const METAL: Record<string, readonly [string, string, string]> = { copper: ['#f0a06a', '#a8532a', '#6e2f14'], steel: ['#dfe7f0', '#8795a8', '#4a5668'], gold: ['#ffe58a', '#d39a22', '#8a5c0c'], rust: ['#a8684a', '#6e3a26', '#3c1e14'] };
const GLOW: Record<string, readonly [string, string]> = { red: ['#ff5a4a', '#ffd0c8'], green: ['#3dff7a', '#d2ffdc'], blue: ['#45b4ff', '#d4efff'] };
function tinker(g: G, is: Record<string, string>, k: number): void {
  const [light, mid, dark] = METAL[is.metal!]!;
  const [glow, core] = GLOW[is.glow!]!;
  const plate = shade(g, light, mid, 60, 400) as never as string;
  const shine = (draw: () => void): void => {
    g.save();
    g.shadowColor = glow;
    g.shadowBlur = 24;
    draw();
    g.restore();
  };
  const [w, top, low, r] = is.head === 'square' ? [176, 92, 262, 16] : is.head === 'tall' ? [118, 62, 268, 22] : [184, 82, 266, 92];
  const half = w / 2;
  if (is.top === 'aerial') {
    stroke(g, dark, 8, () => {
      g.moveTo(X, top + 6);
      g.lineTo(X, 30);
    });
    shine(() => dot(g, X, 26, 15, glow));
  }
  if (is.top === 'chimney') {
    box(g, mid, X + 10, 28, 42, top - 16, 4);
    box(g, dark, X + 4, 22, 54, 16, 6);
    for (const [x, y, s] of [[X + 24, 14, 12], [X + 48, 6, 15]] as const) dot(g, x, y, s, 'rgba(235, 235, 245, 0.75)');
  }
  if (is.top === 'propeller') {
    box(g, dark, X - 5, 34, 10, top - 24);
    for (const side of [-1, 1]) dot(g, X + side * 42, 34, 42, side < 0 ? '#e0402e' : '#f5efe0', 11, side * 0.08);
    dot(g, X, 34, 11, '#ffd23f');
  }
  // Body.
  box(g, mid, X - 26, low - 8, 52, 48, 8);
  for (let i = 0; i < 3; i++) box(g, dark, X - 28, low + 4 + i * 11, 56, 4, 2);
  box(g, plate, 46, 300, 228, 130, 30);
  for (const x of [66, 254]) for (const y of [320, 380]) dot(g, x, y, 6, dark);
  if (is.chest === 'dial') {
    dot(g, X, 352, 36, '#fffaf0');
    stroke(g, dark, 6, () => g.arc(X, 352, 36, 0, TAU));
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.85 + (i / 6) * 1.3);
      dot(g, X + Math.cos(a) * 26, 352 + Math.sin(a) * 26, 3, '#30242a');
    }
    stroke(g, '#e0362e', 5, () => {
      g.moveTo(X, 352);
      g.lineTo(X + 18, 336);
    });
  }
  if (is.chest === 'gear') {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      dot(g, X + Math.cos(a) * 33, 352 + Math.sin(a) * 33, 10, dark);
    }
    dot(g, X, 352, 32, dark);
    dot(g, X, 352, 13, light);
  }
  if (is.chest === 'heart') shine(() => area(g, glow, () => {
    g.moveTo(X, 386);
    g.bezierCurveTo(X - 66, 342, X - 30, 308, X, 336);
    g.bezierCurveTo(X + 30, 308, X + 66, 342, X, 386);
  }));
  // Head.
  for (const side of [-1, 1]) box(g, dark, X + side * (half + 7) - 11, 158, 22, 52, 8);
  box(g, plate, X - half, top, w, low - top, r);
  stroke(g, dark, 5, () => g.roundRect(X - half, top, w, low - top, r));
  if (is.metal === 'rust') for (const [x, y, s] of [[-0.3, 0.16, 15], [0.34, 0.74, 17], [-0.38, 0.8, 10], [0.2, 0.1, 9]] as const) dot(g, X + x * w, top + y * (low - top), s, 'rgba(226, 120, 50, 0.55)', s * 0.7);
  const wide = Math.min(1, w / 176);
  if (is.eyes === 'lamps') for (const side of [-1, 1]) {
    dot(g, X + side * 38 * wide, 160, 27 * wide + 2, dark);
    shine(() => dot(g, X + side * 38 * wide, 160, 19 * wide + 1, glow));
    dot(g, X + side * 38 * wide, 156, 8, core);
  }
  if (is.eyes === 'visor') {
    box(g, '#15121c', X - 70 * wide, 142, 140 * wide, 38, 19);
    shine(() => box(g, glow, X - 56 * wide, 155, 112 * wide, 12, 6));
  }
  if (is.eyes === 'screen') {
    box(g, '#10131c', X - 66 * wide, 128, 132 * wide, 72, 12);
    shine(() => {
      for (const side of [-1, 1]) box(g, glow, X + side * 30 * wide - 8, 146, 16, 26, 4);
      box(g, glow, X - 16, 184, 32, 5, 2);
    });
  }
  if (is.mouth === 'grille') {
    box(g, dark, X - 42 * wide, 212, 84 * wide, 32, 8);
    for (let i = 0; i < 5; i++) box(g, light, X - 32 * wide + i * 14 * wide, 217, 6, 22, 2);
  }
  if (is.mouth === 'zip') stroke(g, dark, 8, () => {
    for (let i = 0; i < 8; i++) g.lineTo(X + (i - 3.5) * 13 * wide, 226 + (i % 2 ? 9 : -9));
  });
  void k;
}

const ROOMS: Record<PartyId, readonly (readonly [string, string])[]> = {
  ball: [['#f2e4c4', '#d8b98a'], ['#dfe6ee', '#a9b9cc'], ['#f0dcdc', '#cfa4a8']],
  lagoon: [['#1f5f7c', '#0b2a40'], ['#245a58', '#0c2c30'], ['#3c4a7a', '#151c3c']],
  tinker: [['#4a3a5c', '#1e1630'], ['#3c4a58', '#141c26'], ['#5a4434', '#241810']],
};
const FRAMES: Record<PartyId, readonly [string, string]> = { ball: ['#c9973a', '#7a1d30'], lagoon: ['#4fae9f', '#0d3946'], tinker: ['#b9773c', '#33241c'] };
/** One guest, framed, with their name below. */
export function portrait(g: G, party: PartyId, looks: readonly number[], name: string): void {
  const is = Object.fromEntries(PARTIES[party].traits.map((t, i) => [t.id, t.values[looks[i]!]?.id ?? t.values[0]!.id]));
  const k = [...name].reduce((sum, c) => sum * 7 + c.charCodeAt(0), 3) % 997;
  const [frame, plate] = FRAMES[party];
  const [light, dark] = ROOMS[party][k % 3]!;
  const [w, h] = [FACE_W, FACE_H];
  box(g, frame, 0, 0, w, h, 20);
  g.save();
  g.beginPath();
  g.roundRect(12, 12, w - 24, h - 78, 12);
  g.clip();
  const back = g.createRadialGradient(w / 2, 150, 20, w / 2, 170, 260);
  back.addColorStop(0, light);
  back.addColorStop(1, dark);
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.translate(w * 0.085, 14);
  g.scale(0.83, 0.83);
  ({ ball, lagoon, tinker })[party](g, is, k);
  g.restore();
  box(g, plate, 12, h - 60, w - 24, 48, 10);
  g.fillStyle = '#fff4d6';
  fitText(g, name, w / 2, h - 35, w - 48, 38);
}
/** The other side of a card. */
export function cardBack(g: G, party: PartyId): void {
  const [frame, plate] = FRAMES[party];
  box(g, frame, 0, 0, FACE_W, FACE_H, 20);
  box(g, plate, 12, 12, FACE_W - 24, FACE_H - 24, 12);
  g.fillStyle = frame;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 6; x++) if ((x + y) % 2) dot(g, 42 + x * 47, 40 + y * 46, 6, frame);
  dot(g, FACE_W / 2, FACE_H / 2, 78, plate);
  g.fillStyle = '#ffe9b0';
  fitText(g, '?', FACE_W / 2, FACE_H / 2 + 8, 120, 150);
}
