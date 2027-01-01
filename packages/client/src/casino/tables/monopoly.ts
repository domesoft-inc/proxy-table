// The Monopoly table.
import * as THREE from 'three';
import { GROUPS, HOTELS, HOUSES, LOTS, LOT_COLOURS, TOKENS, cannotBuild, cannotMortgage, cannotSell, redeemCost, rentOf, type MonopolyState, type Offer } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { paint } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { bell, clink, deal, register, strike, swivel, womp } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { fromAbove, fromSeat, COLOURS, around, box3, onLevel, ring, tag, type Part, type Seen, type TableSet } from './set.js';
import { TOP, die, dieTurn, group3, laid, printed, rounded, roundTable, twoSided } from './wares.js';

type View = Omit<MonopolyState, 'decks' | 'refusedLots'> & { wealth: number[]; stock: [number, number] };
type S = Seen<View>;
const SIDE = 1.56;
const CORNER = 0.2;
const WIDE = (SIDE - CORNER * 2) / 9;
const LEVEL = TOP + 0.03;
const money = (n: number): string => `$${n.toLocaleString('en-US')}`;

/** A place on a lot: `across` along the edge of the board, `out` from the middle of the lot to the edge. */
function lotAt(i: number, across = 0, out = 0, y = LEVEL): V3 {
  const n = i % 10;
  let x = (n ? SIDE / 2 - CORNER - (n - 0.5) * WIDE : SIDE / 2 - CORNER / 2) + across;
  let z = SIDE / 2 - CORNER / 2 + out;
  for (let k = 0; k < Math.floor(i / 10); k++) [x, z] = [-z, x];
  return [x, y, z];
}
const lotYaw = (i: number): number => -Math.floor(i / 10) * (Math.PI / 2);
/** The board is read from one of its four sides: the one nearest to where you sit. */
const sideOf = (s: S | null): number => (s ? Math.round(around(1)(s.seat ?? 0, s.n || 2).yaw / (Math.PI / 2)) * (Math.PI / 2) : 0);

function icon(g: CanvasRenderingContext2D, kind: string, x: number, y: number, r: number): void {
  g.save();
  g.translate(x, y);
  g.lineWidth = r * 0.12;
  g.lineCap = g.lineJoin = 'round';
  const shape = (fill: string, points: readonly (readonly [number, number])[]): void => {
    g.fillStyle = fill;
    g.beginPath();
    points.forEach(([px, py], i) => (i ? g.lineTo(px * r, py * r) : g.moveTo(px * r, py * r)));
    g.closePath();
    g.fill();
  };
  const dot = (px: number, py: number, pr: number, fill: string): void => {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(px * r, py * r, pr * r, 0, 7);
    g.fill();
  };
  if (kind === 'rail') {
    rounded(g, -r * 0.9, -r * 0.35, r * 1.3, r * 0.7, 6, '#24242e');
    rounded(g, r * 0.25, -r * 0.8, r * 0.6, r * 1.15, 6, '#24242e');
    shape('#24242e', [[-0.75, -0.3], [-0.85, -0.85], [-0.35, -0.85], [-0.45, -0.3]]);
    rounded(g, r * 0.37, -r * 0.65, r * 0.34, r * 0.35, 3, '#f2f6ea');
    for (const wx of [-0.6, -0.05, 0.55]) dot(wx, 0.45, 0.24, '#c3122f');
  } else if (kind === 'bulb') {
    dot(0, -0.25, 0.6, '#ffd23f');
    rounded(g, -r * 0.26, r * 0.28, r * 0.52, r * 0.5, 5, '#6a6a78');
  } else if (kind === 'tap') {
    rounded(g, -r * 0.7, -r * 0.35, r * 1.1, r * 0.35, 6, '#8a94a4');
    rounded(g, -r * 0.15, -r * 0.8, r * 0.2, r * 0.5, 3, '#8a94a4');
    rounded(g, -r * 0.4, -r * 0.95, r * 0.7, r * 0.2, 6, '#c3122f');
    rounded(g, r * 0.2, -r * 0.35, r * 0.3, r * 0.6, 6, '#8a94a4');
    shape('#2f8fe8', [[0.35, 0.35], [0.6, 0.85], [0.1, 0.85]]);
    dot(0.35, 0.8, 0.25, '#2f8fe8');
  } else if (kind === 'chance') {
    g.fillStyle = '#e8641b';
    g.font = `900 ${r * 2.3}px Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('?', 0, r * 0.1);
  } else if (kind === 'chest') {
    rounded(g, -r * 0.85, -r * 0.1, r * 1.7, r * 0.85, 5, '#9a5a22');
    g.fillStyle = '#b87232';
    g.beginPath();
    g.ellipse(0, -r * 0.1, r * 0.85, r * 0.55, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = '#ffd23f';
    g.fillRect(-r * 0.85, -r * 0.15, r * 1.7, r * 0.12);
    dot(0, 0.12, 0.17, '#ffd23f');
  } else if (kind === 'tax') {
    dot(0, 0, 0.85, '#d9b23a');
    g.fillStyle = '#5a3c00';
    fitText(g, '$', 0, r * 0.06, r, r * 1.3);
  }
  g.restore();
}
function board(): THREE.Texture {
  return painted(2048, 2048, (g) => {
    const px = 2048 / SIDE;
    const [c, w] = [CORNER * px, WIDE * px];
    rounded(g, 0, 0, 2048, 2048, 0, '#d4ead2');
    g.save();
    g.translate(1024, 1024);
    for (let side = 0; side < 4; side++) {
      for (let n = 0; n < 10; n++) {
        const i = side * 10 + n;
        const it = LOTS[i]!;
        const wide = n ? w : c;
        const x = n ? 1024 - c - n * w : 1024 - c;
        const mid = x + wide / 2;
        const y = 1024 - c;
        g.fillStyle = '#e6f4e2';
        g.fillRect(x, y, wide, c);
        if (it.house) {
          g.fillStyle = LOT_COLOURS[it.group!]!;
          g.fillRect(x, y, wide, c * 0.23);
          g.strokeStyle = '#16241a';
          g.lineWidth = 4;
          g.strokeRect(x, y, wide, c * 0.23);
        }
        g.strokeStyle = '#16241a';
        g.lineWidth = 5;
        g.strokeRect(x, y, wide, c);
        g.fillStyle = '#16241a';
        if (n) {
          // A name in two or three short lines.
          const lines: string[] = [];
          for (const word of it.name.replace('Avenue', 'Ave').replace('Railroad', 'R.R.').split(' ')) {
            if (lines.length && `${lines.at(-1)} ${word}`.length < 11) lines[lines.length - 1] += ` ${word}`;
            else lines.push(word);
          }
          const top = y + c * (it.house ? 0.36 : 0.13);
          lines.forEach((line, k) => fitText(g, line.toUpperCase(), mid, top + k * 25, wide - 14, 23));
          const sign = it.group === 8 ? 'rail' : i === 12 ? 'bulb' : i === 28 ? 'tap' : it.kind ?? (it.tax ? 'tax' : '');
          if (sign) icon(g, sign, mid, y + c * 0.62, 38);
          g.fillStyle = '#16241a';
          if (it.price || it.tax) fitText(g, it.tax ? `PAY $${it.tax}` : `$${it.price}`, mid, y + c - 22, wide - 16, 26);
        } else {
          g.save();
          g.translate(mid, y + c / 2);
          if (side === 1) {
            rounded(g, -c * 0.3, -c * 0.5, c * 0.8, c * 0.8, 0, '#f08a1c');
            g.strokeRect(-c * 0.3, -c * 0.5, c * 0.8, c * 0.8);
            g.fillStyle = '#24242e';
            for (let k = 0; k < 5; k++) g.fillRect(-c * 0.16 + k * c * 0.12, -c * 0.4, 9, c * 0.42);
            fitText(g, 'IN JAIL', c * 0.1, c * 0.16, c * 0.7, 34);
            g.fillStyle = '#16241a';
            fitText(g, 'JUST VISITING', 0, c * 0.41, c * 0.9, 27);
          } else {
            g.rotate(-Math.PI / 4);
            if (side === 0) {
              g.fillStyle = '#d5202e';
              fitText(g, 'GO', 0, -6, c * 0.95, 130);
              g.fillStyle = '#16241a';
              fitText(g, 'COLLECT $200', 0, -c * 0.38, c * 0.8, 25);
              rounded(g, -70, c * 0.3, 120, 13, 4, '#d5202e');
              g.beginPath();
              g.moveTo(-100, c * 0.3 + 6);
              g.lineTo(-62, c * 0.3 - 18);
              g.lineTo(-62, c * 0.3 + 30);
              g.fillStyle = '#d5202e';
              g.fill();
            } else if (side === 2) {
              g.fillStyle = '#d5202e';
              fitText(g, 'FREE', 0, -c * 0.34, c * 0.7, 46);
              fitText(g, 'PARKING', 0, c * 0.36, c * 0.9, 42);
              rounded(g, -62, -8, 124, 38, 12, '#d5202e');
              rounded(g, -36, -38, 72, 36, 12, '#d5202e');
              for (const wx of [-34, 34]) {
                g.fillStyle = '#16241a';
                g.beginPath();
                g.arc(wx, 32, 15, 0, 7);
                g.fill();
              }
            } else {
              g.fillStyle = '#1f4fb0';
              fitText(g, 'GO TO', 0, -c * 0.32, c * 0.7, 46);
              fitText(g, 'JAIL', 0, c * 0.36, c * 0.7, 50);
              rounded(g, -46, -34, 92, 30, 12, '#1f4fb0');
              rounded(g, -58, -8, 116, 12, 6, '#16241a');
              g.fillStyle = '#ffd23f';
              g.beginPath();
              g.arc(0, -20, 10, 0, 7);
              g.fill();
              rounded(g, -34, 6, 68, 42, 18, '#f0c6a0');
            }
          }
          g.restore();
        }
      }
      g.rotate(Math.PI / 2);
    }
    // The middle.
    g.rotate(-Math.PI / 4);
    rounded(g, -560, -92, 1120, 184, 22, '#d5202e');
    g.strokeStyle = '#ffffff';
    g.lineWidth = 9;
    g.beginPath();
    g.roundRect(-546, -78, 1092, 156, 14);
    g.stroke();
    g.fillStyle = '#ffffff';
    fitText(g, 'MONOPOLY', 0, 6, 1030, 168);
    for (const [y, text, colour] of [[-360, 'COMMUNITY CHEST', '#2f8fe8'], [360, 'CHANCE', '#e8641b']] as const) {
      g.setLineDash([18, 12]);
      g.strokeStyle = colour;
      g.lineWidth = 6;
      g.strokeRect(-165, y - 105, 330, 210);
      g.setLineDash([]);
      g.fillStyle = colour;
      fitText(g, text, 0, y, 300, 44);
    }
    g.restore();
  });
}
/** A title deed, as it is read. */
function deed(lot: number, houses: number, owed: boolean): THREE.Object3D {
  const it = LOTS[lot]!;
  const map = painted(420, 560, (g) => {
    rounded(g, 0, 0, 420, 560, 0, '#fffef6');
    g.strokeStyle = '#16241a';
    g.lineWidth = 5;
    g.strokeRect(12, 12, 396, 536);
    const light = [1, 5, 9].includes(it.group!);
    rounded(g, 20, 20, 380, 96, 0, LOT_COLOURS[it.group!]!);
    g.fillStyle = light ? '#16241a' : '#ffffff';
    fitText(g, 'TITLE DEED', 210, 42, 300, 22);
    fitText(g, it.name.toUpperCase(), 210, 82, 360, 38);
    g.fillStyle = '#16241a';
    const row = (k: number, a: string, b: string, on = false): void => {
      const y = 146 + k * 37;
      if (on) rounded(g, 24, y - 18, 372, 36, 8, '#ffe58a');
      g.fillStyle = '#16241a';
      g.font = '800 26px system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.fillText(a, 34, y);
      g.textAlign = 'right';
      g.fillText(b, 386, y);
    };
    if (it.house) {
      const r = it.rent!;
      row(0, 'Rent', money(r[0]!), !houses && !owed);
      row(1, 'With the whole colour', money(r[0]! * 2));
      for (let h = 1; h < 5; h++) row(h + 1, `With ${h} house${h > 1 ? 's' : ''}`, money(r[h]!), houses === h);
      row(6, 'With a hotel', money(r[5]!), houses === 5);
      row(8, 'A house or hotel costs', money(it.house));
    } else if (it.group === 8) [25, 50, 100, 200].forEach((v, k) => row(k, `With ${k + 1} railroad${k ? 's' : ''}`, money(v)));
    else {
      row(0, 'With one utility', '4 × the dice');
      row(1, 'With both', '10 × the dice');
    }
    row(9, 'Mortgage', money(it.price! / 2));
    g.textAlign = 'center';
    fitText(g, owed ? `MORTGAGED: ${money(redeemCost(lot))} to pay it off` : `Price ${money(it.price!)}`, 210, 524, 370, 28);
  });
  return twoSided(printed(map, 0.12), paint('#d5202e', 0.6), 0.36, 0.48);
}
const drawn = (text: string, chest: boolean): THREE.Object3D => twoSided(printed(painted(640, 380, (g) => {
  const ink = chest ? '#1f6fc0' : '#d8560f';
  rounded(g, 0, 0, 640, 380, 0, chest ? '#e4f2ff' : '#fff0dd');
  g.strokeStyle = ink;
  g.lineWidth = 9;
  g.strokeRect(14, 14, 612, 352);
  g.fillStyle = ink;
  fitText(g, chest ? 'COMMUNITY CHEST' : 'CHANCE', 320, 62, 560, 48);
  icon(g, chest ? 'chest' : 'chance', 92, 222, 54);
  g.fillStyle = '#1a1420';
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    if (lines.length && `${lines.at(-1)} ${word}`.length < 27) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
  }
  lines.forEach((line, k) => fitText(g, line, 392, 222 + (k - (lines.length - 1) / 2) * 46, 440, 36));
}), 0.3), paint(chest ? '#2f8fe8' : '#e8641b', 0.6), 0.48, 0.285);

/** Pewter: brushed, so that a piece does not flash at you. */
const PEWTER = paint('#aab1bd', 0.55, 0.55);
const BRASS = paint('#d9a441', 0.6, 0.45);
function token(i: number): THREE.Object3D {
  return group3(({ to, box, cylinder, ball, mesh }) => {
    const c = PEWTER;
    cylinder(0.03, 0.033, 0.008, paint(COLOURS[i]!, 0.3), 0, 0.004, 0, 28);
    const B = 0.008;
    if (i === 0) {
      cylinder(0.028, 0.028, 0.005, c, 0, B + 0.003, 0);
      cylinder(0.021, 0.017, 0.042, c, 0, B + 0.026, 0);
      cylinder(0.0185, 0.0178, 0.008, paint(COLOURS[0]!), 0, B + 0.011, 0);
    } else if (i === 1) {
      box(0.026, 0.012, 0.062, c, 0, B + 0.014, 0);
      box(0.014, 0.012, 0.018, c, 0, B + 0.026, 0.006);
      box(0.034, 0.003, 0.01, c, 0, B + 0.026, 0.028);
      for (const x of [-0.018, 0.018]) for (const z of [-0.02, 0.02]) cylinder(0.01, 0.01, 0.008, paint('#24242e'), x, B + 0.01, z, 16).rotation.z = Math.PI / 2;
    } else if (i === 2) {
      ball(0.017, c, 0, B + 0.018, 0.01).scale.set(0.95, 1, 1.35);
      ball(0.015, c, 0, B + 0.036, -0.014);
      for (const x of [-0.009, 0.009]) {
        mesh(new THREE.ConeGeometry(0.006, 0.012, 8), c, x, B + 0.052, -0.014);
        ball(0.0045, paint('#24242e'), x * 0.7, B + 0.038, -0.027);
      }
      ball(0.003, paint('#24242e'), 0, B + 0.032, -0.03);
      for (let k = 0; k < 5; k++) ball(0.0085, k % 2 ? paint('#24242e') : c, 0, B + 0.02 + k * 0.009, 0.034 + Math.sin(k * 0.6) * 0.008);
    } else if (i === 3) {
      cylinder(0.013, 0.014, 0.04, c, 0, B + 0.032, 0.012);
      box(0.026, 0.016, 0.046, c, 0, B + 0.012, -0.004);
      ball(0.0135, c, 0, B + 0.013, -0.026);
      box(0.028, 0.004, 0.056, paint('#24242e'), 0, B + 0.003, -0.006);
      const cuff = mesh(new THREE.TorusGeometry(0.013, 0.003, 8, 20), c, 0, B + 0.052, 0.012);
      cuff.rotation.x = Math.PI / 2;
    } else if (i === 4) {
      box(0.018, 0.012, 0.05, c, 0, B + 0.008, 0);
      const bow = mesh(new THREE.ConeGeometry(0.011, 0.022, 4), c, 0, B + 0.009, -0.034);
      bow.rotation.set(-Math.PI / 2, Math.PI / 4, 0);
      box(0.012, 0.012, 0.018, c, 0, B + 0.02, 0.002);
      cylinder(0.003, 0.004, 0.016, c, 0, B + 0.032, 0.006);
      for (const z of [-0.016, 0.02]) cylinder(0.0022, 0.0022, 0.018, c, 0, B + 0.018, z - 0.006, 8).rotation.x = Math.PI / 2;
    } else if (i === 5) {
      const slice = new THREE.Shape([new THREE.Vector2(-0.026, 0.024), new THREE.Vector2(0.026, 0.024), new THREE.Vector2(0, -0.034)]);
      const flat = mesh(new THREE.ExtrudeGeometry(slice, { depth: 0.007, bevelEnabled: false }), c, 0, B + 0.032, 0);
      flat.rotation.x = Math.PI;
      flat.position.z = 0.004;
      const crust = cylinder(0.006, 0.006, 0.056, c, 0, B + 0.009, 0, 12);
      crust.rotation.z = Math.PI / 2;
      for (const [x, y] of [[-0.009, 0.02], [0.01, 0.024], [0.001, 0.04]] as const) cylinder(0.0055, 0.0055, 0.01, paint('#d5202e'), x, B + y, 0, 14).rotation.x = Math.PI / 2;
    } else if (i === 6) {
      const one = die(0.028, '#dfe5ee', '#24242e');
      one.position.set(-0.008, B + 0.014, 0.004);
      const two = die(0.024, '#dfe5ee', '#24242e');
      two.position.set(0.008, B + 0.04, 0);
      two.rotation.y = 0.6;
      to.add(one, two);
    } else {
      const band = cylinder(0.022, 0.02, 0.016, BRASS, 0, B + 0.009, 0, 24);
      band.castShadow = true;
      for (let k = 0; k < 6; k++) {
        const [x, z] = [Math.sin((k * Math.PI) / 3) * 0.021, Math.cos((k * Math.PI) / 3) * 0.021];
        mesh(new THREE.ConeGeometry(0.008, 0.022, 8), BRASS, x, B + 0.027, z);
        ball(0.0042, paint(COLOURS[7]!), x, B + 0.04, z);
      }
    }
  });
}
function building(hotel: boolean): THREE.Object3D {
  return group3(({ box, mesh }) => {
    const look = paint(hotel ? '#d5202e' : '#1d9a48', 0.35, 0.05);
    const [w, h, d] = hotel ? [0.07, 0.034, 0.03] : [0.023, 0.02, 0.026];
    box(w, h, d, look, 0, h / 2, 0);
    const roof = new THREE.CylinderGeometry(d * 0.68, d * 0.68, w + 0.004, 3);
    roof.rotateX(Math.PI / 2);
    roof.rotateY(Math.PI / 2);
    const it = mesh(roof, look, 0, h + d * 0.2, 0);
    it.scale.y = 0.62;
  });
}

/** Where each token last stood, and the way it took from there. */
const walks: { at: number; by: number[] }[] = [];
function walk(seat: number, at: number, jailed: boolean): number[] {
  const was = walks[seat];
  if (was?.at === at) return was.by;
  const far = was ? (at - was.at + 40) % 40 : 0;
  // Three back, and the ride to jail, go straight.
  const by = !was || jailed || far === 37 ? [] : Array.from({ length: far - 1 }, (_, k) => (was.at + k + 1) % 40).filter((i) => far < 13 || i % 10 === 0);
  walks[seat] = { at, by };
  return by;
}
const stand = (i: number, seat: number, jailed: boolean): V3 => {
  const [col, row] = [seat % 4, Math.floor(seat / 4)];
  if (i === 10) return jailed ? lotAt(10, 0.02 - (col - 1.5) * -0.032, -0.04 + row * 0.05) : lotAt(10, (col - 1.5) * 0.042, 0.068 + row * 0.02);
  return lotAt(i, ((seat % 2) - 0.5) * 0.06, -0.03 + Math.floor(seat / 2) * 0.034);
};

function things(s: S | null): Thing[] {
  const yaw = sideOf(s);
  const at = (r: number, side: number, y = LEVEL): V3 => {
    const { x, z } = ring(yaw, r, side);
    return [x, y, z];
  };
  const out: Thing[] = [];
  const v = s?.v;
  const shown = v ?? { at: TOKENS.map(() => 0), out: [] as boolean[], jail: [] as number[], dice: [3, 4] as [number, number], thrown: 0, own: [] as number[], houses: [] as number[], owed: [] as boolean[] };
  shown.at.forEach((lot, i) => {
    if (shown.out[i]) return;
    const jailed = !!shown.jail[i];
    const by = s ? walk(i, lot, jailed) : [];
    out.push({ id: `t${i}`, shape: `token:${i}`, at: stand(lot, i, jailed), turn: [0, lotYaw(lot) + Math.PI / 2, 0], by: by.map((k) => stand(k, i, false)), hop: 0.03, wait: 0.7, slow: by.length ? 0.25 + by.length * 0.16 : 0.9, size: 1.12 });
  });
  shown.dice.forEach((d, i) => out.push({ id: `d${shown.thrown} ${i}`, shape: 'die', at: at(0.2 + Math.sin(shown.thrown * 3 + i) * 0.03, 0.03 + i * 0.13, LEVEL + 0.035), turn: dieTurn(d, Math.sin(shown.thrown * 5 + i * 2) * 0.9), from: at(0.7, 0.2, TOP + 0.5), slow: 0.45, wait: i * 0.06 }));
  for (const [deck, way] of [['chest', -1], ['chance', 1]] as const) out.push({ id: deck, shape: deck, at: [way * 0.195, LEVEL + 0.02, way * 0.195], turn: [0, Math.PI / 4, 0] });
  if (!s || !v) return out;
  v.own.forEach((who, i) => {
    if (who < 0) return;
    out.push({ id: `own${i}`, shape: `own:${who}`, at: lotAt(i, 0, CORNER / 2 + 0.018, LEVEL - 0.008), turn: [0, lotYaw(i), 0] });
    if (v.owed[i]) out.push({ id: `owed${i}`, shape: 'owed', at: lotAt(i, 0, 0, LEVEL + 0.003), turn: [0, lotYaw(i), 0] });
    const h = v.houses[i]!;
    for (let k = 0; k < (h === 5 ? 1 : h); k++) out.push({ id: `h${i} ${h === 5 ? 'hotel' : k}`, shape: h === 5 ? 'hotel' : 'house', at: lotAt(i, h === 5 ? 0 : (k - 1.5) * 0.029, -CORNER * 0.385), turn: [0, lotYaw(i), 0], from: at(0, 0, TOP + 0.4) });
  });
  const lot = v.auction?.lot ?? (v.phase === 'buy' ? v.at[v.turn]! : (s.ui.lot as number | undefined));
  if (lot !== undefined) out.push({ id: 'deed', shape: `deed:${lot}:${v.houses[lot]}:${v.owed[lot] ? 1 : 0}`, at: at(0.1, 0.35, LEVEL + 0.17), turn: [s.angle === 'top' ? 0.3 : 0.8, yaw, 0], from: lotAt(lot), slow: 0.35 });
  if (v.card) out.push({ id: `card${v.card.n}`, shape: `drawn:${v.card.deck}:${v.card.text}`, at: at(0.14, -0.29, LEVEL + 0.11), turn: [s.angle === 'top' ? 0.3 : 0.8, yaw, 0], from: [v.card.deck ? -0.2 : 0.2, LEVEL + 0.05, v.card.deck ? -0.2 : 0.2], wait: 1.1, slow: 0.4 });
  if (v.pot) out.push({ id: 'pot', shape: `tag:${money(v.pot)}||#7dff9a|0.18`, at: lotAt(20, 0, 0, LEVEL + 0.08) });
  if (typeof s.ui.over === 'number') out.push({ id: 'over', shape: 'over', at: lotAt(s.ui.over, 0, 0, LEVEL + 0.004), turn: [0, lotYaw(s.ui.over), 0], quick: true });
  v.cash.forEach((cash, i) => {
    if (i === s.seat) return;
    // The names stand close round the board, and none near you: it would be huge, or behind the buttons.
    const chair = around(1.16)(i, s.n);
    const side = chair.x * Math.cos(yaw) - chair.z * Math.sin(yaw);
    const ahead = chair.x * Math.sin(yaw) + chair.z * Math.cos(yaw);
    const p = ring(yaw, Math.max(-0.92, Math.min(ahead, 0.32)), Math.abs(side) < 0.5 ? side : Math.sign(side) * 1.04);
    out.push({ id: `who${i}`, shape: `tag:${s.name(i)}|${v.out[i] ? 'bankrupt' : money(cash)}|${s.turn.includes(i) ? '#ffd23f' : COLOURS[i]}|0.3`, at: [p.x, TOP + 0.14, p.z] });
  });
  return out;
}

// ---- the papers ----------------------------------------------------------------------------------

const wide = (...parts: Part[]): HTMLElement => {
  const el = make('div', 'ct-wide');
  el.append(...parts);
  return el;
};
const row = (...parts: Part[]): HTMLElement => {
  const el = make('div', 'ct-bar');
  el.append(...parts);
  return el;
};
function paper(s: S, lot: number, on: boolean, act: () => void): HTMLElement {
  const it = LOTS[lot]!;
  const el = make('button', `ct-deed${s.v.owed[lot] ? ' owed' : ''}`);
  const band = make('i');
  band.setAttribute('style', `background: ${LOT_COLOURS[it.group!]}`);
  const h = s.v.houses[lot]!;
  el.append(band, make('span', '', it.name), make('small', '', s.v.owed[lot] ? 'mortgaged' : h === 5 ? 'hotel' : h ? `${h} house${h > 1 ? 's' : ''}` : money(it.price!)));
  el.setAttribute('aria-pressed', String(on));
  el.addEventListener('click', act);
  return el;
}
const lotsOf = (s: S, seat: number): number[] => GROUPS.flatMap((g) => g.filter((i) => s.v.own[i] === seat));
function pickLot(s: S, lot: number | undefined): void {
  s.ui.lot = s.ui.lot === lot ? undefined : lot;
  s.again();
}
/** What can be done with a lot of one's own. */
function works(s: S, lot: number): Part[] {
  const { v } = s;
  const seat = s.seat!;
  const it = LOTS[lot]!;
  if (v.own[lot] !== seat) return [make('span', 'ct-note', v.own[lot]! < 0 ? `${it.name}: nobody owns it. It costs ${money(it.price!)}.` : `${it.name} belongs to ${s.name(v.own[lot]!)}${v.owed[lot] ? ' and is mortgaged' : `: rent ${it.group === 9 ? `${rentOf(v, lot, 1)} times the dice` : money(rentOf(v, lot, 0))}`}.`)];
  const out: Part[] = [make('b', '', it.name)];
  const add = (label: string, why: string | null, move: object): void => {
    const b = button('st-btn', label, () => s.play(move));
    b.disabled = !!why;
    if (why) b.title = why;
    out.push(b);
  };
  if (it.house) {
    const why = cannotBuild(v, seat, lot);
    add(`Build ${v.houses[lot] === 4 ? 'a hotel' : 'a house'} (${money(it.house)})`, why, { do: 'build', lot });
    if (v.houses[lot]) add(`Sell ${v.houses[lot] === 5 ? 'the hotel' : 'a house'} (+${money(it.house / 2)})`, cannotSell(v, seat, lot), { do: 'sell', lot });
    else if (why && !v.owed[lot]) out.push(make('span', 'ct-note', why));
  }
  if (v.owed[lot]) add(`Pay it off (${money(redeemCost(lot))})`, v.cash[seat]! < redeemCost(lot) ? 'You cannot afford it.' : null, { do: 'redeem', lot });
  else add(`Mortgage (+${money(it.price! / 2)})`, cannotMortgage(v, seat, lot), { do: 'mortgage', lot });
  return out;
}
const told = (o: Offer): string => [...(o.cash ? [money(o.cash)] : []), ...o.lots.map((i) => LOTS[i]!.name), ...(o.cards ? [`${o.cards} get out of jail free card${o.cards > 1 ? 's' : ''}`] : [])].join(', ') || 'nothing';

interface Draft { to: number; give: Offer; get: Offer }
const empty = (): Offer => ({ cash: 0, lots: [], cards: 0 });
function trading(s: S): HTMLElement {
  const { v } = s;
  const me = s.seat!;
  const others = v.cash.flatMap((_, i) => (i === me || v.out[i] ? [] : [i]));
  const draft = s.ui.draft as Draft;
  const side = (title: string, seat: number, o: Offer): HTMLElement => {
    const el = make('div');
    const cash = make('input');
    Object.assign(cash, { type: 'number', min: '0', max: String(v.cash[seat]), step: '10' });
    cash.setAttribute('value', String(o.cash));
    cash.setAttribute('aria-label', `${title}: money`);
    cash.addEventListener('input', () => void (o.cash = Math.max(0, Math.min(s.v.cash[seat]!, Math.floor(Number(cash.value) || 0)))));
    const deeds = make('div', 'ct-deeds');
    for (const lot of lotsOf(s, seat)) {
      const stuck = GROUPS[LOTS[lot]!.group!]!.some((k) => v.houses[k]);
      if (stuck) continue;
      deeds.append(paper(s, lot, o.lots.includes(lot), () => {
        o.lots = o.lots.includes(lot) ? o.lots.filter((x) => x !== lot) : [...o.lots, lot];
        s.again();
      }));
    }
    el.append(make('b', '', title), row(make('span', '', '$'), cash), deeds);
    const cards = v.free[seat]!.length;
    if (cards) el.append(button('st-btn ct-small', `Get out of jail free: ${o.cards} of ${cards}`, () => {
      o.cards = (o.cards + 1) % (cards + 1);
      s.again();
    }));
    return el;
  };
  const both = make('div', 'ct-trade');
  both.append(side('You give', me, draft.give), side(`${s.name(draft.to)} gives`, draft.to, draft.get));
  return wide(
    row(make('span', '', 'Trade with'), ...others.map((i) => {
      const b = button('st-btn ct-small', s.name(i), () => {
        s.ui.draft = { to: i, give: draft.give, get: empty() };
        s.again();
      });
      b.setAttribute('aria-pressed', String(i === draft.to));
      return b;
    })),
    both,
    row(button('ct-go', 'Offer it', () => {
      s.play({ do: 'offer', to: draft.to, give: draft.give, get: draft.get });
    }), button('st-btn', 'Close', () => {
      s.ui.draft = undefined;
      s.again();
    })),
  );
}
function bar(s: S): Part[] {
  const { v, seat } = s;
  if (seat === null) return [];
  if (s.phase === 'over' || v.out[seat]) return [make('span', 'ct-note', v.out[seat] ? 'You are out of the game. You can go on watching, or get up.' : '')];
  const out: Part[] = [];
  const cash = v.cash[seat]!;
  const acts: Part[] = [];
  const debt = v.debts[0];
  if (v.trade) {
    const { from, to, give, get } = v.trade;
    out.push(make('span', 'ct-card', from === seat ? `You offer ${s.name(to)}: ${told(give)}. You get: ${told(get)}.` : `${s.name(from)} offers ${to === seat ? 'you' : s.name(to)}: ${told(give)}. ${to === seat ? 'You give' : 'In return'}: ${told(get)}.`));
    if (to === seat) acts.push(button('ct-go', 'Accept', () => s.play({ do: 'accept' })), button('st-btn', 'No', () => s.play({ do: 'decline' })));
    else if (from === seat) acts.push(button('st-btn', 'Take it back', () => s.play({ do: 'decline' })));
  } else if (v.auction) {
    const { lot, high, by, turn, left } = v.auction;
    out.push(make('span', '', `Auction: ${LOTS[lot]!.name}. ${by === null ? 'No bids yet.' : `${by === seat ? 'You bid' : `${s.name(by)} bids`} ${money(high)}.`}${left.includes(seat) ? '' : ' You are out of the bidding.'}`));
    if (turn === seat) {
      for (const more of [1, 10, 50, 100]) if (high + more <= cash) acts.push(button(more === 10 ? 'ct-go' : 'st-btn', `Bid ${money(high + more)}`, () => s.play({ do: 'bid', amount: high + more })));
      const own = make('input');
      Object.assign(own, { type: 'number', min: String(high + 1), max: String(cash) });
      own.setAttribute('placeholder', 'Your own');
      own.setAttribute('aria-label', 'Your own bid');
      own.addEventListener('input', () => void (s.ui.bid = Math.floor(Number(own.value) || 0)));
      if (cash > high) acts.push(own, button('st-btn', 'Bid that', () => (s.ui.bid ? s.play({ do: 'bid', amount: s.ui.bid }) : s.tell('Write how much first.'))));
      acts.push(button('st-btn', 'Pass', () => s.play({ do: 'pass' })));
    }
  } else if (debt) {
    if (debt.seat === seat) {
      out.push(make('span', 'ct-card', `You owe ${debt.to === null ? 'the bank' : s.name(debt.to)} ${money(debt.amount)} and have ${money(cash)}. Sell houses or mortgage something below, or trade.`));
      if (cash >= debt.amount) acts.push(button('ct-go', `Pay ${money(debt.amount)}`, () => s.play({ do: 'settle' })));
      acts.push(button('st-btn', s.ui.broke ? 'Yes, I am bankrupt' : 'Declare bankruptcy', () => {
        if (s.ui.broke) return s.play({ do: 'broke' });
        s.ui.broke = true;
        s.again();
      }));
    }
  } else if (v.turn === seat) {
    if (v.phase === 'roll') {
      if (v.jail[seat]) {
        if (v.free[seat]!.length) acts.push(button('ct-go', 'Use your card', () => s.play({ do: 'card' })));
        acts.push(button('st-btn', 'Pay $50', () => s.play({ do: 'pay' })));
      }
      acts.push(button('ct-go', v.jail[seat] ? 'Try for doubles' : v.doubles ? 'Doubles: roll again' : 'Roll the dice', () => s.play({ do: 'roll' })));
    } else if (v.phase === 'buy') {
      const { name, price } = LOTS[v.at[seat]!]!;
      const buy = button('ct-go', `Buy ${name} for ${money(price!)}`, () => s.play({ do: 'buy' }));
      buy.disabled = cash < price!;
      acts.push(buy, button('st-btn', v.rules.auction ? 'No: auction it' : 'No, thanks', () => s.play({ do: 'pass' })));
    } else acts.push(button('ct-go', 'End your turn', () => s.play({ do: 'end' })));
  }
  const mine = lotsOf(s, seat);
  const tools: Part[] = [];
  if (mine.length) tools.push(button('st-btn ct-small', s.ui.deeds ? 'Put your deeds away' : `Your deeds (${mine.length})`, () => {
    s.ui.deeds = !s.ui.deeds;
    s.again();
  }));
  if (!v.trade && !v.auction && !(debt && debt.seat !== seat) && !s.ui.draft) tools.push(button('st-btn ct-small', 'Trade', () => {
    s.ui.draft = { to: v.cash.findIndex((_, i) => i !== seat && !v.out[i]), give: empty(), get: empty() } satisfies Draft;
    s.again();
  }));
  if (acts.length || tools.length) out.push(row(...acts, ...tools));
  if (s.ui.draft && !v.trade && !v.auction) out.push(trading(s));
  else {
    if (s.ui.lot !== undefined && LOTS[s.ui.lot as number]!.price) out.push(row(...works(s, s.ui.lot as number)));
    if (s.ui.deeds || debt?.seat === seat) {
      const deeds = make('div', 'ct-deeds');
      deeds.append(...mine.map((lot) => paper(s, lot, s.ui.lot === lot, () => pickLot(s, lot))));
      out.push(wide(deeds, make('span', 'ct-note', `The bank has ${v.stock[0]} of ${HOUSES} houses and ${v.stock[1]} of ${HOTELS} hotels left.`)));
    }
  }
  return out;
}

export const MONOPOLY_SET: TableSet<View> = {
  kind: 'monopoly',
  build(kit) {
    roundTable(kit, 1.3, '#1b4a34', 8);
    kit.box(SIDE + 0.07, 0.022, SIDE + 0.07, paint('#16241a', 0.5), 0, TOP + 0.012, 0);
    laid(kit, board(), SIDE, SIDE, LEVEL - 0.002, 0, 0, 0.16);
  },
  make(shape) {
    const [what, arg = '0', more = '', last = ''] = shape.split(':');
    switch (what) {
      case 'token': return token(Number(arg));
      case 'die': return die(0.065);
      case 'house': return building(false);
      case 'hotel': return building(true);
      case 'own': return group3(({ box }) => void box(WIDE * 0.84, 0.014, 0.024, paint(COLOURS[Number(arg)]!, 0.35), 0, 0, 0));
      case 'owed': return new THREE.Mesh(new THREE.BoxGeometry(WIDE - 0.006, 0.002, CORNER - 0.006), new THREE.MeshBasicMaterial({ color: '#16101c', transparent: true, opacity: 0.55 }));
      case 'over': return new THREE.Mesh(new THREE.BoxGeometry(WIDE, 0.002, CORNER), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35 }));
      case 'deed': return deed(Number(arg), Number(more), last === '1');
      case 'drawn': return drawn(shape.slice(8), arg === '1');
      case 'chest':
      case 'chance': {
        const look = printed(painted(300, 190, (g) => {
          rounded(g, 0, 0, 300, 190, 0, what === 'chest' ? '#8fc8f4' : '#f6a968');
          icon(g, what, 150, 95, 58);
        }));
        const pack = twoSided(look, look, 0.22, 0.14);
        pack.scale.y = 9;
        return group3(({ to }) => void to.add(pack));
      }
      default: return tag(shape);
    }
  },
  things,
  hit(s, ray) {
    const p = onLevel(ray, LEVEL);
    if (!p || Math.max(Math.abs(p.x), Math.abs(p.z)) > SIDE / 2 || Math.max(Math.abs(p.x), Math.abs(p.z)) < SIDE / 2 - CORNER) return null;
    const lot = LOTS.findIndex((it, i) => {
      if (!it.price) return false;
      const [x, , z] = lotAt(i);
      const flat = Math.floor(i / 10) % 2 === 0;
      return Math.abs(p.x - x) < (flat ? WIDE : CORNER) / 2 && Math.abs(p.z - z) < (flat ? CORNER : WIDE) / 2;
    });
    return lot < 0 ? null : { key: lot, act: () => pickLot(s, lot) };
  },
  bar,
  score: (s, i) => (s.v.out[i] ? 'bankrupt' : s.phase === 'over' ? `worth ${money(s.v.wealth[i]!)}` : money(s.v.cash[i]!)),
  words(s) {
    const last = s.v.log.at(-1) ?? '';
    const turn = s.mine ? 'your turn' : s.turn.length ? `${s.name(s.turn[0]!)} to play` : '';
    return [last, turn].filter(Boolean).join(' · ');
  },
  view(s) {
    const yaw = sideOf(s);
    const points = box3(-SIDE / 2 - 0.02, SIDE / 2 + 0.02, TOP, TOP + 0.04, -SIDE / 2 - 0.02, SIDE / 2 + 0.02);
    return s.angle === 'top' ? fromAbove(yaw, points) : fromSeat(yaw, SIDE / 2 + 0.34, points, 2.2);
  },
  angles: ['top', 'seat'],
  place: around(1.78),
  rules: [
    'Roll and move. Buy what nobody owns yet, or it goes to auction. Whoever lands on your property pays you rent, more with the whole colour and much more with houses.',
    'Own every street of a colour to build, evenly: four houses, then a hotel. Click any property on the board to read its deed; Your deeds lets you build, sell, mortgage and pay off.',
    'Trade lets you offer money, properties and get out of jail free cards to anyone, at any time there is no auction on.',
    'Three doubles in a row send you to jail. Get out by paying $50, with a card, or by rolling doubles; after three tries you have to pay.',
    'If you owe more than you have, sell and mortgage until you can pay, or go bankrupt. The last one left wins, or the richest if you set a number of rounds.',
  ],
  keeps: true,
  sound(before, now) {
    const [a, b] = [before.v, now.v];
    if (b.thrown !== a.thrown) strike(0.6);
    else if (b.out.some((o, i) => o && !a.out[i])) womp();
    else if (b.trade && !a.trade) bell();
    else if (b.own.some((o, i) => o !== a.own[i])) register();
    else if (b.houses.some((h, i) => h > a.houses[i]!)) swivel();
    else clink();
    if (b.card?.n !== a.card?.n) setTimeout(() => deal(1), 1100);
    const { ui } = now;
    ui.broke = false;
    if (b.auction?.high !== a.auction?.high) ui.bid = undefined;
    // An offer that was made is off the desk; so is one that can no longer be.
    const draft = ui.draft as Draft | undefined;
    if (draft && (b.trade || b.out[draft.to])) ui.draft = undefined;
    else if (draft && now.seat !== null) for (const [who, o] of [[now.seat, draft.give], [draft.to, draft.get]] as const) {
      o.lots = o.lots.filter((i) => b.own[i] === who);
      o.cards = Math.min(o.cards, b.free[who]!.length);
    }
  },
};
