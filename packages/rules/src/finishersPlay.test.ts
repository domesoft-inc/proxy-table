// Wordings that finish decks, read from invented card text and played: damage that can't be prevented and
// damage as though from wither (CR 615.12, 702.80a), compleated (CR 702.150a), all the creatures of an attack
// (CR 508.1), mana that depends on a condition (CR 605.1a), a permanent like the last card it exiled (CR 607.2a),
// a spell countered into exile and cast from there, a free spell of the same kind, and choices under a total.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { aimAt, fight, pick, playTable, read as readWritten, readCard, readings, say, written } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const lands = (n: number, name: 'Plains' | 'Swamp' = 'Plains'): CardSpec[] => Array.from({ length: n }, () => basic(name));
const libs = (): CardSpec[][] => [lands(9), lands(9), lands(9)];
const read = (text: string, type = 'Artifact'): string[] => readings(written('Test Words', type, '{1}', text));

describe("damage can't be prevented; all damage as though its source had wither", () => {
  const shield = readCard('Test Shield', 'Artifact', '{1}', '{0}: Prevent the next 3 damage that would be dealt to any target this turn.');
  const dart = readCard('Test Dart', 'Artifact', '{1}', '{0}: ~ deals 2 damage to any target.');
  const torment = readCard('Test Anguish', 'Enchantment', '{1}', "Damage can't be prevented.\nAll damage is dealt as though its source had wither.");
  const quiet = readCard('Test Verdict', 'Artifact', '{1}', "{0}: Damage can't be prevented this turn.");
  it('passes a shield, and leaves -1/-1 counters on creatures', () => {
    const run = (extra: CardSpec[], before?: string): [number, number] => {
      const t = playTable({ libraries: libs().slice(0, 2), battlefield: [[shield, dart, ...extra], [creature('Test Ox', '{1}', 3, 3)]] });
      if (before) t.activate(0, before, 0);
      t.activate(0, 'Test Shield', 0, aimAt(['Test Ox']));
      t.activate(0, 'Test Dart', 0, aimAt(['Test Ox']));
      const ox = t.sc.find('Test Ox');
      return [ox.damage, ox.counters['-1/-1'] ?? 0];
    };
    expect([run([]), run([torment]), run([quiet], 'Test Verdict'), run([quiet])]).toStrictEqual([[0, 0], [0, 2], [2, 0], [0, 0]]);
  });
  it('is read whole or not at all', () => {
    for (const near of ["Combat damage that would be dealt by creatures you control can't be prevented by artifacts.", 'All damage is dealt as though its source had wither and trample.']) expect(read(near, 'Enchantment').join(), near).not.toBe('understood');
  });
});

describe('compleated', () => {
  const walker = readWritten(written('Test Walker', 'Legendary Planeswalker — Test', '{B/P}{B/P}', 'Compleated\n[+1]: Draw a card.', { loyalty: '6' }));
  it('enters with two fewer loyalty counters for each symbol paid with life', () => {
    const run = (swamps: number): [number, number] => {
      const t = playTable({ libraries: libs().slice(0, 2), pools: ['', ''], hands: [[walker], []], battlefield: [lands(swamps, 'Swamp'), []] });
      const had = t.sc.state.players[0]!.life;
      t.cast(0, 'Test Walker');
      return [t.sc.find('Test Walker').counters.loyalty ?? 0, had - t.sc.state.players[0]!.life];
    };
    expect([run(2), run(1), run(0)]).toStrictEqual([[6, 0], [4, 2], [2, 4]]);
  });
});

describe('every creature of an attack', () => {
  it('is meant by "those creatures", however many there are', () => {
    const banner = readCard('Test Banner', 'Artifact', '{1}', 'Whenever you attack with two or more creatures, those creatures get +2/+0 until end of turn.');
    const always = readCard('Test Drum', 'Artifact', '{1}', 'Whenever you attack, those creatures get +0/+1 until end of turn.');
    const run = (attack: string[]): (number | null)[][] => {
      const t = playTable({ libraries: libs().slice(0, 2), battlefield: [[banner, always, creature('Test Elf', '{1}', 1, 1), creature('Test Ox', '{1}', 3, 3), creature('Test Orc', '{1}', 2, 2)], []] });
      fight(t, attack.map((a): [string, Seat] => [a, 1]));
      return ['Test Elf', 'Test Ox', 'Test Orc'].map((n) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(n)); return [d.power, d.toughness]; });
    };
    expect(run(['Test Elf', 'Test Ox'])).toStrictEqual([[3, 2], [5, 4], [2, 2]]);
    expect(run(['Test Orc'])).toStrictEqual([[1, 1], [3, 3], [2, 3]]);
  });
});

describe('mana that depends on a condition', () => {
  const druid = readCard('Test Druid', 'Creature — Druid', '{1}', '{T}: Add one mana of any type that a land you control could produce. If ~ has a +1/+1 counter on it, add three mana of that type instead.\n{0}: Put a +1/+1 counter on ~.', '0/2');
  const ogre = creature('Test Ogre', '{G}{G}{G}', 3, 3);
  it('is a mana ability, and pays for a spell only when the condition holds', () => {
    const run = (grow: boolean): boolean => {
      const t = playTable({ libraries: libs().slice(0, 2), pools: ['', ''], hands: [[ogre], []], battlefield: [[druid, basic('Forest')], []] });
      if (grow) t.activate(0, 'Test Druid', 1);
      try { t.cast(0, 'Test Ogre'); } catch { /* not enough mana */ }
      return t.sc.find('Test Ogre').zone === 'battlefield';
    };
    expect([run(true), run(false)]).toStrictEqual([true, false]);
  });
});

describe('the last creature card it exiled', () => {
  const twin = readCard('Test Twin', 'Artifact Creature — Shapeshifter', '{1}', "{0}: Exile target nontoken creature.\nAs long as a card exiled with ~ is a creature card, ~ has the power, toughness, and creature types of the last creature card exiled with it. It's still a Shapeshifter.", '2/4');
  it('gives its size and creature types, the newest first', () => {
    const t = playTable({ libraries: libs().slice(0, 2), battlefield: [[twin], [creature('Test Elf', '{1}', 1, 1, { subtypes: ['Elf'] }), creature('Test Ox', '{1}', 5, 6, { subtypes: ['Ox'] })]] });
    const now = (): unknown => { const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Twin')); return [d.power, d.toughness, [...d.subtypes].sort()]; };
    expect(now()).toStrictEqual([2, 4, ['Shapeshifter']]);
    t.activate(0, 'Test Twin', 0, aimAt(['Test Ox']));
    expect(now()).toStrictEqual([5, 6, ['Ox', 'Shapeshifter']]);
    t.activate(0, 'Test Twin', 0, aimAt(['Test Elf']));
    expect(now()).toStrictEqual([1, 1, ['Elf', 'Shapeshifter']]);
  });
});

describe('a spell countered into exile', () => {
  const ward = readCard('Test Dismissal', 'Instant', '{1}', "Counter target spell. If that spell is countered this way, exile it instead of putting it into its owner's graveyard, then you may cast it without paying its mana cost.");
  const plain = readCard('Test Denial', 'Instant', '{1}', "Counter target spell. If that spell is countered this way, exile it instead of putting it into its owner's graveyard.");
  const ox = creature('Test Ox', '{1}', 3, 3);
  const run = (counter: CardSpec, name: string, yes: boolean): [string, Seat] => {
    const t = playTable({ libraries: libs().slice(0, 2), hands: [[ox], [counter]] });
    const id = t.put(0, 'Test Ox');
    t.d.pass(0);
    t.cast(1, name, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : say(yes)(p, t)));
    const o = t.sc.find('Test Ox');
    return [o.zone, o.controller];
  };
  it('is cast from there by the one who countered it, or stays there', () => {
    expect([run(ward, 'Test Dismissal', true), run(ward, 'Test Dismissal', false), run(plain, 'Test Denial', true)]).toStrictEqual([['battlefield', 1], ['exile', 0], ['exile', 0]]);
  });
});

describe('a cheaper spell of the same kind, or a token instead', () => {
  const pair = readCard('Test Pair', 'Creature — Test', '{1}', "Whenever you cast your first instant or sorcery spell each turn, you may cast a spell with lesser mana value that shares a card type with it from your hand without paying its mana cost. If you don't, create First Ember Bright, a legendary 2/1 red Monkey creature token. It gains haste until end of turn.", '2/4');
  const big = readCard('Test Lesson', 'Sorcery', '{3}', 'You gain 3 life.');
  const small = readCard('Test Hint', 'Sorcery', '{1}', 'You gain 1 life.');
  const other = readCard('Test Trick', 'Instant', '{1}', 'You gain 5 life.');
  it('offers only those, and makes the token when none is cast', () => {
    const run = (choose: string[], hand = [big, small, other, creature('Test Elf', '{1}', 1, 1)]): [number, boolean] => {
      const t = playTable({ libraries: libs().slice(0, 2), hands: [hand, []], battlefield: [[pair], []] });
      const had = t.life(0);
      t.cast(0, 'Test Lesson', (p) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? (expect(t.names(p.body.from)).toStrictEqual(['Test Hint']), pick(...choose)(p, t)) : undefined));
      const token = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.name === 'First Ember Bright');
      return [t.life(0) - had, token?.keywords.includes('haste') === true];
    };
    expect([run(['Test Hint']), run([]), run([], [big, other])]).toStrictEqual([[4, false], [3, true], [3, true]]);
  });
  it('is read whole or not at all', () => {
    expect(read("Whenever you cast a spell, you may cast a spell with lesser mana value that shares a color with it from your hand without paying its mana cost.").join()).not.toBe('understood');
  });
});

describe('any number under a total, and the rest', () => {
  const cull = readCard('Test Cull', 'Sorcery', '{1}', 'Each player chooses any number of creatures they control with total power 4 or less, then sacrifices all other creatures they control.');
  it('is each player\'s own choice', () => {
    const t = playTable({ libraries: libs().slice(0, 2), hands: [[cull], []], battlefield: [
      [creature('Test Elf', '{1}', 1, 1), creature('Test Ox', '{1}', 3, 3), creature('Test Giant', '{1}', 5, 5)], [creature('Test Orc', '{1}', 2, 2), creature('Test Boar', '{1}', 3, 3)]] });
    t.cast(0, 'Test Cull', (p) => (p.seat === 0 ? pick('Test Elf', 'Test Ox')(p, t) : undefined));
    expect(['Test Elf', 'Test Ox', 'Test Giant', 'Test Orc', 'Test Boar'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'battlefield', 'graveyard', 'battlefield', 'graveyard']);
  });
  it('refuses a choice over the total', () => {
    const t = playTable({ libraries: libs().slice(0, 2), hands: [[cull], []], battlefield: [[creature('Test Ox', '{1}', 3, 3), creature('Test Boar', '{1}', 2, 2)], []] });
    expect(() => t.cast(0, 'Test Cull', pick('Test Ox', 'Test Boar'))).toThrow();
  });
});

describe('small wordings', () => {
  it('a copy for every player but the one who controlled it', () => {
    const split = readCard('Test Fracture', 'Sorcery', '{1}', "Exile target nonland permanent. Each player other than its controller creates a token that's a copy of it.");
    const t = playTable({ players: 3, libraries: libs(), hands: [[split], [], []], battlefield: [[], [creature('Test Ox', '{1}', 3, 3)], []] });
    t.cast(0, 'Test Fracture', aimAt(['Test Ox']));
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).map((d) => [d.name, d.controller])).toStrictEqual([['Test Ox', 0], ['Test Ox', 2]]);
  });
  it('a token whose name has the name of the card in it', () => {
    const keep = readCard('Ember Keep', 'Artifact', '{1}', '{0}: Create a 0/1 red Kobold creature token named Kobolds of Ember Keep.');
    const t = playTable({ libraries: libs().slice(0, 2), battlefield: [[keep], []] });
    t.activate(0, 'Ember Keep', 0);
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name)).toStrictEqual(['Ember Keep', 'Kobolds of Ember Keep']);
  });
  it('a player with the most life, whose creatures do not block', () => {
    const gate = readCard('Test Gate', 'Artifact', '{1}', "{0}: Choose a player with the most life or tied for most life. Target creature can't be blocked by creatures that player controls this turn.");
    const t = playTable({ players: 3, libraries: libs(), battlefield: [[gate, creature('Test Elf', '{1}', 1, 1)], [], []] });
    t.sc.state.players[1]!.life = 50; t.sc.state.players[2]!.life = 50;
    let offered: Seat[] = [];
    t.activate(0, 'Test Gate', 0, (p) => { if (p.body.k === 'choosePlayer') { offered = p.body.options; return { k: 'choosePlayer', seat: 2 }; } return aimAt(['Test Elf'])(p, t); });
    expect(offered).toStrictEqual([1, 2]);
  });
  it('damage by toughness, for a turn', () => {
    const drill = readCard('Test Drill', 'Artifact', '{1}', "{0}: Until end of turn, target creature with defender gains haste, can attack as though it didn't have defender, and assigns combat damage equal to its toughness rather than its power.");
    const t = playTable({ libraries: libs().slice(0, 2), battlefield: [[drill, creature('Test Wall', '{1}', 0, 5, { keywords: ['defender'] })], []] });
    const had = t.life(1);
    t.activate(0, 'Test Drill', 0, aimAt(['Test Wall']));
    fight(t, [['Test Wall', 1]]);
    expect(had - t.life(1)).toBe(5);
  });
});
