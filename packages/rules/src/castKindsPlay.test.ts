// What a spell that is cast is compared with (CR 601.2, 603.2): an amount of the source or of its controller as the
// spell is cast ("mana value less than ~'s power"), and whether its card has an Adventure (CR 716.1).
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, playTable, read, readCard, readings, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const witness = (text: string, pt?: string): CardSpec => (pt === undefined ? readCard('Test Witness', 'Artifact', '{1}', text) : readCard('Test Witness', 'Creature — Elf', '{1}', text, pt));
const sorcery = (name: string, cost: string): CardSpec => readCard(name, 'Sorcery', cost, 'You gain 10 life.');
const scout = (): CardSpec => read(written('Test Scout // Test Trip', 'Creature — Elf // Sorcery — Adventure', '{1} // {5}', 'Vigilance\n---\nYou gain 10 life.', { pt: '1/1', layout: 'adventure' }));
const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever an opponent casts a noncreature spell with mana value less than this creature\'s power, draw a card.', 'Whenever an opponent casts a noncreature spell with mana value less than ~\'s power, draw a card.'],
    ['Whenever a player casts a spell with mana value equal to the number of charge counters on this creature, counter that spell.', 'Whenever a player casts a spell with mana value equal to the number of charge counters on ~, counter it.'],
    ['Whenever you cast a creature spell that has an Adventure, draw a card.', 'Whenever you cast a creature spell that has an Adventure, draw a card.'],
    // How much is not said, an amount of another object, and an event of a permanent.
    ['Whenever you cast a spell, this creature deals that much damage to any target.', 'by hand'],
    ['Whenever you cast a spell with mana value less than this creature\'s power, this creature deals that much damage to any target.', 'by hand'],
    ['Whenever you cast a spell with mana value less than that creature\'s power, draw a card.', 'by hand'],
    ['Whenever a creature with mana value less than this creature\'s power enters, draw a card.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it('mana value less than its power, as the spell is cast', () => {
    const t = playTable({ hands: [[sorcery('Test Small', '{1}'), sorcery('Test Even', '{2}')], []], battlefield: [[witness('Whenever you cast a noncreature spell with mana value less than this creature\'s power, put a +1/+1 counter on this creature.', '2/2')], []] });
    t.cast(0, 'Test Even');
    expect(countersOf(t, 'Test Witness')).toBe(0);
    t.cast(0, 'Test Small');
    expect(countersOf(t, 'Test Witness')).toBe(1);
  });
  it('the experience counters you have, not another player', () => {
    const t = playTable({ hands: [[sorcery('Test One', '{1}'), sorcery('Test Again', '{1}'), sorcery('Test Two', '{2}')], []], battlefield: [[witness('Whenever you cast an instant or sorcery spell with mana value greater than the number of experience counters you have, you get an experience counter.')], []] });
    const mine = (): number => t.sc.state.players[0]?.counters.experience ?? 0;
    t.cast(0, 'Test One');
    t.cast(0, 'Test Again');
    expect(mine()).toBe(1);
    t.cast(0, 'Test Two');
    expect(mine()).toBe(2);
  });
  it('"that much" is the number the spell and the counters share', () => {
    const doom = 'Whenever you cast a spell with mana value equal to the number of doom counters on this artifact, this artifact deals that much damage to any target. Then put a doom counter on this artifact.';
    const t = playTable({ hands: [[readCard('Test Husk', 'Artifact', '{0}', ''), sorcery('Test One', '{1}'), sorcery('Test Three', '{3}')], []], battlefield: [[witness(doom)], []] });
    t.cast(0, 'Test Husk', aimAt([1]));
    expect([countersOf(t, 'Test Witness', 'doom'), t.life(1)]).toStrictEqual([1, 40]);
    t.cast(0, 'Test Three', aimAt([1]));
    expect([countersOf(t, 'Test Witness', 'doom'), t.life(1)]).toStrictEqual([1, 40]);
    t.cast(0, 'Test One', aimAt([1]));
    expect([countersOf(t, 'Test Witness', 'doom'), t.life(1)]).toStrictEqual([2, 39]);
  });
  it('a creature card with an Adventure, cast as the creature; not as the Adventure, nor another creature', () => {
    const t = playTable({ hands: [[scout(), readCard('Test Bear', 'Creature — Bear', '{1}', '', '2/2')], []], battlefield: [[witness('Whenever you cast a creature spell that has an Adventure, put a +1/+1 counter on this creature.', '2/2')], []] });
    t.cast(0, 'Test Bear');
    expect(countersOf(t, 'Test Witness')).toBe(0);
    t.cast(0, 'Test Scout', undefined, 'back');
    expect(countersOf(t, 'Test Witness')).toBe(0);
    t.cast(0, 'Test Scout');
    expect(countersOf(t, 'Test Witness')).toBe(1);
  });
});
