// Other players' cards, cast as an effect resolves (CR 608.2g) or for a while afterwards (CR 601.3, 611.2a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, fight, playTable, read, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const ox = (name: string, cost = '{3}'): CardSpec => creature('Test ' + name, cost, 2, 2);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const mine = (t: PlayTable, name: string): boolean => { const o = t.sc.all(name, { zone: 'battlefield' })[0]; return o !== undefined && chars(t.sc.state, t.sc.lib, o.id).controller === 0; };
const zones = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
/** Casts whatever is offered whose name is among these, one at a time. */
const take = (...names: string[]): Chooser => (p, t) => {
  if (p.body.k === 'chooseObjects') return { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] as string)).slice(0, 1) };
  if (p.body.k === 'yesNo') { const text = p.body.text; return { k: 'yesNo', yes: names.some((n) => text.includes(n)) }; }
  return undefined;
};
const sorcery = (text: string): CardSpec => readCard('Test Raid', 'Sorcery', '{0}', text);
const raid = (text: string, libraries: CardSpec[][], choose?: Chooser, pools?: string[]): PlayTable => {
  const t = playTable({ players: libraries.length, hands: [[sorcery(text)], ...libraries.slice(1).map(() => [])], libraries, ...(pools ? { pools } : {}) });
  t.cast(0, 'Test Raid', choose);
  return t;
};

describe('"for each player, you may cast a card that player milled this way" (CR 608.2g)', () => {
  const text = 'Each player mills two cards. For each player, you may cast a card that player milled this way without paying its mana cost.';
  const libs = (): CardSpec[][] => [[ox('A'), ox('B'), ...lands()], [ox('C'), ox('D'), ...lands()], [...lands()]];
  it('one of each player\'s, not two; a player who milled only lands offers nothing', () => {
    const t = raid(text, libs(), take('Test A', 'Test B', 'Test C', 'Test D'));
    expect([mine(t, 'Test A'), mine(t, 'Test C')]).toStrictEqual([true, true]);
    expect(zones(t, 'Test B', 'Test D')).toStrictEqual(['graveyard', 'graveyard']);
    expect(t.sc.find('Test C').owner).toBe(1);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toHaveLength(2);
  });
  it('a player can be skipped, and the next one still counts', () => {
    const t = raid(text, libs(), take('Test D'));
    expect(zones(t, 'Test A', 'Test B', 'Test C')).toStrictEqual(['graveyard', 'graveyard', 'graveyard']);
    expect(mine(t, 'Test D')).toBe(true);
  });
  it('the same of cards exiled this way, of a kind, and of an attack', () => {
    const t = raid('Exile the top two cards of each player\'s library. For each player, you may cast a spell that player exiled this way without paying its mana cost.', libs(), take('Test A', 'Test B', 'Test C'));
    expect([mine(t, 'Test A'), mine(t, 'Test C'), ...zones(t, 'Test B', 'Test D')]).toStrictEqual([true, true, 'exile', 'exile']);
    const sphinx = read(written('Test Riddler', 'Creature — Sphinx', '{1}', 'Whenever one or more Sphinxes you control attack, each player mills that many cards. For each player, you may cast a card that player milled this way without paying its mana cost.', { pt: '3/3' }));
    const a = playTable({ battlefield: [[sphinx], []], libraries: [[ox('A'), ox('B')], [ox('C'), ox('D')]] });
    fight(a, [['Test Riddler', 1]], [], take('Test A', 'Test B', 'Test C', 'Test D'));
    expect([mine(a, 'Test A'), mine(a, 'Test C'), ...zones(a, 'Test B', 'Test D')]).toStrictEqual([true, true, 'library', 'library']);
  });
});

describe('cast now from among cards of several libraries', () => {
  const libs = (): CardSpec[][] => [[basic('Plains'), ox('A')], [ox('B'), ox('C')], [ox('D'), ox('E')]];
  it.each([
    ["Exile the top card of each player's library, then you may cast any number of spells from among those cards without paying their mana costs.", ['Test B', 'Test D']],
    ['Each opponent exiles the top card of their library. You may cast any number of spells from among cards exiled this way without paying their mana costs.', ['Test B', 'Test D']],
    ['Each player exiles cards from the top of their library until they exile a nonland card. You may cast any number of spells from among the nonland cards exiled this way without paying their mana costs.', ['Test A', 'Test B', 'Test D']],
    ['Each opponent exiles cards from the top of their library until they exile a nonland card. You may cast any number of spells from among those nonland cards without paying their mana costs.', ['Test B', 'Test D']],
  ])('%s', (text, got) => {
    const all = ['Test A', 'Test B', 'Test C', 'Test D', 'Test E'];
    const t = raid(text, libs(), take(...all));
    expect(all.filter((n) => mine(t, n))).toStrictEqual(got);
    const none = raid(text, libs());
    expect(all.filter((n) => mine(none, n))).toStrictEqual([]);
    expect(zones(none, 'Test B', 'Test D')).toStrictEqual(['exile', 'exile']);
  });
  it('"a spell from among the milled cards" of anybody', () => {
    const t = raid('Each player mills a card. You may cast a spell from among those cards without paying its mana cost.', libs(), take('Test B', 'Test D'));
    expect([mine(t, 'Test B'), t.sc.find('Test D').zone]).toStrictEqual([true, 'graveyard']);
  });
});

describe('played for a while from exile (CR 611.2a)', () => {
  const libs = (): CardSpec[][] => [lands(), [ox('B'), basic('Island'), ox('C'), ...lands()], [ox('D'), basic('Swamp'), ox('E'), ...lands()]];
  const can = (t: PlayTable, name: string): boolean => { try { t.cast(0, name); return mine(t, name); } catch { return false; } };
  const fill = (t: PlayTable): void => { t.sc.state.players[0]!.pool = Array.from({ length: 9 }, () => ({ type: 'W' as const, snow: false, source: null, restriction: null })); };
  const gone = (t: PlayTable, name: string): void => {
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(t.sc.find(name).zone).toBe('exile');
    advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1' && s.turn.priority === 0);
    fill(t);
    expect(can(t, name)).toBe(false);
  };
  it.each([
    ["Exile the top two cards of target opponent's library. You may play those cards this turn."],
    ['Target opponent exiles the top two cards of their library. Until end of turn, you may play those cards.'],
    ["Exile the top two cards of target opponent's library. Until end of turn, you may play those cards, and mana of any type can be spent to cast them."],
  ])('%s', (text) => {
    const t = raid(text, libs(), aimAt([1]), ['WWWWWW', '', '']);
    expect(zones(t, 'Test B', 'Island', 'Test D')).toStrictEqual(['exile', 'exile', 'library']);
    expect(can(t, 'Test B')).toBe(true);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Island'), face: 'front' });
    expect(mine(t, 'Island')).toBe(true);
    gone(raid(text, libs(), aimAt([1])), 'Test B');
  });
  it('without paying, of each opponent', () => {
    for (const text of ['Each opponent exiles the top two cards of their library. Until end of turn, you may play those cards without paying their mana costs.', "Exile the top two cards of each opponent's library. You may cast spells from among those cards this turn without paying their mana costs."]) {
      const t = raid(text, libs());
      expect([can(t, 'Test B'), can(t, 'Test D')], text).toStrictEqual([true, true]);
    }
  });
  it('colors as printed unless any may be spent', () => {
    const blue = (): CardSpec[][] => [lands(), [creature('Test Blue', '{U}', 1, 1), ...lands()]];
    const base = "Exile the top card of target opponent's library. Until end of turn, you may cast that card";
    expect(can(raid(base + '.', blue(), aimAt([1]), ['W', '']), 'Test Blue')).toBe(false);
    expect(can(raid(base + '.', blue(), aimAt([1]), ['U', '']), 'Test Blue')).toBe(true);
    expect(can(raid(base + ' and you may spend mana as though it were mana of any color to cast that spell.', blue(), aimAt([1]), ['W', '']), 'Test Blue')).toBe(true);
  });
  it('after damage to a player: their card, with something done in between', () => {
    const thief = read(written('Test Thief', 'Creature — Rogue', '{1}', "Whenever Test Thief deals combat damage to a player, exile the top card of that player's library. You gain life equal to that card's mana value. Until end of turn, you may cast that card and you may spend mana as though it were mana of any color to cast that spell.", { pt: '2/2' }));
    const t = playTable({ battlefield: [[thief], []], libraries: [lands(), [ox('B'), ...lands()]] });
    fight(t, [['Test Thief', 1]]);
    expect([t.life(0), t.sc.find('Test B').zone]).toStrictEqual([43, 'exile']);
    fill(t);
    expect(can(t, 'Test B')).toBe(true);
  });
  it('as many as the damage dealt', () => {
    const thief = read(written('Test Thief', 'Creature — Rogue', '{1}', 'Whenever Test Thief deals combat damage to a player, that player exiles that many cards from the top of their library. Until end of turn, you may play those cards.', { pt: '2/2' }));
    const t = playTable({ battlefield: [[thief], []], libraries: [lands(), [ox('B'), ox('C'), ox('D'), ...lands()]] });
    fight(t, [['Test Thief', 1]]);
    expect(zones(t, 'Test B', 'Test C', 'Test D')).toStrictEqual(['exile', 'exile', 'library']);
  });
  it('"the exiled card" is the exiled one, whatever was sacrificed in between', () => {
    const crew = read(written('Test Crew', 'Creature — Rogue', '{1}', "Whenever Test Crew deals combat damage to a player, exile the top card of that player's library. Then you may sacrifice another creature or artifact. If you do, you may play the exiled card this turn, and mana of any type can be spent to cast it.", { pt: '2/2' }));
    const play = (yes: boolean): PlayTable => {
      const t = playTable({ battlefield: [[crew, ox('Lamb')], []], libraries: [lands(), [ox('B'), ...lands()]] });
      fight(t, [['Test Crew', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
      fill(t);
      return t;
    };
    const paid = play(true);
    expect(zones(paid, 'Test Lamb', 'Test B')).toStrictEqual(['graveyard', 'exile']);
    expect([can(paid, 'Test Lamb'), can(paid, 'Test B')]).toStrictEqual([false, true]);
    expect(can(play(false), 'Test B')).toBe(false);
  });
  it('a permanent remembers what it exiled off a library (CR 607.2a)', () => {
    const vault = readCard('Test Vault', 'Artifact', '{1}', "{T}: Exile the top two cards of target opponent's library.\n{0}: Put a creature card exiled with Test Vault onto the battlefield under your control.");
    const t = playTable({ battlefield: [[vault], []], libraries: [lands(), [ox('B'), ...lands()]] });
    t.activate(0, 'Test Vault', 0, aimAt([1]));
    expect(t.sc.find('Test B').zone).toBe('exile');
    t.activate(0, 'Test Vault', 1, take('Test B'));
    expect(mine(t, 'Test B')).toBe(true);
  });
  it('one player\'s cards: one cast now and the rest put away', () => {
    const t = raid('Target opponent exiles the top two cards of their library. You may cast a spell from among them without paying its mana cost. Then that player puts the rest on the bottom of their library in a random order.',
      [lands(), [ox('B'), ox('C'), ...lands()]], (p, tt) => aimAt([1])(p, tt) ?? take('Test B')(p, tt));
    expect([mine(t, 'Test B'), t.sc.find('Test C').zone]).toStrictEqual([true, 'library']);
  });
  it('"cards exiled with ~" off another library are played like one\'s own, by the one who has the permanent only', () => {
    const ghost = readCard('Test Ghost', 'Enchantment', '{1}', "{0}: Target opponent exiles the top two cards of their library.\nYou may play lands and cast spells from among cards exiled with Test Ghost.");
    const t = playTable({ battlefield: [[ghost], []], libraries: [lands(), [ox('B'), basic('Island'), ...lands()]] });
    t.activate(0, 'Test Ghost', 0, aimAt([1]));
    fill(t);
    expect(can(t, 'Test B')).toBe(true);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Island'), face: 'front' });
    expect(mine(t, 'Island')).toBe(true);
  });
});
