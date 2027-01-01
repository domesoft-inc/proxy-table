// "If five or more mana was spent to cast that spell" in what a cast trigger does (CR 601.2h, 608.2c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readCard, readings, written } from './testing/play.js';

const EV = 'Whenever you cast an instant or sorcery spell, ';
const poet = (text: string) => readCard('Test Poet', 'Creature — Human Bard', '{1}', EV + text, '1/1');
const small = readCard('Test Small', 'Sorcery', '{1}{G}', 'You gain 1 life.');
const large = readCard('Test Large', 'Sorcery', '{4}{G}', 'You gain 1 life.');
const deck = Array(5).fill(written('Card Back', 'Sorcery', '{U}', 'Draw a card.'));
const lib = [deck, deck];

describe('what was spent on the spell that triggered it', () => {
  it('decides one more instruction', () => {
    const t = playTable({ hands: [[small, large], []], libraries: lib, battlefield: [[poet('put a +1/+1 counter on ~. If five or more mana was spent to cast that spell, draw a card.')], []] });
    t.cast(0, 'Test Small');
    expect([t.sc.find('Test Poet').counters['+1/+1'], t.hand(0).length]).toEqual([1, 1]);
    t.cast(0, 'Test Large');
    expect([t.sc.find('Test Poet').counters['+1/+1'], t.hand(0).length]).toEqual([2, 1]);
  });

  it('decides which of two happens ("instead")', () => {
    const card = poet('~ gets +1/+1 until end of turn. If five or more mana was spent to cast that spell, ~ gets +4/+4 until end of turn instead.');
    for (const [name, power] of [['Test Small', 2], ['Test Large', 5]] as const) {
      const t = playTable({ hands: [[small, large], []], battlefield: [[card], []] });
      t.cast(0, name);
      expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Poet')).power).toBe(power);
    }
  });

  it('is not read where no spell was cast to ask it of', () => {
    expect(readings(written('Test Odd', 'Creature — Ox', '{1}', 'Whenever ~ attacks, if you control a land, draw a card. If five or more mana was spent to cast that spell, draw a card.', { pt: '1/1' }))).not.toEqual(['understood']);
    expect(readings(written('Test Odd', 'Sorcery', '{1}', 'Draw a card. If five or more mana was spent to cast that spell, draw a card.'))).not.toEqual(['understood']);
  });
});
