// Readings that played as if right and were not, found by comparing what real cards print with what the
// engine did; each with invented cards. Fifth round: what a ward cost is paid with, the counters a permanent
// enters with put on another one too, damage that can't be prevented, and tapping for mana that makes none.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, pick, playTable, readCard, say, type PlayTable } from './testing/play.js';
import { chars } from './characteristics.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text: string): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const zap = readCard('Test Zap', 'Instant', '{1}', 'Test Zap deals 3 damage to any target.');
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);

describe('who pays a ward cost chooses what with (CR 118.12, 702.21a)', () => {
  const pay = (cost: string, theirs: CardSpec[], hand: CardSpec[], what: string | null): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[being('Test Ward Ox', 'Ox', '4/4', 'Ward—' + cost)], theirs], hands: [[], [zap, ...hand]] });
    t.d.pass(0);
    t.cast(1, 'Test Zap', both(aimAt(['Test Ward Ox']), say(what !== null), pick(what ?? '')));
    return t;
  };
  it('the creature to put -1/-1 counters on (CR 701.68a)', () => {
    const t = pay('Blight 2.', [ox('Yak A', 3, 3), ox('Yak B', 3, 3)], [], 'Yak B');
    expect([countersOf(t, 'Yak A', '-1/-1'), countersOf(t, 'Yak B', '-1/-1'), t.sc.find('Test Ward Ox').damage]).toStrictEqual([0, 2, 3]);
  });
  it('the creature to sacrifice', () => {
    expect(board(pay('Sacrifice a creature.', [ox('Yak A'), ox('Yak B')], [], 'Yak B'))).toStrictEqual(['Test Ward Ox', 'Yak A']);
  });
  it('the card to discard, asked of that player alone', () => {
    const t = pay('Discard a card.', [], [ox('Calf A'), ox('Calf B')], 'Calf B');
    expect(t.names(t.hand(1))).toStrictEqual(['Calf A']);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => [p.seat, p.private])).toStrictEqual([[1, true]]);
  });
  it('is not asked with one thing to pay with, nor when they do not pay', () => {
    const one = pay('Sacrifice a creature.', [ox('Yak A')], [], 'Yak A');
    expect([board(one), one.asked.some((p) => p.body.k === 'chooseObjects')]).toStrictEqual([['Test Ward Ox'], false]);
    const no = pay('Sacrifice a creature.', [ox('Yak A'), ox('Yak B')], [], null);
    expect([board(no).length, no.sc.find('Test Ward Ox').damage, no.asked.some((p) => p.body.k === 'chooseObjects')]).toStrictEqual([3, 0, false]);
  });
});

describe('"the same number and kind of counters" as another creature was given (CR 122.6)', () => {
  const says = "Whenever you put one or more counters on another creature, if it's not a Kree, you may put the same number and kind of counters on Test Captain.";
  const table = (hand: CardSpec[]): PlayTable => playTable({ libraries: lands(2), battlefield: [[being('Test Captain', 'Human', '4/4', says), ox()], []], hands: [hand, []] });
  it('also by entering with them', () => {
    const t = table([being('Test Hydra', 'Hydra', '0/0', 'Test Hydra enters with three +1/+1 counters on it.')]);
    t.cast(0, 'Test Hydra', say(true));
    expect([countersOf(t, 'Test Captain'), countersOf(t, 'Test Hydra')]).toStrictEqual([3, 3]);
  });
  it('all kinds it entered with, once', () => {
    const t = table([being('Test Hydra', 'Hydra', '0/0', 'Test Hydra enters with two +1/+1 counters on it.\nTest Hydra enters with a flying counter on it.')]);
    t.cast(0, 'Test Hydra', say(true));
    expect([countersOf(t, 'Test Captain'), countersOf(t, 'Test Captain', 'flying'), t.asked.filter((p) => p.body.k === 'yesNo').length]).toStrictEqual([2, 1, 1]);
  });
  it('a Kree gives none, and one that was there gets what the event put on it', () => {
    const kree = table([being('Test Hydra', 'Kree Hydra', '0/0', 'Test Hydra enters with three +1/+1 counters on it.')]);
    kree.cast(0, 'Test Hydra', say(true));
    expect(countersOf(kree, 'Test Captain')).toBe(0);
    const gift = table([readCard('Test Gift', 'Instant', '{1}', 'Put two +1/+1 counters on target creature.')]);
    gift.cast(0, 'Test Gift', both(aimAt(['Test Ox']), say(true)));
    expect(countersOf(gift, 'Test Captain')).toBe(2);
  });
});

describe("damage that can't be prevented still has what follows its prevention (CR 615.12)", () => {
  const guard = being('Test Guard', 'Human', '1/1', 'Flash\nWhen Test Guard enters, choose target creature you control. If damage would be dealt to that creature this turn, prevent that damage and put that many +1/+1 counters on it.');
  const skull = readCard('Test Skull', 'Artifact', '{1}', "Damage can't be prevented.");
  /** Three damage to the ox: its counters and its damage. */
  const hit = (mine: (CardSpec | ReturnType<typeof placed>)[], hand: CardSpec[]): number[] => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox('Test Ox', 2, 9), ...mine], []], hands: [hand, [zap]] });
    if (hand.length > 0) t.cast(0, 'Test Guard', aimAt(['Test Ox']));
    t.d.pass(0);
    t.cast(1, 'Test Zap', aimAt(['Test Ox']));
    return [countersOf(t, 'Test Ox'), t.sc.find('Test Ox').damage];
  };
  it('that many counters, and the damage too', () => {
    expect(hit([], [guard])).toStrictEqual([3, 0]);
    expect(hit([skull], [guard])).toStrictEqual([3, 3]);
    expect(hit([skull], [])).toStrictEqual([0, 3]);
  });
  it('the same of an Equipment that says so', () => {
    const plate = placed(readCard('Test Plate', 'Artifact — Equipment', '{1}', 'If equipped creature would be dealt damage, prevent that damage and put that many +1/+1 counters on it.\nEquip {1}'), { attachedTo: 'Test Ox' });
    expect(hit([plate], [])).toStrictEqual([3, 0]);
    expect(hit([plate, skull], [])).toStrictEqual([3, 3]);
  });
  it('but nothing "for each 1 damage prevented this way": none was', () => {
    const vigil = readCard('Test Vigil', 'Enchantment', '{1}', 'If damage would be dealt to another creature you control, prevent that damage. Put a +1/+1 counter on that creature for each 1 damage prevented this way.');
    expect(hit([vigil], [])).toStrictEqual([3, 0]);
    expect(hit([vigil, skull], [])).toStrictEqual([0, 3]);
  });
});

describe('a permanent is tapped for mana only when the ability makes some (CR 106.12a)', () => {
  const thief = being('Test Thief', 'Goblin', '3/2', 'Whenever an opponent taps an artifact for mana, gain control of that artifact until the end of your next turn.');
  const owner = (elves: CardSpec[]): number => {
    const t = playTable({ libraries: lands(2), turn: { active: 1, priority: 1 }, battlefield: [[thief], [readCard('Test Dial', 'Artifact', '{1}', '{T}: Add {G} for each Elf you control.'), ...elves]] });
    t.d.act(1, { t: 'manaAbility', obj: t.sc.id('Test Dial'), ability: 0, choice: null });
    t.settle();
    return chars(t.sc.state, t.sc.lib, t.sc.id('Test Dial')).controller;
  };
  it('one Elf, one mana; no Elf, none', () => {
    expect(owner([being('Test Elf', 'Elf', '1/1', '')])).toBe(0);
    expect(owner([])).toBe(1);
  });
});

describe('a spell cast with flashback is exiled however it leaves the stack (CR 702.34a)', () => {
  const leaves = (says: string, way: 'graveyard' | 'hand'): string => {
    const psalm = readCard('Test Psalm', 'Sorcery', '{1}', 'You gain 5 life.\nFlashback {0}');
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Detour', 'Instant', '{0}', says), ...(way === 'hand' ? [psalm] : [])], []], graveyards: [way === 'graveyard' ? [psalm] : [], []] });
    t.put(0, 'Test Psalm');
    t.cast(0, 'Test Detour', aimAt(['Test Psalm']));
    expect(t.life(0)).toBe(40);
    return t.sc.find('Test Psalm').zone;
  };
  const detour = 'The owner of target spell, nonland permanent, or card in a graveyard puts it on their choice of the top or bottom of their library.';
  it('put into a library or returned to a hand by an effect; one cast from the hand goes there', () => {
    expect([leaves(detour, 'graveyard'), leaves(detour, 'hand')]).toStrictEqual(['exile', 'library']);
    expect([leaves("Return target spell to its owner's hand.", 'graveyard'), leaves("Return target spell to its owner's hand.", 'hand')]).toStrictEqual(['exile', 'hand']);
  });
});

describe('two effects that have damage dealt to one creature instead (CR 614.5, 614.9, 616.1f)', () => {
  const stand = (name: string): CardSpec => readCard(name, 'Instant', '{0}', 'Choose target creature you control. Until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead.');
  /** Three damage to this while two such effects, for A and then for B, are in force: what A and B are dealt. */
  const hit = (at: string | 0, second: boolean): number[] => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox('Ox A', 2, 9), ox('Ox B', 2, 9), ox('Ox C', 2, 9)], []], hands: [[stand('Stand A'), stand('Stand B')], [zap]] });
    t.cast(0, 'Stand A', aimAt(['Ox A']));
    if (second) t.cast(0, 'Stand B', aimAt(['Ox B']));
    t.d.pass(0);
    t.cast(1, 'Test Zap', aimAt([at]));
    return [t.life(0), ...['Ox A', 'Ox B', 'Ox C'].map((n) => t.sc.find(n).damage)];
  };
  it('each applies once, so the damage of one of the two comes back to it', () => {
    expect(hit('Ox A', true)).toStrictEqual([40, 3, 0, 0]);
    expect(hit('Ox B', true)).toStrictEqual([40, 0, 3, 0]);
  });
  it('one alone takes all of it', () => {
    expect([hit(0, false), hit('Ox C', false), hit('Ox A', false)]).toStrictEqual([[40, 3, 0, 0], [40, 3, 0, 0], [40, 3, 0, 0]]);
  });
});
