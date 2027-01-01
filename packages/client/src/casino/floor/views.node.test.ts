// Where your eyes go at the tables, and that nothing else in the app styles what is written there.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LuminosityHighPassShader } from 'three/examples/jsm/shaders/LuminosityHighPassShader.js';
import type { Seen } from '../tables/set.js';
import { UNO_SET } from '../tables/uno.js';
import { Peek } from './peek.js';
import { corners, seated, type Played, type View } from './play.js';

/** Where a point falls in the picture: -1 to 1 both ways. */
function seen(view: View, p: THREE.Vector3, aspect: number): THREE.Vector3 {
  const camera = new THREE.PerspectiveCamera(view.fov, aspect, 0.01, 100);
  camera.position.copy(view.from);
  camera.lookAt(view.to);
  camera.updateMatrixWorld();
  return p.clone().project(camera);
}

describe('the view from a chair', () => {
  const board = corners(-0.5, 0.5, 0.8, 0.9, -0.5, 0.5);
  for (const aspect of [16 / 9, 4 / 3, 21 / 9]) for (const below of [0.15, 0.3]) it(`takes in the whole board, above the words (${aspect.toFixed(2)}, ${below})`, () => {
    const view = seated(new THREE.Vector3(0, 1.78, 1), board, aspect, below);
    for (const p of board) {
      const at = seen(view, p, aspect);
      expect(Math.abs(at.x)).toBeLessThan(1);
      expect(at.y).toBeLessThan(1);
      expect(at.y).toBeGreaterThan(-1 + 2 * below - 0.02);
    }
  });
  it('looks straight at the board, whoever sits beside it', () => {
    const view = seated(new THREE.Vector3(0, 1.78, 1), [...board, new THREE.Vector3(1.2, 1, 0)], 16 / 9, 0.2, board);
    expect(view.to.x).toBeCloseTo(0);
    expect(seen(view, new THREE.Vector3(1.2, 1, 0), 16 / 9).x).toBeLessThan(1);
  });
});

describe('turning the view', () => {
  const view: View = { from: new THREE.Vector3(0, 2, 2), to: new THREE.Vector3(0, 1, 0.1) };
  const drag = (peek: Peek, game: Played, by: number): void => {
    peek.press({ button: 2 } as PointerEvent, game);
    for (let i = 0; i < 10; i++) peek.move({ movementX: by / 10, movementY: 0 } as PointerEvent, game);
    peek.release();
  };
  it('goes all the way round a tower and stays there', () => {
    const peek = new Peek();
    const game = { orbit: true } as Played;
    drag(peek, game, 1200);
    expect(Math.abs(peek.yaw)).toBeGreaterThan(Math.PI * 2);
    peek.settle(1, game);
    const turned = peek.turn(view, true);
    expect(Math.hypot(turned.from.x, turned.from.z)).toBeCloseTo(2);
    expect(Math.hypot(turned.to.x, turned.to.z)).toBeCloseTo(0.1);
  });
  it('comes back at any other table', () => {
    const peek = new Peek();
    const game = {} as Played;
    drag(peek, game, 300);
    expect(peek.turn(view)).not.toBe(view);
    for (let i = 0; i < 60; i++) peek.settle(0.05, game);
    expect(peek.turn(view)).toBe(view);
  });
});

it('no other stylesheet reaches the panel of the tables', () => {
  const root = join(import.meta.dirname, '../..');
  const classes = (css: string): Set<string> => new Set(css.replace(/\/\*.*?\*\//gs, '').match(/\.ct(?:-[a-z0-9-]+)?(?![\w-])/g));
  const own = classes(readFileSync(join(root, 'casino/tables/tables.css'), 'utf8'));
  expect(own.size).toBeGreaterThan(3);
  for (const file of readdirSync(root, { recursive: true }).map(String)) {
    if (!file.endsWith('.css') || file.endsWith('tables.css')) continue;
    expect([...classes(readFileSync(join(root, file), 'utf8'))].filter((c) => own.has(c)), file).toEqual([]);
  }
});

it('the glow effect still has the limit that floor.ts lowers', () => {
  // Otherwise a lamp mirrored in polished metal floods the picture again, and nothing says so.
  expect(LuminosityHighPassShader.fragmentShader.split('65504.0')).toHaveLength(2);
});

it('the test buttons take clicks over a machine with a screen of its own', () => {
  const css = readFileSync(join(import.meta.dirname, 'floor.css'), 'utf8');
  expect(css).toMatch(/\.cs-3d-flat \.cs-test \{ pointer-events: auto; \}/);
});

describe('whose turn it is at Uno', () => {
  const state = (turn: number): Seen => ({
    v: { turn, way: 1, owed: 0, drew: null, silent: null, calls: [], scores: [0, 0, 0], colour: 0, hand: [1, 2], counts: [2, 3, 4], top: [5], deck: 20, doubt: null, can: [] },
    seat: 0, n: 3, phase: 'playing', turn: [turn], chairs: [], winners: null, mine: turn === 0, angle: 'seat', turned: 0, ui: {}, name: (i) => `P${i}`, play: () => {}, again: () => {}, tell: () => {},
  });
  it('another’s name glows under an arrow', () => {
    const things = UNO_SET.things(state(2));
    expect(things.filter((t) => t.shape.endsWith('|now')).map((t) => t.id)).toEqual(['n2']);
    expect(things.some((t) => t.id === 'turn')).toBe(true);
  });
  it('no arrow stands in the way on your own', () => {
    expect(UNO_SET.things(state(0)).some((t) => t.id === 'turn' || t.shape.endsWith('|now'))).toBe(false);
  });
});
