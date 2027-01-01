// Wordings of the last precon cards, from invented card text: blight as a cost (CR 701.68), activated
// abilities of land cards exiled with a permanent (CR 607.2a, 305.6), a card of an opponent's choice
// (CR 608.2d), a spell cast from among milled cards (CR 608.2g), equip made cheaper (CR 702.6a, 601.2f),
// what was attached to a permanent that was sacrificed (CR 603.10a, 608.2h).
import { describe, expect, it } from 'vitest';
import { aimAt, both, countNamed, countersOf, pick, playTable, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { chars } from './characteristics.js';
import { basic, expectInvariants, type CardSpec } from './testing/scenario.js';

const sorc = (name: string, text: string, cost = '{1}'): CardSpec => readCard(name, 'Sorcery', cost, text);
const man = (name: string, pt = '2/2', text = ''): CardSpec => (text === '' ? written(name, 'Creature \u{2014} Bear', '{2}', '', { pt }) : readCard(name, 'Creature \u{2014} Bear', '{2}', text, pt));
const lib = [basic('Forest', 'L1'), basic('Forest', 'L2'), basic('Forest', 'L3'), basic('Forest', 'L4'), basic('Forest', 'L5')];

const equip = (t: PlayTable): number => chars(t.sc.state, t.sc.lib, t.sc.id('Test Blade')).abilities.findIndex((a) => a.ir.kind === 'activated');

describe('what is not read', () => {
  it.each([
    'You may cast an instant or sorcery spell from among them without paying its mana cost.',
    '{1}: Target creature you control gains flying until end of turn. Put this creature\'s counters on that creature.',
    'Equip abilities your opponents activate cost {2} less to activate.',
    'Return a nonland card of an opponent\'s choice from their graveyard to your hand.',
  ])('%s', (text) => { expect(() => readCard('Test Reader', 'Enchantment', '{1}', text)).toThrow(); });
});

describe('blight as an additional cost', () => {
  const flame = sorc('Test Flame', 'As an additional cost to cast this spell, you may blight 1.\nExile the top two cards of your library. If this spell\'s additional cost was paid, exile the top three cards instead. Until the end of your next turn, you may play those cards.');
  const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : undefined);
  it('puts a -1/-1 counter on a creature of yours, and the spell does more', () => {
    const t = playTable({ battlefield: [[man('Mine')], [man('Theirs')]], hands: [[flame], []], libraries: [lib, []] });
    t.cast(0, 'Test Flame', yes);
    expect([countersOf(t, 'Mine', '-1/-1'), countersOf(t, 'Theirs', '-1/-1'), t.sc.state.zones.exile.length]).toStrictEqual([1, 0, 3]);
    expectInvariants(t.sc.state, t.sc.lib);
  });
  it('cannot be chosen without a creature (CR 701.68b)', () => {
    const t = playTable({ battlefield: [[], [man('Theirs')]], hands: [[flame], []], libraries: [lib, []] });
    t.cast(0, 'Test Flame', yes);
    expect([countersOf(t, 'Theirs', '-1/-1'), t.sc.state.zones.exile.length]).toStrictEqual([0, 2]);
  });
});

describe('activated abilities of land cards exiled with it', () => {
  const steward = man('Test Steward', '3/3', 'When this creature enters, exile up to three target land cards from your graveyard.\nCreatures you control have all activated abilities of all land cards exiled with this creature.');
  it('gives creatures the mana ability of a basic land type too', () => {
    const t = playTable({ pools: ['CC', ''], battlefield: [[man('Mine')], [man('Theirs')]], hands: [[steward], []], graveyards: [[basic('Forest', 'Old Wood')], []] });
    t.cast(0, 'Test Steward', aimAt(['Old Wood']));
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Old Wood']);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Mine'), ability: 0, choice: null });
    expect(t.sc.state.players[0]?.pool.map((m) => m.type)).toStrictEqual(['G']);
    expect(() => t.d.act(1, { t: 'manaAbility', obj: t.sc.id('Theirs'), ability: 0, choice: null })).toThrow();
  });
});

describe('a card of an opponent\'s choice', () => {
  it('is chosen by them among your cards, never a land', () => {
    const t = playTable({ battlefield: [[readCard('Test Relic', 'Artifact', '{1}', '{1}: Return a nonland card of an opponent\'s choice from your graveyard to your hand.')], []],
      graveyards: [[man('Good'), man('Bad'), basic('Forest', 'Old Wood')], [man('Other')]] });
    t.activate(0, 'Test Relic', 0, pick('Bad'));
    const p = t.asked.find((x) => x.body.k === 'chooseObjects');
    expect([p?.seat, p?.body.k === 'chooseObjects' ? t.names(p.body.from).length : 0, t.names(t.hand(0))]).toStrictEqual([1, 2, ['Bad']]);
  });
});

describe('a spell cast from among the milled cards', () => {
  const summons = sorc('Test Summons', 'Mill X cards. You may cast an instant or sorcery spell with mana value X or less from among them without paying its mana cost.', '{X}{B}');
  const run = (yes: boolean, x: number): ReturnType<typeof playTable> => {
    const t = playTable({ hands: [[summons], []], libraries: [[sorc('Cheap', 'You gain 3 life.', '{1}'), sorc('Dear', 'You gain 9 life.', '{7}'), man('Beast'), ...lib], []] });
    t.cast(0, 'Test Summons', both((p) => (p.body.k === 'x' ? { k: 'x', x } : undefined), say(yes), (p, u) => (yes && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => u.names([id])[0] === 'Cheap') } : undefined)));
    return t;
  };
  it('is free, and only one that is cheap enough', () => {
    const t = run(true, 3);
    expect([t.life(0), t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? t.names(p.body.from) : [])).includes('Dear')]).toStrictEqual([43, false]);
    expectInvariants(t.sc.state, t.sc.lib);
  });
  it('may be left', () => { expect(run(false, 3).life(0)).toBe(40); });
});

describe('if you do not draw a card this way', () => {
  const troi = man('Test Seer', '2/2', '{1}: You may reveal the top card of your library. If an artifact card is revealed this way, draw a card. If you don\'t draw a card this way, put two +1/+1 counters on this creature.');
  const run = (top: CardSpec, yes: boolean): number[] => {
    const t = playTable({ battlefield: [[troi], []], libraries: [[top, ...lib], []] });
    t.activate(0, 'Test Seer', 0, say(yes));
    return [t.hand(0).length, countersOf(t, 'Test Seer')];
  };
  it('counts what was drawn by this ability', () => {
    const gear = written('Gear', 'Artifact', '{1}', '');
    expect([run(gear, true), run(gear, false), run(man('Beast'), true)]).toStrictEqual([[1, 0], [0, 2], [0, 2]]);
  });
});

describe('the chosen permanents', () => {
  it('one of each opponent, chosen by you as it resolves, are destroyed', () => {
    const relic = (n: string): CardSpec => written(n, 'Artifact', '{1}', '');
    const t = playTable({ players: 3, battlefield: [[relic('Mine')], [relic('A1'), relic('A2'), man('Bear')], [relic('B1')]], hands: [[sorc('Test Fall', 'For each opponent, choose an artifact or land that player controls. Destroy the chosen permanents.')], [], []] });
    t.cast(0, 'Test Fall', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [p.body.from.find((id) => t.names([id])[0] === 'A2') ?? (p.body.from[0] as string)] } : undefined));
    expect(['Mine', 'A1', 'A2', 'Bear', 'B1'].map((n) => countNamed(t, n))).toStrictEqual([1, 1, 0, 1, 0]);
    expect(t.asked.every((p) => p.seat === 0)).toBe(true);
  });
});

describe('equip that costs less', () => {
  const blade = readCard('Test Blade', 'Artifact \u{2014} Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {3}');
  const trooper = man('Test Trooper', '2/2', 'Equip abilities you activate that target this creature cost {2} less to activate.');
  const tryIt = (pool: string, to: string, seat = 0): boolean => {
    const t = playTable({ pools: [pool, pool], battlefield: [[trooper, man('Other'), ...(seat === 0 ? [blade] : [])], []] });
    try { t.activate(0, 'Test Blade', equip(t), aimAt([to])); } catch { return false; }
    return t.sc.find('Test Blade').attachedTo !== null;
  };
  it('only when it targets that creature', () => { expect([tryIt('C', 'Test Trooper'), tryIt('CC', 'Other'), tryIt('CCC', 'Other')]).toStrictEqual([true, false, true]); });
});

describe('counters and Equipment of a creature that was sacrificed', () => {
  const zack = man('Test Hero', '2/2', '{1}, Sacrifice this creature: Target creature you control gains indestructible until end of turn. Put this creature\'s counters on that creature and attach an Equipment that was attached to this creature to that creature.');
  it('go to the target', () => {
    const blade = readCard('Test Blade', 'Artifact \u{2014} Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {1}');
    const t = playTable({ battlefield: [[zack, man('Other'), blade], []] });
    t.sc.find('Test Hero').counters['+1/+1'] = 2;
    t.activate(0, 'Test Blade', equip(t), aimAt(['Test Hero']));
    t.activate(0, 'Test Hero', 0, aimAt(['Other']));
    const at = t.sc.find('Test Blade').attachedTo;
    expect([countNamed(t, 'Test Hero'), countersOf(t, 'Other'), at !== null && 'obj' in at ? at.obj : null]).toStrictEqual([0, 2, t.sc.id('Other')]);
    expectInvariants(t.sc.state, t.sc.lib);
  });
});
