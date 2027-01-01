// Wordings of much-played cards, read from invented text and played (text/sameWordsPlayed.ts and what it leads to).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { decide, newMemory } from './bot/index.js';
import { getObject, type Seat } from './state.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { viewFor } from './view.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type Chooser, type PlayTable } from './testing/play.js';

const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const has = (t: PlayTable, name: string, kw: string) => (chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords as readonly string[]).includes(kw);
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear') => readCard(name, type, '{1}{G}', text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell') => readCard(name, 'Sorcery', cost, text);
const thing = (name: string, text: string, type = 'Artifact') => readCard(name, type, '{2}', text);
const zone = (t: PlayTable, z: 'graveyard' | 'hand' | 'library', seat: number) => t.names(t.sc.state.zones[z][seat] ?? []);
/** Casts for nothing whatever is offered, one after another. */
const takeFirst: Chooser = (p) => (p.body.k === 'chooseObjects' && p.body.from.length > 0 && /copy/.test(p.body.text) ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined);

const explained = (text: string) => compileText(text, { isSpell: true }).map((a) => explainAbility(a)).join(' ');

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
    const heads = t.cast(0, 'Test Spell').filter((e) => e.e.k === 'coin' && e.e.heads).length;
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
    const heads = t.cast(0, 'Test Spell', aimAt([1])).filter((e) => e.e.k === 'coin' && e.e.heads).length;
    expect((t.sc.state.turn.skips ?? []).length).toBe(heads);
  });
});

describe('choices made in secret and shown together (effects/secretly.ts, CR 101.4a)', () => {
  const wheel = spell("Each player secretly chooses a number 0 or greater, then all players reveal those numbers simultaneously and determine the highest and lowest numbers revealed this way. Test Spell deals damage equal to the highest number to each player who chose that number. Each player who didn't choose the lowest number discards their hand, then draws seven cards.");
  const names = (...ns: number[]): Chooser => (p) => (p.title === 'choosing in secret' ? { k: 'chooseNumber', n: ns[p.seat] as number } : undefined);
  const many = (n: number) => Array.from({ length: n }, (_x, i) => being('Card ' + i));
  it('the highest is dealt damage, all but the lowest discard and draw', () => {
    const t = playedWhole({ players: 3, hands: [[wheel, being('Old')], [being('Theirs')], [being('Last')]], libraries: [many(9), many(9), many(9)] });
    t.cast(0, 'Test Spell', names(5, 3, 0));
    expect([0, 1, 2].map((s) => [t.life(s), zone(t, 'hand', s).length])).toEqual([[35, 7], [40, 7], [40, 1]]);
  });
  it('all are asked at once, and nobody else sees or is told a number before the last is in', () => {
    const seen = [7, 2].map((n) => {
      const t = playedWhole({ players: 3, hands: [[wheel], [], []], libraries: [many(9), many(9), many(9)] });
      t.put(0, 'Test Spell');
      while (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority as Seat);
      expect(t.sc.state.pending.prompts.map((p) => p.seat).sort()).toEqual([0, 1, 2]);
      const mine = t.sc.state.pending.prompts.find((p) => p.seat === 1)?.id as string;
      const { events } = t.d.act(1, { t: 'answer', prompt: mine, answer: { k: 'chooseNumber', n } });
      expect(events.filter(({ e }) => e.k === 'choice')).toEqual([]);
      return [0, 2, null].map((s) => JSON.stringify(viewFor(t.sc.state, t.sc.lib, s as Seat | null)));
    });
    expect(seen[0]).toEqual(seen[1]);
  });
  it('the computer player answers it', () => {
    const t = playedWhole({ hands: [[wheel], []], libraries: [many(9), many(9)] });
    let asked = 0;
    t.cast(0, 'Test Spell', (p) => {
      if (p.title !== 'choosing in secret') return undefined;
      const move = decide(viewFor(t.sc.state, t.sc.lib, p.seat), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.5 });
      if (move?.t === 'answer') asked++;
      return move?.t === 'answer' ? move.answer : undefined;
    });
    expect(asked).toBe(2);
  });
  it('one of two words, and what all or some of them chose', () => {
    const text = 'Each opponent secretly chooses quiet or loud, then the choices are revealed. If each opponent chose quiet, Test Spell deals 4 damage to each of them. If each opponent chose loud, Test Spell deals 8 damage to each of them. Otherwise, Test Spell deals 12 damage to each opponent who chose quiet.';
    for (const [a, b, lives] of [['quiet', 'quiet', [36, 36]], ['loud', 'loud', [32, 32]], ['quiet', 'loud', [28, 40]]] as const) {
      const t = playedWhole({ players: 3, hands: [[spell(text)], [], []] });
      t.cast(0, 'Test Spell', (p) => (p.title === 'choosing in secret' ? { k: 'chooseType', type: p.seat === 1 ? a : b } : undefined));
      expect([t.life(1), t.life(2)]).toEqual(lives);
    }
  });
  it('votes for players and for things are counted for each of them', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Each player secretly votes for another player, then those votes are revealed. For each vote an opponent received, Test Spell deals 2 damage to that player and each creature that player controls. For each vote you received, draw a card.'),
      spell("Each player secretly votes for a creature you don't control, then those votes are revealed. For each creature with one or more votes, put that many stun counters on it, then tap it.", '{U}', 'Test Trap')], [], []],
    battlefield: [[], [being('Ox A', '5/5')], [being('Ox B', '5/5')]], libraries: [many(3), many(3), many(3)] });
    t.cast(0, 'Test Trap', (p) => (p.title === 'voting' ? { k: 'chooseObjects', objs: [t.sc.id(p.seat === 1 ? 'Ox B' : 'Ox A')] } : undefined));
    expect(['Ox A', 'Ox B'].map((n) => countersOf(t, n, 'stun'))).toEqual([2, 1]);
    t.cast(0, 'Test Spell', (p) => (p.title === 'voting' ? { k: 'choosePlayer', seat: p.seat === 1 ? 0 : 1 } : undefined));
    expect([t.life(1), t.life(2), zone(t, 'hand', 0).length]).toEqual([36, 40, 1]);
  });
  it('a permanent of the voter, and a turn, for each vote', () => {
    const t = playedWhole({ players: 3, hands: [[spell('Starting with you, each player votes for hours or coins. For each hours vote, take an extra turn after this one. For each coins vote, choose a permanent owned by the voter and gain control of it.')], [], []], battlefield: [[], [being('Ox A')], [being('Ox B')]] });
    t.cast(0, 'Test Spell', (p) => (p.title === 'voting' ? { k: 'chooseType', type: p.seat === 0 ? 'hours' : 'coins' } : undefined));
    expect([t.sc.state.turn.extraTurns.length, ...['Ox A', 'Ox B'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).controller)]).toEqual([1, 0, 0]);
  });
});

describe('other tokens, other draws (CR 614.1a, 614.11)', () => {
  const makes = (n: string, text: string) => thing(n, '{T}: ' + text);
  const count = (t: PlayTable, n: string) => t.names(t.sc.state.zones.battlefield).filter((x) => x === n).length;
  it('may have that many of other kinds of tokens each time, or copies of a chosen creature the first time in its turn', () => {
    const fay = being('Test Fay', '3/3', 'If you would create one or more tokens, you may instead create that many 2/2 green Cat creature tokens with haste or that many 3/1 green Dog creature tokens with vigilance.');
    const t = playedWhole({ battlefield: [[fay, makes('Dial A', 'Create two Treasure tokens.'), makes('Dial B', 'Create two Treasure tokens.')], []] });
    t.activate(0, 'Dial A', 0, (p) => (p.title === 'deciding which tokens to create' ? { k: 'modes', modes: [2] } : undefined));
    t.activate(0, 'Dial B', 0);
    expect([count(t, 'Dog'), count(t, 'Cat'), count(t, 'Treasure')]).toEqual([2, 0, 2]);
    const bloom = being('Test Bloom', '4/4', 'The first time you would create one or more tokens during each of your turns, you may instead choose a creature other than Test Bloom and create that many tokens that are copies of that creature.');
    const e = playedWhole({ battlefield: [[bloom, makes('Dial A', 'Create two Treasure tokens.'), makes('Dial B', 'Create two Treasure tokens.')], [being('Ox', '5/5')]] });
    e.activate(0, 'Dial A', 0, (p) => (p.title === 'deciding which tokens to create' ? { k: 'chooseObjects', objs: [e.sc.id('Ox')] } : undefined));
    e.activate(0, 'Dial B', 0);
    expect([count(e, 'Ox'), count(e, 'Treasure')]).toEqual([3, 2]);
  });
  it('one more card for all an instruction draws; two players share what one would have drawn', () => {
    const deck = Array.from({ length: 9 }, (_x, i) => being('Card ' + i));
    const t = playedWhole({ hands: [[spell('Draw two cards.'), spell('Draw two cards.', '{U}', 'Second')], []], libraries: [deck, deck], battlefield: [[thing('Test Riddle', 'As long as you have one or fewer cards in hand, if you would draw one or more cards, you draw that many cards plus one instead.')], []] });
    t.cast(0, 'Test Spell');
    expect(zone(t, 'hand', 0).length).toBe(1 + 3);
    t.cast(0, 'Second');
    expect(zone(t, 'hand', 0).length).toBe(3 + 2);
    const a = playedWhole({ hands: [[spell('Draw three cards.'), spell('Draw a card.', '{U}', 'Second')], []], libraries: [deck, deck], battlefield: [[], [being('Test Alms', '3/4', 'If an opponent would draw two or more cards, instead you and that player each draw a card.')]] });
    a.cast(0, 'Test Spell');
    expect([zone(a, 'hand', 0).length, zone(a, 'hand', 1).length]).toEqual([2, 1]);
    a.cast(0, 'Second');
    expect([zone(a, 'hand', 0).length, zone(a, 'hand', 1).length]).toEqual([2, 1]);
  });
});

describe('a card from among those seen, those lost and those that come back (CR 608.2c, 614.1c)', () => {
  const land = (name: string) => readCard(name, 'Land', '', '{T}: Add {G}.');
  const deck = [land('Glade'), being('Cub', '1/1'), being('Ogre', '5/5'), being('Deep'), being('Deeper')];
  it('puts a land onto the battlefield, or else a card into the hand', () => {
    const text = 'Look at the top three cards of your library. You may put a land card from among them onto the battlefield tapped. If you don\'t, put a card from among them into your hand. Put the rest on the bottom of your library in a random order.';
    const at = (take: boolean) => {
      const t = playedWhole({ hands: [[spell(text)], []], libraries: [deck, []] });
      t.cast(0, 'Test Spell', ({ body: p }) => (p.k === 'chooseObjects' && p.min === 0 ? { k: 'chooseObjects', objs: take ? p.from.slice(0, 1) : [] } : undefined));
      return [t.names(t.sc.state.zones.battlefield), zone(t, 'hand', 0).length, zone(t, 'library', 0).length];
    };
    expect([at(true), at(false)]).toEqual([[['Glade'], 0, 4], [[], 1, 4]]);
  });
  it('gives the counters only to a card of that mana value', () => {
    const text = 'Look at the top three cards of your library. You may put a creature card from among them onto the battlefield. If that card has mana value 2 or less, it enters with three additional +1/+1 counters on it. Put the rest on the bottom of your library in a random order.';
    const big = readCard('Giant', 'Creature — Giant', '{5}{G}', '', '6/6');
    const at = (top: typeof big, name: string) => {
      const t = playedWhole({ hands: [[spell(text)], []], libraries: [[top, land('A'), land('B')], []] });
      t.cast(0, 'Test Spell', ({ body: p }) => (p.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id(name)] } : undefined));
      return countersOf(t, name, '+1/+1');
    };
    expect([at(being('Cub', '1/1'), 'Cub'), at(big, 'Giant')]).toEqual([3, 0]);
  });
  it('as often for each player as they lost a creature; what comes back has the counters of its kind', () => {
    const t = playedWhole({ hands: [[spell('Exile two target creatures. For each of those creatures, its controller reveals cards from the top of their library until they reveal a creature card, puts that card onto the battlefield, then shuffles the rest into their library.')], []],
      libraries: [[land('L1'), being('Mine')], [land('L2'), being('Yours'), being('Yours too')]], battlefield: [[being('Ox')], [being('Elk'), being('Owl')]] });
    t.cast(0, 'Test Spell', aimAt(['Elk', 'Owl']));
    expect(t.names(t.sc.state.zones.battlefield).sort()).toEqual(['Ox', 'Yours', 'Yours too']);
    const b = playedWhole({ hands: [[spell("Exile any number of target creatures and/or planeswalkers you control. At the beginning of the next end step, return each of them to the battlefield under its owner's control. Each of them enters with an additional +1/+1 counter on it if it's a creature and an additional loyalty counter on it if it's a planeswalker.")], []], battlefield: [[being('Ox'), being('Elk')], []] });
    b.cast(0, 'Test Spell', aimAt(['Ox', 'Elk']));
    expect(b.names(b.sc.state.zones.battlefield)).toEqual([]);
    for (let i = 0; i < 40 && b.sc.state.turn.step !== 'end'; i++) b.d.pass(b.sc.state.turn.priority!);
    b.settle();
    expect(['Ox', 'Elk'].map((n) => countersOf(b, n, '+1/+1'))).toEqual([1, 1]);
  });
  it('another card than the one sacrificed; a count of the cards every player revealed', () => {
    const t = playedWhole({ hands: [[spell('Each player sacrifices a creature of their choice. If you sacrificed a creature this way, you may return another permanent card from your graveyard to the battlefield.')], []], graveyards: [[being('Old')], []], battlefield: [[being('Ox')], [being('Elk')]] });
    t.cast(0, 'Test Spell', both(say(true), ({ body: p }) => (p.k === 'chooseObjects' && p.from.length === 1 ? { k: 'chooseObjects', objs: p.from } : undefined)));
    expect(t.names(t.sc.state.zones.battlefield)).toEqual(['Old']);
    const s = playedWhole({ libraries: [[being('A'), being('A2')], [land('B'), being('B2')]], battlefield: [[thing('Test Dial', '{T}: Each player reveals the top card of their library. For each nonland card revealed this way, add {G} and you gain 1 life. Then each player draws a card.')], []] });
    s.activate(0, 'Test Dial', 0);
    expect([s.sc.state.players[0]!.life, zone(s, 'hand', 0).length, zone(s, 'hand', 1).length]).toEqual([41, 1, 1]);
  });
});

it('a creature taken by each player in turn; the spell chosen first and countered afterwards', () => {
  const t = playedWhole({ battlefield: [[being('Test Wanderer', '4/4', 'At the beginning of each player\'s upkeep, that player gains control of Test Wanderer, untaps it, and puts a +1/+1 counter on it. It gains haste until end of turn.')], []], libraries: [[being('A'), being('B')], [being('C'), being('D')]] });
  t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 200);
  expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Wanderer')).controller, countersOf(t, 'Test Wanderer', '+1/+1'), has(t, 'Test Wanderer', 'haste')]).toEqual([1, 1, true]);
  expect(explained('Choose target spell. Surveil 2, then counter the chosen spell unless its controller pays {1} for each card in your graveyard.')).toBe('Choose target spell. Surveil 2. Counter it unless its controller pays {1} for each card in your graveyard.');
  expect(explained('Counter all spells your opponents control and all abilities your opponents control.')).toBe('Counter each spell and ability an opponent controls.');
});
