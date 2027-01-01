// "The first activated ability of an artifact you activate each turn costs {2} less to activate" and "the first spell you
// cast with {X} in its mana cost each turn costs {1} less to cast for each ..." (CR 601.2f, 602.2b, 605.3).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { playedWhole, readCard, readings, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { reducedActivation } from './costs.js';

const lord = readCard('Test Maker', 'Planeswalker — Maker', '{2}{U}{U}', 'The first activated ability of an artifact you activate each turn costs {2} less to activate.');
const well = (name = 'Test Well'): CardSpec => readCard(name, 'Artifact', '{2}', '{3}: You gain 1 life.');
const ring = readCard('Test Ring', 'Artifact', '{1}', '{T}: Add {C}{C}.');
const bird = readCard('Test Bird', 'Creature — Bird', '{1}', '{3}: You gain 1 life.', '1/1');
const grove = readCard('Test Grove', 'Land', '', '{T}: Add {C}.');
const pool = (t: PlayTable, seat = 0): number => t.sc.state.players[seat]!.pool.length;
const spends = (t: PlayTable, name: string, seat: 0 | 1 = 0): number => { const had = pool(t, seat); t.activate(seat, name, 0); return had - pool(t, seat); };
const keep = (...cards: CardSpec[]): PlayTable => { const t = playedWhole({ battlefield: [[lord, ...cards], []], pools: ['CCCCCCCCCCCC', 'CCCCCC'] }); t.sc.find('Test Maker').counters.loyalty = 4; return t; };

describe('the first activated ability of an artifact', () => {
  it('only the first, whichever artifact it is of; a creature neither gains by it nor uses it up', () => {
    const t = keep(well(), well('Test Spring'), bird);
    expect([spends(t, 'Test Bird'), spends(t, 'Test Well'), spends(t, 'Test Spring'), spends(t, 'Test Well')]).toEqual([3, 1, 3, 3]);
  });
  it('a mana ability of an artifact is one, of a land it is not (CR 605.1a)', () => {
    const t = keep(well(), ring, grove);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Grove'), ability: 0, choice: null });
    expect(reducedActivation(t.sc.state, t.sc.lib, 0, t.sc.id('Test Well'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Well')).abilities[0]!.ir as never).mana).toEqual([{ kind: 'generic', n: 1 }]);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Ring'), ability: 0, choice: null });
    expect(spends(t, 'Test Well')).toBe(3);
  });
  it('one paid for with the mana of an artifact keeps what was taken off (CR 601.2f before 601.2g)', () => {
    const t = playedWhole({ battlefield: [[lord, well(), ring], []], pools: ['', ''] });
    t.sc.find('Test Maker').counters.loyalty = 4;
    t.activate(0, 'Test Well', 0);
    expect([t.life(0), t.sc.find('Test Ring').status.tapped]).toEqual([41, true]);
  });
  it('not for another player', () => {
    const t = playedWhole({ turn: { active: 1, priority: 1 }, battlefield: [[lord], [well()]], pools: ['', 'CCCCCC'] });
    t.sc.find('Test Maker').counters.loyalty = 4;
    expect(spends(t, 'Test Well', 1)).toBe(3);
  });
});

describe('the first spell with {X} in its mana cost', () => {
  const sage = readCard('Test Analyst', 'Creature — Human', '{1}', 'The first spell you cast with {X} in its mana cost each turn costs {1} less to cast for each +1/+1 counter on ~.', '1/1');
  const surge = (name: string): CardSpec => readCard(name, 'Sorcery', '{X}{U}', 'You gain X life.');
  const plain = readCard('Test Plain', 'Sorcery', '{3}', 'You gain 1 life.');
  it('once, and a spell without one neither gains by it nor uses it up', () => {
    const t = playedWhole({ hands: [[plain, surge('Test Surge'), surge('Test Swell')], []], battlefield: [[sage], []], pools: ['U'.repeat(20), ''] });
    t.sc.find('Test Analyst').counters['+1/+1'] = 2;
    const cast = (name: string): number => { const had = pool(t); t.cast(0, name, (p) => (p.body.k === 'x' ? { k: 'x', x: 4 } : undefined)); return had - pool(t); };
    expect([cast('Test Plain'), cast('Test Surge'), cast('Test Swell')]).toEqual([3, 3, 5]);
    expect(t.life(0)).toBe(49);
  });
});

it.each(['The second activated ability of an artifact you activate each turn costs {2} less to activate.', 'The first activated ability of an artifact you activate each turn costs {U} less to activate.', 'The first spell you cast with {X} in its text box each turn costs {1} less to cast.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Artifact', '{1}', text))).not.toContain('understood');
});
