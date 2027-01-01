// Storied and the enduring story it gives (CR 702.195), from card text to the table.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { ENDURING_STORY } from './blessing.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard, readings, written } from './testing/play.js';
import { viewFor } from './view.js';

const teller = readCard('Test Teller', 'Legendary Creature — Dwarf', '{G}', 'Storied (If you control three or more artifacts, legendaries, and/or Sagas, you have an enduring story for the rest of the game.)\nAs long as you have an enduring story, creatures you control get +1/+1.', '2/2');
const sleeper = readCard('Test Sleeper', 'Creature — Dwarf', '{G}', "This creature doesn't untap during your untap step unless you have an enduring story.", '4/4');
const cup = readCard('Test Cup', 'Artifact', '{1}', '');
const relic = readCard('Test Relic', 'Legendary Artifact', '{1}', '');
const pebble = basic('Forest', 'Test Pebble');
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: [[basic('Forest', 'Test Spare')], [basic('Forest', 'Test Spare 2')]], ...opts });
const told = (t: PlayTable): boolean[] => t.sc.state.players.map((p) => (p.designations ?? []).includes(ENDURING_STORY));
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const settle = (t: PlayTable): void => { t.d.act(0, { t: 'fix', op: { op: 'addMana', seat: 0, mana: ['C'] } }); t.settle(); };

describe('Storied (CR 702.195)', () => {
  it('gives an enduring story with the third artifact, Saga or legendary permanent, for the rest of the game', () => {
    const t = table({ battlefield: [[teller, relic, pebble], [cup, readCard('Test Cup 2', 'Artifact', '{1}', ''), readCard('Test Cup 3', 'Artifact', '{1}', '')]], hands: [[cup]] });
    settle(t);
    // A legendary artifact is one permanent, and the other player has nothing with storied.
    expect([told(t), size(t, 'Test Teller')]).toStrictEqual([[false, false], [2, 2]]);
    const mine = t.sc.state.zones.hand[0]?.[0] as string;
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: mine, to: 'battlefield', pos: 'top', controller: 0, tapped: false } });
    settle(t);
    expect([told(t), size(t, 'Test Teller')]).toStrictEqual([[true, false], [3, 3]]);
    expect(viewFor(t.sc.state, t.sc.lib, 1).players.map((p) => p.story)).toStrictEqual([true, undefined]);
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Relic'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    settle(t);
    expect(told(t)).toStrictEqual([true, false]);
  });
  it('without storied nobody has one, and a fix gives and takes it', () => {
    const t = table({ battlefield: [[relic, cup, sleeper, readCard('Test Cup 2', 'Artifact', '{1}', '')], []] });
    settle(t);
    expect(told(t)).toStrictEqual([false, false]);
    t.d.act(1, { t: 'fix', op: { op: 'story', seat: 0, has: true } });
    expect(told(t)).toStrictEqual([true, false]);
    t.d.act(1, { t: 'fix', op: { op: 'story', seat: 0, has: false } });
    expect(told(t)).toStrictEqual([false, false]);
  });
  it("what doesn't untap unless its controller has an enduring story", () => {
    for (const has of [false, true]) {
      const t = table({ players: 2, battlefield: [[], [sleeper]] });
      t.sc.find('Test Sleeper').status.tapped = true;
      if (has) t.d.act(0, { t: 'fix', op: { op: 'story', seat: 1, has: true } });
      t.d.act(0, { t: 'fix', op: { op: 'setStep', step: 'end', active: 0 } });
      for (let i = 0; i < 12 && t.sc.state.turn.active === 0; i++) t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
      expect([t.sc.state.turn.active, t.sc.find('Test Sleeper').status.tapped]).toStrictEqual([1, !has]);
    }
  });
  it('is a keyword by itself, and other stories are not read', () => {
    expect(readings(teller)).toStrictEqual(['understood', 'understood']);
    expect(readings(written('Test Odd', 'Creature — Dwarf', '{G}', 'As long as you have a long story, creatures you control get +1/+1.', { pt: '1/1' }))).not.toContain('understood');
  });
});
