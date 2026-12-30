// Small families many cards share, each on an invented card written as text and played through
// engine.apply: a type chosen as the permanent entered, counters of a player, attacks told of two
// players, amounts of what was just milled, and a choice between counters.
import { describe, expect, it } from 'vitest';
import type { Seat } from './state.js';
import { chars } from './characteristics.js';
import { attackOptions } from './combat.js';
import { attackersLastTurn, countTurn } from './state.js';
import { aimAt, both, countNamed, countersOf, fight, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { artifact, basic, commander, creature, sorcery } from './testing/scenario.js';

const zone = (t: PlayTable, name: 'graveyard' | 'hand' | 'library', seat: Seat): string[] => t.names(t.sc.state.zones[name][seat] ?? []);
const bear = (name: string, cost = '{1}{G}'): CardSpec => creature(name, cost, 2, 2);
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const unread = (text: string, type = 'Sorcery'): void => { expect(readings(written('Test Odd', type, '{1}', text)).every((c) => c === 'understood')).toBe(false); };
const type = (name: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: name } : undefined);

describe('a creature type chosen as the permanent entered (CR 614.12)', () => {
  const mimic = (): CardSpec => readCard('Test Mime', 'Creature — Shapeshifter', '{2}', 'As this creature enters, choose a creature type.\nThis creature is the chosen type in addition to its other types.\nEach other creature you control of the chosen type enters with an additional +1/+1 counter on it.', '2/1');
  const elf = (name: string): CardSpec => readCard(name, 'Creature — Elf', '{G}', '', '1/1');

  it('it is that type too, and others of the type enter with a counter', () => {
    const t = playTable({ hands: [[mimic(), elf('Test Sprig'), bear('Test Ant')], []] });
    t.cast(0, 'Test Mime', type('Elf'));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Mime')).subtypes).toStrictEqual(['Shapeshifter', 'Elf']);
    t.cast(0, 'Test Sprig');
    t.cast(0, 'Test Ant');
    expect([countersOf(t, 'Test Mime'), countersOf(t, 'Test Sprig'), countersOf(t, 'Test Ant')]).toStrictEqual([0, 1, 0]);
  });

  it('spells of the chosen type from the top of the library, and no others', () => {
    const walker = readCard('Test Strider', 'Creature — Elf', '{2}{G}', 'As this creature enters, choose a creature type.\nYou may look at the top card of your library any time.\nYou may cast creature spells of the chosen type from the top of your library.', '2/3');
    const start = (kind: string): PlayTable => { const t = playTable({ hands: [[walker], []], libraries: [[elf('Test Sprig'), bear('Test Ant')], []] }); t.cast(0, 'Test Strider', type(kind)); return t; };
    const t = start('Elf');
    t.cast(0, 'Test Sprig');
    expect(countNamed(t, 'Test Sprig')).toBe(1);
    expect(() => start('Goblin').cast(0, 'Test Sprig')).toThrow();
  });

  it('a card that makes no choice is not read', () => { unread('This creature is the chosen type in addition to its other types.', 'Creature — Elf'); });
});

describe('counters a player has (CR 122.1)', () => {
  it('"you get an experience counter", and "the number of experience counters you have"', () => {
    const mender = readCard('Test Mender', 'Legendary Creature — Human', '{2}{G}', "Whenever another creature you control dies, you get an experience counter.\nWhen Test Mender dies, choose target creature card in your graveyard. If that card's mana value is less than or equal to the number of experience counters you have, return it to the battlefield. Otherwise, put it into your hand.", '3/4');
    const [end, stop] = ['Test End', 'Test Stop'].map((n) => readCard(n, 'Sorcery', '{B}', 'Destroy target creature.')) as [CardSpec, CardSpec];
    const t = playTable({ hands: [[end, stop], []], battlefield: [[mender, bear('Test Ant', '{G}')]] });
    t.cast(0, 'Test End', aimAt(['Test Ant']));
    expect(t.sc.state.players[0]!.counters).toStrictEqual({ experience: 1 });
    t.cast(0, 'Test Stop', (p, x) => (p.body.k === 'targets' ? (p.body.reqs[0]!.text.includes('card') ? aimAt(['Test Ant'])(p, x) : aimAt(['Test Mender'])(p, x)) : undefined));
    expect(countNamed(t, 'Test Ant')).toBe(1);
    const dear = playTable({ hands: [[end, stop], []], battlefield: [[mender, bear('Test Ant', '{1}{G}')]] });
    dear.cast(0, 'Test End', aimAt(['Test Ant']));
    dear.cast(0, 'Test Stop', (p, x) => (p.body.k === 'targets' ? (p.body.reqs[0]!.text.includes('card') ? aimAt(['Test Ant'])(p, x) : aimAt(['Test Mender'])(p, x)) : undefined));
    expect(countNamed(dear, 'Test Ant')).toBe(0);
    expect(zone(dear, 'hand', 0)).toStrictEqual(['Test Ant']);
  });
});

describe('an attack between two other players, or by one of them (CR 508.1, 506.2)', () => {
  it('"that attacking player ... that opponent": the one draws, the token attacks the other', () => {
    const pact = readCard('Test Pact', 'Enchantment', '{2}', "Whenever a player attacks one of your opponents, that attacking player creates a tapped 2/1 white and black Inkling creature token with flying that's attacking that opponent.");
    const t = playTable({ players: 3, battlefield: [[bear('Test Ant')], [], [pact]] });
    fight(t, [['Test Ant', 1]]);
    expect(countNamed(t, 'Inkling')).toBe(1);
    expect(t.sc.find('Inkling').controller).toBe(0);
    expect([t.life(1), t.life(2)]).toStrictEqual([36, 40]);
    const you = playTable({ players: 3, battlefield: [[bear('Test Ant')], [], [pact]] });
    fight(you, [['Test Ant', 2]]);
    expect(countNamed(you, 'Inkling')).toBe(0);
  });

  it('"if that opponent has more life than another of your opponents"', () => {
    const word = readCard('Test Word', 'Enchantment', '{2}', 'Whenever a player attacks one of your opponents, if that opponent has more life than another of your opponents, that attacking player draws a card and you put two +1/+1 counters on a creature you control.');
    for (const [life, drew] of [[30, 1], [40, 0]] as const) {
      const t = playTable({ players: 3, battlefield: [[word, bear('Test Ant')], [], []], libraries: [[bear('Test Top')], [], []] });
      t.sc.state.players[2]!.life = life;
      fight(t, [['Test Ant', 1]]);
      expect(t.hand(0)).toHaveLength(drew);
      expect(countersOf(t, 'Test Ant')).toBe(drew * 2);
    }
  });

  it('"each opponent attacking that player does the same": the active player, unless it is you', () => {
    const curse = readCard('Test Hex', 'Enchantment — Aura Curse', '{R}', 'Enchant player\nWhenever enchanted player is attacked, create a Treasure token. Each opponent attacking that player does the same.');
    const bounty = readCard('Test Hoard', 'Enchantment — Aura Curse', '{1}{G}', 'Enchant player\nWhenever enchanted player is attacked, untap all nonland permanents you control. Each opponent attacking that player untaps all nonland permanents they control.');
    const mine = playTable({ players: 3, hands: [[curse, bounty], [], []], battlefield: [[bear('Test Ant')], [], []] });
    mine.cast(0, 'Test Hex', aimAt([1]));
    mine.cast(0, 'Test Hoard', aimAt([1]));
    fight(mine, [['Test Ant', 1]]);
    expect(countNamed(mine, 'Treasure')).toBe(1);
    expect(mine.sc.find('Test Ant').status.tapped).toBe(false);
    // Theirs: the Aura is on seat 1, its controller is seat 2, the attacker seat 0.
    const theirs = playTable({ players: 3, hands: [[], [], [curse]], battlefield: [[bear('Test Ant')], [], []], turn: { active: 2 } });
    theirs.cast(2, 'Test Hex', aimAt([1]));
    theirs.sc.state.turn.active = 0;
    theirs.sc.state.turn.priority = 0;
    fight(theirs, [['Test Ant', 1]]);
    const makers = theirs.sc.state.zones.battlefield.map((id) => theirs.sc.state.objects[id]!).filter((o) => theirs.names([o.id])[0] === 'Treasure').map((o) => o.controller);
    expect(makers.sort()).toStrictEqual([0, 2]);
  });

  it('near misses', () => {
    unread('Whenever a player attacks one of your opponents, that defending monster draws a card.', 'Enchantment');
    unread('Create a Treasure token. Each player who likes it does the same.');
    unread('Whenever Test Odd attacks, each opponent attacking that player draws a card.', 'Creature — Bear');
  });
});

describe('amounts of what was just done or is somewhere', () => {
  it('"the total mana value of those cards", after a mill', () => {
    const maw = readCard('Test Maw', 'Creature — Construct', '{4}', "When this creature enters, target opponent may have you draw three cards. If the player doesn't, you mill three cards, then this creature deals damage to that player equal to the total mana value of those cards.", '6/6');
    const deck = [bear('Test Ant'), basic('Forest'), bear('Test Whale', '{4}{G}'), bear('Test Bee')];
    const t = playTable({ hands: [[maw], []], libraries: [deck, []] });
    t.cast(0, 'Test Maw', both(aimAt([1]), say(false)));
    expect(t.life(1)).toBe(33);
    const drew = playTable({ hands: [[maw], []], libraries: [deck, []] });
    drew.cast(0, 'Test Maw', both(aimAt([1]), say(true)));
    expect([drew.life(1), drew.hand(0).length]).toStrictEqual([40, 3]);
  });

  it("\"the number of ... cards in that player's graveyard\", the player being the target", () => {
    const mouth = readCard('Test Crier', 'Creature — Human', '{2}', "When this creature enters, target player mills three cards. Then create X Treasure tokens, where X is the number of instant and sorcery cards in that player's graveyard.", '1/1');
    const t = playTable({ hands: [[mouth], []], graveyards: [[sorcery('Test Rite', '{R}')], [sorcery('Test Rite', '{R}')]], libraries: [[], [sorcery('Test Boon', '{G}'), bear('Test Ant'), bear('Test Bee')]] });
    t.cast(0, 'Test Crier', aimAt([1]));
    expect(countNamed(t, 'Treasure')).toBe(2);
  });

  it('"the greatest mana value among your commanders", wherever they are', () => {
    const plate = readCard('Test Plate', 'Artifact — Equipment', '{2}', 'Equipped creature gets +X/+X, where X is the greatest mana value among your commanders.\nEquip {1}');
    const t = playTable({ command: [[commander('Test Chief', '{4}{G}', 4, 4)], []], battlefield: [[plate, bear('Test Ant')]] });
    t.activate(0, 'Test Plate', chars(t.sc.state, t.sc.lib, t.sc.id('Test Plate')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Ant']));
    expect(power(t, 'Test Ant')).toBe(7);
  });

  it('"for each creature that died under your control this turn", as others enter', () => {
    const gut = readCard('Test Gullet', 'Creature — Frog', '{2}', 'Nontoken creatures you control enter with an additional +1/+1 counter on them for each creature that died under your control this turn.', '3/3');
    const [end, stop] = ['Test End', 'Test Stop'].map((n) => readCard(n, 'Sorcery', '{B}', 'Destroy target creature.')) as [CardSpec, CardSpec];
    const t = playTable({ hands: [[end, stop, bear('Test Cat')], []], battlefield: [[gut, bear('Test Ant'), bear('Test Bee')]] });
    t.cast(0, 'Test End', aimAt(['Test Ant']));
    t.cast(0, 'Test Stop', aimAt(['Test Bee']));
    t.cast(0, 'Test Cat');
    expect(countersOf(t, 'Test Cat')).toBe(2);
  });

  it('"you may pay that much life. If you do, draw that many cards"', () => {
    const clerk = readCard('Test Clerk', 'Creature — Dragon', '{2}', 'Whenever you gain life, you may pay that much life. If you do, draw that many cards.', '3/3');
    const boon = readCard('Test Boon', 'Sorcery', '{G}', 'You gain 2 life.');
    const run = (yes: boolean): PlayTable => { const t = playTable({ hands: [[boon], []], battlefield: [[clerk]], libraries: [[bear('Test Ant'), bear('Test Bee'), bear('Test Cat')], []] }); t.cast(0, 'Test Boon', say(yes)); return t; };
    const [paid, kept] = [run(true), run(false)];
    expect([paid.life(0), paid.hand(0).length]).toStrictEqual([40, 2]);
    expect([kept.life(0), kept.hand(0).length]).toStrictEqual([42, 0]);
  });
});

describe('counters and zones', () => {
  it('"your choice of a +1/+1 counter or two charge counters"', () => {
    const shop = readCard('Test Shop', 'Sorcery', '{W}', 'Put your choice of a +1/+1 counter or two charge counters on up to one target artifact.');
    for (const [kind, n] of [['+1/+1', 1], ['charge', 2]] as const) {
      const t = playTable({ hands: [[shop], []], battlefield: [[artifact('Test Cog', '{1}')]] });
      t.cast(0, 'Test Shop', both(aimAt(['Test Cog']), type(kind)));
      expect(countersOf(t, 'Test Cog', kind)).toBe(n);
    }
    unread('Put your choice of a +1/+1 counter or a hat on target artifact.');
  });

  it('"a +1/+1 counter on up to one other target creature and two charge counters on up to one target artifact"', () => {
    const both2 = readCard('Test Pair', 'Sorcery', '{W}', 'Put a +1/+1 counter on up to one target creature and two charge counters on up to one target artifact.');
    const t = playTable({ hands: [[both2], []], battlefield: [[artifact('Test Cog', '{1}'), bear('Test Ant')]] });
    t.cast(0, 'Test Pair', aimAt([], ['Test Cog']));
    expect([countersOf(t, 'Test Ant'), countersOf(t, 'Test Cog', 'charge')]).toStrictEqual([0, 2]);
  });

  it('"a land card from your hand or graveyard"', () => {
    const till = readCard('Test Till', 'Sorcery', '{G}', 'You may put a land card from your hand or graveyard onto the battlefield tapped.');
    const t = playTable({ hands: [[till, basic('Island'), bear('Test Ant')], []], graveyards: [[basic('Forest'), bear('Test Bee')], []] });
    t.cast(0, 'Test Till', both(say(true), pick('Forest')));
    const offer = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(offer?.body.k === 'chooseObjects' ? offer.body.from.length : 0).toBe(2);
    expect(t.sc.find('Forest')).toMatchObject({ zone: 'battlefield', status: { tapped: true } });
    expect(zone(t, 'hand', 0).sort()).toStrictEqual(['Island', 'Test Ant']);
  });

  it('"up to one target player puts all the cards from their graveyard on the bottom of their library"', () => {
    const calm = readCard('Test Calm', 'Sorcery', '{G}', 'Up to one target player puts all the cards from their graveyard on the bottom of their library in a random order.');
    const t = playTable({ hands: [[calm], []], graveyards: [[bear('Test Own')], [bear('Test Ant'), bear('Test Bee')]], libraries: [[], [bear('Test Top')]] });
    t.cast(0, 'Test Calm', aimAt([1]));
    expect(zone(t, 'graveyard', 1)).toStrictEqual([]);
    expect(zone(t, 'library', 1).at(-1)).toBe('Test Top');
    expect(zone(t, 'library', 1)).toHaveLength(3);
    expect(zone(t, 'graveyard', 0)).toContain('Test Own');
  });

  it('"during your turn, before attackers are declared" (CR 602.5b, 508.1)', () => {
    const page = readCard('Test Page', 'Creature — Human', '{W}', '{0}: You gain 1 life. Activate only during your turn, before attackers are declared.', '1/1');
    const t = playTable({ battlefield: [[page]] });
    const go = (): unknown => t.d.act(0, { t: 'activate', obj: t.sc.id('Test Page'), ability: 0 } as never);
    go();
    t.settle();
    expect(t.life(0)).toBe(41);
    fight(t, []);
    expect(go).toThrow();
  });
});

describe('overload (CR 702.96)', () => {
  const blast = (): CardSpec => readCard('Test Blast', 'Sorcery', '{R}', "Destroy target artifact you don't control.\nOverload {4}{R}");
  const way = (n: number): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [n] } : undefined);
  const table = (): PlayTable => playTable({ players: 3, hands: [[blast()], [], []], battlefield: [[artifact('Test Own', '{1}')], [artifact('Test Cog', '{1}'), artifact('Test Wheel', '{1}')], [artifact('Test Lamp', '{1}')]] });

  it('for its mana cost it has one target', () => {
    const t = table();
    t.cast(0, 'Test Blast', both(way(0), aimAt(['Test Cog'])));
    expect(['Test Own', 'Test Cog', 'Test Wheel', 'Test Lamp'].map((n) => countNamed(t, n))).toStrictEqual([1, 0, 1, 1]);
  });

  it('for its overload cost it targets nothing and does it to each', () => {
    const t = table();
    t.cast(0, 'Test Blast', way(1));
    expect(t.asked.some((p) => p.body.k === 'targets')).toBe(false);
    expect(['Test Own', 'Test Cog', 'Test Wheel', 'Test Lamp'].map((n) => countNamed(t, n))).toStrictEqual([1, 0, 0, 0]);
  });

  it('it can be cast that way with nothing to target, and what cannot be targeted is not spared (CR 702.96b)', () => {
    const veil = readCard('Test Veil', 'Artifact', '{1}', 'Hexproof');
    const t = playTable({ hands: [[blast()], []], battlefield: [[], [veil]] });
    t.cast(0, 'Test Blast', way(1));
    expect(countNamed(t, 'Test Veil')).toBe(0);
  });

  it('a text that does not read with "each" leaves the overload line by hand', () => {
    const odd = written('Test Odd', 'Sorcery', '{R}', 'Exchange control of target artifact you control and target artifact an opponent controls.\nOverload {4}{R}');
    expect(readings(odd).at(-1)).toBe('none');
  });
});

describe('two piles (CR 701.33)', () => {
  const sort = (): CardSpec => readCard('Test Sort', 'Instant', '{U}', 'Reveal the top five cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard.');
  const five = ['A', 'B', 'C', 'D', 'E'].map((x) => bear('Test ' + x));

  it('the opponent you choose makes them, you take one', () => {
    for (const [n, hand, yard] of [[0, ['Test A', 'Test B'], ['Test C', 'Test D', 'Test E', 'Test Sort']], [1, ['Test C', 'Test D', 'Test E'], ['Test A', 'Test B', 'Test Sort']]] as const) {
      const t = playTable({ players: 3, hands: [[sort()], [], []], libraries: [[...five, bear('Test F')], [], []] });
      t.cast(0, 'Test Sort', (p, x) => {
        if (p.body.k === 'choosePlayer') return { k: 'choosePlayer', seat: 2 };
        if (p.body.k === 'modes') { expect(p.seat).toBe(0); return { k: 'modes', modes: [n] }; }
        if (p.body.k !== 'chooseObjects' || p.body.max === 0) return undefined;
        expect(p.seat).toBe(2);
        return pick('Test A', 'Test B')(p, x);
      });
      expect(zone(t, 'hand', 0).sort()).toStrictEqual(hand);
      expect(zone(t, 'graveyard', 0).sort()).toStrictEqual(yard);
      expect(zone(t, 'library', 0)).toStrictEqual(['Test F']);
    }
  });

  it('a pile may be empty, and a short library gives what it has', () => {
    const t = playTable({ hands: [[sort()], []], libraries: [five.slice(0, 2), []] });
    t.cast(0, 'Test Sort', (p) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects', objs: [] } : p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined));
    expect(zone(t, 'hand', 0)).toStrictEqual([]);
    expect(zone(t, 'graveyard', 0)).toHaveLength(3);
    const none = playTable({ hands: [[sort()], []], libraries: [[], []] });
    none.cast(0, 'Test Sort');
    expect(zone(none, 'hand', 0)).toStrictEqual([]);
  });

  it('near misses', () => {
    unread('Reveal the top five cards of your library. An opponent separates those cards into three piles. Put one pile into your hand and the other into your graveyard.');
    unread('An opponent separates those cards into two piles. Put one pile into your hand and the other into your graveyard.');
  });
});

describe('what is kept of the turns and attacks of a player (CR 500.1, 508.1)', () => {
  it('"you can\'t cast ~ during your first, second, or third turns of the game" (CR 601.3)', () => {
    const late = readCard('Test Late Angel', 'Creature — Angel', '{W}{W}', "Flash\nYou can't cast Test Late Angel during your first, second, or third turns of the game.", '3/3');
    const start = (turns: number, active: Seat): PlayTable => { const t = playTable({ hands: [[late], []], turn: { active, priority: 0 } }); t.sc.state.players[0]!.turnsTaken = turns; return t; };
    expect(() => start(3, 0).cast(0, 'Test Late Angel')).toThrow();
    const fourth = start(4, 0);
    fourth.cast(0, 'Test Late Angel');
    expect(countNamed(fourth, 'Test Late Angel')).toBe(1);
    // Another player's turn is none of your turns.
    const theirs = start(2, 1);
    theirs.cast(0, 'Test Late Angel');
    expect(countNamed(theirs, 'Test Late Angel')).toBe(1);
    unread("You can't cast Test Odd during your first or last turns of the game.", 'Creature — Angel');
  });

  it('turns are counted as they begin', () => {
    const { state } = playTable().sc;
    const p = state.players[0]!;
    const before = p.turnsTaken ?? 0;
    countTurn(state, 0, 11);
    countTurn(state, 0, 11);
    countTurn(state, 0, 13);
    expect([(p.turnsTaken ?? 0) - before, p.prevTurn, p.lastTurn]).toStrictEqual([2, 11, 13]);
  });

  it('"a player attacked you during their last turn", and who may be attacked for it', () => {
    const vow = readCard('Test Vow', 'Sorcery', '{1}{W}', 'This spell costs {1} less to cast if a player attacked you during their last turn.\nYou gain 1 life.');
    const watch = readCard('Test Watch', 'Artifact Creature — Wall', '{3}', "Defender\nThis creature can attack players who attacked you during their last turn as though it didn't have defender.", '2/5');
    const t = playTable({ players: 3, hands: [[], [vow], []], battlefield: [[bear('Test Ant')], [watch], []] });
    fight(t, [['Test Ant', 1]]);
    const { state, lib } = t.sc;
    // While that turn goes on it is not their last one yet.
    expect(attackersLastTurn(state, 1)).toStrictEqual([]);
    state.turn.active = 1;
    state.turn.number += 1;
    state.turn.combat = null;
    countTurn(state, 1, state.turn.number);
    expect([attackersLastTurn(state, 1), attackersLastTurn(state, 2)]).toStrictEqual([[0], []]);
    expect(attackOptions(state, lib)).toMatchObject([{ id: t.sc.id('Test Watch'), targets: [{ player: 0 }] }]);
    // After a turn of theirs without an attack it is over.
    countTurn(t.sc.state, 0, t.sc.state.turn.number + 1);
    countTurn(t.sc.state, 1, t.sc.state.turn.number + 3);
    expect(attackersLastTurn(t.sc.state, 1)).toStrictEqual([]);
    expect(attackOptions(t.sc.state, lib)).toStrictEqual([]);
    // The spell: two mana of the pool, or one.
    for (const [attacked, left] of [[false, 13], [true, 14]] as const) {
      const c = playTable({ hands: [[vow], []] });
      const them = c.sc.state.players[1]!;
      if (attacked) them.attackedPlayers = [{ seat: 0, turn: them.lastTurn }];
      c.cast(0, 'Test Vow');
      expect(c.sc.state.players[0]!.pool).toHaveLength(left);
    }
  });

  it('"if you attacked with creatures with total power 6 or greater this combat": as they were declared', () => {
    const pup = readCard('Test Pup', 'Creature — Kobold', '{R}', 'Pack tactics — Whenever this creature attacks, if you attacked with creatures with total power 6 or greater this combat, you may put a Dragon creature card from your hand onto the battlefield tapped and attacking.', '1/1');
    const drake = readCard('Test Wyrm', 'Creature — Dragon', '{5}{R}', '', '5/5');
    const run = (names: string[]): PlayTable => {
      const t = playTable({ hands: [[drake, bear('Test Bee')], []], battlefield: [[pup, bear('Test Ant'), creature('Test Ox', '{3}', 3, 3)]] });
      fight(t, names.map((n) => [n, 1] as [string, Seat]), undefined, both(say(true), pick('Test Wyrm')));
      return t;
    };
    const all = run(['Test Pup', 'Test Ant', 'Test Ox']);
    expect([countNamed(all, 'Test Wyrm'), all.life(1)]).toStrictEqual([1, 29]);
    expect(countNamed(run(['Test Pup', 'Test Ox']), 'Test Wyrm')).toBe(0);
  });
});

describe('two numbers compared, and a second part of another cost', () => {
  it('"draw cards equal to the difference" (CR 107.1b)', () => {
    const slime = readCard('Test Slime', 'Creature — Shapeshifter', '{2}', 'When this creature leaves the battlefield, choose an opponent. If that player has more cards in hand than you, draw cards equal to the difference.', '3/3');
    const end = readCard('Test End', 'Sorcery', '{B}', 'Destroy target creature.');
    const [a, b, c, d] = ['Test A', 'Test B', 'Test C', 'Test D'].map((n) => bear(n)) as [CardSpec, CardSpec, CardSpec, CardSpec];
    for (const [seat, hand] of [[1, 4], [2, 1]] as const) {
      const t = playTable({ players: 3, hands: [[end, a], [a, b, c, d], []], battlefield: [[slime]], libraries: [[a, b, c, d, a], [], []] });
      t.cast(0, 'Test End', both(aimAt(['Test Slime']), (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined)));
      expect(t.hand(0)).toHaveLength(hand);
    }
    unread('Draw a card. Then draw cards equal to the difference.');
    unread('If an opponent has more cards in hand than you, draw cards equal to the difference.');
  });

  it('"you may pay {W} and tap four untapped creatures you control with flying rather than pay this spell\'s mana cost" (CR 118.9)', () => {
    const host = readCard('Test Host', 'Creature — Angel', '{4}{W}{W}{W}', "You may pay {W} and tap two untapped creatures you control with flying rather than pay this spell's mana cost.", '7/7');
    const bird = (n: string): CardSpec => readCard(n, 'Creature — Bird', '{W}', 'Flying', '1/1');
    const table = (second: CardSpec): PlayTable => playTable({ hands: [[host], []], battlefield: [[bird('Test Jay'), second]], pools: ['W', ''] });
    const t = table(bird('Test Jackdaw'));
    t.cast(0, 'Test Host', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(countNamed(t, 'Test Host')).toBe(1);
    expect([t.sc.find('Test Jay').status.tapped, t.sc.find('Test Jackdaw').status.tapped]).toStrictEqual([true, true]);
    expect(() => table(bear('Test Ant')).cast(0, 'Test Host')).toThrow();
  });
});
