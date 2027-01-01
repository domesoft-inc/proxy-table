// The owners' ruling 9b (issue #213): where one order of two replacement effects is plainly better for the affected player
// and nothing else depends on it, nobody is asked (plainlyBetter.ts has the list); everywhere else they are (CR 616.1).
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from './ir.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, playedWhole, readCard } from './testing/play.js';

const woods = Array.from({ length: 15 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const rule = (name: string, text: string): CardSpec => readCard(name, 'Enchantment', '{1}', text);
const spell = (text: string): CardSpec => readCard('Test Spell', 'Sorcery', '{0}', text);
const ox = readCard('Test Ox', 'Creature — Ox', '{1}', '', '1/1');
/** Casts the spell with these in play, mine and theirs; asked: the questions about the order. */
const play = (text: string, mine: CardSpec[], theirs: CardSpec[] = [], library = woods, choose?: Chooser): { t: PlayTable; asked: number } => {
  const t = playedWhole({ hands: [[spell(text)], []], battlefield: [[ox, ...mine], theirs], libraries: [library, woods] });
  const aim = aimAt(['Test Ox']);
  t.cast(0, 'Test Spell', choose ? both(choose, aim) : aim);
  t.settle(choose);
  return { t, asked: t.asked.filter((p) => p.body.k === 'replacement').length };
};
/** The same table with the two effects in either order of the battlefield: what the engine picks must not hang on it. */
const eitherWay = <T>(a: CardSpec, b: CardSpec, f: (mine: CardSpec[]) => T): T[] => [f([a, b]), f([b, a])];

const TWICE_COUNTERS = rule('Test Season', 'If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.');
const MORE_COUNTERS = rule('Test Scales', 'If one or more counters would be put on a permanent you control, that many plus one of each of those kinds of counters are put on that permanent instead.');
const TWICE_ALL = rule('Test Doubler', 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.');
/** The same with one more in place of twice as many: no wording of it that speaks of players is read yet. */
const MORE_ALL: CardSpec = { ...rule('Test Pir', 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.') };
MORE_ALL.extra = (MORE_ALL.extra ?? []).map((a) => (a.kind === 'replacement' ? { ...a, rep: { ...a.rep, apply: { k: 'change' as const, by: 1, times: 1 } } } : a));
const TWICE_TOKENS = rule('Test Procession', 'If one or more tokens would be created under your control, twice that many of those tokens are created instead.');
const AND_FOOD = rule('Test Pantry', 'If you would create one or more tokens, instead create those tokens plus an additional Food token.');
/** "Twice that many" and "that many plus one" of a card drawn: no card of the second sort is read yet, so the ability is written out. */
const drawn = (name: string, by: number, times: number): CardSpec => {
  const card = rule(name, 'If you would draw a card, draw two cards instead.');
  const [ir] = card.extra as [AbilityIR];
  return { ...card, extra: [{ ...ir, rep: { event: 'draw', match: { player: 'you' }, apply: { k: 'change', by, times } } } as AbilityIR] };
};
const TWICE_LIFE = rule('Test Bloom', 'If you would gain life, you gain twice that much life instead.');
const MORE_LIFE = rule('Test Herb', 'If you would gain life, you gain that much life plus 1 instead.');
const made = (t: PlayTable, name: string): number => t.sc.all(name).filter((o) => o.zone === 'battlefield').length;

describe('one order is plainly better: nobody is asked', () => {
  it('+1/+1 counters, two effects that raise them: one more first, then twice', () => {
    const got = eitherWay(TWICE_COUNTERS, MORE_COUNTERS, (mine) => { const { t, asked } = play('Put two +1/+1 counters on target creature.', mine); return [countersOf(t, 'Test Ox', '+1/+1'), asked]; });
    expect(got).toStrictEqual([[6, 0], [6, 0]]);
  });
  it('tokens: the additional one is doubled too', () => {
    const got = eitherWay(TWICE_TOKENS, AND_FOOD, (mine) => { const { t, asked } = play('Create a 1/1 green Squirrel creature token.', mine); return [made(t, 'Squirrel'), made(t, 'Food'), asked]; });
    expect(got).toStrictEqual([[2, 2, 0], [2, 2, 0]]);
  });
  it('loyalty counters put to pay for an ability', () => {
    const sage = readCard('Test Sage', 'Legendary Planeswalker — Sage', '{U}', '[+1]: You gain 1 life.');
    const got = eitherWay(TWICE_ALL, MORE_COUNTERS, (mine) => {
      const t = playedWhole({ battlefield: [[sage, ...mine], []], libraries: [woods, woods] });
      t.sc.find('Test Sage').counters.loyalty = 3;
      t.activate(0, 'Test Sage', 0);
      return [countersOf(t, 'Test Sage', 'loyalty'), t.asked.filter((p) => p.body.k === 'replacement').length];
    });
    expect(got).toStrictEqual([[7, 0], [7, 0]]);
  });
  it('life gained', () => {
    expect(eitherWay(TWICE_LIFE, MORE_LIFE, (mine) => { const { t, asked } = play('You gain 3 life.', mine); return [t.life(0), asked]; })).toStrictEqual([[48, 0], [48, 0]]);
  });
  it('cards drawn, unless the most of them are more than the library has', () => {
    const both = (library: CardSpec[]) => eitherWay(drawn('Test Study', 0, 2), drawn('Test Riddle', 1, 1), (mine) => { const { t, asked } = play('Draw a card.', mine, [], library); return [t.hand(0).length, asked]; });
    expect(both(woods)).toStrictEqual([[4, 0], [4, 0]]);
    expect(both(woods.slice(0, 3)).map((x) => x[1])).toStrictEqual([1, 1]);
  });
  it('a watcher that is glad of it, or not about that player, changes nothing', () => {
    const glad = rule('Test Glad', 'Whenever you gain life, each opponent loses 1 life.');
    const apart = rule('Test Apart', 'Whenever you gain life, you draw a card.');
    expect(play('You gain 3 life.', [TWICE_LIFE, MORE_LIFE, glad], [apart])).toMatchObject({ asked: 0 });
  });
});

describe('anything else depends on it, or it is not plain: the affected player is asked', () => {
  it('counters that harm, and counters whose exact number may matter', () => {
    for (const kind of ['-1/-1', 'charge', 'time']) expect([kind, play('Put a ' + kind + ' counter on target creature.', [TWICE_COUNTERS, MORE_COUNTERS]).asked]).toStrictEqual([kind, 1]);
  });
  it('poison counters from damage and from proliferating: the player who gets them', () => {
    const t = playedWhole({ battlefield: [[TWICE_ALL, MORE_ALL, readCard('Test Stinger', 'Creature — Insect', '{G}', 'Infect', '3/3')], []], hands: [[spell('Proliferate.')], []], libraries: [woods, woods] });
    t.sc.state.players[1]!.poison = 1;
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    fight(t, [['Test Stinger', 1]]);
    expect(t.asked.flatMap((p) => (p.body.k === 'replacement' ? [p.seat] : []))).toStrictEqual([1, 1]);
  });
  it('cards milled', () => {
    const twice = rule('Test Stone', 'If an opponent would mill one or more cards, they mill twice that many cards instead.');
    const four = rule('Test Tide', 'If an opponent would mill one or more cards, they mill that many cards plus four instead.');
    expect(play('Target opponent mills a card.', [twice, four], [], woods, aimAt([1])).asked).toBe(1);
  });
  it('a gain turned into a loss beside two that raise it', () => {
    const rot = rule('Test Rot', 'If an opponent would gain life, that player loses that much life instead.');
    expect(play('You gain 3 life.', [TWICE_LIFE, MORE_LIFE], [rot]).asked).toBeGreaterThan(0);
  });
  it('something in play makes something of the difference against that player', () => {
    const thorn = rule('Test Thorn', 'Whenever you gain life, you lose 1 life.');
    const envy = rule('Test Envy', 'Whenever an opponent gains life, you draw a card.');
    expect([play('You gain 3 life.', [TWICE_LIFE, MORE_LIFE, thorn]).asked, play('You gain 3 life.', [TWICE_LIFE, MORE_LIFE], [envy]).asked]).toStrictEqual([1, 1]);
  });
});

describe('entering untapped beside an effect that says tapped', () => {
  const lantern = rule('Test Lantern', 'Lands you control enter untapped.');
  const bog = readCard('Test Bog', 'Land', '', 'This land enters tapped.\n{T}: Add {B}.');
  const pool = readCard('Test Pool', 'Land', '', "As this land enters, you may pay 2 life. If you don't, it enters tapped.\n{T}: Add {B}.");
  const enter = (land: CardSpec, mine: CardSpec[]): [number, boolean, number] => {
    const t = playedWhole({ hands: [[land], []], battlefield: [mine, []], libraries: [woods, woods] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id(land.card.name), face: 'front' });
    t.settle();
    return [t.asked.length, t.sc.find(land.card.name).status.tapped, t.life(0)];
  };
  it('enters untapped without a question, and no life is asked for', () => {
    expect([enter(bog, [lantern]), enter(pool, [lantern])]).toStrictEqual([[0, false, 40], [0, false, 40]]);
  });
  it('asks when something waits for a permanent to enter tapped', () => {
    const amulet = rule('Test Amulet', 'Whenever a permanent you control enters tapped, untap it.');
    expect(enter(bog, [lantern, amulet])[0]).toBe(1);
  });
  it('enters tapped without such an effect', () => { expect(enter(bog, [])).toStrictEqual([0, true, 40]); });
});
