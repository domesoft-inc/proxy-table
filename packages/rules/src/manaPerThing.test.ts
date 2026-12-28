// "Add {B} or {G} for each ...": the colour is chosen for each mana, so the mana may be any
// combination of the two (CR 106.4, 608.2d). "Add {B} or {G}." with no count stays one choice.
import { describe, expect, it } from 'vitest';
import { aimAt, playTable, written, type Chooser } from './testing/play.js';
import { placed } from './testing/scenario.js';

const rite = () => written('Test Rite', 'Sorcery', '{2}{B}{G}', 'Destroy all creatures. Add {B} or {G} for each permanent destroyed this way.');
const count = () => written('Test Tally', 'Sorcery', '{G}', 'Add {B} or {G} for each creature you control.');
const bear = (name: string) => placed(written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' }), {});
const pool = (t: ReturnType<typeof playTable>): string => t.sc.state.players[0]!.pool.map((m) => m.type).sort().join('');
const ofFirst = (n: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);

describe('"add {B} or {G} for each"', () => {
  it('one of three black, the rest green', () => {
    const t = playTable({ pools: ['BGCC', ''], hands: [[rite()], []], battlefield: [[bear('A Bear'), bear('B Bear')], [bear('C Bear')]] });
    t.cast(0, 'Test Rite', ofFirst(1));
    expect(pool(t)).toBe('BGG');
  });

  it('nothing counted: nothing asked and no mana', () => {
    const t = playTable({ pools: ['G', ''], hands: [[count()], []] });
    t.cast(0, 'Test Tally');
    expect(t.asked.filter((p) => p.body.k === 'modes' || p.body.k === 'chooseNumber')).toStrictEqual([]);
    expect(pool(t)).toBe('');
  });
});

describe('the count changes while the colours are being chosen', () => {
  it('starts the choice over with the new total', () => {
    const three = () => written('Test Triple', 'Sorcery', '{G}', 'Add {B}, {G}, or {R} for each creature you control.');
    const t = playTable({ pools: ['G', ''], hands: [[three()], []], battlefield: [[bear('A Bear'), bear('B Bear'), bear('C Bear')], []] });
    let answered = 0;
    t.cast(0, 'Test Triple', (p) => {
      if (p.body.k !== 'chooseNumber') return undefined;
      answered += 1;
      if (answered === 1) return { k: 'chooseNumber', n: 2 };
      if (answered === 2) for (const n of ['B Bear', 'C Bear']) t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id(n), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
      return { k: 'chooseNumber', n: 0 };
    });
    expect(t.sc.state.players[0]!.pool).toHaveLength(1);
  });
});
