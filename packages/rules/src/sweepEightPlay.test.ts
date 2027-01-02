// Rarely printed abilities, each in a game: a card that shares a type with the one exiled to pay, mana left unspent, more prevented for a green creature, more counters this turn, the artifact whose ability is countered (CR 106.4, 205.2a, 611.2a, 614.1a, 615.7, 701.6a).
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, pick, playedWhole, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const gear = (text: string, name = 'Test Well') => readCard(name, 'Artifact', '{1}', text);
const spell = (text: string, name = 'Test Spell', cost = '{0}') => readCard(name, 'Instant', cost, text);
const at = (t: PlayTable, n: string) => t.sc.find(n).zone;

const KIN = '{0}, Exile a card from your hand: Return target card from your graveyard to your hand if it shares a card type with the card exiled this way.';
const UNSPENT = '{T}: Destroy target artifact if its mana value is equal to the amount of unspent mana you have.';
const GREEN = "{T}: Prevent the next 1 damage that would be dealt to any target this turn. If it's a green creature, prevent the next 2 damage instead.";
const MORE = '{0}: Until end of turn, if you would put one or more +1/+1 counters on a creature you control, put that many plus one +1/+1 counters on it instead.';
const COUNTER = "Sacrifice this artifact: Counter target activated ability from an artifact source and destroy that artifact if it's on the battlefield.";

describe('read', () => {
  it.each([KIN, UNSPENT, GREEN, MORE, COUNTER])('%s', (text) => expect(readings(written('Test Well', 'Artifact', '{1}', text))).toEqual(['understood']));
  it('the creature is the target', () => expect(readings(written('Test Spell', 'Sorcery', '{1}', 'Untap target creature and gain control of it until end of turn. That creature gains haste until end of turn. If {W} was spent to cast this spell, the creature gains "Whenever this creature deals combat damage, you gain that much life" until end of turn.'))).toEqual(['understood']));
});

it.each([['Test Ogre', 'hand'], ['Test Flash', 'graveyard']] as const)('a creature card comes back for %s: %s', (paid, zone) => {
  const t = playedWhole({ battlefield: [[gear(KIN)], []], hands: [[creature('Test Ogre', '{3}', 2, 4), spell('You gain 1 life.', 'Test Flash')], []], graveyards: [[creature('Test Giant', '{4}', 4, 4)], []] });
  t.activate(0, 'Test Well', 0, (p, table) => (p.body.k === 'targets' ? aimAt(['Test Giant'])(p, table) : pick(paid)(p, table)));
  expect([at(t, paid), at(t, 'Test Giant')]).toEqual(['exile', zone]);
});

it.each([['CCC', 'graveyard'], ['CC', 'battlefield']] as const)('with %s unspent', (pool, zone) => {
  const t = playedWhole({ battlefield: [[gear(UNSPENT)], [readCard('Test Relic', 'Artifact', '{3}', '')]], pools: [pool, ''] });
  t.activate(0, 'Test Well', 0, aimAt(['Test Relic']));
  expect(at(t, 'Test Relic')).toBe(zone);
});

it('one for anything else, two for a green creature', () => {
  for (const [cost, damage] of [['{G}', 1], ['{R}', 2]] as const) {
    const t = playedWhole({ battlefield: [[gear(GREEN), creature('Test Ogre', cost, 2, 4)], []], hands: [[spell('Test Bolt deals 3 damage to any target.', 'Test Bolt')], []] });
    t.activate(0, 'Test Well', 0, aimAt(['Test Ogre']));
    t.cast(0, 'Test Bolt', aimAt(['Test Ogre']));
    expect(t.sc.find('Test Ogre').damage).toBe(damage);
  }
  const t = playedWhole({ battlefield: [[gear(GREEN)], []], hands: [[spell('Test Bolt deals 3 damage to any target.', 'Test Bolt')], []] });
  t.activate(0, 'Test Well', 0, aimAt([1]));
  t.cast(0, 'Test Bolt', aimAt([1]));
  expect(t.life(1)).toBe(38);
});

it('one more counter each time this turn, and not the next', () => {
  const lib = Array.from({ length: 5 }, () => basic('Plains'));
  const t = playedWhole({ battlefield: [[gear(MORE), gear('{0}: Put two +1/+1 counters on target creature.', 'Test Forge'), creature('Test Ogre', '{3}', 2, 4)], [creature('Test Giant', '{4}', 4, 4)]], libraries: [lib, lib] });
  t.activate(0, 'Test Well', 0);
  t.activate(0, 'Test Forge', 0, aimAt(['Test Ogre']));
  t.activate(0, 'Test Forge', 0, aimAt(['Test Giant']));
  expect([countersOf(t, 'Test Ogre'), countersOf(t, 'Test Giant')]).toEqual([3, 2]);
  const n = t.sc.state.turn.number;
  t.d.run((s) => s.turn.number > n && s.turn.step === 'main1' && s.turn.priority === s.turn.active, 600);
  t.d.pass(1);
  t.activate(0, 'Test Forge', 0, aimAt(['Test Ogre']));
  expect(countersOf(t, 'Test Ogre')).toBe(5);
});

it('the ability is countered and its artifact destroyed', () => {
  const t = playedWhole({ battlefield: [[gear('{0}: You gain 5 life.', 'Test Fount')], [gear(COUNTER)]] });
  t.d.act(0, { t: 'activate', obj: t.sc.id('Test Fount'), ability: 0 } as never);
  t.d.pass(0);
  t.activate(1, 'Test Well', 0);
  expect([at(t, 'Test Fount'), t.life(0)]).toEqual(['graveyard', 40]);
});
