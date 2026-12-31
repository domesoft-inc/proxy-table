// Spells cast from among cards an effect exiled: "up to two spells", "from among those cards" as the effect resolves
// (CR 608.2g), and for a while only "noncreature spells", or one "artifact spell" (CR 601.3, 611.2a).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { countNamed, fight, playTable, readCard, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import { legalActions } from './engine.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const rite = (name: string, cost = '{3}'): ReturnType<typeof readCard> => readCard(name, 'Sorcery', cost, 'Create a Treasure token.');
const bear = (name: string): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{1}', '', '2/2');
const leader = (text: string): ReturnType<typeof readCard> => readCard('Test Leader', 'Creature — Human', '{1}', text, '1/5');

describe('read, and near misses left by hand', () => {
  it.each([
    ["Whenever this creature attacks, exile the top card of each player's library, then you may cast any number of spells from among those cards without paying their mana costs.", "Whenever ~ attacks, exile the top card of each player's library. You may cast any number of spells from among them without paying their mana costs."],
    ['Whenever this creature attacks, exile the top four cards of your library. Until end of turn, you may cast noncreature spells from among those cards without paying their mana costs.', 'Whenever ~ attacks, exile the top four cards of your library. Until end of turn, you may cast noncreature spells from among those cards without paying their mana costs.'],
    ["When this creature enters, exile the top three cards of target opponent's library. Until end of turn, you may cast spells from among those cards, and mana of any type can be spent to cast those spells.", "When ~ enters, exile the top three cards of target opponent's library. Until end of turn, you may cast those cards and mana of any type can be spent to cast those spells."],
    // A limit on all of them together, and a word nothing is known of.
    ['When this creature enters, exile the top two cards of your library. Until the end of your next turn, you may cast an instant spell from among those cards.', 'When ~ enters, exile the top two cards of your library. Until the end of your next turn, you may cast an instant spell from among those cards.'],
    ['When this creature enters, exile the top five cards of your library. You may cast any number of spells with total mana value 10 or less from among them without paying their mana costs.', 'by hand'],
    ['When this creature enters, exile the top five cards of your library. Until end of turn, you may cast spells you own from among those cards.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  /** Which of the exiled cards seat 0 may cast now. */
  const open = (t: PlayTable): string[] => legalActions(t.sc.state, t.sc.lib, 0).flatMap((h) => (h.action.t === 'cast' && t.sc.state.zones.exile.includes(h.action.obj) ? t.names([h.action.obj]) : [])).sort();
  const attack = (text: string, libraries: ReturnType<typeof readCard>[][], choose?: Parameters<typeof fight>[3]): PlayTable => {
    const t = playTable({ players: 2, battlefield: [[leader(text)], []], libraries });
    fight(t, [['Test Leader', 1]], [], choose);
    return t;
  };
  const take = (max: number): Parameters<typeof fight>[3] => { let n = 0; return (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: n++ < max ? [p.body.from[0] as string] : [] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined); };
  it("a card of each library, another player's too, each cast for nothing", () => {
    const t = attack("Whenever this creature attacks, exile the top card of each player's library, then you may cast any number of spells from among those cards without paying their mana costs.", [[rite('Test Mine'), basic('Forest')], [rite('Test Theirs'), basic('Island')]], take(9));
    expect(countNamed(t, 'Treasure')).toBe(2);
  });
  it('up to two of three', () => {
    const t = attack('Whenever this creature attacks, exile the top three cards of your library. You may cast up to two spells from among them without paying their mana costs.', [[rite('Test A'), rite('Test B'), rite('Test C'), basic('Forest')], []], take(9));
    expect([countNamed(t, 'Treasure'), t.sc.state.zones.exile.length]).toStrictEqual([2, 1]);
  });
  it('of a kind only, for the turn', () => {
    const t = attack('Whenever this creature attacks, exile the top three cards of your library. Until end of turn, you may cast noncreature spells from among those cards without paying their mana costs.', [[rite('Test A'), bear('Test Cub'), basic('Forest'), basic('Forest')], []]);
    t.d.run((s) => s.turn.step === 'main2' && s.zones.stack.length === 0, 300);
    expect(open(t)).toStrictEqual(['Test A']);
    t.cast(0, 'Test A');
    expect(countNamed(t, 'Treasure')).toBe(1);
  });
  it.each(['', ' without paying its mana cost'])('one spell uses the leave up%s', (free) => {
    const t = attack(`Whenever this creature attacks, exile the top two cards of your library. Until end of turn, you may cast a sorcery spell from among those cards${free}.`, [[rite('Test A', '{0}'), rite('Test B', '{0}'), basic('Forest')], []]);
    t.d.run((s) => s.turn.step === 'main2' && s.zones.stack.length === 0, 300);
    expect(open(t)).toStrictEqual(['Test A', 'Test B']);
    t.cast(0, 'Test A');
    expect(open(t)).toStrictEqual([]);
  });
});
