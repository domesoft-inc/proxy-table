// Readings that played as if right and were not, found by playing forty more cards of the precons one by
// one, each with an invented card of the same wording: the eleventh list of the audit by play.
import { describe, expect, it } from 'vitest';
import { aimAt, both, fight, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = '', cost = '{1}'): CardSpec => readCard(name, 'Creature — ' + type, cost, text, pt);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 9 }, () => basic('Plains')));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);

describe('"cast a spell with mana value 4 or less from your hand" is asked of the part that is cast (CR 709.3a, 716.3a)', () => {
  const twoBolts = written('Test Left // Test Right', 'Instant // Sorcery', '{1}{R} // {3}{U}', 'Test Left deals 2 damage to any target.\n\n---\n\nDraw two cards.', { layout: 'split' });
  const knight = (cost: string): CardSpec => written('Test Knight // Test Quest', 'Creature — Knight // Sorcery — Adventure', cost, '\n\n---\n\nYou gain 5 life. (Then exile this card. You may cast the creature later from exile.)', { layout: 'adventure', pt: '4/4' });
  /** The spells and parts of spells that could be cast: the cards offered, then the parts of the one taken. */
  const seen = (t: PlayTable): unknown[] => t.asked.flatMap((p): unknown[] => (p.body.k === 'chooseObjects' && /one of these/.test(p.body.text) ? [t.names(p.body.from)] : p.body.k === 'modes' ? [p.body.texts.length] : []));
  /** Takes the only card offered, and the last part of it when there are two. */
  const take: Chooser = (p) => (p.body.k === 'chooseObjects' && /one of these/.test(p.body.text) ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.length - 1] } : undefined);
  const cast = (hand: CardSpec, limit = '4'): PlayTable => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Lesson', 'Sorcery', '{1}', 'You may cast a spell with mana value ' + limit + ' or less from your hand without paying its mana cost.'), hand], []] });
    t.cast(0, 'Test Lesson', both(take, aimAt([1])));
    return t;
  };
  it('either half of a split card that costs more as a whole; only the half that is cheap enough', () => {
    const t = cast(twoBolts);
    expect([seen(t).length, seen(t)[1], t.hand(0).length]).toStrictEqual([2, 2, 2]);
    const u = cast(twoBolts, '3');
    expect([seen(u).length, lives(u), u.hand(0).length]).toStrictEqual([1, [40, 38], 0]);
    expect(seen(cast(twoBolts, '1'))).toStrictEqual([]);
  });
  it('the Adventure of a creature that costs too much, and not one that costs too much itself', () => {
    const t = cast(knight('{4}{W} // {1}{W}'));
    expect([lives(t), t.sc.state.zones.exile.length]).toStrictEqual([[45, 40], 1]);
    const u = cast(knight('{1}{W} // {5}{W}'));
    expect([seen(u).length, lives(u), u.sc.state.zones.battlefield.length]).toStrictEqual([1, [40, 40], 1]);
  });
  it('"an instant or sorcery spell ... from among them" of cards looked at', () => {
    const drake = being('Test Drake', 'Dragon', '3/5', "Whenever Test Drake attacks, look at the top two cards of your library. You may cast an instant or sorcery spell with mana value less than or equal to Test Drake's power from among them without paying its mana cost. Put the rest on the bottom of your library in a random order.");
    const swing = (card: CardSpec): PlayTable => {
      const t = playTable({ libraries: [[card, basic('Plains')], []], battlefield: [[drake], []] });
      fight(t, [['Test Drake', 1]], [], both(take, aimAt([1])));
      return t;
    };
    const t = swing(twoBolts);
    expect([seen(t).length, lives(t)[1]]).toStrictEqual([1, 35]);
    expect(lives(swing(knight('{4}{W} // {1}{W}')))[0]).toBe(45);
    expect(seen(swing(creature('Test Ox', '{1}', 2, 2)))).toStrictEqual([]);
  });
  it('of an "instant or sorcery card" the card is asked, wherever it is not a spell yet (CR 709.4, 716.4)', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Echo', 'Sorcery', '{1}', 'You may cast an instant or sorcery card from your graveyard without paying its mana cost.')], []], graveyards: [[knight('{4}{W} // {1}{W}')], []] });
    t.cast(0, 'Test Echo', take);
    expect([seen(t), lives(t)]).toStrictEqual([[], [40, 40]]);
  });
});
