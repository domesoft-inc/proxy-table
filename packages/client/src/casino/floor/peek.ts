// Turning the view at a machine: the right button, held, swings you round what you play at. Let go, the
// view comes back, unless the game is one to be walked round (`orbit`): then it stays, and the wheel
// brings you nearer.
import * as THREE from 'three';
import type { Played, View } from './play.js';

/** How little the mouse may move in a click. */
const CLICK = 6;
const MOST = { yaw: 1.25, pitch: 0.9 };
const ROUND = { high: -1.1, low: 0.3 };
const UP = new THREE.Vector3(0, 1, 0);
const within = (v: number, least: number, most: number): number => Math.min(most, Math.max(least, v));

export class Peek {
  yaw = 0;
  private pitch = 0;
  private near = 1;
  private at: { down: PointerEvent; moved: number } | null = null;

  /** Whether the button is held. */
  get held(): boolean {
    return this.at !== null;
  }
  /** The button went down; whether the view is what it turns. */
  press(e: PointerEvent, game: Played): boolean {
    if (e.button !== 2 || game.turns?.()) return false;
    this.at = { down: e, moved: 0 };
    return true;
  }
  /** Whether the mouse turned the view rather than pointed. */
  move(e: PointerEvent, game: Played): boolean {
    if (!this.at) return false;
    this.at.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
    if (this.at.moved <= CLICK) return true;
    const pace = game.orbit ? 0.007 : 0.003;
    const [yaw, pitch] = [this.yaw - e.movementX * pace, this.pitch - e.movementY * pace];
    this.yaw = game.orbit ? yaw : within(yaw, -MOST.yaw, MOST.yaw);
    this.pitch = game.orbit ? within(pitch, ROUND.high, ROUND.low) : within(pitch, -MOST.pitch, MOST.pitch);
    return true;
  }
  /** A button went up: the press it began with, if the mouse never moved and it was the game's after all. */
  release(): { click: PointerEvent | null } | null {
    const was = this.at;
    this.at = null;
    return was && { click: was.moved > CLICK ? null : was.down };
  }
  wheel(e: WheelEvent): void {
    this.near = within(this.near * Math.exp(e.deltaY * 0.001), 0.45, 1.3);
  }
  drop(): void {
    this.at = null;
  }
  reset(): void {
    this.at = null;
    this.yaw = this.pitch = 0;
    this.near = 1;
  }
  /** The view as it is turned now: round the middle of what you see, as if you turned the table. What you walk round stands in the middle of its place. */
  turn(view: View, orbit = false): View {
    if (!this.yaw && !this.pitch && this.near === 1) return view;
    const up = (view.up ?? UP).clone();
    const arm = view.from.clone().sub(view.to).multiplyScalar(this.near);
    const across = up.clone().cross(arm).normalize();
    const swing = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw).multiply(new THREE.Quaternion().setFromAxisAngle(across, this.pitch));
    const to = orbit ? view.to.clone().applyAxisAngle(UP, this.yaw) : view.to;
    return { ...view, to, from: arm.applyQuaternion(swing).add(to), up: up.applyQuaternion(swing) };
  }
  /** Every frame: let go, the view comes back. */
  settle(dt: number, game: Played): void {
    if (this.at || game.orbit) return;
    for (const way of ['yaw', 'pitch'] as const) this[way] = Math.abs(this[way]) < 0.002 ? 0 : this[way] * Math.exp(-dt * 8);
  }
}
