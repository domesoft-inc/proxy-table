// "Whenever one or more <type>s you control attack, each player mills that many cards. For each player,
// you may cast a card that player milled this way without paying its mana cost." (CR 508.1, 608.2c, 608.2g)
import { describe, expect, it } from 'vitest';
import type { CardSpec } from './testing/scenario.js';
import { fight, playTable, read, readings, written } from './testing/play.js';

const TEXT = 'Whenever one or more Moles you control attack, each player mills that many cards. For each player, you may cast a card that player milled this way without paying its mana cost.';
const mole = (name: string, text = ''): CardSpec => written(name, 'Creature — Mole', '{2}', text, { pt: '1/1' });
const chief = read(mole('Test Chief', TEXT));
const ox = written('Ox', 'Creature — Ox', '{2}', '', { pt: '1/1' });
const beast = (name: string): CardSpec => written(name, 'Creature — Bear', '{5}{G}', '', { pt: '3/3' });
const gain = (name: string, n: number): CardSpec => written(name, 'Sorcery', '{4}{W}', 'You gain ' + n + ' life.');
const land = written('Forest', 'Basic Land — Forest', '', '');

type Table = ReturnType<typeof playTable>;
const controlled = (t: Table, seat: number): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat));
const yard = (t: Table, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []).sort();

/** Two Moles and an Ox attack; what was offered, question by question. */
function attack(libraries: [CardSpec[], CardSpec[]], take: string[]): { t: Table; offered: string[][] } {
  const t = playTable({ battlefield: [[chief, mole('Digger'), ox], []], libraries });
  const offered: string[][] = [];
  fight(t, [['Test Chief', 1], ['Digger', 1], ['Ox', 1]], [], (p, u) => {
    if (p.body.k !== 'chooseObjects' && p.body.k !== 'yesNo') return undefined;
    expect(p.seat).toBe(0);
    if (p.body.k === 'yesNo') { offered.push([p.body.text]); return { k: 'yesNo', yes: take.some((n) => (p.body as { text: string }).text.includes(n)) }; }
    const names = u.names(p.body.from);
    offered.push(names.sort());
    const objs = p.body.from.filter((id) => take.includes(u.names([id])[0] ?? ''));
    return { k: 'chooseObjects', objs: objs.slice(0, 1) };
  });
  return { t, offered };
}

describe('each player mills as many as attacked, and one of each player\'s may be cast', () => {
  const mine = [beast('Mine A'), beast('Mine B'), beast('Mine C')];
  const theirs = [gain('Theirs A', 3), beast('Theirs B'), beast('Theirs C')];

  it('counts the attackers of that type only, and offers each player\'s own cards apart', () => {
    const { t, offered } = attack([mine, theirs], []);
    expect(yard(t, 0)).toStrictEqual(['Mine A', 'Mine B']);
    expect(yard(t, 1)).toStrictEqual(['Theirs A', 'Theirs B']);
    expect(offered).toStrictEqual([['Mine A', 'Mine B'], ['Theirs A', 'Theirs B']]);
  });

  it('casts one of each: a creature in combat, and a sorcery that then goes to its owner\'s graveyard (CR 608.2g, 400.3)', () => {
    const { t } = attack([mine, theirs], ['Mine B', 'Theirs A']);
    expect(controlled(t, 0)).toContain('Mine B');
    expect(t.life(0)).toBe(43);
    expect(yard(t, 0)).toStrictEqual(['Mine A']);
    expect(yard(t, 1)).toStrictEqual(['Theirs A', 'Theirs B']);
  });

  it('a permanent of theirs comes under your control (CR 608.3)', () => {
    const { t } = attack([mine, theirs], ['Theirs B']);
    expect(controlled(t, 0)).toContain('Theirs B');
    expect(controlled(t, 1)).toStrictEqual([]);
  });

  it('never offers a land, and asks nothing for a player who milled only lands (CR 305.9)', () => {
    const { offered } = attack([[land, land, land], [land, beast('Theirs B')]], []);
    expect(offered).toHaveLength(1);
    expect(JSON.stringify(offered)).toContain('Theirs B');
    expect(JSON.stringify(offered)).not.toContain('Forest');
  });

  it('is read only of cards that player milled, by an effect that has them mill', () => {
    const unread = (text: string): void => expect(readings(mole('Test Chief', text))).not.toContain('understood');
    unread('Whenever one or more Moles you control attack, each player draws that many cards. For each player, you may cast a card that player milled this way without paying its mana cost.');
    unread('Whenever one or more Moles you control attack, each player mills that many cards. For each player, you may cast a card that player exiled this way without paying its mana cost.');
  });
});
