// How a horse race runs, from its number and its winner alone: everyone who watches sees the same one.
import { HORSES } from '@proxytable/shared';

/** When the winner is past the post, and when the last of them surely is. */
export const POST_S = 15;
export const DONE_S = 19;

const mixed = (seed: number, i: number): number => {
  const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** How far along each is after `t` seconds: 0 at the gate, 1 at the post. */
export function gallop(seed: number, winner: number, t: number): number[] {
  return HORSES.map((_, i) => {
    const ends = i === winner ? POST_S : POST_S + 0.25 + mixed(seed, i) * 2.6;
    const x = Math.max(0, t) / ends;
    if (x >= 1) return 1 + (x - 1) * 0.8;
    // Each has its good and bad stretches, which come to nothing by the post.
    const mood = Math.sin(x * 7 + mixed(seed, i + 20) * 6.3) * 0.6 + Math.sin(x * 15 + mixed(seed, i + 40) * 6.3) * 0.25;
    return Math.max(0, x + mood * 0.42 * x * (1 - x));
  });
}
