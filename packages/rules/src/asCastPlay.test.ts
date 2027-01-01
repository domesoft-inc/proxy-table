// "If you controlled a Dragon as you cast this spell" (CR 601.2i, 608.2h), spells that can't be countered only
// sometimes (CR 101.2) and damage that can't be prevented only sometimes (CR 615.12), played.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, playedWhole, readCard, written, type Chooser } from './testing/play.js';
import { chars } from './characteristics.js';
import { basic, creature } from './testing/scenario.js';

const lib = () => [basic('Forest'), basic('Forest'), basic('Forest')];
const dragon = () => readCard('Test Wyrm', 'Creature — Dragon', '{4}{R}', '', '4/4');


const REVEAL = 'As an additional cost to cast this spell, you may reveal a Dragon card from your hand.\n';
const roar = () => readCard('Test Roar', 'Instant', '{R}', 'You gain 1 life. If you controlled a Dragon as you cast this spell, you gain 4 life.');
const shout = () => readCard('Test Shout', 'Instant', '{R}', REVEAL + 'You gain 1 life. If you revealed a Dragon card or controlled a Dragon as you cast this spell, you gain 4 life.');
const kill = () => readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.');

describe('"if you controlled a Dragon as you cast this spell"', () => {
  it('counts a Dragon that has gone since, and none that came later', () => {
    const t = playedWhole({ hands: [[roar()], [kill()]], battlefield: [[dragon()], []], libraries: [lib(), lib()], life: [20, 20] });
    t.put(0, 'Test Roar');
    t.d.pass(0);
    t.put(1, 'Test Kill', aimAt(['Test Wyrm']));
    t.settle();
    expect([t.sc.find('Test Wyrm').zone, t.life(0)]).toStrictEqual(['graveyard', 25]);

    const none = playedWhole({ hands: [[roar()], []], battlefield: [[creature('Test Ox', '{1}', 2, 2)], [dragon()]], libraries: [lib(), lib()], life: [20, 20] });
    none.cast(0, 'Test Roar');
    expect(none.life(0)).toBe(21);
  });

  it('or a Dragon card revealed as its additional cost, or neither', () => {
    const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
    const no: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined);
    const gained = (choose: Chooser, onTable: boolean): number => {
      const t = playedWhole({ hands: [[shout(), ...(onTable ? [] : [dragon()])], []], battlefield: [onTable ? [dragon()] : [], []], libraries: [lib(), lib()], life: [20, 20] });
      t.cast(0, 'Test Shout', choose);
      return t.life(0) - 20;
    };
    expect([gained(yes, false), gained(no, false), gained(no, true)]).toStrictEqual([5, 1, 5]);
  });

  it('is still known to the permanent the spell became, and not to one that was never cast', () => {
    const orator = () => readCard('Test Orator', 'Creature — Bird', '{W}', 'When ~ enters, if you controlled a Dragon as you cast this spell, you gain 3 life.', '1/1');
    const cast = playedWhole({ hands: [[orator()], []], battlefield: [[dragon()], []], libraries: [lib(), lib()], life: [20, 20] });
    cast.cast(0, 'Test Orator');
    expect(cast.life(0)).toBe(23);
    const back = playedWhole({ hands: [[readCard('Test Rise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield.')], []], battlefield: [[dragon()], []], graveyards: [[orator()], []], libraries: [lib(), lib()], life: [20, 20] });
    back.cast(0, 'Test Rise', aimAt(['Test Orator']));
    expect([back.sc.find('Test Orator').zone, back.life(0)]).toStrictEqual(['battlefield', 20]);
  });

  it('deals the other amount to the one target it has', () => {
    const steer = () => readCard('Test Steer', 'Instant', '{R}', 'Test Steer deals 2 damage to target creature. Test Steer deals 4 damage to that creature instead if you controlled a Dragon as you cast this spell.');
    for (const [mine, zone] of [[[dragon()], 'graveyard'], [[], 'battlefield']] as const) {
      const t = playedWhole({ hands: [[steer()], []], battlefield: [[...mine], [creature('Test Ox', '{1}', 3, 3)]], libraries: [lib(), lib()] });
      t.cast(0, 'Test Steer', aimAt(['Test Ox']));
      expect(t.sc.find('Test Ox').zone).toBe(zone);
    }
  });
});

describe('"if X is 5 or more, this spell can\'t be countered and the damage can\'t be prevented"', () => {
  const blaze = () => readCard('Test Blaze', 'Sorcery', '{X}{R}', 'Test Blaze deals X damage to any target.\nIf X is 5 or more, this spell can\'t be countered and the damage can\'t be prevented.');
  const deny = () => readCard('Test Deny', 'Instant', '{U}', 'Counter target spell.');
  const wall = () => readCard('Test Haven', 'Enchantment', '{W}', 'Prevent all damage that would be dealt to you.');
  const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

  it.each([[5, 15], [4, 20]])('with X = %i against a counterspell', (n, life) => {
    const t = playedWhole({ hands: [[blaze()], [deny()]], battlefield: [[], []], libraries: [lib(), lib()], life: [20, 20] });
    t.put(0, 'Test Blaze', both(x(n), aimAt([1])));
    t.d.pass(0);
    t.put(1, 'Test Deny', aimAt(['Test Blaze']));
    t.settle();
    expect(t.life(1)).toBe(life);
  });

  it.each([[5, 15], [4, 20]])('with X = %i against prevention', (n, life) => {
    const t = playedWhole({ hands: [[blaze()], []], battlefield: [[], [wall()]], libraries: [lib(), lib()], life: [20, 20] });
    t.cast(0, 'Test Blaze', both(x(n), aimAt([1])));
    expect(t.life(1)).toBe(life);
  });

  it('is not read of a permanent, nor of damage nobody dealt before', () => {
    expect(written('Test Odd', 'Sorcery', '{R}', 'Draw a card. If X is 5 or more, the damage can\'t be prevented.').extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});

describe('"if ~ isn\'t a creature"', () => {
  it('a land becomes one only while it is none', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Spire', 'Land', '', '{5}: If this land isn\'t a creature, it becomes a 2/4 Wizard creature with flying. It\'s still a land.')], []], libraries: [lib(), lib()], pools: ['CCCCCCCCCC', ''] });
    t.activate(0, 'Test Spire', 0);
    const pump = t.sc.state.effects.length;
    expect(pump).toBeGreaterThan(0);
    t.activate(0, 'Test Spire', 0);
    expect(t.sc.state.effects.length).toBe(pump);
  });

  it('"put a charge counter on it" is said of ~, not of the creature that died', () => {
    const t = playedWhole({ hands: [[kill()], []], battlefield: [[readCard('Test Tomb', 'Artifact', '{2}', 'Whenever a creature dies, if ~ isn\'t a creature, put a charge counter on it.')], [creature('Test Ox', '{1}', 2, 2)]], libraries: [lib(), lib()] });
    t.cast(0, 'Test Kill', aimAt(['Test Ox']));
    expect(countersOf(t, 'Test Tomb', 'charge')).toBe(1);
  });
});

describe('"it" after "if ~ isn\'t a creature" and "if ~ is untapped"', () => {
  it('the enchantment becomes a creature, not the one that entered', () => {
    const prayers = readCard('Test Prayers', 'Enchantment', '{1}', 'Whenever a creature you control enters, you gain 1 life. If this enchantment isn\'t a creature, it becomes a 3/3 Angel creature with flying in addition to its other types until end of turn.');
    const t = playedWhole({ hands: [[creature('Test Ox', '{1}', 2, 2)], []], battlefield: [[prayers], []], libraries: [lib(), lib()], life: [20, 20] });
    t.cast(0, 'Test Ox');
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Prayers')).power, chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).power, t.life(0)]).toStrictEqual([3, 2, 21]);
  });
  it('"that creature\'s controller" stays theirs', () => {
    const den = readCard('Test Den', 'Artifact', '{2}', "Whenever a nontoken creature enters, if this artifact is untapped, that creature's controller creates a 1/1 colorless Myr artifact creature token.");
    const t = playedWhole({ hands: [[creature('Test Ox', '{1}', 2, 2)], []], battlefield: [[], [den]], libraries: [lib(), lib()] });
    t.cast(0, 'Test Ox');
    expect(t.sc.find('Myr').controller).toBe(0);
  });
});

describe('"becomes the color or colors of your choice"', () => {
  it('takes one color or several', () => {
    const t = playedWhole({ battlefield: [[readCard('Test Prism', 'Artifact', '{1}', '{T}: Target creature becomes the color or colors of your choice until end of turn.')], [creature('Test Ox', '{1}{G}', 2, 2)]], libraries: [lib(), lib()] });
    t.activate(0, 'Test Prism', 0, both(aimAt(['Test Ox']), (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 3] } : undefined)));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).colors).toStrictEqual(['W', 'R']);
  });
});
