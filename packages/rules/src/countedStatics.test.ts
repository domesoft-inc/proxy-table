// Numbers the game works out, on static abilities and as a permanent enters (CR 604.3, 613.4, 614.1c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { playTable, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const bear = (n: string) => written(n, 'Creature — Bear', '{G}', '', { pt: '2/2' });
const zombie = (n: string) => written(n, 'Creature — Zombie', '{B}', '', { pt: '2/2' });
const creature = (name: string, text: string, pt = '*/*') => written(name, 'Creature — Horror', '{1}{B}', text, { pt });
const read = (c: CardSpec) => { for (const a of c.extra) expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); return c; };
const pt = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.find(name).id); return [d.power, d.toughness]; };

describe('power and toughness set by a count (CR 604.3, 613.4a)', () => {
  it('the number of creatures you control, itself included', () => {
    const card = read(written('Test Captain', 'Creature — Human', '{2}{W}', "Test Captain's power is equal to the number of creatures you control.", { pt: '*/4' }));
    const t = playTable({ battlefield: [[card, bear('A'), bear('B')], [bear('C')]] });
    expect(pt(t, 'Test Captain')).toStrictEqual([3, 4]);
  });

  it('adds a count on the battlefield to a count in every graveyard', () => {
    const card = read(creature('Test Legion', "Test Legion's power and toughness are each equal to the number of Zombies on the battlefield plus the number of Zombie cards in all graveyards."));
    const t = playTable({ battlefield: [[card, zombie('A')], [zombie('B')]], graveyards: [[zombie('C'), bear('D')], [zombie('E')]] });
    // Itself is a Horror: A and B on the battlefield, C and E in graveyards.
    expect(pt(t, 'Test Legion')).toStrictEqual([4, 4]);
  });
});

describe('a pump for each card in a graveyard', () => {
  it('counts your own graveyard', () => {
    const card = read(creature('Test Eater', 'Test Eater gets +1/+1 for each creature card in your graveyard.', '1/1'));
    const t = playTable({ battlefield: [[card], []], graveyards: [[bear('A'), bear('B')], [bear('C')]] });
    expect(pt(t, 'Test Eater')).toStrictEqual([3, 3]);
  });

  it("counts your opponents' graveyards, of every opponent", () => {
    const card = read(creature('Test Wight', "Test Wight gets +1/+1 for each creature card in your opponents' graveyards.", '1/1'));
    const t = playTable({ players: 3, battlefield: [[card], [], []], graveyards: [[bear('A')], [bear('B')], [bear('C')]] });
    expect(pt(t, 'Test Wight')).toStrictEqual([3, 3]);
  });
});

describe('a group pumped for each counter on the source', () => {
  it('follows the counters', () => {
    const card = read(written('Test Banner', 'Enchantment', '{W}', 'Creatures you control get +1/+1 for each blessing counter on Test Banner.'));
    const t = playTable({ battlefield: [[card, bear('A')], [bear('B')]] });
    expect(pt(t, 'A')).toStrictEqual([2, 2]);
    t.sc.find('Test Banner').counters.blessing = 2;
    t.sc.state.eventSeq += 1;
    expect(pt(t, 'A')).toStrictEqual([4, 4]);
    expect(pt(t, 'B')).toStrictEqual([2, 2]);
  });
});

describe('a permanent that enters with counters for each of something (CR 614.1c)', () => {
  it('for each card of a kind in your graveyard', () => {
    const card = read(creature('Test Heap', 'Test Heap enters with a +1/+1 counter on it for each Zombie card in your graveyard.', '0/0'));
    const t = playTable({ hands: [[card], []], graveyards: [[zombie('A'), zombie('B'), bear('C')], [zombie('D')]] });
    t.cast(0, 'Test Heap');
    expect(t.sc.find('Test Heap').counters['+1/+1']).toBe(2);
  });

  it('for the number of creatures that died this turn, none when none did', () => {
    const card = read(creature('Test Gorger', 'Test Gorger enters with a number of +1/+1 counters on it equal to the number of creatures that died this turn.', '1/1'));
    const t = playTable({ hands: [[card], []] });
    t.cast(0, 'Test Gorger');
    expect(t.sc.find('Test Gorger').counters['+1/+1']).toBeUndefined();
  });
});

describe('devotion (CR 700.5)', () => {
  it('counts the mana symbols of that colour among your permanents, itself too', () => {
    const card = read(creature('Test Merchant', 'When Test Merchant enters, each opponent loses X life, where X is your devotion to black. You gain life equal to the life lost this way.', '2/4'));
    const idol = written('Test Idol', 'Enchantment', '{B}{B}{G}', '');
    const t = playTable({ players: 3, hands: [[card], [], []], battlefield: [[idol], [], []] });
    const before = [t.life(0), t.life(1), t.life(2)];
    t.cast(0, 'Test Merchant');
    // {1}{B} of its own and {B}{B} of the idol.
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([before[0]! + 6, before[1]! - 3, before[2]! - 3]);
  });

  it("a god is no creature while devotion is too low", () => {
    const card = read(written('Test God', 'Legendary Enchantment Creature — God', '{1}{W}{W}', "As long as your devotion to white is less than five, Test God isn't a creature.", { pt: '5/6' }));
    const t = playTable({ battlefield: [[card], []] });
    const types = () => chars(t.sc.state, t.sc.lib, t.sc.find('Test God').id).types;
    expect(types()).toStrictEqual(['enchantment']);
    const t2 = playTable({ battlefield: [[card, written('Test Choir', 'Enchantment', '{W}{W}{W}', '')], []] });
    expect(chars(t2.sc.state, t2.sc.lib, t2.sc.find('Test God').id).types).toStrictEqual(['enchantment', 'creature']);
  });
});

describe('"unless you have two or more opponents"', () => {
  const garden = () => read(written('Test Garden', 'Land', '', 'Test Garden enters tapped unless you have two or more opponents.'));
  it('is tapped with one opponent and untapped with two', () => {
    for (const [players, tapped] of [[2, true], [3, false]] as const) {
      const t = playTable({ players, hands: Array.from({ length: players }, (_, i) => (i === 0 ? [garden()] : [])) });
      t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Garden'), face: 'front' });
      t.settle();
      expect(t.sc.find('Test Garden').status.tapped).toBe(tapped);
    }
  });
});

describe('"for each time you\'ve cast your commander from the command zone this game"', () => {
  it('reads the casts so far', () => {
    const card = read(written('Test Insignia', 'Enchantment', '{W}', "Creatures you control get +1/+1 for each time you've cast your commander from the command zone this game."));
    const t = playTable({ battlefield: [[card, bear('A')], []] });
    expect(pt(t, 'A')).toStrictEqual([2, 2]);
    const phys = Object.values(t.sc.state.cards).find((c) => c.owner === 0)!;
    phys.commander = true;
    phys.castsFromCommand = 3;
    t.sc.state.eventSeq += 1;
    expect(pt(t, 'A')).toStrictEqual([5, 5]);
  });
});
