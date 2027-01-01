// The marble race's pictures that are drawn once and stamped many times: glass marbles, soft lights,
// chrome knobs and bumper caps. Everything here is null without a canvas to draw on (the tests).

export type Sprite = HTMLCanvasElement | null;

const TURN = Math.PI * 2;

/** A blank canvas and its pen, or null where there is none to be had. */
export function blank(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext?.('2d');
  return g ? [c, g] : null;
}

function drawn(size: number, paint: (g: CanvasRenderingContext2D, mid: number) => void): Sprite {
  const made = blank(size, size);
  if (!made) return null;
  paint(made[1], size / 2);
  return made[0];
}

function fade(g: CanvasRenderingContext2D, x: number, y: number, r: number, stops: readonly (readonly [number, string])[], x0 = x, y0 = y): void {
  const wash = g.createRadialGradient(x0, y0, 0, x, y, r);
  for (const [at, colour] of stops) wash.addColorStop(at, colour);
  g.fillStyle = wash;
  g.beginPath();
  g.arc(x, y, r, 0, TURN);
  g.fill();
}

const kept = new Map<string, Sprite>();
function keep(key: string, make: () => Sprite): Sprite {
  let sprite = kept.get(key);
  if (sprite === undefined) kept.set(key, (sprite = make()));
  return sprite;
}

/** A soft round light, to be added over what is there. Hues go in tens, so the sprites stay few. */
export function glow(hue: number, light = 62): Sprite {
  const h = ((Math.round(hue / 10) * 10) % 360 + 360) % 360;
  return keep(`glow ${h} ${light}`, () => drawn(128, (g, m) => fade(g, m, m, m, [
    [0, `hsla(${h},100%,${light}%,0.9)`], [0.25, `hsla(${h},100%,${light}%,0.42)`], [0.6, `hsla(${h},100%,${light}%,0.1)`], [1, `hsla(${h},100%,${light}%,0)`],
  ])));
}

/** What turns as a marble rolls: the glass and the ribbons of colour in it. */
export function skin(colour: string, accent: string, kind: number): Sprite {
  return keep(`skin ${colour} ${accent} ${kind}`, () => drawn(128, (g, m) => {
    g.beginPath();
    g.arc(m, m, 62, 0, TURN);
    g.clip();
    g.fillStyle = colour;
    g.fillRect(0, 0, 128, 128);
    g.lineCap = 'round';
    const ribbon = (width: number, style: string, turn: number): void => {
      g.save();
      g.translate(m, m);
      g.rotate(turn);
      g.strokeStyle = style;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(-70, 8);
      g.bezierCurveTo(-26, -48, 26, 48, 70, -8);
      g.stroke();
      g.restore();
    };
    if (kind % 3 === 0) {
      ribbon(26, accent, 0);
      ribbon(7, 'rgba(255,255,255,0.85)', 0);
    } else if (kind % 3 === 1) {
      for (let k = 0; k < 3; k++) ribbon(9, k ? accent : 'rgba(255,255,255,0.8)', (k * Math.PI) / 3);
    } else {
      ribbon(17, accent, 0);
      ribbon(17, 'rgba(255,255,255,0.7)', Math.PI / 2);
    }
    // Bubbles caught in the glass.
    g.fillStyle = 'rgba(255,255,255,0.55)';
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.arc(24 + ((i * 47) % 84), 22 + ((i * 71) % 88), 1 + (i % 3), 0, TURN);
      g.fill();
    }
  }));
}

/** What stays put while the ball turns under it: the dark rim, the light through it and the shine. */
export function shell(): Sprite {
  return keep('shell', () => drawn(128, (g, m) => {
    fade(g, m, m, 62, [[0, 'rgba(0,0,0,0)'], [0.55, 'rgba(0,0,0,0.04)'], [0.82, 'rgba(0,0,0,0.38)'], [1, 'rgba(0,0,0,0.82)']], 46, 42);
    // Light gathered on the far side, as glass does.
    g.save();
    g.beginPath();
    g.arc(m, m, 62, 0, TURN);
    g.clip();
    g.globalCompositeOperation = 'lighter';
    fade(g, 82, 96, 40, [[0, 'rgba(255,240,210,0.55)'], [1, 'rgba(255,240,210,0)']]);
    g.restore();
    g.save();
    g.translate(44, 36);
    g.rotate(-0.7);
    g.scale(1, 0.62);
    fade(g, 0, 0, 27, [[0, 'rgba(255,255,255,0.98)'], [0.5, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]);
    g.restore();
    fade(g, 88, 38, 6, [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]);
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(m, m, 59, 0.25, 1.5);
    g.stroke();
  }));
}

/** A marble whole, for scoreboards and for crowds too big to roll one by one. */
export function marble(colour: string, accent: string, kind: number): Sprite {
  return keep(`marble ${colour} ${accent} ${kind}`, () => drawn(128, (g) => {
    const under = skin(colour, accent, kind);
    const over = shell();
    if (under) g.drawImage(under, 0, 0);
    if (over) g.drawImage(over, 0, 0);
  }));
}

/** A round metal stud with a lit jewel in it. Fills the sprite edge to edge. */
export function stud(hue: number): Sprite {
  return keep(`stud ${hue}`, () => drawn(96, (g, m) => {
    fade(g, m, m, 47, [[0, '#fdfeff'], [0.45, '#9ea9bd'], [0.8, '#4a5266'], [1, '#161b28']], 32, 28);
    fade(g, m, m, 24, [[0, `hsl(${hue},100%,90%)`], [0.55, `hsl(${hue},95%,58%)`], [1, `hsl(${hue},90%,26%)`]], 40, 38);
    fade(g, 38, 34, 9, [[0, 'rgba(255,255,255,0.95)'], [1, 'rgba(255,255,255,0)']]);
  }));
}

/** A pinball bumper's cap: chrome collar, coloured dome, white ring and star. `lit` when just struck. */
export function cap(hue: number, lit: boolean): Sprite {
  return keep(`cap ${hue} ${lit}`, () => drawn(192, (g, m) => {
    fade(g, m, m, 95, [[0, '#ffffff'], [0.6, '#aab4c8'], [0.86, '#5b6478'], [1, '#1b2030']], 62, 54);
    fade(g, m, m, 78, [[0, `hsl(${hue},100%,${lit ? 96 : 78}%)`], [0.45, `hsl(${hue},95%,${lit ? 72 : 52}%)`], [1, `hsl(${hue},90%,${lit ? 42 : 22}%)`]], 70, 62);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(m, m, 50, 0, TURN);
    g.stroke();
    g.fillStyle = lit ? '#ffffff' : '#ffe58a';
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TURN - Math.PI / 2;
      const out = k % 2 ? 15 : 34;
      g.lineTo(m + Math.cos(a) * out, m + Math.sin(a) * out);
    }
    g.fill();
    g.save();
    g.translate(68, 52);
    g.rotate(-0.6);
    g.scale(1, 0.5);
    fade(g, 0, 0, 34, [[0, 'rgba(255,255,255,0.85)'], [1, 'rgba(255,255,255,0)']]);
    g.restore();
  }));
}

/** The wrecking ball and hammer heads: dark steel with rivets. */
export function iron(): Sprite {
  return keep('iron', () => drawn(192, (g, m) => {
    fade(g, m, m, 95, [[0, '#e8edf7'], [0.3, '#7d879c'], [0.7, '#363d4f'], [1, '#0c0f18']], 62, 54);
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(m, m, 58, 0, TURN);
    g.stroke();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TURN;
      fade(g, m + Math.cos(a) * 76, m + Math.sin(a) * 76, 9, [[0, '#fff'], [0.5, '#98a2b8'], [1, '#252b3a']]);
    }
  }));
}
