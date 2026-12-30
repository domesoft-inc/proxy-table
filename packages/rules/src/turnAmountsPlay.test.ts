// What the turn's log is asked for beyond counts, read from invented card text and played: the
// greatest mana value among the spells cast (CR 601.2i), cards put into a graveyard from a hand or
// library (CR 404.1), the opponents dealt combat damage by one of several kinds (CR 510.2), a counter
// put on the permanent itself (CR 122.6), how often each creature attacked (CR 508.1); and a prime
// number of permanents.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isPrime } from './turnFacts.js';
import { countNamed, countersOf, fight, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const lands = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const read = (text: string, type = 'Creature — Bird'): string[] => readings(written('Test Words', type, '{1}', text, type.startsWith('Creature') ? { pt: '1/1' } : {}));
const pt = (t: PlayTable, name: string): (number | null)[] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const toStep = (t: PlayTable, step: string): void => { t.d.run((s) => s.turn.step === step && s.zones.stack.length > 0); t.settle(); };

describe('amounts and facts of the turn', () => {
  it('takes the greatest mana value among the instant and sorcery spells you cast', () => {
    const storm = readCard('Test Storm', 'Enchantment', '{1}', "At the beginning of combat on your turn, if you've cast an instant or sorcery spell this turn, create an X/X blue and red Elemental creature token with flying and haste, where X is the greatest mana value among instant and sorcery spells you've cast this turn.");
    const t = playTable({ libraries: [lands(5), lands(5)], battlefield: [[storm], []], hands: [[readCard('Test Sip', 'Instant', '{2}{U}', 'You gain 1 life.'), readCard('Test Nip', 'Sorcery', '{U}', 'You gain 1 life.'), creature('Test Whale', '{5}{U}', 6, 6)], []] });
    for (const n of ['Test Sip', 'Test Nip', 'Test Whale']) t.cast(0, n);
    toStep(t, 'beginCombat');
    expect(pt(t, 'Elemental')).toStrictEqual([3, 3]);
  });
  it('counts the cards put into your graveyard from your hand or library, not from the battlefield nor of others', () => {
    const dead = readCard('Test Rites', 'Sorcery', '{1}', 'Draw a card, then discard a card and you lose 2 life. Create X tapped 2/2 black Zombie Druid creature tokens, where X is the number of cards that were put into your graveyard from your hand or library this turn.');
    const t = playTable({ libraries: [lands(5), lands(5)], battlefield: [[creature('Test Elf', '{1}', 1, 1)], []], hands: [[readCard('Test Grind', 'Sorcery', '{1}', 'Each player mills two cards.'), readCard('Test Doom', 'Sorcery', '{1}', 'Destroy all creatures.'), dead], []] });
    for (const n of ['Test Grind', 'Test Doom', 'Test Rites']) t.cast(0, n);
    expect(countNamed(t, 'Zombie Druid')).toBe(3);
  });
  it('counts the opponents dealt combat damage by it or by a Dragon, as they were then', () => {
    const knight = readCard('Test Knight', 'Creature — Knight', '{1}', 'At the beginning of your second main phase, you draw X cards and lose X life, where X is the number of your opponents who were dealt combat damage by ~ or a Dragon this turn.', '2/2');
    const dragon = { ...written('Test Wyrm', 'Creature — Dragon', '{1}', '', { pt: '2/2' }) };
    const t = playTable({ players: 4, libraries: [lands(9), lands(5), lands(5), lands(5)], battlefield: [[knight, dragon, creature('Test Elf', '{1}', 1, 1)], [], [], []] });
    fight(t, [['Test Knight', 1], ['Test Wyrm', 2], ['Test Elf', 3]]);
    t.settle();
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([2, 38]);
  });
  it('knows whether a counter was put on it this turn', () => {
    const captain = readCard('Test Captain', 'Creature — Bird', '{1}', 'At the beginning of your end step, if a counter was put on ~ this turn, put a +1/+1 counter on each other creature you control.', '1/1');
    const run = (on: string): number => {
      const t = playTable({ libraries: [lands(5), lands(5)], battlefield: [[captain, creature('Test Elf', '{1}', 1, 1)], []], hands: [[readCard('Test Boost', 'Sorcery', '{1}', 'Put a charge counter on target creature.')], []] });
      t.cast(0, 'Test Boost', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(on) }]] } : undefined));
      t.d.run((s) => s.turn.active === 1);
      return countersOf(t, 'Test Elf');
    };
    expect([run('Test Captain'), run('Test Elf')]).toStrictEqual([1, 0]);
  });
  it('gives each creature a bonus for each time it attacked, in every combat of the turn', () => {
    const drum = readCard('Test Drum', 'Enchantment', '{1}', 'Each creature you control gets +1/+0 for each time it has attacked this turn.');
    const again = readCard('Test Again', 'Sorcery', '{0}', 'Untap all creatures you control. After this phase, there is an additional combat phase followed by an additional main phase.');
    const t = playTable({ libraries: [lands(5), lands(5)], battlefield: [[drum, creature('Test Orc', '{1}', 2, 2), creature('Test Elf', '{1}', 1, 1)], []], hands: [[again], []] });
    fight(t, [['Test Orc', 1]]);
    expect([pt(t, 'Test Orc'), pt(t, 'Test Elf'), t.life(1)]).toStrictEqual([[3, 2], [1, 1], 37]);
    t.cast(0, 'Test Again');
    t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
    const p = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Orc'), target: { player: 1 } }] } });
    t.d.run((s) => s.turn.step === 'main2');
    expect([pt(t, 'Test Orc'), t.life(1)]).toStrictEqual([[4, 2], 33]);
  });
  it('acts only while you control a prime number of lands, and puts as many counters', () => {
    const math = readCard('Test Sage', 'Creature — Wizard', '{1}', 'At the beginning of your end step, if a land entered the battlefield under your control this turn and you control a prime number of lands, create Fern, the Uncut, a legendary 0/0 green and blue Fractal creature token, then put that many +1/+1 counters on it.', '1/1');
    const run = (n: number, play = true): number | null => {
      const t = playTable({ libraries: [lands(5), lands(5)], battlefield: [[math, ...lands(n)], []], hands: [[basic('Forest')], []] });
      if (play) t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' });
      t.d.run((s) => s.turn.active === 1);
      return countNamed(t, 'Fern, the Uncut') === 0 ? null : countersOf(t, 'Fern, the Uncut');
    };
    expect([run(4), run(3), run(3, false), run(0)]).toStrictEqual([5, null, null, null]);
    expect([0, 1, 2, 3, 4, 9, 11, 25, 31].map(isPrime)).toStrictEqual([false, false, true, true, false, false, true, false, true]);
  });
  it('leaves wordings that say something else unread', () => {
    expect(read("At the beginning of your end step, draw X cards, where X is the greatest mana value among spells an opponent cast this turn.")).not.toContain('understood');
    expect(read('At the beginning of your end step, if you control an odd number of lands, draw a card.')).not.toContain('understood');
    expect(read('Each creature you control gets +1/+0 for each time it has blocked this turn.')).not.toContain('understood');
  });
});
