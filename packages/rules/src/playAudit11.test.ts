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

describe('"copy that spell if it targets a permanent or player", of a spell that was countered (CR 608.2h)', () => {
  const words = 'Whenever you cast your second spell each turn, copy that spell if it targets a permanent or player, and you may choose new targets for the copy. If you don\'t copy a spell this way, draw a card.';
  /** The second spell of the turn is countered before the ability resolves. The cards drawn, and what was left to do by hand. */
  const countered = (second: CardSpec): unknown[] => {
    const deny = readCard('Test Deny', 'Instant', '{U}', 'Counter target spell.');
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test First', 'Instant', '{1}', 'You gain 1 life.'), second], [deny]], battlefield: [[being('Test Monk', 'Spirit', '4/4', words)], []] });
    t.cast(0, 'Test First');
    t.put(0, second.card.name, aimAt([1]));
    t.d.pass(0);
    const at = t.sc.state.zones.stack.find((id) => t.sc.state.objects[id]?.kind === 'card') as string;
    t.cast(1, 'Test Deny', (p) => (p.body.k === 'targets' && JSON.stringify(p.body.legal).includes(at) ? { k: 'targets', chosen: [[{ obj: at }]] } : undefined));
    return [t.hand(0).length, lives(t), t.asked.flatMap((p) => (p.body.k === 'resolveByHand' ? [p.body.text.slice(0, 16)] : []))];
  };
  it('one that targeted a player still did: no card is drawn, and the copy is made of what the spell last was (CR 707.10)', () => {
    expect(countered(readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.'))).toStrictEqual([0, [41, 37], []]);
  });
  it('for one that had no target a card is drawn', () => {
    expect(countered(readCard('Test Balm', 'Instant', '{W}', 'You gain 3 life.'))).toStrictEqual([1, [41, 40], []]);
  });
});

describe('"each opponent attacking that player does the same" (CR 508.6, 608.2h)', () => {
  const curse = readCard('Test Curse', 'Enchantment — Aura Curse', '{1}', 'Enchant player\nWhenever enchanted player is attacked, create a Gold token. Each opponent attacking that player does the same. (A Gold token is an artifact with "Sacrifice this token: Add one mana of any color.")');
  const trap = being('Test Trap', 'Wall', '0/4', 'Whenever a creature attacks you, destroy that creature.');
  /** Seat 2 attacks the cursed seat 1, whose creature may destroy what attacks it before the Curse's ability resolves. Who got a Gold token. */
  const golds = (theirs: CardSpec[], attacks: [string, 0 | 1][]): number[] => {
    const t = playTable({ players: 3, libraries: lands(3), turn: { active: 2 }, battlefield: [[curse], theirs, attacks.map(([name]) => creature(name, '{1}', 2, 2))] });
    (t.sc.find('Test Curse') as { attachedTo: unknown }).attachedTo = { player: 1 };
    fight(t, attacks);
    return t.sc.state.players.map((_p, seat) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Gold' && t.sc.state.objects[id]?.controller === seat).length);
  };
  it('the opponent who attacks them gets one too', () => {
    expect(golds([], [['Test Ox', 1]])).toStrictEqual([1, 0, 1]);
  });
  it('not one whose creatures attack them no more as it resolves, nor for a creature that attacks somebody else', () => {
    expect(golds([trap], [['Test Ox', 1]])).toStrictEqual([1, 0, 0]);
    expect(golds([trap], [['Test Ox', 1], ['Test Yak', 0]])).toStrictEqual([1, 0, 0]);
  });
});

describe('what a question offers a player, or threatens them with, is said to them in full (CR 608.2d)', () => {
  const asks = (t: PlayTable): unknown[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [[p.seat, p.body.text]] : []));
  it('"that player discards two cards unless they discard a land card": what comes of a no, to you and to another player', () => {
    const study = readCard('Test Study', 'Sorcery', '{1}', 'Target player draws three cards. Then that player discards two cards unless they discard a land card.');
    const of = (seat: 0 | 1): unknown[] => {
      const t = playTable({ libraries: lands(2), hands: [[study], []] });
      t.cast(0, 'Test Study', aimAt([seat]));
      return asks(t);
    };
    expect([of(0), of(1)]).toStrictEqual([0, 1].map((seat) => [[seat, 'Discard a land? If you do not: discard two cards.']]));
  });
  it('"each player may discard their hand and draw five cards"', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Wheel', 'Sorcery', '{1}', 'Each player may discard their hand and draw five cards.')], []] });
    t.cast(0, 'Test Wheel');
    expect(asks(t)).toStrictEqual([0, 1].map((seat) => [seat, 'You may: discard your hand, then draw five cards']));
  });
  it('"unless that player pays {1}": who gets what when they do not', () => {
    const t = playTable({ libraries: lands(2), turn: { active: 1 }, battlefield: [[readCard('Test Toll', 'Enchantment', '{1}', 'Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.')], []], hands: [[], [readCard('Test Balm', 'Instant', '{W}', 'You gain 3 life.')]] });
    t.cast(1, 'Test Balm');
    expect(asks(t).slice(0, 1)).toStrictEqual([[1, 'Pay {1}? If you do not: Seat 1 may draw a card.']]);
  });
});

describe('questions that say what is chosen', () => {
  const textsOf = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'yesNo' || p.body.k === 'chooseObjects' ? [p.body.text] : []));
  it('"up to X target creatures": the prompt says how much X is (CR 601.2c)', () => {
    const horn = readCard('Test Horn', 'Enchantment', '{1}', 'Whenever you attack, put a +1/+1 counter on each of up to X target creatures you control, where X is the number of opponents you attacked this turn.');
    const t = playTable({ players: 3, libraries: lands(3), battlefield: [[horn, creature('Test Ox', '{1}', 2, 2), creature('Test Yak', '{1}', 2, 2)], [], []] });
    fight(t, [['Test Ox', 1], ['Test Yak', 2]]);
    expect(t.asked.flatMap((p) => (p.body.k === 'targets' ? p.body.reqs.map((r) => [r.text, r.max]) : []))).toStrictEqual([['up to X (2) target creatures you control', 2]]);
  });
  it('proliferate asks about another player as every other question does, "Seat 2", which the table shows as a name (CR 701.34a)', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Spread', 'Sorcery', '{1}', 'Proliferate.')], []] });
    (t.sc.state.players[1] as { poison: number }).poison = 1;
    t.cast(0, 'Test Spread');
    expect(textsOf(t)).toStrictEqual(['Does Seat 2 get one more of each kind of counter they have?']);
  });
  it('discover says what becomes of the card when it is not cast; cascade has nothing to say (CR 701.57a, 702.85a)', () => {
    const dig = (words: string): string[] => {
      const t = playTable({ libraries: [[creature('Test Ox', '{1}', 2, 2), basic('Plains')], []], hands: [[readCard('Test Dig', 'Sorcery', '{4}', words)], []] });
      t.cast(0, 'Test Dig');
      return textsOf(t);
    };
    expect([dig('Discover 3.'), dig('Cascade')]).toStrictEqual([['Discover: cast Test Ox without paying its mana cost? If you do not, it is put into your hand.'], ['Cascade: cast Test Ox without paying its mana cost?']]);
  });
});

describe('costs that are paid with cards (CR 118.3, 601.2h, 702.74a)', () => {
  const imp = being('Test Imp', 'Elemental', '3/3', 'When this creature enters, you gain 2 life.\nEvoke—Exile a red card from your hand.', '{3}{R}');
  const red = (name: string): CardSpec => readCard(name, 'Instant', '{R}', 'You gain 1 life.');
  /** The imp cast for its evoke cost with these red cards in hand: what was asked, and what is left in the hand. */
  const evoke = (...reds: string[]): { asked: string[]; hand: string[] } => {
    const t = playTable({ libraries: lands(2), hands: [[imp, ...reds.map(red)], []] });
    t.cast(0, 'Test Imp', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /evoke/.test(x))] } : undefined));
    return { asked: t.asked.flatMap((p) => (p.body.k === 'modes' ? p.body.texts.filter((x) => /evoke/.test(x)) : p.body.k === 'chooseObjects' ? [p.body.text] : [])), hand: t.names(t.hand(0)) };
  };
  it('the way to cast it is said as a sentence, and a cost of mana as before', () => {
    expect(evoke('Test Spark').asked[0]).toBe('Pay its evoke cost (exile a red card in your hand) rather than its mana cost');
    const t = playTable({ libraries: lands(2), hands: [[being('Test Elk', 'Elemental', '3/3', 'Evoke {R}', '{3}{R}')], []] });
    t.cast(0, 'Test Elk');
    expect(t.asked.flatMap((p) => (p.body.k === 'modes' ? p.body.texts : []))).toContain('Pay its evoke cost {R} rather than its mana cost');
  });
  it('of several cards the payer chooses one, and is told what for', () => {
    expect(evoke('Test Spark', 'Test Flash')).toStrictEqual({ asked: ['Pay its evoke cost (exile a red card in your hand) rather than its mana cost', 'Choose what to exile to pay for Test Imp'], hand: ['Test Flash'] });
  });
  it('the only card that can pay is no question', () => {
    expect(evoke('Test Spark')).toStrictEqual({ asked: ['Pay its evoke cost (exile a red card in your hand) rather than its mana cost'], hand: [] });
  });
  it('so with a sacrifice for an ability', () => {
    const altar = readCard('Test Altar', 'Artifact', '{1}', 'Sacrifice a creature: You gain 1 life.');
    const given = (n: number): unknown[] => {
      const t = playTable({ libraries: lands(2), battlefield: [[altar, ...['Test Ox', 'Test Yak'].slice(0, n).map((name) => creature(name, '{1}', 2, 2))], []] });
      t.activate(0, 'Test Altar', 0);
      return [t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : [])), lives(t)[0], t.sc.state.zones.battlefield.length];
    };
    expect([given(1), given(2)]).toStrictEqual([[[], 41, 1], [['Choose what to sacrifice to pay for Test Altar'], 41, 2]]);
  });
});
