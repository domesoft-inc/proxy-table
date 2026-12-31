// Cards a review of the card reader found carried out wrongly: each case is an invented card whose words
// were read as something else, played to the end.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name: string, cost = '{1}', p = 2, t = 2): CardSpec => creature('Test ' + name, cost, p, t);
const spell = (name: string, text: string, cost = '{0}'): CardSpec => readCard('Test ' + name, 'Instant', cost, text);
const thing = (name: string, type: string, text: string, cost = '{1}'): CardSpec => readCard('Test ' + name, type, cost, text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const where = (t: PlayTable, ...names: string[]): string[] => names.map((name) => t.sc.find('Test ' + name).zone);

describe('G34: "cards you don\'t own with stash counters on them"', () => {
  const bones = readCard('Test Bones', 'Creature — Skeleton Rogue', '{B}', "Whenever an opponent discards a card, exile it with a stash counter on it.\nDuring your turn, you may play cards you don't own with stash counters on them from exile, and mana of any type can be spent to cast those spells.", '1/3');
  it("are never your own, whoever put the counter there (CR 108.3)", () => {
    const rot = (): CardSpec => spell('Rot', 'Each player discards a card.');
    const t = playTable({ libraries: [lands(), lands()], hands: [[rot(), thing('Mine', 'Artifact', '')], [thing('Theirs', 'Artifact', '')]], battlefield: [[bones], [bones]], pools: ['GG', ''] });
    t.cast(0, 'Test Rot');
    expect(where(t, 'Mine', 'Theirs')).toStrictEqual(['exile', 'exile']);
    expect(() => t.d.act(0, { t: 'cast', obj: t.sc.id('Test Mine'), face: 'front' })).toThrow();
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Theirs'), face: 'front' });
    t.settle();
    expect(where(t, 'Mine', 'Theirs')).toStrictEqual(['exile', 'battlefield']);
  });
});

describe('G35: "cast a nonlegendary spell from your hand without paying its mana cost"', () => {
  it('offers neither a legendary card nor a land', () => {
    const table = (words: string): string[] => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Gift', words), readCard('Test Queen', 'Legendary Creature — Elf', '{5}', '', '5/5'), ox('Ox', '{4}'), basic('Forest'), thing('Dove', 'Artifact', '', '{3}')], []] });
      const offered: string[] = [];
      t.cast(0, 'Test Gift', both((p) => { if (p.body.k === 'chooseObjects') offered.push(...t.names(p.body.from)); return undefined; }, say(true), pick('Test Ox')));
      expect(where(t, 'Ox')).toStrictEqual(['battlefield']);
      return offered;
    };
    expect(table('Cast a nonlegendary spell from your hand without paying its mana cost.')).toStrictEqual(['Test Ox', 'Test Dove']);
    expect(table('Cast a nonartifact spell from your hand without paying its mana cost.')).toStrictEqual(['Test Queen', 'Test Ox']);
    expect(table('Cast a spell from your hand without paying its mana cost.')).toStrictEqual(['Test Queen', 'Test Ox', 'Test Dove']);
  });
});

describe('G36: "as though it were mana of any color"', () => {
  const casts = (cost: string, how: string): boolean => {
    const t = playTable({ libraries: [lands(), [ox('Prize', cost), ...lands()]], hands: [[spell('Theft', "Exile the top card of target opponent's library. You may play that card for as long as it remains exiled, and " + how + ' to cast that spell.')], []], pools: ['R', ''] });
    t.cast(0, 'Test Theft', aimAt([1]));
    // (What cannot be paid is either refused at once or asked for with nothing to answer.)
    try { t.d.act(0, { t: 'cast', obj: t.sc.id('Test Prize'), face: 'front' }); t.settle(); } catch { return false; }
    return t.sc.find('Test Prize').zone === 'battlefield';
  };
  const color = 'you may spend mana as though it were mana of any color';
  const type = 'mana of any type can be spent';
  it('pays for a color, not for {C}; "any type" pays for both (CR 609.4b, 118.14)', () => {
    expect([casts('{U}', color), casts('{C}', color), casts('{U}', type), casts('{C}', type)]).toStrictEqual([true, false, true, true]);
  });
});

describe('G37: "exile target permanent. If it was a creature, you gain 3 life"', () => {
  it('is worked out with nothing left to do by hand (CR 608.2h)', () => {
    const gained = (what: string): number => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Ban', 'Exile target permanent. If it was a creature, you gain 3 life.')], []], battlefield: [[], [ox('Ox'), thing('Orb', 'Artifact', '')]] });
      t.cast(0, 'Test Ban', aimAt([what]));
      expect(t.asked.map((p) => p.body.k)).toStrictEqual(['targets']);
      return t.life(0) - 40;
    };
    expect([gained('Test Ox'), gained('Test Orb')]).toStrictEqual([3, 0]);
  });
});

describe('G43: "any number of target opponents", said twice', () => {
  it('are chosen for each phrase (CR 115.1)', () => {
    const many = 'the number of creatures controlled by any number of target opponents';
    const table = (words: string): PlayTable => playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[spell('Tally', words)], [], []], battlefield: [[], [ox('One')], [ox('Two'), ox('Three'), ox('Four')]] });
    const t = table('You gain life equal to ' + many + '. Draw cards equal to ' + many + '.');
    t.cast(0, 'Test Tally', aimAt([1], [2]));
    expect([t.life(0), t.sc.state.zones.hand[0]?.length]).toStrictEqual([41, 3]);
    // One phrase for two amounts asks once.
    const once = table('Draw X cards and gain X life, where X is ' + many + '.');
    once.cast(0, 'Test Tally', aimAt([1, 2]));
    expect([once.life(0), once.sc.state.zones.hand[0]?.length]).toStrictEqual([44, 4]);
  });
});

describe('G44: "costs {2} less to cast for each permanent sacrificed this way"', () => {
  it('takes that much off for each (CR 601.2f)', () => {
    const left = (off: string): number => {
      const beast = readCard('Test Beast', 'Creature — Beast', '{5}', 'As an additional cost to cast this spell, you may sacrifice any number of nonland permanents. This spell costs ' + off + ' less to cast for each permanent sacrificed this way.', '5/5');
      const t = playTable({ libraries: [lands(), lands()], hands: [[beast], []], battlefield: [[ox('Ox'), ox('Elk')], []], pools: ['GGGGG', ''] });
      t.cast(0, 'Test Beast', both((p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined), pick('Test Ox', 'Test Elk')));
      expect(where(t, 'Beast', 'Ox', 'Elk')).toStrictEqual(['battlefield', 'graveyard', 'graveyard']);
      return t.sc.state.players[0]?.pool.length ?? -1;
    };
    expect([left('{1}'), left('{2}')]).toStrictEqual([2, 4]);
  });
});

describe('G46, G47: "target spell or creature", with more said of it', () => {
  const back = (words: string, ...aims: string[][]): string[] => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Gust', words)], []], battlefield: [[], [readCard('Test Bird', 'Creature — Bird', '{1}', 'Flying', '1/1'), ox('Ox', '{4}')]] });
    t.cast(0, 'Test Gust', aimAt(...aims));
    return where(t, 'Bird', 'Ox');
  };
  it('takes only what fits', () => {
    const flying = "Return target spell or creature with flying to its owner's hand.";
    expect(back(flying, ['Test Bird'])).toStrictEqual(['hand', 'battlefield']);
    expect(() => back(flying, ['Test Ox'])).toThrow();
    expect(() => back("Return target spell or nonland permanent with mana value 3 or less to its owner's hand.", ['Test Ox'])).toThrow();
  });
  it('and "another" is not the target before it (CR 115.3)', () => {
    const two = "Return target creature to its owner's hand. Return another target spell or permanent to its owner's hand.";
    expect(back(two, ['Test Bird'], ['Test Ox'])).toStrictEqual(['hand', 'hand']);
    expect(() => back(two, ['Test Bird'], ['Test Bird'])).toThrow('different target');
  });
});

describe('G61: "to the battlefield with a +1/+1 counter on it if it\'s a creature"', () => {
  it('returns it in any case, with the counter only on a creature (CR 122.6, 614.12)', () => {
    const back = (name: string): [string, number] => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Call', "Return target permanent card from your graveyard to the battlefield with a +1/+1 counter on it if it's a creature.")], []], graveyards: [[ox('Ox'), thing('Orb', 'Artifact', '')], []] });
      t.cast(0, 'Test Call', aimAt([name]));
      return [t.sc.find(name).zone, countersOf(t, name)];
    };
    expect([back('Test Ox'), back('Test Orb')]).toStrictEqual([['battlefield', 1], ['battlefield', 0]]);
  });
});

describe('G49: "create a token that\'s a copy of ..., except it enters with an additional +1/+1 counter on it"', () => {
  it('has it as it is created, and nothing else created with it does (CR 122.6, 707.9)', () => {
    const make = spell('Mirror', "Create a token that's a copy of target creature you control, except it enters with an additional +1/+1 counter on it.");
    const more = thing('Muster', 'Enchantment', 'If one or more tokens would be created under your control, those tokens plus an additional 1/1 white Soldier creature token are created instead.');
    const frail = readCard('Test Wisp', 'Creature — Spirit', '{1}', 'This creature enters with a +1/+1 counter on it.', '0/0');
    const t = playTable({ libraries: [lands(), lands()], hands: [[make], []], battlefield: [[more, placed(frail, { counters: { '+1/+1': 1 } })], []] });
    t.cast(0, 'Test Mirror', aimAt(['Test Wisp']));
    const made = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).filter((o) => o?.kind === 'token').map((o) => o?.counters['+1/+1'] ?? 0);
    expect(made.sort()).toStrictEqual([0, 2]);
  });
});

describe('G50: awaken', () => {
  const tide = (): CardSpec => readCard('Test Tide', 'Sorcery', '{U}', "Draw a card.\nAwaken 3—{4}{U} (If you cast this spell for {4}{U}, also put three +1/+1 counters on target land you control and it becomes a 0/0 Elemental creature with haste. It's still a land.)");
  const free = (): CardSpec => spell('Gift', 'Cast a spell from your hand without paying its mana cost.');
  const way = (word: string): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => x.includes(word))] } : undefined);
  it('is another cost, not one more: a spell cast for nothing is not awakened (CR 118.9a, 702.113a)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[free(), tide()], []], battlefield: [[basic('Island')], []], pools: ['UUUUUUUU', ''] });
    t.cast(0, 'Test Gift', both(say(true), pick('Test Tide')));
    expect([where(t, 'Tide'), t.sc.find('Island').counters, t.sc.state.players[0]?.pool.length]).toStrictEqual([['graveyard'], {}, 8]);
  });
  it('has a target only when it is paid (CR 702.113b)', () => {
    const table = (): PlayTable => playTable({ libraries: [lands(), lands()], hands: [[tide()], []], battlefield: [[basic('Island')], []], pools: ['UUUUU', ''] });
    const plain = table();
    plain.cast(0, 'Test Tide', way('mana cost'));
    expect([plain.asked.some((x) => x.body.k === 'targets'), plain.sc.state.players[0]?.pool.length]).toStrictEqual([false, 4]);
    const woken = table();
    woken.cast(0, 'Test Tide', both(way('awaken'), aimAt(['Island'])));
    expect([woken.sc.state.zones.hand[0]?.length, countersOf(woken, 'Island'), woken.sc.state.players[0]?.pool.length]).toStrictEqual([1, 3, 0]);
  });
});

describe('G51: "the sacrificed artifact" of a spell that was paid for with a sacrifice too', () => {
  const words = "Sacrifice an artifact. You gain life equal to the sacrificed artifact's mana value.";
  const gained = (text: string): number => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Pyre', text)], []], battlefield: [[ox('Ox', '{4}'), thing('Orb', 'Artifact', '')], []] });
    t.cast(0, 'Test Pyre', pick('Test Ox', 'Test Orb'));
    return t.life(0) - 40;
  };
  it('is never the one it was paid with (CR 608.2h)', () => {
    expect(gained(words)).toBe(1);
    // Two sacrifices, and nothing in the reading that says which is meant: the players'.
    expect(() => gained('As an additional cost to cast this spell, sacrifice a creature.\n' + words)).toThrow('read as "none"');
    expect(gained("As an additional cost to cast this spell, sacrifice a creature.\nYou gain life equal to the sacrificed creature's mana value.")).toBe(4);
  });
});
