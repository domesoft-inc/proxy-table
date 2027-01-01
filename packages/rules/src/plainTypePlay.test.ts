// A permanent that becomes one plain card type and nothing else (CR 205.1a), and a few descriptions of the spell a trigger is about.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countersOf, pick, say, written } from './testing/play.js';
import { beast, charm, now, nthActivated, ox, tableOf } from './testing/wordingTable.js';

const free = (name: string, type: string, text: string, cost = '{0}', more = {}) => written(name, type, cost, text, more);

it('an enchantment, until the next creature spell makes a creature of it again', () => {
  const stag = charm('Test Stag', "Whenever you gain life, if Test Stag is an enchantment, Test Stag becomes a 3/2 Elk Beast creature.\n{0}: Test Stag becomes an enchantment.");
  const t = tableOf([[stag], []], { hands: [[free('Test Draught', 'Sorcery', 'You gain 1 life.')], []] });
  t.cast(0, 'Test Draught');
  expect([now(t, 'Test Stag').types, now(t, 'Test Stag').subtypes, now(t, 'Test Stag').power]).toEqual([['creature'], ['Elk', 'Beast'], 3]);
  t.activate(0, 'Test Stag', nthActivated(t, 'Test Stag'));
  expect([now(t, 'Test Stag').types, now(t, 'Test Stag').subtypes]).toEqual([['enchantment'], []]);
});

it('a land that taps for mana until your next turn, and its own kind again after', () => {
  const t = tableOf([[beast('Test Flood', 'At the beginning of your end step, untap Test Flood. Until your next turn, he becomes a land and gains "{T}: Add {U}."')], []]);
  advance(t, mainOf(1, t.sc.state.turn.number));
  expect([now(t, 'Test Flood').types, now(t, 'Test Flood').subtypes, now(t, 'Test Flood').abilities.some((a) => a.ir.kind === 'activated' && a.ir.mana)]).toEqual([['land'], [], true]);
  advance(t, mainOf(0, t.sc.state.turn.number));
  expect([now(t, 'Test Flood').types, now(t, 'Test Flood').subtypes]).toEqual([['creature'], ['Beast']]);
});

it('as big as the spell cast, whose mana value is counted as the trigger resolves', () => {
  const sentry = charm('Test Sentry', "When you cast a spell, if Test Sentry is an enchantment, it becomes an Illusion creature with power and toughness each equal to that spell's mana value.");
  const t = tableOf([[sentry], []], { hands: [[free('Test Charm', 'Instant', 'You gain 1 life.', '{2}{U}')], []] });
  t.cast(0, 'Test Charm');
  expect([now(t, 'Test Sentry').power, now(t, 'Test Sentry').toughness, now(t, 'Test Sentry').types]).toEqual([3, 3, ['creature']]);
});

it('a copy of another creature of yours, picked as the ability resolves', () => {
  const t = tableOf([[beast('Test Echo', 'At the beginning of combat on your turn, Test Echo explores. Then you may have it become a copy of another creature you control until end of turn.'), ox('Ox A', 5, 5), ox('Ox B', 6, 6)], [ox('Ox C', 9, 9)]]);
  const id = t.sc.id('Test Echo');
  let from = 0;
  advance(t, (s) => s.turn.step === 'declareAttackers' || s.turn.step === 'main2', (p, x) => { if (p.body.k === 'chooseObjects' && /one of/i.test(p.body.text)) { from = p.body.from.length; } return both(say(true), pick('Ox B'))(p, x); });
  expect(chars(t.sc.state, t.sc.lib, id).name).toBe('Ox B');
  expect(from).toBe(2);
  advance(t, mainOf(1, t.sc.state.turn.number));
  expect(chars(t.sc.state, t.sc.lib, id).name).toBe('Test Echo');
});

it('bloodthirst given to a spell, {H} in a mana cost, and a mana value of one more than the counters', () => {
  const lord = charm('Test Lord', 'Whenever you cast a Vampire creature spell, it gains bloodthirst 3. (If an opponent was dealt damage this turn, that creature enters with three +1/+1 counters on it.)');
  const more = charm('Test Ascent', "Whenever you cast a spell, if its mana value is equal to 1 plus the number of soul counters on Test Ascent, put a soul counter on Test Ascent.");
  const rage = charm('Test Rage', "Whenever you cast a spell with {H} in its mana cost, Test Rage deals damage equal to that spell's mana value to any target. ({H} can be paid with {R} or 2 life.)");
  const t = tableOf([[lord, more, rage], []], { hands: [[beast('Test Bat', '', '1/1', 'Vampire'), beast('Test Gnat', '', '1/1', 'Vampire'), free('Test Splint', 'Artifact', '', '{1}{R/P}')], []] });
  t.cast(0, 'Test Bat');
  expect([countersOf(t, 'Test Bat'), countersOf(t, 'Test Ascent', 'soul')]).toEqual([0, 1]);
  const before = t.life(1);
  t.cast(0, 'Test Splint', aimAt([1]));
  expect([before - t.life(1), countersOf(t, 'Test Ascent', 'soul')]).toEqual([2, 2]);
  t.cast(0, 'Test Gnat');
  expect([countersOf(t, 'Test Gnat'), countersOf(t, 'Test Ascent', 'soul')]).toEqual([3, 2]);
});

it('a target becomes a copy of the exiled card picked, and the source stays what it is', () => {
  const net = written('Test Net', 'Artifact', '{1}', 'When Test Net enters, exile target creature until Test Net leaves the battlefield.\n{0}: Target creature you control becomes a copy of a creature card exiled with Test Net.');
  const t = tableOf([[ox('Test Ox')], [ox('Test Giant', 7, 7)]], { hands: [[net], []] });
  t.cast(0, 'Test Net', aimAt(['Test Giant']));
  const id = t.sc.id('Test Ox');
  t.activate(0, 'Test Net', nthActivated(t, 'Test Net'), aimAt(['Test Ox']));
  expect([chars(t.sc.state, t.sc.lib, id).name, chars(t.sc.state, t.sc.lib, id).power, now(t, 'Test Net').types]).toEqual(['Test Giant', 7, ['artifact']]);
});
