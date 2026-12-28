// A card whose name begins with a creature type still speaks of that type, not of itself (CR 201.5).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { aimAt, playTable, written } from './testing/play.js';
import { placed } from './testing/scenario.js';

const keeper = () => written('Squirrel Keeper', 'Creature — Squirrel', '{2}{G}', 'Other Squirrels you control get +1/+1.', { pt: '2/2' });
const den = () => written('Turtle Den', 'Land', '', "{3}, {T}: Target Ninja or Turtle can't be blocked this turn.");
const creature = (name: string, type: string) => written(name, 'Creature — ' + type, '{G}', '', { pt: '1/1' });

describe('a card named for a creature type', () => {
  it('"Other Squirrels" is the kind, on a card named Squirrel Keeper', () => {
    expect(keeper().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ battlefield: [[placed(keeper(), {}), creature('Acorn', 'Squirrel'), creature('Rat Pal', 'Rat')], []] });
    const power = (name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
    expect([power('Acorn'), power('Rat Pal'), power('Squirrel Keeper')]).toStrictEqual([2, 1, 2]);
  });

  it('"Target Ninja or Turtle" on a card named Turtle Den', () => {
    expect(den().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const t = playTable({ battlefield: [[den(), creature('Shell', 'Turtle'), creature('Sneak', 'Ninja')], []] });
    const offered: string[] = [];
    t.activate(0, 'Turtle Den', 0, (p, tt) => {
      if (p.body.k === 'targets') offered.push(...p.body.legal[0]!.flatMap((c) => ('obj' in c ? tt.names([c.obj]) : [])).sort());
      return aimAt(['Shell'])(p, tt);
    });
    expect(offered).toStrictEqual(['Shell', 'Sneak']);
  });
});
