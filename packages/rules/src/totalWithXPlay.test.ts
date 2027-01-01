// "Any number of target creature cards with total mana value X or less": X as the targets are chosen (CR 107.3a, 601.2c).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{X}{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
const rock = (name: string, mv: number) => readCard(name, 'Artifact', '{' + mv + '}', '');
const beast = (name: string, mv: number) => readCard(name, 'Creature — Beast', '{' + mv + '}', '', '1/1');

describe('read, and near misses left by hand', () => {
  const GUAI = 'When this creature enters, destroy any number of target artifacts and/or enchantments with total mana value X or less.';
  it.each([
    [GUAI, 'When ~ enters, destroy any number of target artifacts and/or enchantments with total mana value X or less.'],
    ['When this creature enters, destroy target artifact with total mana value X or less.', 'by hand'],
    ['When this creature enters, destroy any number of target artifacts with total mana value X or more.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const bear = readCard('Test Guai', 'Creature — Bear', '{X}{G}', 'Trample\nWhen this creature enters, destroy any number of target artifacts and/or enchantments with total mana value X or less.', '2/2');
  const go = (n: number, names: string[]): string[] => {
    const t = playTable({ hands: [[bear], []], battlefield: [[], [rock('Test One', 1), rock('Test Two', 2), rock('Test Three', 3)]] });
    t.cast(0, 'Test Guai', both(x(n), aimAt(names)));
    expect(byHand(t)).toBe(0);
    return t.names(t.sc.state.zones.graveyard[1]!).sort();
  };
  it('up to X between them, and no more', () => {
    expect(go(3, ['Test One', 'Test Two'])).toEqual(['Test One', 'Test Two']);
    expect(go(3, ['Test Three'])).toEqual(['Test Three']);
    expect(() => go(3, ['Test Two', 'Test Three'])).toThrow(/total mana value 5/);
    expect(() => go(0, ['Test One'])).toThrow(/total mana value 1/);
  });
  it('the X that was paid, from the graveyard of the player dealt damage', () => {
    const lord = readCard('Test Lord', 'Creature — Human', '{B}', "Whenever this creature deals combat damage to a player, you may pay {X}. When you do, put any number of target creature cards with total mana value X or less from that player's graveyard onto the battlefield under your control.", '3/3');
    const t = playTable({ players: 3, battlefield: [[lord, ...['A', 'B', 'C', 'D'].map((n) => basic('Swamp', 'Test Swamp ' + n))], [], []], graveyards: [[beast('Test Mine', 1)], [beast('Test Ant', 1), beast('Test Ox', 3)], [beast('Test Far', 1)]] });
    fight(t, [['Test Lord', 1]], [], both(say(true), x(4), aimAt(['Test Ant', 'Test Ox'])));
    expect([t.names(t.sc.state.zones.battlefield).filter((n) => !n.startsWith('Test Swamp')).sort(), byHand(t)]).toEqual([['Test Ant', 'Test Lord', 'Test Ox'], 0]);
    const reqs = t.asked.flatMap((p) => (p.body.k === 'targets' ? [p.body] : []));
    expect(reqs[0]?.legal[0]).toHaveLength(2);
    expect(reqs[0]?.reqs[0]?.text).toContain('X (4) or less');
  });
  it('no more of them than X either', () => {
    const prince = readCard('Test Prince', 'Creature — Demon', '{X}{B}', 'When this creature enters, return up to X target creature cards with total mana value X or less from your graveyard to the battlefield. They gain haste until end of turn.', '5/5');
    const t = playTable({ hands: [[prince], []], graveyards: [[beast('Test A', 0), beast('Test B', 0), beast('Test C', 1)], []] });
    expect(() => t.cast(0, 'Test Prince', both(x(1), aimAt(['Test A', 'Test B'])))).toThrow();
    const u = playTable({ hands: [[prince], []], graveyards: [[beast('Test A', 0), beast('Test B', 0), beast('Test C', 1)], []] });
    u.cast(0, 'Test Prince', both(x(1), aimAt(['Test C']), pick()));
    expect([u.names(u.sc.state.zones.battlefield).sort(), byHand(u)]).toEqual([['Test C', 'Test Prince'], 0]);
  });
});
