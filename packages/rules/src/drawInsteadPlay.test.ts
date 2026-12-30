// "If an opponent would draw a card ..., instead that player skips that draw and you draw a card"
// (CR 614.11): the draw goes to another player with the record of the effects it has had already
// (CR 614.5, 616.1f), also over a question. Read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const lands = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const TEXT = 'If an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card.';
const thief = (name = 'Test Thief'): CardSpec => readCard(name, 'Creature — Rogue', '{1}', TEXT, '1/1');
const twice = readCard('Test Twice', 'Enchantment', '{1}', 'If you would draw a card, draw two cards instead.');
const gift = (n: string): CardSpec => readCard('Test Gift', 'Artifact', '{1}', '{0}: You draw ' + n + '.');
const table = (mine: CardSpec[], theirs: CardSpec[], more: object = {}): PlayTable =>
  playTable({ libraries: [lands(20), lands(20)], hands: [[], []], battlefield: [mine, theirs], ...more });
const hands = (t: PlayTable): number[] => [t.hand(0).length, t.hand(1).length];

describe('a draw handed to another player', () => {
  it('gives every card of an effect to the other player, and leaves their own draws alone', () => {
    const t = table([gift('three cards')], [thief()]);
    t.activate(0, 'Test Gift', 0);
    expect(hands(t)).toStrictEqual([0, 3]);
    const own = table([gift('three cards'), thief()], []);
    own.activate(0, 'Test Gift', 0);
    expect(hands(own)).toStrictEqual([3, 0]);
  });
  it('lets the first draw of the draw step be, and no other', () => {
    const t = table([], [thief()], { turn: { active: 1 } });
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    expect(t.hand(0).length).toBe(1);
    // Made into two, the second of them is not the first one.
    const two = table([twice], [thief()], { turn: { active: 1 } });
    const had = two.hand(1).length;
    two.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    expect([two.hand(0).length, two.hand(1).length - had]).toStrictEqual([1, 1]);
  });
  it('is not handed back and forth between two of them', () => {
    const t = table([gift('two cards'), thief('Test Thief One')], [thief('Test Thief Two')]);
    t.activate(0, 'Test Gift', 0);
    // Theirs takes each draw, then yours takes it back, and theirs has had its turn.
    expect(hands(t)).toStrictEqual([2, 0]);
  });
  it('meets what the other player has: their draw is doubled, also after a doubling of the first one', () => {
    const t = table([gift('a card')], [thief(), twice]);
    t.activate(0, 'Test Gift', 0);
    expect(hands(t)).toStrictEqual([0, 2]);
    // The player who would draw says which applies first (CR 616.1): doubled first, two cards go over.
    for (const first of ['Test Thief', 'Test Twice']) {
      const both = table([gift('a card'), twice], [thief()]);
      both.activate(0, 'Test Gift', 0, (p) => (p.body.k === 'replacement' ? { k: 'replacement', choice: p.body.options.findIndex((o) => String(typeof o === 'string' ? o : JSON.stringify(o)).includes(first)) } : undefined));
      expect(hands(both), first).toStrictEqual([0, first === 'Test Twice' ? 2 : 1]);
    }
  });
  it('waits when the other player is asked something, and then goes on with the rest', () => {
    const pace = readCard('Test Pace', 'Enchantment', '{1}', 'If you would draw a card, you may untap an artifact instead.');
    const rod = readCard('Test Rod', 'Artifact', '{1}', '{T}: You gain 1 life.');
    const t = table([gift('two cards')], [thief(), pace, rod]);
    t.sc.find('Test Rod').status.tapped = true;
    const asked: number[] = [];
    t.activate(0, 'Test Gift', 0, (p) => { if (p.body.k !== 'chooseObjects') return undefined; asked.push(p.seat); return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) }; });
    // The first is the Rod untapped, the second a card: nothing is tapped any more.
    expect([asked, hands(t), t.sc.find('Test Rod').status.tapped]).toStrictEqual([[1], [0, 1], false]);
  });
  it('does not make a player draw who cannot', () => {
    const lock = readCard('Test Lock', 'Enchantment', '{1}', 'Each player can\'t draw more than one card each turn.');
    const t = table([gift('three cards'), lock], [thief()]);
    t.activate(0, 'Test Gift', 0);
    expect(t.hand(1).length).toBeLessThanOrEqual(1);
    expect(t.hand(0).length).toBe(0);
  });
});

describe('the words', () => {
  it('are read whole or not at all', () => {
    const read = (text: string): string[] => readings(written('Test Words', 'Creature — Rogue', '{1}', text, { pt: '1/1' }));
    expect(read(TEXT)).toStrictEqual(['understood']);
    expect(read('If an opponent would draw a card, instead that player skips that draw and you draw a card.')).toStrictEqual(['understood']);
    for (const near of ['If an opponent would draw a card, instead that player skips that draw and you may draw a card.', 'If an opponent would draw a card, instead that player discards a card and you draw a card.']) expect(read(near).join(), near).not.toBe('understood');
  });
});
