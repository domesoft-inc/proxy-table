// The next spell of a kind this turn (CR 601.2f, 702.125a); what a creature must attack (CR 508.1d); each
// opponent reveals until a creature card; entering with counters by what it is (CR 614.12); what has a
// permanent of one subtype attached to it (CR 301.5).
import { describe, expect, it } from 'vitest';
import { attackOptions } from './combat.js';
import { countersOf, pick, playTable, readCard, readings, say, both, written, fight, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';
import { replaceSelf, selfNames } from './text/normalize.js';

const cub = (name: string, pt = 2) => creature(name, '{1}', pt, pt);

describe('the next spell of a kind this turn', () => {
  const helm = () => readCard('Test Relay', 'Sorcery', '{0}', 'The next artifact creature spell and the next Dragon spell you cast this turn have undaunted.');
  const golem = (n: string) => readCard(n, 'Artifact Creature — Golem', '{3}', '', '2/2');
  const paid = (t: PlayTable, name: string) => { const had = t.sc.state.players[0]!.pool.length; t.cast(0, name); return had - t.sc.state.players[0]!.pool.length; };
  it('costs {1} less for each opponent, once, and another kind in between does not use it up', () => {
    const t = playTable({ players: 3, hands: [[golem('Test Early'), helm(), readCard('Test Lamp', 'Artifact', '{3}', '{T}: You gain 1 life.'), golem('Test First'), golem('Test Second'), readCard('Test Wyrm', 'Creature — Dragon', '{3}', '', '3/3')], [], []] });
    expect(paid(t, 'Test Early')).toBe(3);
    t.cast(0, 'Test Relay');
    expect([paid(t, 'Test Lamp'), paid(t, 'Test First'), paid(t, 'Test Second'), paid(t, 'Test Wyrm')]).toStrictEqual([3, 1, 3, 1]);
  });
  it('with a plain amount', () => {
    const t = playTable({ hands: [[readCard('Test Sale', 'Sorcery', '{0}', 'The next artifact spell you cast this turn costs {2} less to cast.'), golem('Test First'), golem('Test Second')], []] });
    t.cast(0, 'Test Sale');
    expect([paid(t, 'Test First'), paid(t, 'Test Second')]).toStrictEqual([1, 3]);
  });
});

describe('attacks an opponent with the most life', () => {
  const eater = () => readCard('Test Eater', 'Creature — Alien', '{5}', '~ attacks an opponent with the most life among your opponents each combat if able unless you control a Dragon.', '9/9');
  const targets = (life: number[], more: ReturnType<typeof cub>[] = []) => {
    const t = playTable({ players: 4, life, battlefield: [[placed(eater(), {}), ...more.map((c) => placed(c, {}))], [], [], []] });
    return attackOptions(t.sc.state, t.sc.lib).filter((o) => t.names([o.id])[0] === 'Test Eater').flatMap((o) => o.targets);
  };
  it('one of those tied, whoever has less is not offered', () => {
    expect(targets([50, 40, 20, 40])).toStrictEqual([{ player: 1 }, { player: 3 }]);
  });
  it('unless the condition holds', () => {
    expect(targets([50, 40, 20, 40], [creature('Test Wyrm', '{1}', 2, 2, { subtypes: ['Dragon'] })])).toHaveLength(3);
  });
  it('another card\'s name with this one\'s name in it stays whole', () => {
    const names = selfNames('Mavros, Eater of Moons');
    expect(replaceSelf("Mavros attacks each combat if able unless you control a creature named Orrin Vale, Mavros's Herald.", names)).toBe("~ attacks each combat if able unless you control a creature named Orrin Vale, Mavros's Herald.");
    expect(replaceSelf('Sacrifice a creature named Mavros, Eater of Moons.', names)).toBe('Sacrifice a creature named ~.');
  });
});

describe('each opponent reveals until a creature card', () => {
  const text = 'Each opponent reveals cards from the top of their library until they reveal a creature card. Put one of the creature cards revealed this way onto the battlefield under your control. Then each opponent puts the other cards they revealed this way on the bottom of their library in a random order.';
  it('one of them is yours, the rest go to the bottom of their own libraries', () => {
    const t = playTable({ players: 3, hands: [[readCard('Test Harvest', 'Sorcery', '{0}', text)], [], []], libraries: [[cub('Test Mine')], [basic('Island'), cub('Test Seal'), basic('Plains')], [cub('Test Fox'), basic('Forest')]] });
    t.cast(0, 'Test Harvest', (p, x) => (p.body.k === 'chooseObjects' && p.body.max === 1 ? pick('Test Seal')(p, x) : undefined));
    expect(t.sc.find('Test Seal').controller).toBe(0);
    expect(t.names(t.sc.state.zones.library[1] as string[])).toStrictEqual(['Island', 'Plains']);
    expect(t.names(t.sc.state.zones.library[2] as string[])).toStrictEqual(['Test Fox', 'Forest']);
    expect(t.names(t.sc.state.zones.library[0] as string[])).toStrictEqual(['Test Mine']);
  });
  it('with no creature card anywhere nothing enters', () => {
    const t = playTable({ hands: [[readCard('Test Harvest', 'Sorcery', '{0}', text)], []], libraries: [[], [basic('Island'), basic('Plains')]] });
    t.cast(0, 'Test Harvest');
    expect(t.sc.state.zones.battlefield).toHaveLength(0);
    expect(t.sc.state.zones.library[1]).toHaveLength(2);
  });
});

describe('it enters with counters by what it is', () => {
  const chief = () => readCard('Test Chief', 'Artifact', '{1}', "{6}, {T}: You may put a creature or Vehicle card from your hand onto the battlefield. It enters with X additional +1/+1 counters on it if it's a creature and X additional charge counters on it if it's a Vehicle, where X is the number of differently named lands you control.");
  const go = (card: ReturnType<typeof cub>, name: string) => {
    const t = playTable({ battlefield: [[placed(chief(), {}), placed(basic('Forest'), {}), placed(basic('Forest'), {}), placed(basic('Island'), {})], []], hands: [[card], []] });
    t.activate(0, 'Test Chief', 0, both(say(true), pick(name)));
    return [countersOf(t, name), countersOf(t, name, 'charge')];
  };
  it('a card returned from the graveyard', () => {
    const t = playTable({ hands: [[readCard('Test Wake', 'Sorcery', '{0}', 'Return target creature card from your graveyard to the battlefield. It enters with an additional +1/+1 counter on it.')], []], graveyards: [[cub('Test Imp')], []] });
    t.cast(0, 'Test Wake');
    expect(countersOf(t, 'Test Imp')).toBe(1);
  });
  it('one kind for a creature, the other for a Vehicle', () => {
    expect(go(cub('Test Imp', 0), 'Test Imp')).toStrictEqual([2, 0]);
    expect(go(readCard('Test Cart', 'Artifact — Vehicle', '{1}', '{T}: You gain 1 life.'), 'Test Cart')).toStrictEqual([0, 2]);
  });
});

describe('with an Equipment of one kind attached to them', () => {
  const badge = (n: string) => readCard(n, 'Artifact — Badge Equipment', '{1}', 'Equipped creature has "Whenever this creature attacks, draw X cards, where X is the number of other creatures you control with a Badge attached to them."\nEquip {1}');
  it('counts those and no others', () => {
    const t = playTable({ battlefield: [[placed(cub('Test Hero'), {}), placed(cub('Test Aide'), {}), placed(cub('Test Page'), {}), placed(badge('Test Badge One'), { attachedTo: 'Test Hero' }), placed(badge('Test Badge Two'), { attachedTo: 'Test Aide' }), placed(readCard('Test Sword', 'Artifact — Equipment', '{1}', 'Equip {1}'), { attachedTo: 'Test Page' })], []], libraries: [Array.from({ length: 5 }, () => basic('Island')), []] });
    fight(t, [['Test Hero', 1]]);
    expect(t.hand(0)).toHaveLength(1);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    ['Sorcery', 'The next artifact spell an opponent casts this turn costs {2} less to cast.'],
    ['Sorcery', 'Each opponent reveals cards from the top of their library until they reveal a creature card. Put one of the land cards revealed this way onto the battlefield under your control. Then each opponent puts the other cards they revealed this way on the bottom of their library in a random order.'],
    ['Creature — Bird', '~ attacks an opponent with the least life each combat if able.'],
    ['Sorcery', "Return target creature card from your graveyard to your hand. It enters with X additional +1/+1 counters on it if it's a creature, where X is the number of lands you control."],
  ])('%s: %s', (type, text) => {
    expect(readings(written('Test Odd', type, '{3}{U}', text, { pt: '2/2' })).every((c) => c === 'none')).toBe(true);
  });
});
