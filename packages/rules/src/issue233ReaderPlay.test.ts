// Small faults of the card-text reader (issue 233), each played through the engine: what the words say happens, and the wordings beside them stay as they were.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type Chooser } from './testing/play.js';
import { beast, charm, gained, instant, now, ox, sorcery, tableOf, wood } from './testing/wordingTable.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const typed = (type: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);

describe('"players you attacked this combat" (CR 508.1)', () => {
  const both3 = (words: string) => tableOf([[beast('Test Rider', words), ox('Test Ox')], [], []], { hands: [[], [readCard('Test Snipe', 'Instant', '{0}', 'Destroy target creature.')], []] });
  /** The ox that attacked the third player is destroyed while the ability waits. */
  const shot = (t: ReturnType<typeof both3>): void => {
    fight(t, [['Test Rider', 1], ['Test Ox', 2]], [], () => undefined);
  };
  it('counts a player whose only attacker has died since; "being attacked" does not', () => {
    for (const [words, life] of [['When Test Rider attacks, you gain life equal to the number of players you attacked this combat.', 2], ['When Test Rider attacks, you gain life equal to the number of players being attacked.', 1]] as const) {
      const t = both3(words);
      const before = t.life(0);
      // Everybody passes until the trigger is on the stack, and then the second player kills the ox.
      for (let i = 0; i < 200 && t.life(0) === before; i++) {
        const s = t.sc.state;
        if (s.pending) {
          const p = s.pending.prompts[0]!;
          if (p.body.k === 'attackers') t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Rider'), target: { player: 1 } }, { id: t.sc.id('Test Ox'), target: { player: 2 } }] } });
          else t.settle();
          continue;
        }
        if (s.zones.stack.length > 0 && s.turn.priority === 1 && t.sc.all('Test Snipe', { zone: 'hand' }).length > 0) { t.put(1, 'Test Snipe', aimAt(['Test Ox'])); continue; }
        t.d.pass(s.turn.priority!);
      }
      expect(t.sc.find('Test Ox').zone).toBe('graveyard');
      expect(t.life(0) - before).toBe(life);
    }
  });
  it('a plain attack on both counts two', () => {
    const t = both3('When Test Rider attacks, you gain life equal to the number of players you attacked this combat.');
    expect(gained(t, 0, () => shot(t))).toBe(2);
  });
});

describe('an Aura returned attached to a creature of your choice (CR 303.4i, 608.2d)', () => {
  const kite = readCard('Test Kite', 'Enchantment — Aura', '{1}', 'Enchant creature with flying\nEnchanted creature gets +1/+1.');
  const bird = (name: string) => creature(name, '{1}', 1, 1, { keywords: ['flying'] });
  const call = sorcery('Test Call', 'Return target Aura card from your graveyard to the battlefield attached to a creature you control.');
  it('only what it can enchant is offered', () => {
    const t = tableOf([[ox(), bird('Test Lark'), bird('Test Wren')], []], { hands: [[call], []], graveyards: [[kite], []] });
    t.cast(0, 'Test Call', both(aimAt(['Test Kite']), pick('Test Wren')));
    const asked = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(asked?.body.k === 'chooseObjects' && t.names(asked.body.from)).toStrictEqual(['Test Lark', 'Test Wren']);
    expect(now(t, 'Test Wren').power).toBe(2);
  });
  it('with none it stays where it is', () => {
    const t = tableOf([[ox()], []], { hands: [[call], []], graveyards: [[kite], []] });
    t.cast(0, 'Test Call', aimAt(['Test Kite']));
    expect(t.sc.find('Test Kite').zone).toBe('graveyard');
  });
});

describe('"the other" is the one that was not chosen (CR 608.2c)', () => {
  const stone = (name: string): CardSpec => creature(name, '{1}', 2, 2, { keywords: ['indestructible'] });
  it('also when what was chosen is still there', () => {
    const t = tableOf([[stone('Test One'), stone('Test Two')], []], { hands: [[sorcery('Test Coin', 'Choose two target creatures. Destroy one of them at random and put two +1/+1 counters on the other.')], []] });
    t.cast(0, 'Test Coin', aimAt(['Test One', 'Test Two']));
    expect([countersOf(t, 'Test One'), countersOf(t, 'Test Two')].sort()).toStrictEqual([0, 2]);
  });
  it('one exiled, counters on the other', () => {
    const t = tableOf([[ox('Test One'), ox('Test Two')], []], { hands: [[sorcery('Test Trade', 'Choose two target creatures you control. Exile one of those creatures and put two +1/+1 counters on the other.')], []] });
    t.cast(0, 'Test Trade', both(aimAt(['Test One', 'Test Two']), pick('Test One')));
    expect([t.sc.find('Test One').zone, countersOf(t, 'Test Two')]).toStrictEqual(['exile', 2]);
  });
  it('a sacrifice that is not possible', () => {
    const keep = charm('Test Ward', "Creatures you control can't be sacrificed.");
    const words = "Choose two target creatures controlled by the same player. That player sacrifices one of them. Return the other to its owner's hand.";
    const t = tableOf([[], [ox('Test One'), ox('Test Two')]], { hands: [[sorcery('Test Rift', words)], []] });
    t.cast(0, 'Test Rift', both(aimAt(['Test One', 'Test Two']), pick('Test Two')));
    expect([t.sc.find('Test One').zone, t.sc.find('Test Two').zone]).toStrictEqual(['hand', 'graveyard']);
    expect(keep.extra.length).toBe(1);
  });
});

describe('"this way" says whose it was (CR 608.2c)', () => {
  const decks = (text: string) => tableOf([[], []], { hands: [[sorcery('Test Count', text)], []], libraries: [[ox('A1'), ox('A2'), ox('A3'), ...wood('Wood A')], [ox('B1'), ox('B2'), ...wood('Wood B')]] });
  const life = (text: string, seat = 0): number => { const t = decks(text); return gained(t, seat, () => t.cast(0, 'Test Count', aimAt([1]))); };
  it('"put into your graveyard", "into a graveyard"', () => {
    expect(life('Each player mills three cards. You gain 1 life for each creature card put into your graveyard this way.')).toBe(3);
    expect(life('Each player mills three cards. You gain life equal to the number of creature cards put into your graveyard this way.')).toBe(3);
    expect(life('Each player mills three cards. You gain 1 life for each creature card put into a graveyard this way.')).toBe(5);
    expect(life('Mill three cards. You gain 1 life for each creature card put into your graveyard this way.')).toBe(3);
    expect(life('Target opponent mills three cards. You gain 1 life for each creature card put into their graveyard this way.')).toBe(2);
    expect(life('Each opponent mills three cards. You gain 1 life for each creature card put into their graveyard this way.')).toBe(2);
  });
  it('"you drew", "drawn"', () => {
    expect(life('Each player draws two cards. You gain 1 life for each card you drew this way.')).toBe(2);
    expect(life('Each player draws two cards. You gain life equal to the number of cards you drew this way.')).toBe(2);
    expect(life('Each player draws two cards. You gain 1 life for each card drawn this way.')).toBe(4);
    expect(life('Draw two cards. You gain 1 life for each card you drew this way.')).toBe(2);
  });
});

describe('a hand and a graveyard exiled at once (CR 608.2c)', () => {
  const bell = charm('Test Bell', 'Whenever one or more cards are exiled, you gain 1 life.');
  it.each(["Exile all cards from target player's hand and graveyard.", 'Exile all cards from all hands and graveyards.', "Exile all cards from all opponents' hands and graveyards."])('%s', (words) => {
    const t = playedWhole({ battlefield: [[bell], []], hands: [[sorcery('Test Void', words)], [ox('In Hand')]], graveyards: [[], [ox('In Yard')]], libraries: [wood('A'), wood('B')] });
    const life = gained(t, 0, () => t.cast(0, 'Test Void', aimAt([1])));
    expect([t.sc.find('In Hand').zone, t.sc.find('In Yard').zone, life]).toStrictEqual(['exile', 'exile', 1]);
  });
  it('after another target the player is the second', () => {
    const t = tableOf([[], [ox('Gone')]], { hands: [[sorcery('Test Void', "Destroy target creature. Exile all cards from target player's hand and graveyard.")], [ox('In Hand')]] });
    t.cast(0, 'Test Void', aimAt(['Gone'], [1]));
    expect([t.sc.find('In Hand').zone, t.sc.find('Gone').zone]).toStrictEqual(['exile', 'exile']);
  });
});

describe('a creature chosen as the source dies (CR 608.2c)', () => {
  it.each([['The chosen creature gets +2/+2 until end of turn.', 4], ['The chosen creature gains trample until end of turn. The chosen creature gets +2/+2 until end of turn.', 4]])('%s', (words, power) => {
    const t = tableOf([[beast('Test Heir', 'When Test Heir dies, choose a creature you control. ' + words), ox(), ox('Test Cow')], []], { hands: [[instant('Test Axe', 'Destroy target creature.')], []] });
    t.cast(0, 'Test Axe', both(aimAt(['Test Heir']), pick('Test Ox')));
    expect([now(t, 'Test Ox').power, now(t, 'Test Cow').power]).toStrictEqual([power, 2]);
  });
});

describe('a move with a target for the card and one for what it is attached to (CR 115.3)', () => {
  it('asks for both', () => {
    const wear = readCard('Test Wear', 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature gets +1/+1.');
    const t = tableOf([[ox(), ox('Test Cow')], []], { hands: [[sorcery('Test Dress', 'Return target Aura card from your graveyard to the battlefield attached to target creature you control.')], []], graveyards: [[wear], []] });
    t.cast(0, 'Test Dress', aimAt(['Test Wear'], ['Test Cow']));
    expect([now(t, 'Test Ox').power, now(t, 'Test Cow').power]).toStrictEqual([2, 3]);
  });
});
