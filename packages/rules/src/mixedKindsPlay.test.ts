// Two kinds of different make side by side ("a Bird or basic land card", "a Saga or enchantment creature", CR 205.2b, 205.4),
// kinds of creature right after "whenever you cast a ... spell,", and "They" of every creature just untapped (CR 608.2c).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, playedWhole, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';

const host = (text: string): CardSpec => written('Test Host', 'Enchantment', '{1}', text);
const being = (name: string, line: string): CardSpec => written(name, line, '{0}', '', { pt: '2/2' });
const look = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.find(name).id);
const wood = (tag: string, n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + i));

it.each<[string, RegExp]>([
  ['When ~ enters, return target Saga or enchantment creature you control to its owner\'s hand.', /target Saga or enchantment creature you control/],
  ['{T}: Put a +1/+1 counter on each artifact creature and/or Vehicle you control.', /on each artifact creature or Vehicle you control/],
  ['When ~ enters, search your library for a Bird or basic land card, reveal it, put it into your hand, then shuffle.', /for a Bird card or a basic land card/],
])('read and said: %s', (text, want) => { const c = host(text); expect(readings(c)).toEqual(['understood']); expect(explainAbility(c.extra[0]!)).toMatch(want); });
it.each([
  // Of which of the two is the other word said?
  'When ~ enters, destroy target legendary Saga or enchantment creature.',
  'Land creatures and/or creatures you control with menace get +1/+1.',
])('not read: %s', (text) => expect(readings(host(text))).not.toEqual(['understood']));

describe('a Bird or basic land card', () => {
  const guide = written('Test Guide', 'Creature \u{2014} Ox', '{0}', 'When ~ enters, search your library for a Bird or basic land card, reveal it, put it into your hand, then shuffle.', { pt: '1/1' });
  it('offers both and nothing else: no other land, no other creature', () => {
    let offered: string[] = [];
    const t = playedWhole({ hands: [[guide], []], libraries: [[being('Test Bird', 'Creature \u{2014} Bird'), being('Test Ox', 'Creature \u{2014} Ox'), written('Test Dale', 'Land', '', '{T}: Add {G}.'), basic('Forest', 'Test Wood')], wood('B')] });
    t.cast(0, 'Test Guide', (p, at) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      offered = at.names(p.body.from);
      return { k: 'chooseObjects', objs: p.body.from.filter((id) => at.names([id])[0] === 'Test Bird') };
    });
    expect([...offered].sort()).toEqual(['Test Bird', 'Test Wood']);
    expect(t.names(t.hand(0))).toEqual(['Test Bird']);
  });
});
it('a counter on each artifact creature and each Vehicle, not on a plain artifact or creature', () => {
  const forge = host('{T}: Put a +1/+1 counter on each artifact creature and/or Vehicle you control.');
  const t = playedWhole({ battlefield: [[forge, being('Test Golem', 'Artifact Creature \u{2014} Golem'), written('Test Cart', 'Artifact \u{2014} Vehicle', '{1}', 'Crew 1', { pt: '3/3' }), being('Test Ox', 'Creature \u{2014} Ox'), written('Test Cup', 'Artifact', '{1}', '')], []] });
  t.activate(0, 'Test Host', 0);
  expect(['Test Golem', 'Test Cart', 'Test Ox', 'Test Cup'].map((n) => countersOf(t, n))).toEqual([1, 1, 0, 0]);
});
it('kinds of creature after the comma are what the ability speaks of, not what was cast; all of them untap', () => {
  const caller = host('Whenever you cast a noncreature spell, Birds and Frogs you control get +1/+1 until end of turn. Untap them.');
  const t = playedWhole({ battlefield: [[caller, being('Test Bird', 'Creature \u{2014} Bird'), being('Test Frog', 'Creature \u{2014} Frog'), being('Test Ox', 'Creature \u{2014} Ox')], []], hands: [[written('Test Draught', 'Instant', '{0}', 'You gain 1 life.'), being('Test Gull', 'Creature \u{2014} Bird')], []] });
  const all = ['Test Bird', 'Test Frog', 'Test Ox'];
  for (const n of all) t.sc.find(n).status.tapped = true;
  t.cast(0, 'Test Gull');
  expect(look(t, 'Test Bird').power).toBe(2);
  t.cast(0, 'Test Draught');
  expect(all.map((n) => look(t, n).power + (t.sc.find(n).status.tapped ? ' tapped' : ''))).toEqual(['3', '3', '2 tapped']);
});
it('"They" of all the creatures just untapped, only in the first combat phase', () => {
  const fury = host("Whenever you attack, if it's the first combat phase of the turn, untap all attacking creatures. They gain first strike until end of turn.");
  const t = playedWhole({ battlefield: [[fury, being('Test Bird', 'Creature \u{2014} Bird'), being('Test Frog', 'Creature \u{2014} Frog'), being('Test Ox', 'Creature \u{2014} Ox')], []] });
  fight(t, [['Test Bird', 1], ['Test Frog', 1]], [], both(say(true), aimAt()));
  expect(['Test Bird', 'Test Frog', 'Test Ox'].map((n) => look(t, n).keywords.includes('firstStrike' as never))).toEqual([true, true, false]);
  expect(t.sc.find('Test Bird').status.tapped).toBe(false);
});
