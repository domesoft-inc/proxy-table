// "Each Merfolk creature you control explores", "it explores X times", "it explores, then it explores again" (CR 701.44).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{X}{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const idea = (name: string) => readCard(name, 'Sorcery', '{U}', 'Draw a card.');
const fish = (name: string) => readCard(name, 'Creature — Merfolk', '{U}', '', '1/1');
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const plus = (t: PlayTable, name: string): number => countersOf(t, name);

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature enters, it explores, then it explores again.', 'When ~ enters, it explores, then it explores again.'],
    ['When this creature enters, it explores X times.', 'When ~ enters, it explores X times.'],
    ['When this creature enters, each Merfolk creature you control explores.', 'When ~ enters, for each Merfolk creature you control, it explores.'],
    ['When this creature enters, each creature explores.', 'by hand'],
    ['When this creature enters, it explores again.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it('twice for the target of one mode, the second look at the next card', () => {
    const edge = readCard('Test Edge', 'Sorcery', '{G}', 'Choose one —\n• Draw a card.\n• Target creature you control explores, then it explores again.');
    const t = playTable({ hands: [[edge], []], battlefield: [[fish('Test Koi')], []], libraries: [[basic('Forest'), idea('Test Idea'), idea('Test Deep')], []] });
    t.cast(0, 'Test Edge', both((p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined), aimAt(['Test Koi']), say(true)));
    expect([t.names(t.sc.state.zones.hand[0]!), plus(t, 'Test Koi'), t.names(t.sc.state.zones.graveyard[0]!).sort(), byHand(t)]).toEqual([['Forest'], 1, ['Test Edge', 'Test Idea'], 0]);
  });
  it('X times, X from the spell it was', () => {
    const scout = readCard('Test Scout', 'Creature — Merfolk', '{X}{G}', 'When this creature enters, it explores X times.', '1/1');
    const go = (n: number): [number, number, number] => {
      const t = playTable({ hands: [[scout], []], libraries: [[idea('Test A'), idea('Test B'), idea('Test C'), idea('Test D')], []] });
      t.cast(0, 'Test Scout', both(x(n), say(true)));
      return [plus(t, 'Test Scout'), t.sc.state.zones.library[0]!.length, byHand(t)];
    };
    expect([go(3), go(0)]).toEqual([[3, 1, 0], [0, 4, 0]]);
  });
  it('each of the group, and nobody else', () => {
    const lord = readCard('Test Lord', 'Creature — Merfolk', '{G}', 'When this creature enters, each Merfolk creature you control explores.', '2/2');
    const t = playTable({ hands: [[lord], []], battlefield: [[fish('Test Koi'), readCard('Test Bear', 'Creature — Bear', '{1}', '', '2/2')], [fish('Test Eel')]], libraries: [[idea('Test A'), idea('Test B'), idea('Test C')], []] });
    t.cast(0, 'Test Lord', say(true));
    expect([plus(t, 'Test Lord'), plus(t, 'Test Koi'), plus(t, 'Test Bear'), plus(t, 'Test Eel'), t.sc.state.zones.library[0]!.length, byHand(t)]).toEqual([1, 1, 0, 0, 1, 0]);
  });
  it('one that crewed the Vehicle', () => {
    const boat = readCard('Test Boat', 'Artifact — Vehicle', '{1}', 'Whenever this Vehicle attacks, target creature that crewed it this turn explores.\nCrew 1', '3/3');
    const t = playTable({ battlefield: [[boat, fish('Test Koi'), fish('Test Eel')], []], libraries: [[idea('Test A')], []] });
    const at = chars(t.sc.state, t.sc.lib, t.sc.id('Test Boat')).abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Test Boat', at, pick('Test Koi'));
    fight(t, [['Test Boat', 1]], [], aimAt(['Test Koi']));
    expect([plus(t, 'Test Koi'), plus(t, 'Test Eel'), byHand(t)]).toEqual([1, 0, 0]);
  });
});
