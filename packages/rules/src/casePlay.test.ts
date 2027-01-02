// Cases (CR 720, 702.169) from card text to the table.
import { describe, expect, it } from 'vitest';
import { apply } from './engine.js';
import { countNamed, fight, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 20 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const lands = (n: number) => Array.from({ length: n }, () => basic('Plains'));
const file = (solve: string, solved: string) => readCard('Test File', 'Enchantment — Case', '{1}', 'When this Case enters, you gain 1 life.\nTo solve — ' + solve + ' (If unsolved, solve at the beginning of your end step.)\nSolved — ' + solved);
const marks = (t: PlayTable) => viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.rules?.name === 'Test File')?.rules?.marks ?? [];
const size = (t: PlayTable, name: string) => viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.rules?.name === name)?.rules?.pt;
const toEnd = (t: PlayTable) => { t.d.run((s) => s.turn.active === 1, 300); };

describe('a Case', () => {
  it('is solved at its controller\'s end step while the condition holds, once', () => {
    const t = playTable({ battlefield: [[file('You control three or more lands.', 'Creatures you control get +1/+0.'), creature('Test Ox', '{1}', 2, 2), ...lands(3)]], libraries: [woods, woods] });
    expect([marks(t), size(t, 'Test Ox')]).toStrictEqual([[], [2, 2]]);
    toEnd(t);
    expect([marks(t), size(t, 'Test Ox')]).toStrictEqual([['solved'], [3, 2]]);
    const before = t.sc.state.eventSeq;
    t.d.run((s) => s.turn.active === 1 && s.turn.number > 2, 600);
    expect(t.sc.state.events.filter((e) => e.seq > before && e.e.k === 'note' && e.e.text.includes('solved'))).toHaveLength(0);
  });
  it('stays unsolved while the condition does not hold, also when it fails before the ability resolves (CR 603.4)', () => {
    const t = playTable({ battlefield: [[file('You control three or more lands.', 'Creatures you control get +1/+0.'), ...lands(2)]], libraries: [woods, woods] });
    toEnd(t);
    expect(marks(t)).toStrictEqual([]);
    const u = playTable({ battlefield: [[file('You control three or more lands.', 'Creatures you control get +1/+0.'), ...lands(2), basic('Swamp', 'Test Marsh')]], libraries: [woods, woods] });
    u.d.run((s) => s.turn.step === 'end' && s.zones.stack.length === 1, 300);
    u.d.act(0, { t: 'fix', op: { op: 'move', obj: u.sc.id('Test Marsh'), to: 'graveyard', pos: 'top', controller: null, tapped: false } } as never);
    toEnd(u);
    expect(marks(u)).toStrictEqual([]);
  });
  it('its solved abilities: a trigger and an activated ability only once it is solved; a fix solves it too', () => {
    const t = playTable({ battlefield: [[file('You have no cards in hand.', 'Sacrifice this Case: Create a 1/1 white Bird creature token with flying.')]], hands: [[basic('Forest')]], libraries: [woods, woods] });
    const can = () => viewFor(t.sc.state, t.sc.lib, 0).myActions.some((a) => a.action.t === 'activate');
    expect(can()).toBe(false);
    t.d.act(0, { t: 'fix', op: { op: 'mark', obj: t.sc.id('Test File'), as: 'solved', on: true } });
    expect([can(), marks(t)]).toStrictEqual([true, ['solved']]);
    t.d.act(0, { t: 'fix', op: { op: 'mark', obj: t.sc.id('Test File'), as: 'solved', on: false } });
    expect(can()).toBe(false);
    expect(apply(t.sc.state, t.sc.lib, 0, { t: 'fix', op: { op: 'mark', obj: t.sc.id('Test File'), as: 'lucky' as never, on: true } }, t.sc.state.v).ok).toBe(false);
    t.d.act(0, { t: 'fix', op: { op: 'mark', obj: t.sc.id('Test File'), as: 'solved', on: true } });
    const act = viewFor(t.sc.state, t.sc.lib, 0).myActions.find((a) => a.action.t === 'activate')?.action;
    t.activate(0, 'Test File', act?.t === 'activate' ? act.ability : -1);
    expect(countNamed(t, 'Bird')).toBe(1);
  });
  it('conditions about the turn: creatures that attacked, creature cards put into graveyards from anywhere', () => {
    const cows = ['A', 'B', 'C'].map((n) => creature('Test Cow ' + n, '{1}', 2, 2));
    const t = playTable({ battlefield: [[file('Three or more creatures attacked this turn.', 'Creatures you control get +1/+0.'), ...cows]], libraries: [woods, woods] });
    fight(t, cows.map((c) => [c.card.name, 1]));
    toEnd(t);
    expect(marks(t)).toStrictEqual(['solved']);
    const bury = (n: number) => {
      const u = playTable({ battlefield: [[file('Three or more creature cards were put into graveyards from anywhere this turn.', 'Creatures you control get +1/+0.')]], hands: [[readCard('Test Grinder', 'Sorcery', '{0}', 'Mill three cards.')]], libraries: [[...cows.slice(0, n), ...woods], woods] });
      u.cast(0, 'Test Grinder');
      toEnd(u);
      return marks(u);
    };
    expect([bury(3), bury(2)]).toStrictEqual([['solved'], []]);
  });
  it('is read whole or not at all', () => {
    const all = (text: string) => readings(written('Test File', 'Enchantment — Case', '{1}', text));
    expect(all('To solve — There are five colors among permanents you control.')).toStrictEqual(['understood']);
    expect(all('Solved — Whenever you cast an instant or sorcery spell, draw a card.')).toStrictEqual(['understood']);
    expect(all('To solve — You have told a good story.')).not.toContain('understood');
    expect(all('To solve — Draw a card.')).not.toContain('understood');
    expect(all('Solved — You feel clever.')).not.toContain('understood');
  });
});
