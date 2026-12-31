// "That many" of things that moved at one time, "unless they ..." of one player or of each, players as
// several targets, and who "it" and "they" are, read and played (CR 603.2c, 118.12, 101.4, 115.1, 608.2c).
import { describe, expect, it } from 'vitest';
import { both, countersOf, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const creature = (name: string, text = '', pt = '2/2', types = 'Bear'): ReturnType<typeof readCard> => readCard(name, 'Creature — ' + types, '{G}', text, pt);
const sorcery = (name: string, text: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{B}', text);
const land = basic('Forest');
const isle = basic('Island');
const bear = creature('Test Bear');
const LIBS = [[land, land, land, land], [land, land, land, land]];
const yes = (...seats: number[]): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: seats.includes(p.seat) } : undefined);
const there = (t: PlayTable, name: string): boolean => t.names(t.sc.state.zones.battlefield).includes(name);

describe('read whole', () => {
  it.each([
    'Whenever you discard one or more cards, draw that many cards.',
    'Whenever you discard one or more cards for the first time each turn, draw that many cards.',
    'Whenever one or more creature cards are put into your graveyard from anywhere, you gain that much life.',
    'At the beginning of your upkeep, any number of target players each mill two cards.',
    'At the beginning of your upkeep, draw a card unless target opponent sacrifices a creature of their choice or pays 3 life.',
    'When ~ enters or is put into a graveyard from the battlefield, you may search your library for a basic land card, reveal it, put it into your hand, then shuffle.',
    "At the beginning of combat on each opponent's turn, they may pay {2}. If they don't, draw a card.",
    'Whenever you cast a noncreature spell, put a +1/+1 counter on ~ and it gains flying until end of turn.',
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Creature — Bear', '{1}', text, { pt: '1/1' })).every((c) => c === 'understood')).toBe(true);
  });

  it.each([
    'Whenever you discard one or more cards or sacrifice a creature, draw that many cards.',
    'Whenever ~ attacks, defending player loses 3 life unless they sacrifice another creature of their choice.',
    'When ~ enters, it deals 5 damage to target opponent unless that player sacrifices a creature of their choice.',
    'Whenever another creature you control enters or is put into a graveyard from the battlefield, it deals 1 damage to you.',
  ])('left by hand: %s', (text) => {
    expect(readings(written('Test Card', 'Creature — Bear', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('how many moved at one time (CR 603.2c)', () => {
  it('"whenever you discard one or more cards, ... that many ..."', () => {
    const imp = creature('Test Imp', 'Whenever you discard one or more cards, put that many +1/+1 counters on ~.');
    const t = playTable({ hands: [[sorcery('Test Purge', 'Discard two cards.'), land, isle, bear], []], battlefield: [[imp], []] });
    t.cast(0, 'Test Purge', pick('Forest', 'Island'));
    expect(countersOf(t, 'Test Imp')).toBe(2);
  });

  it('only those the event speaks of: creature cards milled among others', () => {
    const urn = readCard('Test Urn', 'Artifact', '{1}', 'Whenever one or more creature cards are put into your graveyard from anywhere, you gain that much life.');
    const t = playTable({ hands: [[sorcery('Test Grind', 'Mill four cards.')], []], battlefield: [[urn], []], libraries: [[bear, land, bear, creature('Test Cub'), bear], []] });
    t.cast(0, 'Test Grind');
    expect(t.life(0)).toBe(43);
  });

  it('creatures that enter together', () => {
    const horn = readCard('Test Horn', 'Artifact', '{1}', 'Whenever one or more creatures you control enter, you gain that much life.');
    const t = playTable({ hands: [[sorcery('Test Call', 'Return all creature cards from your graveyard to the battlefield.')], []], battlefield: [[horn], []], graveyards: [[bear, creature('Test Cub')], [creature('Test Ox')]] });
    t.cast(0, 'Test Call');
    expect(t.life(0)).toBe(42);
  });
});

describe('unless they ... (CR 118.12)', () => {
  it('one player sacrifices a creature, or is dealt the damage', () => {
    const idol = readCard('Test Idol', 'Artifact', '{1}', 'Whenever an opponent draws a card, ~ deals 2 damage to that player unless they sacrifice a creature of their choice.');
    const gift = sorcery('Test Gift', 'Target opponent draws a card.');
    const make = (): PlayTable => playTable({ hands: [[gift], []], battlefield: [[idol], [bear]], libraries: LIBS });
    const paid = make();
    paid.cast(0, 'Test Gift', both(yes(1), pick('Test Bear')));
    expect([paid.life(1), there(paid, 'Test Bear')]).toStrictEqual([40, false]);
    const not = make();
    not.cast(0, 'Test Gift', say(false));
    expect([not.life(1), there(not, 'Test Bear')]).toStrictEqual([38, true]);
  });

  it('"each opponent sacrifices a permanent unless they pay {2}": each for themselves (CR 101.4)', () => {
    const king = creature('Test King', 'When ~ enters, each opponent sacrifices a permanent of their choice unless they pay {2}.');
    const t = playTable({ players: 3, hands: [[king], [], []], battlefield: [[land], [bear], [isle]] });
    t.cast(0, 'Test King', both(yes(2), (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined)));
    expect(['Test Bear', 'Island', 'Forest'].map((n) => there(t, n))).toStrictEqual([false, true, true]);
  });
});

describe('several players as targets (CR 115.1)', () => {
  it('"any number of target players each draw a card"', () => {
    const t = playTable({ players: 3, hands: [[sorcery('Test Feast', 'Any number of target players each draw a card.')], [], []], libraries: [[land], [land], [land]] });
    t.cast(0, 'Test Feast', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 0 }, { player: 2 }]] } : undefined));
    expect([0, 1, 2].map((s) => t.hand(s).length)).toStrictEqual([1, 0, 1]);
  });
});

describe('who is meant (CR 608.2c)', () => {
  it('"put a +1/+1 counter on ~ and it deals 1 damage": ~ does, not the spell', () => {
    const mage = creature('Test Mage', 'Lifelink\nWhenever you cast a noncreature spell, put a +1/+1 counter on ~ and it deals 1 damage to each opponent.');
    const t = playTable({ hands: [[sorcery('Test Note', 'Scry 1.')], []], battlefield: [[mage], []], libraries: LIBS });
    t.cast(0, 'Test Note');
    expect([countersOf(t, 'Test Mage'), t.life(1), t.life(0)]).toStrictEqual([1, 39, 41]);
  });

  it('"they may pay" is the player whose turn or spell it is', () => {
    const fence = readCard('Test Fence', 'Enchantment', '{1}', 'Whenever ~ or another enchantment you control enters, scry 1.\nWhenever an opponent casts a spell, they may pay {2}. If they don\'t, you gain 5 life.');
    const make = (): PlayTable => playTable({ hands: [[], [sorcery('Test Note', 'Scry 1.')]], battlefield: [[fence], []], libraries: LIBS, turn: { active: 1 } });
    const paid = make();
    paid.cast(1, 'Test Note', yes(1));
    const not = make();
    not.cast(1, 'Test Note', yes());
    expect([paid.life(0), not.life(0), paid.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)]).toStrictEqual([40, 45, [1]]);
  });

  it('"when ~ enters or is put into a graveyard from the battlefield, it deals 2 damage": both times', () => {
    const bomb = creature('Test Bomb', 'When ~ enters or is put into a graveyard from the battlefield, it deals 2 damage to each opponent.');
    const t = playTable({ hands: [[bomb, sorcery('Test Doom', 'Destroy target creature.')], []] });
    t.cast(0, 'Test Bomb');
    expect(t.life(1)).toBe(38);
    t.cast(0, 'Test Doom', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bomb') }]] } : undefined));
    expect(t.life(1)).toBe(36);
  });
});
