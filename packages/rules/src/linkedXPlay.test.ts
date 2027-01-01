// The X of a cost another ability of the same card has (CR 701.37c, 702.37f, 702.168e, 107.3): "When
// you cycle this card, create an X/X ...", "When ~ becomes monstrous, ... X ...", "When ~ is turned
// face up, ... X ..."; and an X nothing defines, which stays with the players.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './index.js';
import { countersOf, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const sayX = (x: number, more?: Chooser): Chooser => (p, t) => (p.body.k === 'x' ? { k: 'x', x } : more?.(p, t));
const finch = () => readCard('Test Finch', 'Creature — Bird', '{4}{U}', 'Flying\nCycling {X}{1}{U}\nWhen you cycle this card, create an X/X blue Bird creature token with flying.', '3/3');
const boar = () => readCard('Test Boar', 'Creature — Boar', '{4}{R}', 'Cycling {X}{2}{R}\nWhen you cycle this card, destroy up to X target artifacts.', '3/3');
const hulk = () => readCard('Test Hulk', 'Creature — Giant', '{G}', '{X}{X}{G}: Monstrosity X.\nWhen Test Hulk becomes monstrous, it deals X damage to each opponent.', '1/1');
const mole = () => readCard('Test Mole', 'Creature — Mole', '{4}{G}', 'Morph {X}{G}\nWhen Test Mole is turned face up, you gain X life.', '4/4');
const cycle = (t: PlayTable, name: string): void => {
  const a = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && h.obj === t.sc.id(name));
  t.d.act(0, a?.action as never);
};
const tokens = (t: PlayTable): string[] => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.subtypes.includes('Bird')).map((d) => d.power + '/' + d.toughness);

describe('the X of a linked cost', () => {
  it('cycling: the X paid is the size of the token, and two cyclings keep their own', () => {
    const t = playTable({ hands: [[finch(), { ...finch(), card: { ...finch().card, name: 'Test Finch Two' } }], []], libraries: [Array.from({ length: 5 }, () => basic('Island')), []] });
    cycle(t, 'Test Finch');
    t.settle(sayX(3));
    expect(tokens(t)).toStrictEqual(['3/3']);
    cycle(t, 'Test Finch Two');
    t.settle(sayX(1));
    expect(tokens(t)).toStrictEqual(['3/3', '1/1']);
  });

  it('cycling: up to X targets, as many as were paid for', () => {
    const rocks = ['Rock A', 'Rock B', 'Rock C'].map((n) => written(n, 'Artifact', '{1}', ''));
    const t = playTable({ hands: [[boar()], []], battlefield: [[], rocks], libraries: [[basic('Mountain'), basic('Mountain')], []] });
    const ids = rocks.map((r) => t.sc.id(r.card.name));
    cycle(t, 'Test Boar');
    const seen: number[] = [];
    t.settle(sayX(2, (p) => { if (p.body.k !== 'targets') return undefined; seen.push(p.body.reqs[0]?.max ?? -1); return { k: 'targets', chosen: [[{ obj: ids[0]! }, { obj: ids[2]! }]] }; }));
    expect(seen).toStrictEqual([2]);
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Rock B']);
  });

  it('monstrosity X: the trigger uses the X the ability was paid with', () => {
    const t = playTable({ battlefield: [[hulk()], []] });
    t.activate(0, 'Test Hulk', 0, sayX(4));
    expect([countersOf(t, 'Test Hulk', '+1/+1'), t.life(1)]).toStrictEqual([4, 36]);
    // Already monstrous: nothing happens and nothing triggers.
    t.activate(0, 'Test Hulk', 0, sayX(1));
    expect([countersOf(t, 'Test Hulk', '+1/+1'), t.life(1)]).toStrictEqual([4, 36]);
  });

  it('a morph cost with {X}: the X chosen as it is turned face up', () => {
    const t = playTable({ hands: [[mole()], []] });
    t.cast(0, 'Test Mole', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /face down/.test(x))] } : undefined));
    const up = legalActions(t.sc.state, t.sc.lib, 0).find((h) => /^Turn it face up/.test(h.label));
    t.d.act(0, up?.action as never);
    t.settle(sayX(5));
    expect(t.life(0)).toBe(45);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Mole')).name).toBe('Test Mole');
  });
});

describe('what stays with the players', () => {
  const says = (text: string, pt = '2/2') => readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt }));
  it('an X that no cost of the card has', () => {
    expect(says('Cycling {2}{U}\nWhen you cycle this card, create an X/X blue Bird creature token.').at(-1)).toBe('none');
    expect(says('{2}{G}: Monstrosity 3.\nWhen Test Odd becomes monstrous, it deals X damage to each opponent.').at(-1)).toBe('none');
    expect(says('Morph {2}{G}\nWhen Test Odd is turned face up, you gain X life.').at(-1)).toBe('none');
    // The X of another kind of cost is not the one meant (CR 107.3k).
    expect(says('{X}{G}: Test Odd gets +X/+0 until end of turn.\nCycling {2}\nWhen you cycle this card, you gain X life.').at(-1)).toBe('none');
    expect(says('Cycling {X}{U}\nWhen Test Odd dies, you gain X life.').at(-1)).toBe('none');
    expect(says('Cycling {X}{U}\nWhenever you cycle a card, you gain X life.').at(-1)).toBe('none');
  });
  it('and the neighbours read as before', () => {
    expect(says('Cycling {X}{U}\nWhen you cycle this card, you gain 2 life.')).not.toContain('none');
    expect(says('Cycling {2}\nWhen you cycle this card, you gain X life, where X is the number of cards in your hand.')).not.toContain('none');
    expect(says('Morph {2}{G}\nWhen Test Odd is turned face up, draw a card.')).not.toContain('none');
  });
});
