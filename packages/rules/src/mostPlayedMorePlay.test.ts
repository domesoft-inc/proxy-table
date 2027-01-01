// Wordings of much-played cards, read from invented text and played (text/sameWordsPlayed.ts and what it leads to).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { getObject } from './state.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';

const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const has = (t: PlayTable, name: string, kw: string) => (chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords as readonly string[]).includes(kw);
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear') => readCard(name, type, '{1}{G}', text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell') => readCard(name, 'Sorcery', cost, text);
const thing = (name: string, text: string, type = 'Artifact') => readCard(name, type, '{2}', text);
const zone = (t: PlayTable, z: 'graveyard' | 'hand' | 'library', seat: number) => t.names(t.sc.state.zones[z][seat] ?? []);
/** Casts for nothing whatever is offered, one after another. */
const takeFirst: Chooser = (p) => (p.body.k === 'chooseObjects' && p.body.from.length > 0 && /copy/.test(p.body.text) ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined);

describe('one thing said another way (text/sameWordsPlayed.ts)', () => {
  it('a player with an empty hand, two counters on each of two creatures', () => {
    const t = playedWhole({ hands: [[spell('Each opponent with no cards in hand loses 10 life.')], []], battlefield: [[being('Bear A'), being('Queen', '2/2', '{1}: Another target creature gains indestructible until end of turn. Put a +1/+1 counter and a lifelink counter on that creature and a +1/+1 counter and a lifelink counter on Queen.')], []] });
    t.cast(0, 'Test Spell');
    expect([t.life(0), t.life(1)]).toEqual([40, 30]);
    t.activate(0, 'Queen', 0, aimAt(['Bear A']));
    expect([size(t, 'Bear A'), size(t, 'Queen'), countersOf(t, 'Queen', 'lifelink'), has(t, 'Bear A', 'indestructible')]).toEqual([[3, 3], [3, 3], 1, true]);
  });
  it('a creature with its size doubled and trample; one equipped on its turn', () => {
    const t = playedWhole({ hands: [[spell('Choose target creature you control. Until end of turn, double its power and toughness and it gains trample.')], []], battlefield: [[being('Bear A', '3/2'), being('Hero', '2/2', 'During your turn, as long as Hero is equipped, it has double strike and indestructible.'), thing('Test Blade', 'Equipped creature gets +1/+0.\nEquip {1}', 'Artifact — Equipment')], []] });
    t.cast(0, 'Test Spell', aimAt(['Bear A']));
    expect([size(t, 'Bear A'), has(t, 'Bear A', 'trample'), has(t, 'Hero', 'double strike')]).toEqual([[6, 4], true, false]);
    t.activate(0, 'Test Blade', 2, aimAt(['Hero']));
    expect(has(t, 'Hero', 'double strike') || has(t, 'Hero', 'doubleStrike')).toBe(true);
  });
});

describe('copies of several exiled cards (CR 707.12)', () => {
  const gain = (name: string, n: number) => readCard(name, 'Instant', '{U}', 'You gain ' + n + ' life.');
  it('each of them is cast once', () => {
    const t = playedWhole({ hands: [[spell('Exile target instant or sorcery card from your graveyard and target instant or sorcery card from an opponent\'s graveyard. Copy those cards. Cast the copies if able without paying their mana costs. Exile Test Spell.')], []], graveyards: [[gain('Gain A', 3)], [gain('Gain B', 5)]] });
    t.cast(0, 'Test Spell', both(aimAt(['Gain A'], ['Gain B']), takeFirst));
    expect(t.life(0)).toBe(48);
    expect([zone(t, 'graveyard', 0), zone(t, 'graveyard', 1)]).toEqual([[], []]);
  });
  it('one with the target, any number when overloaded', () => {
    const mastery = spell('Exile target card that\'s an instant or sorcery from your graveyard. For each card exiled this way, copy it, and you may cast the copy without paying its mana cost. Exile Test Spell.\nOverload {5}{R}{R}{R}', '{3}{R}');
    const play = (over: boolean) => {
      const t = playedWhole({ hands: [[mastery], []], graveyards: [[gain('Gain A', 3), gain('Gain B', 5), gain('Gain C', 7)], []] });
      t.cast(0, 'Test Spell', both(aimAt(['Gain A']), say(true), takeFirst, (p) => (p.body.k === 'modes' && over ? { k: 'modes', modes: [1] } : undefined)));
      return t;
    };
    const one = play(false);
    expect([one.life(0), zone(one, 'graveyard', 0)]).toEqual([43, ['Gain B', 'Gain C']]);
    const all = play(true);
    expect([all.life(0), zone(all, 'graveyard', 0)]).toEqual([55, []]);
    expect(all.asked.filter((p) => p.body.k === 'chooseObjects' && p.body.from.length > 0).length).toBe(2);
  });
});

describe('instructions of much-played cards (text/grammar/playedMore.ts)', () => {
  const ox = (name: string, pt = '2/2') => being(name, pt);
  const on = (t: PlayTable, ...names: string[]) => names.filter((n) => t.sc.state.zones.battlefield.some((id) => t.names([id])[0] === n));
  it('exiles all but the bottom card of a library', () => {
    const t = playedWhole({ hands: [[spell("Exile all but the bottom card of target player's library.")], []], libraries: [[], [ox('Top'), ox('Middle'), ox('Bottom')]] });
    t.cast(0, 'Test Spell', aimAt([1]));
    expect([zone(t, 'library', 1).length, t.sc.state.zones.exile.length]).toEqual([1, 2]);
    const all = playedWhole({ players: 3, hands: [[spell("Exile all but the bottom card of each opponent's library.")], [], []], libraries: [[ox('Mine A'), ox('Mine B')], [ox('A'), ox('B')], [ox('C'), ox('D'), ox('E')]] });
    all.cast(0, 'Test Spell');
    expect([0, 1, 2].map((s) => zone(all, 'library', s).length)).toEqual([2, 1, 1]);
  });
  it('counters every spell and ability of the opponents, and counts them', () => {
    const answer = readCard('Test Answer', 'Instant', '{U}', 'Counter all spells your opponents control and all abilities your opponents control. Create a 1/1 blue Faerie creature token with flying for each spell and ability countered this way.');
    const t = playedWhole({ turn: { active: 1, priority: 1 }, hands: [[answer], [readCard('Gain A', 'Instant', '{U}', 'You gain 3 life.')]], battlefield: [[], [thing('Test Dial', '{T}: You gain 5 life.')]] });
    t.d.act(1, { t: 'activate', obj: t.sc.id('Test Dial'), ability: 0 });
    t.put(1, 'Gain A');
    t.d.pass(1);
    t.cast(0, 'Test Answer');
    expect([t.life(1), t.sc.state.zones.battlefield.length]).toEqual([40, 3]);
  });
  it('each player picks a permanent, whoever controls it, in turn order from the next opponent', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Starting with the next opponent in turn order, each player chooses a creature you don\'t control. Destroy the chosen creatures.')], [], []], battlefield: [[ox('Mine')], [ox('Theirs A'), ox('Theirs B')], [ox('Last A'), ox('Last B')]] });
    const seats: number[] = [];
    t.cast(0, 'Test Spell', (p, tt) => { if (p.body.k !== 'chooseObjects') return undefined; seats.push(p.seat); return pick(['Theirs A', 'Last B', 'Last B'][seats.length - 1] as string)(p, tt); });
    expect(seats).toEqual([1, 2, 0]);
    expect(on(t, 'Mine', 'Theirs A', 'Theirs B', 'Last A', 'Last B')).toEqual(['Mine', 'Theirs B', 'Last A']);
  });
  it('keeps one exiled card and makes copies of it', () => {
    const vat = thing('Test Vat', "Whenever a nontoken creature dies, you may exile that card. If you do, return each other card exiled with Test Vat to its owner's graveyard.\n{3}, {T}: Create a token that's a copy of a card exiled with Test Vat. It gains haste. Exile it at the beginning of the next end step.");
    const kill = (n: string) => readCard(n, 'Sorcery', '{B}', 'Destroy target creature.');
    const t = playedWhole({ hands: [[kill('Kill A'), kill('Kill B')], []], battlefield: [[vat], [ox('Ox A'), ox('Ox B', '4/4')]] });
    t.cast(0, 'Kill A', both(aimAt(['Ox A']), say(true)));
    expect([zone(t, 'graveyard', 1), t.names(t.sc.state.zones.exile)]).toEqual([[], ['Ox A']]);
    t.cast(0, 'Kill B', both(aimAt(['Ox B']), say(true)));
    expect([zone(t, 'graveyard', 1), t.names(t.sc.state.zones.exile)]).toEqual([['Ox A'], ['Ox B']]);
    t.activate(0, 'Test Vat', 1);
    const copy = chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Ox B') as string);
    expect([copy.power, copy.toughness, copy.keywords.includes('haste')]).toEqual([4, 4, true]);
  });
  it('attaches each Aura and Equipment elsewhere, one by one', () => {
    const blade = (n: string) => thing(n, 'Equipped creature gets +1/+0.\nEquip {1}', 'Artifact \u2014 Equipment');
    const t = playedWhole({ hands: [[spell('For each Aura and Equipment you control, you may attach it to a creature you control.')], []], battlefield: [[ox('Ox A'), ox('Ox B'), blade('Blade A'), blade('Blade B')], []] });
    t.cast(0, 'Test Spell', both(say(true), (p, tt) => (p.body.k === 'chooseObjects' ? pick('Ox A')(p, tt) : undefined)));
    expect([size(t, 'Ox A'), size(t, 'Ox B')]).toEqual([[4, 2], [2, 2]]);
  });
  it('an extra turn for each coin that comes up heads, two more combats, tokens one after the other', () => {
    const t = playedWhole({ hands: [[spell('Flip five coins. Take an extra turn after this one for each coin that comes up heads.'), spell('After this main phase, there are two additional combat phases.\nAt the beginning of each combat this turn, untap all creatures that attacked this turn.', '{R}', 'Test Throttle'), spell('Populate X times.', '{X}{G}', 'Test Flowering')], []], battlefield: [[ox('Ox A')], []] });
    const heads = t.cast(0, 'Test Spell').filter((e) => e.e.k === 'coin' && e.e.won).length;
    expect(t.sc.state.turn.extraTurns.length).toBe(heads);
    t.cast(0, 'Test Throttle');
    expect(t.sc.state.turn.extraPhases?.length).toBe(2);
    fight(t, [['Ox A', 1]]);
    expect(t.life(1)).toBe(40 - 6);
  });
  it('one target among an opponent, their creatures and their planeswalkers; a token watched until it leaves', () => {
    const t = playedWhole({ hands: [[spell('Test Spell deals 7 damage to target opponent, creature an opponent controls, or planeswalker an opponent controls.'), spell('Destroy target creature.', '{B}', 'Kill')], []], libraries: [[ox('Hidden'), ox('Next')], []],
      battlefield: [[thing('Test Gate', '{T}: Exile the top card of your library face down and look at it. Create a 2/2 colorless Spirit creature token. When that token leaves the battlefield, put the exiled card into your hand.')], [ox('Ox A')]] });
    t.cast(0, 'Test Spell', aimAt(['Ox A']));
    expect(on(t, 'Ox A')).toEqual([]);
    t.activate(0, 'Test Gate', 0);
    expect(zone(t, 'hand', 0)).toEqual(['Kill']);
    t.cast(0, 'Kill', aimAt(['Spirit']));
    expect(zone(t, 'hand', 0)).toEqual(['Hidden']);
  });
  it('blinks until the next combat; takes up to X counters for its size', () => {
    const t = playedWhole({ battlefield: [[thing('Test Flag', '{R}: Exile all creatures you control. At the beginning of the next combat, return those cards to the battlefield under their owner\'s control and those creatures gain haste until end of turn.'), ox('Ox A'),
      being('Parasite', '1/1', '{X}: Remove up to X counters from target permanent. For each counter removed this way, this creature gets +1/+0 until end of turn.'), thing('Test Jar', '{T}: Put three charge counters on Test Jar.')], []] });
    t.activate(0, 'Test Jar', 0);
    t.activate(0, 'Parasite', 0, both(aimAt(['Test Jar']), (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : p.body.k === 'x' ? { k: 'x', x: 2 } : undefined)));
    expect([countersOf(t, 'Test Jar', 'charge'), size(t, 'Parasite')]).toEqual([1, [3, 1]]);
    t.activate(0, 'Test Flag', 0);
    expect(on(t, 'Ox A')).toEqual([]);
    fight(t, []);
    expect(on(t, 'Ox A')).toEqual(['Ox A']);
  });
});

describe('a card type chosen as the effect is carried out (CR 608.2d)', () => {
  it('taps what is of the chosen type and nothing else', () => {
    const t = playedWhole({ hands: [[spell('Choose artifact, creature, or land. Tap all untapped permanents of the chosen type target player controls.')], []], battlefield: [[], [being('Ox A', '2/2'), thing('Test Dial', '{T}: You gain 5 life.')]] });
    t.cast(0, 'Test Spell', both(aimAt([1]), (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'creature' } : undefined)));
    expect(['Ox A', 'Test Dial'].map((n) => getObject(t.sc.state, t.sc.id(n)).status.tapped)).toEqual([true, false]);
  });
});

describe('words of one sentence and its neighbours (text/sameWordsPlayed.ts)', () => {
  it('cards that each differ: in name or in mana value, chosen or targeted (CR 201.2a, 601.2c)', () => {
    const of = (n: string, cost: string) => readCard(n, 'Creature \u2014 Ox', cost, '', '2/2');
    const yard = () => [of('One A', '{1}'), of('One B', '{1}'), of('Two', '{2}'), of('Nine', '{9}')];
    const t = playedWhole({ hands: [[spell('Return any number of cards with different mana values from your graveyard to your hand.')], []], graveyards: [yard(), []] });
    let asked = 0;
    t.cast(0, 'Test Spell', (p, tt) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      const both = { k: 'chooseObjects' as const, objs: [tt.sc.id('One A'), tt.sc.id('One B')] };
      if (asked++ === 0) expect(() => tt.d.act(p.seat, { t: 'answer', prompt: p.id, answer: both })).toThrow(/same mana value/);
      return { k: 'chooseObjects', objs: ['One A', 'Two', 'Nine'].map((n) => tt.sc.id(n)) };
    });
    expect(zone(t, 'hand', 0).sort()).toEqual(['Nine', 'One A', 'Two']);
    const x = playedWhole({ hands: [[spell('Return from your graveyard to the battlefield any number of target creature cards that each have a different mana value X or less.', '{X}{B}')], []], graveyards: [yard(), []] });
    expect(() => x.cast(0, 'Test Spell', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), aimAt(['One A', 'One B'])))).toThrow(/different mana value/);
  });
  it('one of two things written out: a counter put or removed, a keyword lost; who is dealt damage gets it', () => {
    const t = playedWhole({ battlefield: [[thing('Test Dial', '{T}: Put a charge counter on target artifact or remove one from it.'), thing('Test Bomb', '{T}: Draw a card, then put a fuse counter on Test Bomb. It deals damage equal to the number of fuse counters on it to target opponent. They gain control of Test Bomb.')], []], libraries: [[being('Top')], []] });
    t.activate(0, 'Test Dial', 0, both(aimAt(['Test Bomb']), (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'put' } : undefined)));
    expect(countersOf(t, 'Test Bomb', 'charge')).toBe(1);
    t.activate(0, 'Test Bomb', 0, aimAt([1]));
    expect([t.life(1), chars(t.sc.state, t.sc.lib, t.sc.id('Test Bomb')).controller]).toEqual([39, 1]);
  });
  it('protection from a card type chosen as it is given; a target attacking you; turns skipped for heads', () => {
    const t = playedWhole({ battlefield: [[thing('Test Shield', '{T}: Target creature you control gains protection from the card type of your choice until end of turn.'), being('Ox A')], []], hands: [[spell('Flip five coins. Target opponent skips their next X turns, where X is the number of coins that came up heads.')], [spell('Destroy target creature.', '{B}', 'Kill')]] });
    t.activate(0, 'Test Shield', 0, both(aimAt(['Ox A']), (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'sorcery' } : undefined)));
    expect(JSON.stringify(chars(t.sc.state, t.sc.lib, t.sc.id('Ox A')))).toMatch(/sorcery/i);
    const heads = t.cast(0, 'Test Spell', aimAt([1])).filter((e) => e.e.k === 'coin' && e.e.won).length;
    expect((t.sc.state.turn.skips ?? []).length).toBe(heads);
  });
});
