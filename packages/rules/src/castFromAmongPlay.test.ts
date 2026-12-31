// "You may cast a Vehicle or artifact creature spell from among them", paid for; "a spell with mana value X or less from among
// cards revealed this way"; "with mana value less than or equal to ..."; "exile the top seven cards of that player's library,
// then put a creature card from among them onto the battlefield under your control" (CR 608.2c, 608.2g, 601.2h, 202.3).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { fight, playTable, readCard, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const thing = (name: string, cost: string, type = 'Creature — Bear') => readCard(name, type, cost, type.includes('Vehicle') ? 'Crew 1' : '', '2/2');
const REST = ' Put the rest on the bottom of your library in a random order.';

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature enters, exile the top six cards of your library. You may cast a Vehicle or artifact creature spell from among them. Then put the rest on the bottom of your library in a random order.',
      "When ~ enters, exile the top six cards of your library. You may cast a Vehicle spell or artifact creature spell from among them. Put the rest on the bottom of their owner's library in a random order."],
    ['Whenever you cast a spell from your hand, reveal the top X cards of your library, where X is that spell\'s mana value. You may cast a spell with mana value X or less from among cards revealed this way without paying its mana cost.' + REST,
      "Whenever you cast a spell from your hand, reveal the top X cards of your library, where X is its mana value. You may cast a spell from among them without paying its mana cost if that spell's mana value is less than or equal to that of the first spell. Put the rest on the bottom of their owner's library in a random order."],
    // One card of that player's library is spoken of as "it", with an "if you don't" of its own.
    ["Whenever this creature deals combat damage to a player, exile the top card of that player's library. If it's a permanent card, you may put it onto the battlefield under your control. If you don't, you gain 1 life.",
      "Whenever ~ deals combat damage to a player, exile the top card of that player's library. If it's a permanent card, you may return it to the battlefield under your control. If you don't, you gain 1 life."],
    // Only looked at: nothing was exiled, and nothing shown.
    ['When this creature enters, look at the top three cards of your library. You may cast a spell from among the exiled cards without paying its mana cost.' + REST, 'by hand'],
    ['When this creature enters, look at the top three cards of your library. You may cast a spell from among cards revealed this way without paying its mana cost.' + REST, 'by hand'],
    // Nothing says what X is.
    ['When this creature enters, exile the top three cards of your library. You may cast a spell with mana value X or less from among them without paying its mana cost.', 'by hand'],
    ['When this creature enters, look at the top three cards of your library. Put a creature card from among them onto the battlefield.' + REST, 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const field = (t: PlayTable) => t.names(t.sc.state.zones.battlefield).filter((n) => n !== 'Mountain').sort();
  /** Takes the first card offered whose name is wanted; says yes to the rest. */
  const want = (...names: string[]): Chooser => (p, t) => {
    if (p.body.k === 'chooseObjects') { const ids = p.body.from.filter((id) => names.includes(t.names([id])[0] ?? '')); return { k: 'chooseObjects', objs: ids.slice(0, p.body.max) }; }
    return p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined;
  };
  it.each([['{1}', 1, ['Test Ace', 'Test Cart']], ['{9}{9}', 0, ['Test Ace']]] as const)('the spell costing %s is paid for', (cost, cast, left) => {
    const ace = readCard('Test Ace', 'Creature — Pilot', '{1}', 'When this creature enters, exile the top three cards of your library. You may cast a Vehicle or artifact creature spell from among them. Then put the rest on the bottom of your library in a random order.', '1/1');
    const t = playTable({ hands: [[ace], []], libraries: [[thing('Test Bear', '{1}'), thing('Test Cart', cost, 'Artifact — Vehicle'), thing('Test Rock', '{1}', 'Artifact'), thing('Test Deep', '{1}')], []], battlefield: [[basic('Mountain'), basic('Mountain')], []] });
    if (cast) t.cast(0, 'Test Ace', want('Test Cart'));
    else {
      // It cannot be paid for: the player takes the cast back, and the card goes with the rest (CR 601.2h).
      expect(() => t.cast(0, 'Test Ace', want('Test Cart'))).toThrow('no default');
      t.d.act(0, { t: 'cancel' });
      t.settle();
    }
    expect([field(t), t.sc.state.zones.exile.length, t.sc.state.zones.library[0]!.length, byHand(t)]).toEqual([left, 0, 4 - cast, 0]);
    // Nothing but the Vehicle is ever offered.
    const offered = t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? p.body.from : []));
    expect(new Set(offered).size).toBeLessThan(2);
  });
  it('no dearer than the first spell', () => {
    const bird = readCard('Test Bird', 'Enchantment', '{1}', "Whenever you cast a spell from your hand, reveal the top X cards of your library, where X is that spell's mana value. You may cast a spell with mana value X or less from among cards revealed this way without paying its mana cost." + REST);
    const play = (find: string) => {
      const t = playTable({ hands: [[thing('Test First', '{2}')], []], battlefield: [[bird], []], libraries: [[thing('Test Dear', '{3}'), thing('Test Even', '{2}'), thing('Test Deep', '{1}')], []] });
      t.cast(0, 'Test First', want(find));
      return [field(t), t.sc.state.zones.library[0]!.length, byHand(t)];
    };
    expect(play('Test Even')).toEqual([['Test Bird', 'Test Even', 'Test First'], 2, 0]);
    // Too dear, and out of reach: neither can be had.
    expect(play('Test Dear')).toEqual([['Test Bird', 'Test First'], 3, 0]);
    expect(play('Test Deep')).toEqual([['Test Bird', 'Test First'], 3, 0]);
  });
  it('no dearer than the greatest power attacking', () => {
    const cube = readCard('Test Cube', 'Artifact', '{1}', 'Whenever you attack, look at the top three cards of your library. You may cast a spell from among them with mana value less than or equal to the greatest power among attacking creatures you control without paying its mana cost.' + REST);
    const t = playTable({ battlefield: [[cube, thing('Test Bear', '{1}')], []], libraries: [[thing('Test Dear', '{3}'), thing('Test Even', '{2}'), thing('Test Deep', '{1}')], []] });
    fight(t, [['Test Bear', 1]], [], want('Test Dear', 'Test Even'));
    expect([field(t), t.sc.state.zones.library[0]!.length, byHand(t)]).toEqual([['Test Bear', 'Test Cube', 'Test Even'], 2, 0]);
  });
  it('as many off that player\'s library as the damage, and any number cast', () => {
    const fang = readCard('Test Fang', 'Creature — Snake', '{1}', 'Whenever this creature deals combat damage to a player, exile the top X cards of their library, where X is the amount of damage dealt. You may cast any number of spells with mana value X or less from among them without paying their mana costs.', '2/2');
    const t = playTable({ battlefield: [[fang], []], libraries: [[thing('Test Own', '{1}')], [thing('Test Dear', '{3}'), thing('Test Even', '{2}'), thing('Test Deep', '{1}')]] });
    fight(t, [['Test Fang', 1]], [], want('Test Dear', 'Test Even', 'Test Deep'));
    expect([field(t), t.names(t.sc.state.zones.exile), t.sc.state.zones.library.map((l) => l.length).slice(0, 2), byHand(t)]).toEqual([['Test Even', 'Test Fang'], ['Test Dear'], [1, 1], 0]);
  });
  it('one of that player\'s creatures comes over; the others stay in exile', () => {
    const lord = readCard('Test Lord', 'Creature — Demon', '{1}', "Whenever this creature deals combat damage to a player, exile the top three cards of that player's library, then put a creature card from among them onto the battlefield under your control.", '2/2');
    const play = (...lib: ReturnType<typeof thing>[]) => {
      const t = playTable({ battlefield: [[lord], []], libraries: [[thing('Test Own', '{1}')], [...lib, thing('Test Deep', '{1}')]] });
      fight(t, [['Test Lord', 1]], [], want('Test Ox'));
      return [t.sc.state.zones.battlefield.map((id) => [t.names([id])[0], t.sc.state.objects[id]?.controller]), t.sc.state.zones.exile.length, byHand(t)];
    };
    expect(play(thing('Test Bear', '{1}'), thing('Test Ox', '{9}'), thing('Test Rock', '{1}', 'Artifact'))).toEqual([[['Test Lord', 0], ['Test Ox', 0]], 2, 0]);
    expect(play(thing('Test Rock', '{1}', 'Artifact'), thing('Test Rock', '{1}', 'Artifact'), thing('Test Rock', '{1}', 'Artifact'))).toEqual([[['Test Lord', 0]], 3, 0]);
  });
});
