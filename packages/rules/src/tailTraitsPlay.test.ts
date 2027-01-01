// Rare qualities in descriptions (traits.ts): "blocked", "that blocked or was blocked this turn" (CR 509.1), "with the greatest power among creatures on
// the battlefield", spells told by where they were cast from or what they target (CR 601.2a, 115.1), "creature or Aura spell", "X plus N" (CR 107.1b).
import { describe, expect, it } from 'vitest';
import { both, fight, playedWhole, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { charsOnBoard } from './rules.js';
import { explainAbility } from './text/explain.js';

const word = (text: string, type = 'Instant', cost = '{0}') => readCard('Test Word', type, cost, text);

describe('qualities of a creature', () => {
  it.each([
    'Destroy target blocked creature.', 'Destroy target creature that blocked or was blocked by a legendary creature this turn.', 'Exile target creature that blocked or was blocked by a Zombie this turn.',
    '~ deals 4 damage to target creature that blocked this turn.', 'Exile target creature with the greatest power among creatures on the battlefield.', 'Counter target creature or Aura spell.',
    'Counter target instant or Aura spell that targets a permanent you control.', 'Counter target spell that targets a player.', 'Counter target spell cast from a graveyard.', "Counter target spell that's the second spell cast this turn.",
  ])('%s', (text) => { expect(explainAbility(word(text).extra[0]!).toLowerCase()).toBe(text.toLowerCase()); });
  it('the blocker of a Zombie may be exiled, another creature may not', () => {
    const t = playedWhole({ hands: [[word('Exile target creature that blocked or was blocked by a Zombie this turn.')], []], battlefield: [[creature('My Ghoul', '{1}', 2, 2, { subtypes: ['Zombie'] })], [creature('Wall Ox', '{1}', 1, 5), creature('Far Ox', '{1}', 1, 5)]] });
    fight(t, [['My Ghoul', 1]], [['Wall Ox', 'My Ghoul']]);
    t.cast(0, 'Test Word');   // the one target there is
    expect(t.sc.find('Wall Ox').zone).toBe('exile');
  });
  it('only the greatest power', () => {
    const t = playedWhole({ hands: [[word('Exile target creature with the greatest power among creatures on the battlefield.')], []], battlefield: [[creature('Small Ox', '{1}', 2, 2)], [creature('Big Ox', '{1}', 5, 5)]] });
    t.cast(0, 'Test Word');
    expect(t.sc.find('Big Ox').zone).toBe('exile');
  });
  it('snow creatures and Zombies, either', () => {
    const t = playedWhole({ hands: [[], []], battlefield: [[readCard('Cold King', 'Creature', '{1}', 'Other snow and Zombie creatures you control get +1/+1.', '1/1'), creature('Ghoul', '{1}', 2, 2, { subtypes: ['Zombie'] }), creature('Snow Ox', '{1}', 2, 2, { supertypes: ['snow'] }), creature('Ox', '{1}', 2, 2)], []] });
    expect(['Ghoul', 'Snow Ox', 'Ox'].map((n) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.find(n).id).power)).toStrictEqual([3, 3, 2]);
  });
  it('X plus 2', () => {
    const t = playedWhole({ hands: [[word('You gain X plus 2 life.', 'Sorcery', '{X}')], []] });
    t.cast(0, 'Test Word', both((p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined)));
    expect(t.life(0)).toBe(45);
  });
});
