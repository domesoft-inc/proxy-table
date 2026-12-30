import { aimAt, both, fight, pick, playTable, say, spellOf, written, type Chooser, type PlayTable } from './testing/play.js';
import { creature, enchantment, instant } from './testing/scenario.js';
import { dataSpan, type AbilityIR, type ReplacementIR } from './ir.js';
import { chars } from './characteristics.js';
import { continueCast } from './casting.js';
import { convokeReduce } from './convoke.js';
import { legalActions } from './engine.js';
import type { Task } from './state.js';
import { describe, expect, it } from 'vitest';

// Fixes that came out of a review of the engine: one section for each.

const beast = (name: string, pt = '1/1', text = '') => written(name, 'Creature — Beast', '{1}', text, { pt });

// CR 702.174: whether the gift was promised is asked by the spell and by the permanent it becomes.
describe('if the gift was promised', () => {
  const play = (text: string, yes: boolean) => {
    const card = written('Test Giver', 'Creature — Beast', '{1}', 'Gift a card\n' + text, { pt: '2/2' });
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood', 'understood']);
    const t = playTable({ hands: [[card], []], libraries: [[], [beast('Top')]] });
    const before = t.life(0);
    t.cast(0, 'Test Giver', say(yes));
    return { t, gained: t.life(0) - before, given: t.hand(1).length };
  };
  it('an enters trigger of the permanent with an intervening "if" sees the promise', () => {
    const text = 'When Test Giver enters, if the gift was promised, you gain 3 life.';
    expect([play(text, true).gained, play(text, true).given]).toStrictEqual([3, 1]);
    expect([play(text, false).gained, play(text, false).given]).toStrictEqual([0, 0]);
  });
  it('an instruction of the permanent\'s ability sees it', () => {
    const text = 'When Test Giver enters, you gain 3 life if the gift was promised.';
    expect([play(text, true).gained, play(text, false).gained]).toStrictEqual([3, 0]);
  });
  it('a static ability of the permanent sees it', () => {
    const text = 'Test Giver gets +2/+2 as long as the gift was promised.';
    const power = (yes: boolean) => { const { t } = play(text, yes); return chars(t.sc.state, t.sc.lib, t.sc.id('Test Giver')).power; };
    expect([power(true), power(false)]).toStrictEqual([4, 2]);
  });
  it('a declined gift is not a promised one for a trigger of the spell', () => {
    const text = 'When you cast this spell, if the gift was promised, you gain 3 life.';
    expect([play(text, true).gained, play(text, false).gained]).toStrictEqual([3, 0]);
  });
});

// CR 702.51a: a creature pays for one mana of its colour, and a hybrid symbol may be paid with either of its colours (CR 107.4e).
describe('convoke and hybrid symbols', () => {
  const spell = (cost: string) => written('Test Rally', 'Sorcery', cost, 'Convoke\nYou gain 2 life.');
  const soldier = (n: string, color = '') => { const c = written(n, 'Creature — Soldier', '{1}', '', { pt: '1/1' }); if (color) c.card.colors = [color as 'W']; return c; };
  const tapped = (t: PlayTable, name: string) => t.sc.find(name).status.tapped;
  const convokePrompt = (t: PlayTable) => t.asked.find((p) => p.body.k === 'chooseObjects' && p.body.text.startsWith('Convoke'))?.body;
  it('a green creature pays {G/W}', () => {
    const t = playTable({ pools: ['', ''], hands: [[spell('{G/W}')], []], battlefield: [[soldier('A', 'G')], []] });
    const before = t.life(0);
    t.cast(0, 'Test Rally', pick('A'));
    expect([t.life(0) - before, tapped(t, 'A'), t.sc.state.zones.stack.length]).toStrictEqual([2, true, 0]);
  });
  it('any creature pays one of the two of {2/W}, and a white one all of it', () => {
    const t = playTable({ pools: ['C', ''], hands: [[spell('{2/W}')], []], battlefield: [[soldier('A')], []] });
    const before = t.life(0);
    t.cast(0, 'Test Rally', pick('A'));
    expect([t.life(0) - before, tapped(t, 'A'), t.sc.state.players[0]?.pool.length]).toStrictEqual([2, true, 0]);
    expect(convokeReduce([{ kind: 'hybrid', options: [2, 'W'] }], [{ id: 'a', colors: ['W'] }])).toStrictEqual({ mana: [], paid: ['a'] });
    expect(convokeReduce([{ kind: 'hybrid', options: [2, 'W'] }], [{ id: 'a', colors: [] }, { id: 'b', colors: ['U'] }])).toStrictEqual({ mana: [], paid: ['a', 'b'] });
  });
  it('a plain coloured symbol is taken before a hybrid one, which is easier to pay with mana', () => {
    expect(convokeReduce([{ kind: 'hybrid', options: ['G', 'W'] }, { kind: 'color', c: 'G' }], [{ id: 'a', colors: ['G'] }])).toStrictEqual({ mana: [{ kind: 'hybrid', options: ['G', 'W'] }], paid: ['a'] });
    expect(convokeReduce([{ kind: 'hybrid', options: ['G', 'W'] }, { kind: 'color', c: 'G' }], [{ id: 'a', colors: ['G'] }, { id: 'b', colors: ['G'] }])).toStrictEqual({ mana: [], paid: ['a', 'b'] });
  });
  it('a creature of neither colour does not pay a hybrid symbol, and nothing is asked when no creature can pay', () => {
    expect(convokeReduce([{ kind: 'hybrid', options: ['G', 'W'] }], [{ id: 'a', colors: ['U'] }])).toStrictEqual({ mana: [{ kind: 'hybrid', options: ['G', 'W'] }], paid: [] });
    const t = playTable({ pools: ['G', ''], hands: [[spell('{G/W}')], []], battlefield: [[soldier('A', 'U'), soldier('B')], []] });
    t.cast(0, 'Test Rally');
    expect([convokePrompt(t), tapped(t, 'A'), tapped(t, 'B'), t.sc.state.zones.stack.length]).toStrictEqual([undefined, false, false, 0]);
  });
  it('no more creatures are offered than can pay: {W} with two white creatures offers one', () => {
    const t = playTable({ pools: ['W', ''], hands: [[spell('{W}')], []], battlefield: [[soldier('A', 'W'), soldier('B', 'W')], []] });
    t.cast(0, 'Test Rally');
    const body = convokePrompt(t);
    expect(body?.k === 'chooseObjects' ? body.max : null).toBe(1);
  });
});

// CR 615.1: one effect may prevent the damage to a player and to everything that player controls.
describe('prevent all damage to you and permanents you control', () => {
  // As data: the reader does not know this sentence yet, and the instruction must be right the day it does.
  const ward = () => instant('Test Ward', '{W}', { abilities: [spellOf('Prevent all damage that would be dealt to you and permanents you control this turn.', [{ op: 'prevent', player: 'you', andPermanents: true }])] });
  const blast = () => written('Test Blast', 'Sorcery', '{R}', 'Test Blast deals 3 damage to each creature and each player.');
  it('shields the player and their permanents, and nobody else', () => {
    expect(blast().extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[ward(), blast()], []], battlefield: [[beast('Mine', '2/2')], [beast('Theirs', '2/2')]] });
    const before = [t.life(0), t.life(1)];
    t.cast(0, 'Test Ward');
    t.cast(0, 'Test Blast');
    expect([t.life(0) - (before[0] ?? 0), t.life(1) - (before[1] ?? 0), t.sc.find('Mine').zone, t.sc.find('Theirs').zone]).toStrictEqual([0, -3, 'battlefield', 'graveyard']);
  });
  it('"to you" alone still shields the player only', () => {
    const mine = instant('Test Ward', '{W}', { abilities: [spellOf('Prevent all damage that would be dealt to you this turn.', [{ op: 'prevent', player: 'you' }])] });
    const t = playTable({ hands: [[mine, blast()], []], battlefield: [[beast('Mine', '2/2')], []] });
    const before = t.life(0);
    t.cast(0, 'Test Ward');
    t.cast(0, 'Test Blast');
    expect([t.life(0) - before, t.sc.find('Mine').zone]).toStrictEqual([0, 'graveyard']);
  });
});

describe('the questions asked as a spell is cast', () => {
  it('one with a name nobody knows is an error, not the kicker question', () => {
    const t = playTable();
    const task = { k: 'custom', module: 'casting', name: 'kikcer', stage: 0, memo: { obj: 'nothing' } } as Task;
    expect(() => continueCast(t.sc.state, t.sc.lib, task as never)).toThrow(/no question named kikcer/);
  });
});

// CR 107.4f: a Phyrexian symbol may be left for its caster to pay with 2 life while the creatures pay for something else.
describe('convoke and Phyrexian symbols', () => {
  const spell = (cost: string) => written('Test Rally', 'Sorcery', cost, 'Convoke\nYou gain 5 life.');
  const soldier = (n: string, color = '') => { const c = written(n, 'Creature — Soldier', '{1}', '', { pt: '1/1' }); if (color) c.card.colors = [color as 'W']; return c; };
  const offered = (t: PlayTable) => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast');
  const table = (cost: string, pool: string, life: number, ...soldiers: ReturnType<typeof soldier>[]) => playTable({ pools: [pool, ''], life: [life, 40], hands: [[spell(cost)], []], battlefield: [soldiers, []] });
  it('{1}{G/P}, a green creature and no mana: the creature pays {1} and life the rest', () => {
    const t = table('{1}{G/P}', '', 40, soldier('A', 'G'));
    expect(offered(t)).toBe(true);
    t.cast(0, 'Test Rally', pick('A'));
    expect([t.life(0), t.sc.find('A').status.tapped, t.sc.state.zones.stack.length]).toStrictEqual([43, true, 0]);
  });
  it('{1}{G/P} with {C} and 1 life: the creature pays the symbol and the mana {1}', () => {
    const t = table('{1}{G/P}', 'C', 1, soldier('A', 'G'));
    expect(offered(t)).toBe(true);
    t.cast(0, 'Test Rally', pick('A'));
    expect([t.life(0), t.sc.state.players[0]?.pool.length]).toStrictEqual([6, 0]);
  });
  it('{2/P} stays castable for life with a creature that could pay only half of it', () => {
    const t = table('{2/P}', '', 40, soldier('A'));
    expect(offered(t)).toBe(true);
    t.cast(0, 'Test Rally');
    expect([t.life(0), t.sc.find('A').status.tapped]).toStrictEqual([43, false]);
    expect(offered(table('{2/P}', '', 1, soldier('A')))).toBe(false);
  });
  it('{2/P} may still be paid with creatures, by a player with no life to spare', () => {
    const t = table('{2/P}', '', 1, soldier('A'), soldier('B'));
    expect(offered(t)).toBe(true);
    t.cast(0, 'Test Rally', pick('A', 'B'));
    expect(t.life(0)).toBe(6);
  });
});

describe('what a spell needs to target before it is offered', () => {
  const man = (n: string) => beast(n, '2/2');
  // CR 601.2c: a target for each opponent who has a legal one, so none when nobody has.
  it('"for each opponent, destroy target creature that player controls" is offered with no creature to destroy', () => {
    const purge = () => written('Test Purge', 'Sorcery', '{1}', 'For each opponent, destroy target creature that player controls. You gain 2 life.');
    const offered = (t: ReturnType<typeof playTable>) => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id('Test Purge'));
    const none = playTable({ players: 3, hands: [[purge()], [], []], battlefield: [[man('Mine')], [], []] });
    expect(offered(none)).toBe(true);
    const before = none.life(0);
    none.cast(0, 'Test Purge');
    expect([none.life(0) - before, none.sc.find('Mine').zone]).toStrictEqual([2, 'battlefield']);
    expect(offered(playTable({ players: 3, hands: [[purge()], [], []], battlefield: [[], [man('A')], []] }))).toBe(true);
  });
  it('a single target creature an opponent controls is still needed', () => {
    const end = written('Test End', 'Sorcery', '{1}', 'Destroy target creature an opponent controls.');
    const t = playTable({ hands: [[end], []], battlefield: [[man('Mine')], []] });
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast')).toBe(false);
  });
  it('"for each opponent, ... another target" needs one besides the first', () => {
    const twin = () => written('Test Twin', 'Sorcery', '{1}', 'Destroy target creature. For each opponent, destroy another target creature that player controls.');
    const offered = (mine: string[], theirs: string[], last: string[] = []) => {
      const t = playTable({ players: 3, hands: [[twin()], [], []], battlefield: [mine.map(man), theirs.map(man), last.map(man)] });
      const yes = legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast');
      // What is offered can be carried through.
      if (yes) { t.cast(0, 'Test Twin'); expect(t.sc.find('Test Twin').zone).toBe('graveyard'); }
      return yes;
    };
    expect([offered([], ['A']), offered([], ['A', 'B']), offered(['Mine'], ['A']), offered(['Mine'], []), offered([], ['A'], ['B']), offered(['Mine'], ['A'], ['B'])]).toStrictEqual([false, true, true, true, false, true]);
  });
});

// CR 107.4e: a hybrid symbol may be left for the mana that pays it while the creature pays another, in whatever order they are printed.
describe('convoke tries every way to share out hybrid symbols', () => {
  const spell = (cost: string) => written('Test Rally', 'Sorcery', cost, 'Convoke\nYou gain 5 life.');
  const soldier = (n: string, ...colors: string[]) => { const c = written(n, 'Creature — Soldier', '{1}', '', { pt: '1/1' }); c.card.colors = colors as 'W'[]; return c; };
  const table = (cost: string, pool: string, ...soldiers: ReturnType<typeof soldier>[]) => playTable({ pools: [pool, ''], life: [40, 40], hands: [[spell(cost)], []], battlefield: [soldiers, []] });
  const played = (t: PlayTable, ...names: string[]) => {
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast')).toBe(true);
    t.cast(0, 'Test Rally', pick(...names));
    return [t.life(0), names.every((n) => t.sc.find(n).status.tapped), t.sc.state.players[0]?.pool.length];
  };
  it('one creature and one mana', () => {
    for (const cost of ['{G/W}{G/U}', '{G/U}{G/W}']) expect(played(table(cost, 'W', soldier('A', 'G')), 'A'), cost).toStrictEqual([45, true, 0]);
    // The same of plain symbols and a creature of both colors.
    for (const pool of ['W', 'U']) expect(played(table('{W}{U}', pool, soldier('A', 'W', 'U')), 'A'), pool).toStrictEqual([45, true, 0]);
    expect(legalActions(...((t: PlayTable) => [t.sc.state, t.sc.lib, 0] as const)(table('{G/W}{G/U}', 'R', soldier('A', 'G')))).some((h) => h.action.t === 'cast')).toBe(false);
  });
  it('{2/W}: as many creatures may be chosen as can pay it, whatever other creatures there are', () => {
    const three = () => table('{2/W}', '', soldier('A'), soldier('B'), soldier('C', 'W'));
    expect(played(three(), 'A', 'B')).toStrictEqual([45, true, 0]);
    expect(played(three(), 'A', 'C')).toStrictEqual([45, true, 0]);
    expect(played(three(), 'C')).toStrictEqual([45, true, 0]);
  });
  it('many Phyrexian symbols alike are no more work than a few', () => {
    expect(played(table('{1}{U/P}{U/P}{U/P}{U/P}{U/P}{U/P}{G/P}', '', soldier('A', 'G')), 'A')).toStrictEqual([31, true, 0]);
  });
});

// CR 615.5: the counters are for the damage that very effect prevented, not for what something else prevented.
describe('counters for each 1 damage prevented this way', () => {
  // As data: the reader knows one wording of this, for all damage to another creature.
  const vim = (match: ReplacementIR['match'], n: number | 'all' = 'all'): AbilityIR => ({
    kind: 'replacement', conf: 'understood', span: dataSpan('Prevent that damage and put a +1/+1 counter for each 1 prevented this way.'),
    rep: { event: 'damage', match, apply: { k: 'prevent', n, countersOnIt: '+1/+1' } },
  });
  const mine = { types: ['creature' as const], controller: 'you' as const };
  const wall = (match: ReplacementIR['match'], n?: number | 'all') => enchantment('Test Vim', '{1}', { abilities: [vim(match, n)] });
  const zap = () => written('Test Zap', 'Sorcery', '{R}', 'Test Zap deals 3 damage to target creature.');
  const fog = () => written('Test Fog', 'Instant', '{G}', 'Prevent all damage that would be dealt this turn.');
  const ward = () => written('Test Ward', 'Instant', '{W}', 'Prevent the next 2 damage that would be dealt to target creature this turn.');
  const ox = () => beast('Ox', '2/9');
  const got = (t: PlayTable) => [t.sc.find('Ox').damage, t.sc.find('Ox').counters['+1/+1'] ?? 0];
  const zapped = (own: ReturnType<typeof wall>, first: 'Test Fog' | 'Test Ward' | null, choose: Chooser = () => undefined) => {
    const t = playTable({ hands: [[zap(), fog(), ward()], []], battlefield: [[own, ox()], []] });
    if (first) t.cast(0, first, aimAt(['Ox']));
    t.cast(0, 'Test Zap', both(choose, aimAt(['Ox'])));
    return got(t);
  };
  const order = (words: RegExp): Chooser => (p) => (p.title === 'choosing which damage to prevent' && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => words.test(x))] } : undefined);

  it('an effect for combat damage gives none for other damage a fog prevented', () => {
    expect(zapped(wall({ what: mine, combat: true }), null)).toStrictEqual([3, 0]);
    expect(zapped(wall({ what: mine, combat: true }), 'Test Fog')).toStrictEqual([0, 0]);
  });
  it('and gives them for combat damage', () => {
    const t = playTable({ battlefield: [[wall({ what: mine, combat: true }), ox()], [beast('Bear', '2/2')]] });
    fight(t, [['Ox', 1]], [['Bear', 'Ox']]);
    expect(got(t)).toStrictEqual([0, 2]);
  });
  it('what a used-up shield prevented is not counted, whichever of the two applies first', () => {
    expect(zapped(wall({ what: mine }), 'Test Ward', order(/^Use the shield/))).toStrictEqual([0, 1]);
    expect(zapped(wall({ what: mine }), 'Test Ward', order(/^Apply the other/))).toStrictEqual([0, 3]);
  });
  it('one that prevents only so much gives no more than that', () => {
    expect(zapped(wall({ what: mine }, 1), null)).toStrictEqual([2, 1]);
    expect(zapped(wall({ what: mine }, 1), 'Test Fog')).toStrictEqual([0, 1]);
  });
  it('one that prevents it all still counts all of it, alone or beside a fog', () => {
    expect([zapped(wall({ what: mine }), null), zapped(wall({ what: mine }), 'Test Fog')]).toStrictEqual([[0, 3], [0, 3]]);
  });
  it('two effects give each its own share, and no damage counts twice', () => {
    const shares = (dealt: number, ...effects: (number | 'all' | 'plain')[]) => {
      const walls = effects.map((n, i) => enchantment('Vim ' + i, '{1}', { abilities: [n === 'plain'
        ? { kind: 'replacement', conf: 'understood', span: dataSpan('Prevent 1 of that damage.'), rep: { event: 'damage', match: { what: mine }, apply: { k: 'prevent', n: 1 } } }
        : vim({ what: mine }, n)] }));
      const hit = written('Test Zap', 'Sorcery', '{R}', 'Test Zap deals ' + dealt + ' damage to target creature.');
      const t = playTable({ hands: [[hit], []], battlefield: [[...walls, ox()], []] });
      const puts = t.cast(0, 'Test Zap', aimAt(['Ox'])).flatMap((e) => (e.e.k === 'counters' ? [[t.names([e.source as string])[0], e.e.delta]] : []));
      return { got: got(t), puts };
    };
    expect(shares(3, 1)).toStrictEqual({ got: [2, 1], puts: [['Vim 0', 1]] });
    expect(shares(3, 1, 1)).toStrictEqual({ got: [1, 2], puts: [['Vim 0', 1], ['Vim 1', 1]] });
    // Less damage than the two could prevent.
    expect(shares(3, 2, 2)).toStrictEqual({ got: [0, 3], puts: [['Vim 0', 2], ['Vim 1', 1]] });
    expect(shares(1, 1, 1)).toStrictEqual({ got: [0, 1], puts: [['Vim 0', 1]] });
    // One that prevents all takes what the ones before it left.
    expect(shares(3, 1, 'all')).toStrictEqual({ got: [0, 3], puts: [['Vim 0', 1], ['Vim 1', 2]] });
    expect(shares(3, 'all', 1)).toStrictEqual({ got: [0, 3], puts: [['Vim 0', 3]] });
    expect(shares(3, 'all', 'all')).toStrictEqual({ got: [0, 3], puts: [['Vim 0', 3]] });
    // Prevention without counters gives none of its own.
    for (const both of [['plain', 1], [1, 'plain']] as const) expect(shares(3, ...both).got).toStrictEqual([1, 1]);
  });
  it('one on the creature itself gives counters to that creature only', () => {
    const table = () => playTable({ hands: [[zap()], []], battlefield: [[creature('Vim Ox', '{1}', 2, 9, { abilities: [vim({ what: 'self' })] }), ox()], []] });
    const own = table();
    own.cast(0, 'Test Zap', aimAt(['Vim Ox']));
    expect([own.sc.find('Vim Ox').damage, own.sc.find('Vim Ox').counters['+1/+1']]).toStrictEqual([0, 3]);
    const other = table();
    other.cast(0, 'Test Zap', aimAt(['Ox']));
    expect(got(other)).toStrictEqual([3, 0]);
  });
});
