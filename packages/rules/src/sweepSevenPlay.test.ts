// Rarely printed spells, each in a game: a payment as large as the creature, what shares its name, mana symbols of what was sacrificed, a shield for each creature of a color, everything shuffled away (CR 105.2, 107.4, 118.12a, 201.2a, 615.7, 701.24a).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const spell = (text: string, name = 'Test Spell') => readCard(name, 'Sorcery', '{0}', text);
const at = (t: PlayTable, n: string) => t.sc.find(n).zone;
const say = (yes: boolean) => (p: { body: { k: string } }) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes } : undefined);

const VORTEX = "Destroy target creature unless its controller pays life equal to its toughness. A creature destroyed this way can't be regenerated.";
const WIND = 'Destroy target nonland permanent if another permanent with the same name is on the battlefield.';
const SWAY = "Each player shuffles their hand, graveyard, and all permanents they own into their library, then draws seven cards. Each player's life total becomes 7.";
const BOUNCE = "Return a creature you don't control with the lowest toughness among creatures you don't control to its owner's hand.";

describe('read', () => {
  it.each([VORTEX, WIND, SWAY, BOUNCE, 'Exile any number of target creatures that have -1/-1 counters on them.'])('%s', (text) =>
    expect(readings(written('Test Spell', 'Sorcery', '{1}', text))).toEqual(['understood']));
  it.each([
    "Chroma — {2}, Sacrifice a creature: This enchantment deals damage to any target equal to the number of red mana symbols in the sacrificed creature's mana cost.",
    'Radiance — {T}: Prevent the next 1 damage that would be dealt to target creature and each other creature that shares a color with it this turn.',
  ])('%s', (text) => expect(readings(written('Test Shrine', 'Enchantment', '{1}', text))).toEqual(['understood']));
});

it.each([[true, 'battlefield', 36], [false, 'graveyard', 40]] as const)('life for its toughness: paid %s', (yes, zone, life) => {
  const t = playedWhole({ battlefield: [[], [creature('Test Ogre', '{3}', 2, 4)]], hands: [[spell(VORTEX)], []] });
  t.cast(0, 'Test Spell', (p, table) => (p.body.k === 'targets' ? aimAt(['Test Ogre'])(p, table) : say(yes)(p)));
  expect([at(t, 'Test Ogre'), t.life(1)]).toEqual([zone, life]);
});

it('destroyed only with a namesake about', () => {
  for (const two of [true, false]) {
    const t = playedWhole({ battlefield: [[], [creature('Test Ogre', '{3}', 2, 4), ...(two ? [creature('Test Ogre', '{3}', 2, 4)] : [creature('Test Giant', '{3}', 2, 4)])]], hands: [[spell(WIND)], []] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.state.zones.battlefield[0] as string }]] } : undefined));
    expect(t.sc.state.zones.battlefield).toHaveLength(two ? 1 : 2);
  }
});

it('as much damage as red symbols in the cost of what was sacrificed', () => {
  const shrine = readCard('Test Shrine', 'Enchantment', '{1}', "{0}, Sacrifice a creature: This enchantment deals damage to any target equal to the number of red mana symbols in the sacrificed creature's mana cost.");
  const t = playedWhole({ battlefield: [[shrine, creature('Test Imp', '{1}{R}{R}{G}', 1, 1)], []] });
  t.activate(0, 'Test Shrine', 0, aimAt([1]));
  expect([at(t, 'Test Imp'), t.life(1)]).toEqual(['graveyard', 38]);
});

it('a shield for the target and one for each creature that shares a color with it', () => {
  const wave = spell('Test Wave deals 1 damage to each creature.', 'Test Wave');
  const t = playedWhole({ battlefield: [[readCard('Test Well', 'Artifact', '{1}', 'Radiance — {T}: Prevent the next 1 damage that would be dealt to target creature and each other creature that shares a color with it this turn.'), creature('Test A', '{R}', 1, 1), creature('Test B', '{R}{G}', 1, 1)], [creature('Test C', '{G}', 1, 1)]], hands: [[wave], []] });
  t.activate(0, 'Test Well', 0, aimAt(['Test A']));
  t.cast(0, 'Test Wave');
  expect(['Test A', 'Test B', 'Test C'].map((n) => at(t, n))).toEqual(['battlefield', 'battlefield', 'graveyard']);
});

it('everything goes: seven new cards and seven life each', () => {
  const plains = () => Array.from({ length: 8 }, () => basic('Plains'));
  const t = playedWhole({ battlefield: [[creature('Test Ogre', '{3}', 2, 4)], [basic('Swamp')]], hands: [[spell(SWAY), basic('Island')], []], graveyards: [[], [basic('Forest')]], libraries: [plains(), plains()] });
  t.cast(0, 'Test Spell');
  expect(t.sc.state.zones.battlefield).toHaveLength(0);
  expect([t.hand(0).length, t.hand(1).length, t.life(0), t.life(1)]).toEqual([7, 7, 7, 7]);
});

it('the one with the least toughness goes back', () => {
  const t = playedWhole({ battlefield: [[creature('Test Mine', '{1}', 1, 1)], [creature('Test Ogre', '{3}', 2, 4), creature('Test Giant', '{3}', 5, 3)]], hands: [[spell(BOUNCE)], []] });
  t.cast(0, 'Test Spell');
  expect(['Test Mine', 'Test Ogre', 'Test Giant'].map((n) => at(t, n))).toEqual(['battlefield', 'battlefield', 'hand']);
});
