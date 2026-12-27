// A window scrolled with the wheel moves under a mouse that has not: watchers must still be told
// what it is over now.
import { describe, expect, it } from 'vitest';
import { stillMouse } from './watchShare.js';

describe('a mouse held still', () => {
  it('is looked at again where it is, over whatever has come under it', () => {
    let under = 'card 91';
    const said: [unknown, number, number][] = [];
    const doc = { elementFromPoint: () => under as unknown as Element };
    const mouse = stillMouse(doc, (target, x, y) => said.push([target, x, y]));

    mouse.again();
    expect(said).toEqual([]); // never moved: nothing to say

    mouse.at(40, 60);
    under = 'card 92';
    mouse.again();
    expect(said).toEqual([['card 92', 40, 60]]);

    mouse.left();
    mouse.again();
    expect(said).toHaveLength(1); // out of the window
  });
});
