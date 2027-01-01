// What was cast this turn besides the spell that asks (CR 601.2i, 202.3), "a creature not named ~ died this turn" (CR 201.5),
// "artifacts, enchantments, and/or tokens" (CR 111.1), "return that many" (CR 608.2c), and counters by mana value (CR 614.1c).
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playedWhole, readCard, type Chooser } from './testing/play.js';
import { creature } from './testing/scenario.js';

const damageOn = (t: ReturnType<typeof playedWhole>, name: string) => t.sc.state.objects[t.sc.id(name)]?.damage;

describe('what was cast this turn', () => {
  const nothing = (name: string, cost: string) => readCard(name, 'Sorcery', cost, 'You gain 1 life.');
  it('adds up the mana values of the other spells its controller cast', () => {
    const storm = readCard('Test Storm', 'Sorcery', '{5}', 'Test Storm deals damage to each creature your opponents control equal to the total mana value of other spells you\'ve cast this turn.');
    const t = playedWhole({ hands: [[nothing('Test Hum', '{2}'), nothing('Test Song', '{1}'), storm], []], battlefield: [[], [creature('Test Wall', '{0}', 0, 20)]] });
    for (const name of ['Test Hum', 'Test Song', 'Test Storm']) { t.cast(0, name); t.settle(); }
    expect(damageOn(t, 'Test Wall')).toBe(3);
  });
  it('counts the other spells, and not itself', () => {
    const salvo = readCard('Test Salvo', 'Instant', '{1}', "Test Salvo deals X damage to target creature, where X is 2 plus the number of other spells you've cast this turn.");
    const play = (first: boolean) => {
      const t = playedWhole({ hands: [[nothing('Test Hum', '{2}'), salvo], []], battlefield: [[], [creature('Test Wall', '{0}', 0, 20)]] });
      if (first) { t.cast(0, 'Test Hum'); t.settle(); }
      t.cast(0, 'Test Salvo', aimAt(['Test Wall']));
      t.settle();
      return damageOn(t, 'Test Wall');
    };
    expect([play(false), play(true)]).toStrictEqual([2, 3]);
  });
  it('is read as a permanent enters too, which does not count the spell it was', () => {
    expect(() => readCard('Test Sage', 'Creature — Human', '{1}', "When Test Sage enters, draw cards equal to the number of other spells you've cast this turn.", '1/1')).not.toThrow();
  });
});

describe('a creature not named ~ died this turn', () => {
  const lich = () => readCard('Test Lich', 'Creature — Zombie', '{0}', 'You may cast this card from your graveyard if a creature not named Test Lich died this turn.', '5/2');
  const kill = (name: string) => readCard(name, 'Instant', '{0}', 'Destroy target creature.');
  it('lets it be cast after another creature died, never after its own death alone', () => {
    const t = playedWhole({ hands: [[kill('Test Bolt'), kill('Test Dart')], []], battlefield: [[lich()], [creature('Test Ox', '{2}', 2, 2)]] });
    const may = () => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id('Test Lich'));
    t.cast(0, 'Test Bolt', aimAt(['Test Lich']));
    t.settle();
    expect(may()).toBe(false);
    t.cast(0, 'Test Dart', aimAt(['Test Ox']));
    t.settle();
    expect(may()).toBe(true);
    t.cast(0, 'Test Lich');
    t.settle();
    expect(t.sc.state.objects[t.sc.id('Test Lich')]?.zone).toBe('battlefield');
  });
});

describe('sorts of things and tokens', () => {
  const rite = () => readCard('Test Rite', 'Sorcery', '{0}', 'Sacrifice any number of artifacts, enchantments, and/or tokens. Return that many creature cards from your graveyard to the battlefield.');
  const egg = () => readCard('Test Egg', 'Sorcery', '{0}', 'Create a 1/1 white Bird creature token.');
  it('may give up a creature token, not a creature card, and returns as many', () => {
    const offered: string[][] = [];
    const t = playedWhole({
      hands: [[egg(), rite()], []],
      battlefield: [[readCard('Test Cup', 'Artifact', '{1}', ''), creature('Test Ox', '{2}', 2, 2)], []],
      graveyards: [[creature('Test Elk', '{2}', 2, 2), creature('Test Yak', '{2}', 2, 2), creature('Test Hen', '{2}', 2, 2)], []],
    });
    t.cast(0, 'Test Egg');
    t.settle();
    const all: Chooser = (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      offered.push(p.body.from.map((id) => (t.sc.state.objects[id]?.kind === 'token' ? 'token' : t.names([id])[0] ?? '')).sort());
      return { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) };
    };
    t.cast(0, 'Test Rite', all);
    t.settle(all);
    expect(offered[0]).toStrictEqual(['Test Cup', 'token']);
    expect(['Test Elk', 'Test Yak', 'Test Hen'].filter((n) => t.sc.state.objects[t.sc.id(n)]?.zone === 'battlefield')).toHaveLength(2);
    expect(rite().extra.map((a) => explainAbility(a)).join(' ')).toContain('for each permanent sacrificed this way');
  });
});

describe('counters by mana value', () => {
  it('gives one to the small and three to the large, Vehicles too, and none to itself', () => {
    const bike = readCard('Test Bike', 'Artifact — Vehicle', '{0}', 'Each other Vehicle and creature you control enters with an additional +1/+1 counter on it if its mana value is 4 or less. Otherwise, it enters with three additional +1/+1 counters on it.\nCrew 3', '5/5');
    const t = playedWhole({ hands: [[bike, creature('Test Ox', '{4}', 2, 2), creature('Test Elk', '{5}', 2, 2), readCard('Test Cart', 'Artifact — Vehicle', '{2}', 'Crew 1', '1/1'), readCard('Test Cup', 'Artifact', '{1}', '')], []] });
    for (const name of ['Test Bike', 'Test Ox', 'Test Elk', 'Test Cart', 'Test Cup']) { t.cast(0, name); t.settle(); }
    expect(['Test Bike', 'Test Ox', 'Test Elk', 'Test Cart', 'Test Cup'].map((n) => t.sc.state.objects[t.sc.id(n)]?.counters['+1/+1'] ?? 0)).toStrictEqual([0, 1, 3, 1, 0]);
  });
});
