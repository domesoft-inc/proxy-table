// "Return a land you control to its owner's hand" is chosen as it resolves, not targeted
// (CR 608.2d), and "sacrifices ... of their choice" is each player's own choice (CR 701.21a).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { both, pick, playTable, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const karoo = () => written('Test Karoo', 'Land', '', "When ~ enters, return a land you control to its owner's hand.\n{T}: Add {W}{B}.");
const caller = () => written('Test Caller', 'Creature — Human', '{1}', "When ~ enters, return a creature you control to its owner's hand.", { pt: '1/1' });
const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
const harvest = () => written('Test Harvest', 'Sorcery', '{B}', 'Each other player sacrifices a creature of their choice. You create a 2/2 black Zombie creature token for each creature sacrificed this way.');
const purge = () => written('Test Purge', 'Sorcery', '{B}', 'Each player sacrifices two creatures of their choice.');
const tithe = () => written('Test Tithe', 'Sorcery', '{B}', 'Each opponent sacrifices a creature or planeswalker of their choice.');
const bear = (name: string) => written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const sorted = (t: PlayTable, seat: number) => t.names(t.sc.state.zones.graveyard[seat] ?? []).sort();

describe('"return a land you control to its owner\'s hand"', () => {
  it('reads whole', () => {
    const a = karoo().extra[0]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
  });

  it('the controller chooses which; it may be the land itself', () => {
    const t = playTable({ hands: [[karoo()], []], battlefield: [[basic('Forest', 'My Forest')], [basic('Island', 'Their Island')]] });
    const offered: string[] = [];
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Karoo'), face: 'front' });
    t.settle(both((p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from).sort()); return undefined; }, pick('My Forest')));
    expect(offered).toStrictEqual(['My Forest', 'Test Karoo']);
    expect(t.sc.find('My Forest').zone).toBe('hand');
    expect(t.sc.find('Test Karoo').zone).toBe('battlefield');
  });

  it('"another" with no other: the source does not return itself', () => {
    const other = written('Test Fetcher', 'Creature — Human', '{1}', "When ~ enters, return another creature you control to its owner's hand.", { pt: '1/1' });
    expect(isAutomatic(other.extra[0]!)).toBe(true);
    const t = playTable({ hands: [[other], []] });
    t.cast(0, 'Test Fetcher');
    expect(t.sc.find('Test Fetcher').zone).toBe('battlefield');
    const again = playTable({ hands: [[other], []], battlefield: [[bear('My Bear')], []] });
    again.cast(0, 'Test Fetcher');
    expect([again.sc.find('My Bear').zone, again.sc.find('Test Fetcher').zone]).toStrictEqual(['hand', 'battlefield']);
  });

  it('nothing left to return (the source gone first): nothing moves', () => {
    const t = playTable({ hands: [[caller(), snuff()], []] });
    t.put(0, 'Test Caller');
    t.d.pass(t.sc.state.turn.priority!);
    t.d.pass(t.sc.state.turn.priority!);
    t.cast(0, 'Test Snuff', (p, tt) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: tt.sc.id('Test Caller') }]] } : undefined));
    expect(t.sc.find('Test Caller').zone).toBe('graveyard');
  });
});

describe('"sacrifices ... of their choice"', () => {
  const board = () => [[bear('My Bear')], [bear('A Bear'), bear('B Bear'), bear('C Bear')], [bear('D Bear')]];

  it('each other player: each chooses their own; a token for each', () => {
    const t = playTable({ players: 3, hands: [[harvest()], [], []], battlefield: board() });
    t.cast(0, 'Test Harvest', pick('B Bear'));
    expect(sorted(t, 1)).toStrictEqual(['B Bear']);
    expect(sorted(t, 2)).toStrictEqual(['D Bear']);
    expect(t.sc.find('My Bear').zone).toBe('battlefield');
    expect(t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Zombie').length).toBe(2);
  });

  it('each player, two each: a player with fewer gives what there is', () => {
    const t = playTable({ players: 3, hands: [[purge()], [], []], battlefield: board() });
    t.cast(0, 'Test Purge', pick('A Bear', 'C Bear'));
    expect(sorted(t, 1)).toStrictEqual(['A Bear', 'C Bear']);
    expect(sorted(t, 2)).toStrictEqual(['D Bear']);
    expect(sorted(t, 0)).toContain('My Bear');
  });

  it('nobody has one: nothing happens', () => {
    const t = playTable({ hands: [[tithe(), harvest()], []] });
    t.cast(0, 'Test Tithe');
    t.cast(0, 'Test Harvest');
    expect(t.sc.state.zones.battlefield).toStrictEqual([]);
  });
});
