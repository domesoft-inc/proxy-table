// An operation done with the mouse, from the chart to the money, as the table hands it on.
import { OPERATION, type OperationState } from '@proxytable/shared/tables';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { STEPS, wayOf, type Grip } from './cuts.js';
import { OPERATION_SET } from './operation.js';
import type { Seen } from './set.js';

vi.mock('../sound.js');

function sat(what: number): { s: Seen<OperationState>; state: OperationState; moves: any[] } {
  const state = Object.assign(OPERATION.deal(2, { level: 2 }, () => 0.5), { turn: 0, offer: [what] });
  const moves: any[] = [];
  const s = { seat: 0, n: 2, phase: 'playing', winners: null, angle: 'seat', turned: 0, ui: {}, name: (i: number) => `P${i}`, again: () => {}, tell: () => {} } as unknown as Seen<OperationState>;
  const see = (): void => void Object.assign(s, { v: structuredClone(OPERATION.see(state, 0)), turn: [state.turn], mine: state.turn === 0 });
  s.play = (m) => {
    moves.push(m);
    expect(OPERATION.play(state, 0, m, () => 0.5)).toBeUndefined();
    see();
  };
  see();
  return { s, state, moves };
}
/** A line of sight straight onto where something lies. */
const sight = (at: readonly number[]): THREE.Ray => {
  const way = new THREE.Vector3(0, -Math.cos(1.12), -Math.sin(1.12));
  return new THREE.Ray(new THREE.Vector3(at[0], at[1], at[2]).addScaledVector(way, -1), way);
};
const thing = (s: Seen<OperationState>, id: string) => OPERATION_SET.things(s).find((t) => t.id === id);

it('draws a part out with the mouse, tells the others how far it is, and is paid', () => {
  const { s, state, moves } = sat(1);
  OPERATION_SET.things(s).find((t) => t.press)!.press!();
  expect(state.card).toBe(1);
  OPERATION_SET.frame!(s, 0.016);
  const start = thing(s, 'token')!.at;
  expect(OPERATION_SET.hit!(s, sight(start))).not.toBeNull();
  OPERATION_SET.hand!(s, sight(start), 'down');
  const grip = s.ui.grip as Grip;
  expect(grip.held).toBe(true);
  const way = wayOf(1);
  // From the plate's own measures to the table's: half a metre for each.
  const on = (k: number): number[] => {
    const [a, b] = [way[0]!, way[Math.min(STEPS, k)]!];
    return [start[0] + (b.x - a.x) * 0.5, start[1] - (b.y - a.y) * 0.5 * Math.sin(1.12), start[2] + (b.y - a.y) * 0.5 * Math.cos(1.12)];
  };
  for (let k = 0; k < 900 && state.card !== null; k++) {
    OPERATION_SET.hand!(s, sight(on(Math.round(k / 2))), 'move');
    OPERATION_SET.frame!(s, 0.016);
  }
  expect(moves.at(-1)).toEqual({ do: 'out', fast: true });
  expect(moves.filter((m) => m.do === 'at').length).toBeGreaterThan(8);
  expect(state.cash).toEqual([150, 0]);
});
it('ends the operation at the second touch, and says so only once', () => {
  const { s, state, moves } = sat(4);
  s.play({ do: 'pick', what: 4 });
  for (let k = 0; k < 400 && state.card !== null; k++) {
    OPERATION_SET.frame!(s, 0.016);
    if (!s.mine) break;
    const at = thing(s, 'token')!.at;
    OPERATION_SET.hand!(s, sight(at), 'down');
    OPERATION_SET.hand!(s, sight([at[0], at[1] - 0.3, at[2] + 0.15]), 'move');
  }
  expect(moves.filter((m) => m.do === 'touch')).toHaveLength(2);
  expect(state).toMatchObject({ double: 4, turn: 1, cash: [0, 0] });
});
