// Damage that is dealt elsewhere for the whole turn, or to its own source's controller (grammar/shields.ts; CR 614.9, 609.7).
import { describe, expect, it } from 'vitest';
import { countNamed, fight, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const spell = (text: string, name = 'Test Word', type = 'Instant') => readCard(name, type, '{0}', text);
const table = (mine: CardSpec[], theirs: CardSpec[], ...hand: CardSpec[]) => playedWhole({ hands: [hand, []], battlefield: [mine, theirs] });
const cow = creature('Cow', '{2}', 2, 2);

describe('dealt elsewhere', () => {
  it('everything meant for a creature is dealt to you, more than once', () => {
    const t = table([cow], [], spell('All damage that would be dealt to target creature this turn is dealt to you instead.'), spell('~ deals 3 damage to target creature.', 'Bolt'), spell('~ deals 4 damage to target creature.', 'Blast'));
    for (const name of ['Test Word', 'Bolt', 'Blast']) t.cast(0, name);
    expect([countNamed(t, 'Cow'), t.sc.state.players[0]!.life]).toStrictEqual([1, 33]);
  });
  it('says whose damage it is', () => {
    expect(explainAbility(spell("All damage that would be dealt this turn by target sorcery spell is dealt to that spell's controller instead.").extra[0]!)).toContain('by target sorcery');
  });
  it('an attacker hurts its own player', () => {
    const t = table([cow, readCard('Test Word', 'Creature', '{2}', 'Whenever ~ attacks, the next time a source of your choice would deal damage this turn, that damage is dealt to that source\'s controller instead.', '1/1')], []);
    fight(t, [['Cow', 1], ['Test Word', 1]]);
    expect(t.sc.state.players[0]!.life + t.sc.state.players[1]!.life).toBe(77);
    expect(t.sc.state.players[0]!.life).toBeLessThan(40);
  });
});
