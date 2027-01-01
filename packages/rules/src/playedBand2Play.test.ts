// Coins, counters that stay, devotion and other wordings of cards played now and then, each read from invented text and played once.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Prompt } from './prompts.js';
import { COIN_TITLE, FLIP_ON_TITLE } from './promptTitles.js';
import { compileText } from './text/compile.js';
import { aimAt, both, playedWhole, readCard, type PlayTable } from './testing/play.js';
import { placed } from './testing/scenario.js';

const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{1}{G}') => readCard(name, type, cost, text, pt);
const spell = (text: string, cost = '{1}{G}', name = 'Test Spell', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{2}') => readCard(name, type, cost, text);
const understood = (text: string, isSpell = true) => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
const modes = (title: string, i: number) => (p: Prompt) => (p.title === title && p.body.k === 'modes' ? { k: 'modes' as const, modes: [i] } : undefined);
const flips = (events: readonly { e: { k: string } }[]) => events.flatMap((x) => (x.e.k === 'coin' ? [(x.e as { won?: boolean }).won] : []));

describe('coins (CR 705)', () => {
  const five = spell('Flip five coins. You gain 1 life for each flip you won.');
  it('two coins for one: the player who flips keeps the one they like', () => {
    const play = (keep: number) => {
      const t = playedWhole({ hands: [[five], []], battlefield: [[thing('Thumb', 'If you would flip a coin, instead flip two coins and ignore one.')], []] });
      let asked = 0;
      const won = flips(t.cast(0, 'Test Spell', (p) => { const a = modes(COIN_TITLE, keep)(p); if (a) asked += 1; return a; })).filter((w) => w).length;
      const notes = t.sc.state.events.flatMap((x) => (x.e.k === 'note' ? [/(\d) would win/.exec(x.e.text)?.[1]] : [])).filter((n) => n !== undefined);
      return { asked, won, life: t.life(0) - 40, notes };
    };
    for (const keep of [0, 1]) {
      const r = play(keep);
      expect(r.notes.length).toBe(5);
      expect(r.asked).toBe(r.notes.filter((n) => n === '1').length);
      expect(r.won).toBe(r.notes.filter((n) => (keep === 0 ? n !== '0' : n === '2')).length);
      expect(r.life).toBe(r.won);
    }
  });
  it('the first coins of a turn are won, all of that one time, and no later ones for certain', () => {
    const t = playedWhole({ battlefield: [[thing('Mint', 'The first time you flip one or more coins each turn, those coins come up heads and you win those flips.'), thing('Purse', '{0}: Flip five coins. You gain 1 life for each flip you won.')], []] });
    expect(flips(t.activate(0, 'Purse', 0))).toEqual([true, true, true, true, true]);
    for (let k = 0; k < 8; k++) t.activate(0, 'Purse', 0);
    expect(flips(t.sc.state.events)).toContain(false);
  });
  it('flips until one is lost or the player stops, and a lost one undoes the rest', () => {
    const gambit = spell('Flip a coin until you lose a flip or choose to stop flipping. If you lose a flip, Test Spell has no effect. If you win one or more flips, you gain 3 life. If you win two or more flips, draw a card.');
    const seen = new Set<string>();
    for (let seed = 1; seed <= 24; seed++) {
      const t = playedWhole({ seed, hands: [[gambit], []], libraries: [[being('Deep'), being('Top')], []] });
      const got = flips(t.cast(0, 'Test Spell', (p) => modes(FLIP_ON_TITLE, flips(t.sc.state.events).length >= 2 ? 1 : 0)(p)));
      const lost = got.includes(false);
      seen.add(got.join());
      expect([t.life(0), t.hand(0).length]).toEqual(lost ? [40, 0] : [43, 1]);
    }
    // Lost at once, lost after one won (which then counts for nothing), and stopped with two won.
    expect([...seen].sort()).toEqual(['false', 'true,false', 'true,true']);
  });
  it('"Otherwise" after a won flip is the lost one; different results of dice are counted', () => {
    expect(understood('Flip a coin. If you win the flip, draw a card. Otherwise, you lose 1 life.')).toBe(true);
    const t = playedWhole({ hands: [[spell('Roll five six-sided dice. For each different result, create a 1/1 white Robot artifact creature token.')], []] });
    const rolled = t.cast(0, 'Test Spell').flatMap((x) => (x.e.k === 'roll' ? [x.e.result] : []));
    expect(t.names(t.sc.state.zones.battlefield).length).toBe(new Set(rolled).size);
  });
});

it("stun counters that can't be removed keep a permanent tapped (CR 122.1d)", () => {
  const t = playedWhole({ battlefield: [[thing('Nightmare', "Stun counters can't be removed from permanents your opponents control."), thing('Wand', '{0}: Untap target creature.'), thing('Brush', '{0}: Remove a stun counter from target creature.')],
    [placed(being('Ox'), { counters: { stun: 1 }, tapped: true } as never), being('Elk')]] });
  t.activate(0, 'Wand', 0, aimAt(['Ox']));
  t.activate(0, 'Brush', 0, aimAt(['Ox']));
  expect([t.sc.find('Ox').counters.stun, t.sc.find('Ox').status.tapped]).toEqual([1, true]);
});

it('devotion that is one more, and one of three kinds controlled (CR 700.5)', () => {
  const t = playedWhole({ battlefield: [[thing('Altar', 'Your devotion to each color and each combination of colors is increased by one.\n{0}: You gain life equal to your devotion to white.\n{0}: Draw a card. If you control a God, a Demigod, or a legendary enchantment, you gain 10 life.'),
    being('Idol', '5/5', "As long as your devotion to white is less than two, Idol isn't a creature.", 'Legendary Enchantment Creature — God', '{2}{W}')], []] });
  t.activate(0, 'Altar', 1);
  expect([t.life(0), of(t, 'Idol').types.includes('creature')]).toEqual([42, true]);
  t.activate(0, 'Altar', 2);
  expect(t.life(0)).toBe(52);
});

it('planeswalker types among planeswalkers (CR 205.3j)', () => {
  const walker = (name: string, kind: string) => placed(readCard(name, 'Legendary Planeswalker — ' + kind, '{2}{U}', '[+1]: Draw a card.'), { counters: { loyalty: 3 } });
  const t = playedWhole({ battlefield: [[thing('Map', '{0}: You gain X life, where X is the number of planeswalker types among planeswalkers you control.'), walker('A', 'Jace'), walker('B', 'Jace'), walker('C', 'Nissa')], []] });
  t.activate(0, 'Map', 0);
  expect(t.life(0)).toBe(42);
});

it('all damage to you and yours goes to the chosen creature (CR 614.9)', () => {
  const t = playedWhole({ hands: [[spell('Choose a creature or planeswalker you control. All damage that would be dealt this turn to you and permanents you control is dealt to the chosen permanent instead.', '{W}', 'Guard', 'Instant')], []],
    battlefield: [[being('Wall', '0/20'), being('Ox'), thing('Ping', '{0}: This artifact deals 3 damage to any target.')], []] });
  t.cast(0, 'Guard', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Wall')] } : undefined));
  t.activate(0, 'Ping', 0, aimAt(['Ox']));
  t.activate(0, 'Ping', 0, aimAt([0]));
  expect([t.life(0), t.sc.find('Wall').damage, t.sc.find('Ox').damage]).toEqual([40, 6, 0]);
});

it('a chosen player adds mana of the color they choose, and up to so many counters are put', () => {
  const t = playedWhole({ pools: ['', ''], battlefield: [[thing('Lamp', '{T}: Choose a player. That player adds one mana of any color they choose.'), thing('Quill', '{0}: Create a 1/1 green Bear creature token. Put up to three charge counters on it.')], []] });
const seats: number[] = [];
  t.activate(0, 'Lamp', 0, both((p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 } : undefined), (p) => { if (p.body.k !== 'modes') return undefined; seats.push(p.seat); return { k: 'modes', modes: [1] }; }));
  expect(seats).toEqual([1]);
  expect([t.sc.state.players[0]!.pool.length, t.sc.state.players[1]!.pool.length]).toEqual([0, 1]);
  t.activate(0, 'Quill', 0, (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 2 } : undefined));
  expect(t.sc.find('Bear').counters.charge).toBe(2);
});

it('what blocks the equipped creature; what the enchantment had on it as it left', () => {
  expect(understood("{T}: Choose target creature that's blocking equipped creature. Exile the chosen creature.", false)).toBe(true);
  const t = playedWhole({ libraries: [Array.from({ length: 20 }, (_x, i) => being('Card ' + i)), []], battlefield: [[placed(thing('Isle', '{0}, Exile this enchantment: Draw a card for each verse counter on this enchantment. If it had seven or more verse counters on it, you gain 5 life.', 'Enchantment'), { counters: { verse: 7 } })], []] });
  t.activate(0, 'Isle', 0);
  expect([t.hand(0).length, t.life(0)]).toEqual([7, 45]);
});

it('life paid for each card in hand (CR 119.4)', () => {
  const t = playedWhole({ hands: [[being('A'), being('B'), being('C')], []], battlefield: [[thing('Glove', 'Equipped creature gets +1/+1.\nEquip—Pay 1 life for each card in your hand.', 'Artifact — Equipment'), being('Ox')], []] });
  t.activate(0, 'Glove', of(t, 'Glove').abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Ox']));
  expect([t.life(0), of(t, 'Ox').power]).toEqual([37, 3]);
});

it('legendary cards may be played from the graveyard, as they say themselves', () => {
  const t = playedWhole({ battlefield: [[thing('Shrine', '{0}: Until end of turn, each legendary card in your graveyard gains "You may play this card from your graveyard."')], []], graveyards: [[being('Hero', '3/3', '', 'Legendary Creature — Bear'), being('Grunt')], []] });
  const cast = (name: string) => t.d.refuse(0, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  expect(cast('Hero')).toBeTruthy();
  t.activate(0, 'Shrine', 0);
  expect(cast('Grunt')).toBeTruthy();
  t.cast(0, 'Hero');
  expect(t.sc.find('Hero').zone).toBe('battlefield');
});

it('what the countered spell was aimed at (CR 608.2h)', () => {
  const text = 'Counter target spell. If that spell targets a creature you control, instead counter that spell, then you gain 5 life.';
  const play = (at: 'Ox' | 'Elk') => {
    const t = playedWhole({ hands: [[spell(text, '{U}', 'No', 'Instant')], [spell('Target creature gets +1/+1 until end of turn.', '{G}', 'Grow', 'Instant')]], battlefield: [[being('Ox')], [being('Elk')]] });
    t.d.act(0, { t: 'pass' });
    t.put(1, 'Grow', aimAt([at]));
    t.d.act(1, { t: 'pass' });
    t.cast(0, 'No');
    return [t.life(0), of(t, at).power];
  };
  expect([play('Ox'), play('Elk')]).toEqual([[45, 2], [40, 2]]);
});

it('the next spell costs as much less as was so when the ability resolved (CR 608.2h)', () => {
  const t = playedWhole({ pools: ['G', ''], hands: [[spell('You gain 1 life.', '{2}{G}', 'Song')], []], battlefield: [[being('Ox'), thing('Roil', '{0}: The next instant or sorcery spell you cast this turn costs {X} less to cast, where X is the number of Bears you control as this ability resolves.'), being('Elk')], []] });
  t.activate(0, 'Roil', 0);
  t.cast(0, 'Song');
  expect(t.life(0)).toBe(41);
});

it('all but this and the chosen creature, which the card remembers (CR 607.2d)', () => {
  const t = playedWhole({ hands: [[being('Rival', '5/5', 'When this creature enters, choose a creature an opponent controls. Until end of turn, creatures other than Rival and the chosen creature get -2/-2.\nWhen the chosen creature leaves the battlefield, you gain 7 life.'), spell('Destroy target creature.', '{B}', 'Doom')], []],
    battlefield: [[being('Ox')], [being('Elk'), being('Hog')]] });
  t.cast(0, 'Rival', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Elk')] } : undefined));
  expect([t.names(t.sc.state.zones.battlefield).sort(), of(t, 'Rival').power, of(t, 'Elk').power]).toEqual([['Elk', 'Rival'], 5, 2]);
  t.cast(0, 'Doom', aimAt(['Elk']));
  expect(t.life(0)).toBe(47);
});

it('an ability for having searched, an opponent who picks for you, and a hexproof from abilities', () => {
  const t = playedWhole({ hands: [[spell('Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. When you search your library this way, put a +1/+1 counter on target creature you control.'), spell('Reveal the top two cards of your library. An opponent chooses one of them. Put that card into your hand and the other into your graveyard.', '{U}', 'Ask')], []],
    libraries: [[being('Low'), being('High'), readCard('Wood', 'Basic Land — Forest', '', '')], []], battlefield: [[being('Ox'), being('Drake', '1/1', 'Flying, hexproof from activated and triggered abilities')], [thing('Ping', '{0}: This artifact deals 1 damage to target creature.')]] });
  const seats: number[] = [];
  t.cast(0, 'Ask', (p) => { if (p.body.k === 'chooseObjects' && p.body.min > 0) { seats.push(p.seat); return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) }; } return undefined; });
  expect([seats, t.hand(0).length, t.sc.state.zones.graveyard[0]!.length]).toEqual([[1], 2, 2]);
  t.cast(0, 'Test Spell', aimAt(['Ox']));
  expect(t.sc.find('Ox').counters['+1/+1']).toBe(1);
  t.d.act(0, { t: 'pass' });
  expect(() => t.activate(1, 'Ping', 0, aimAt(['Drake']))).toThrow();
});

it('an emblem whose ability speaks of the creature sacrificed for it (CR 114.4, 608.2h)', () => {
  const t = playedWhole({ hands: [[spell('You get an emblem with "{1}{B}, Sacrifice a creature: You gain X life and draw X cards, where X is the sacrificed creature\'s power."')], []], libraries: [Array.from({ length: 9 }, (_x, i) => being('Card ' + i)), []], battlefield: [[being('Ox', '3/3')], []] });
  t.cast(0, 'Test Spell');
  const emblem = t.sc.state.zones.command.find((id) => t.sc.state.objects[id]?.kind === 'emblem')!;
  t.d.act(0, { t: 'activate', obj: emblem, ability: 0 });
  t.settle((p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Ox')] } : undefined));
  expect([t.life(0), t.hand(0).length]).toEqual([43, 3]);
});

it("creatures enter tapped until your next turn, and other words for what is read", () => {
  const t = playedWhole({ hands: [[spell('Until your next turn, creatures your opponents control enter tapped.')], [being('Elk', '2/2', 'Flash')]] });
  t.cast(0, 'Test Spell');
  t.d.act(0, { t: 'pass' });
  t.cast(1, 'Elk');
  expect(t.sc.find('Elk').status.tapped).toBe(true);
  expect(understood("Choose up to one target artifact or creature card in your graveyard. You get {E}{E}. Then you may pay an amount of {E} equal to that card's mana value. If you do, return it from your graveyard to the battlefield.")).toBe(true);
  expect(understood('When ~ enters, target opponent exiles a nontoken creature they control, then they exile a nonland card from their graveyard.', false)).toBe(true);
});
