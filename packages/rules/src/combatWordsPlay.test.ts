// Combat wordings beyond "can't block" (text/grammar/combatRules.ts), a size with "plus 1", and the two
// keywords that are other lines in short, ravenous and offspring (text/sameWords.ts): read and played
// with invented cards (CR 506.5, 508.1c, 509.1b-c, 510.1c, 604.3, 702.156a, 702.175a).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { blockChoices, countNamed, countersOf, fight, playTable, readCard, type Chooser } from './testing/play.js';

const auto = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const said = (text: string): string => compileText(text).map((a) => explainAbility(a)).join(' ');
const ox = readCard('Test Ox', 'Creature — Ox', '{1}{G}', '', '2/2');
const cub = readCard('Test Cub', 'Creature — Bear', '{R}', '', '1/1');
const wall = readCard('Test Fence', 'Creature — Wall', '{W}', '', '0/4');
const libraries = [[ox, ox, ox, ox], [ox, ox, ox, ox]];

describe('reading', () => {
  it.each([
    'Ravenous',
    'Offspring {1}{R}',
    '~ must be blocked if able.',
    "~ can't attack or block alone.",
    "~ can't block creatures with power 2 or greater.",
    "You may have ~ assign its combat damage as though it weren't blocked.",
    "~ can't be blocked except by Walls.",
    "~ can't be blocked except by artifact creatures and/or white creatures.",
    "~'s power is equal to the number of creatures you control and its toughness is equal to that number plus 1.",
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it('and a spell that makes a creature be blocked', () => expect(auto('Target creature must be blocked this turn if able.', true)).toBe(true));

  it.each([
    "~ can't be blocked except by creatures.",
    '~ must be blocked by a Wall if able.',
    '~ must be blocked by two or more creatures if able.',
    "You may have ~ assign its combat damage divided as you choose among defending player and/or any number of creatures they control.",
    "~'s power is equal to the number of creatures you control and its toughness is equal to that number times 2.",
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));

  it('says what it does', () => {
    expect(said("~'s power is equal to the number of creatures you control and its toughness is equal to that number plus 1.")).toContain('plus 1');
    expect(said('Offspring {1}{R}')).toContain('you may pay {1}{R}');
  });
});

describe('ravenous', () => {
  const swarm = readCard('Test Swarm', 'Creature — Insect', '{X}{G}', 'Ravenous', '1/1');
  it.each([[4, 0], [5, 1]])('X = %i draws %i', (x, drawn) => {
    const t = playTable({ hands: [[swarm], []], libraries, pools: ['G' + 'C'.repeat(x), ''] });
    t.cast(0, 'Test Swarm', (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined));
    t.settle();
    expect(countersOf(t, 'Test Swarm')).toBe(x);
    expect(t.sc.state.zones.hand[0]!.length).toBe(drawn);
  });
});

describe('offspring', () => {
  const kit = readCard('Test Kit', 'Creature — Fox', '{G}', 'Offspring {2}', '3/3');
  it.each([true, false])('paid: %s', (paid) => {
    const t = playTable({ hands: [[kit], []], libraries, pools: ['GCC', ''] });
    const choose: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: paid } : undefined);
    t.cast(0, 'Test Kit', choose);
    t.settle(choose);
    expect(countNamed(t, 'Test Kit')).toBe(paid ? 2 : 1);
    const sizes = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).power).sort();
    expect(sizes).toEqual(paid ? [1, 3] : [3]);
  });
});

describe('combat', () => {
  it('"must be blocked if able": the one creature that can has to', () => {
    const bait = readCard('Test Bait', 'Creature — Goat', '{G}', 'Test Bait must be blocked if able.', '2/2');
    const t = playTable({ battlefield: [[bait], [wall]] });
    // Declaring no block at all is refused.
    expect(() => fight(t, [['Test Bait', 1]])).toThrow(/must be blocked if able/);
    const u = playTable({ battlefield: [[bait], [wall]] });
    fight(u, [['Test Bait', 1]], [['Test Fence', 'Test Bait']]);
    expect(u.life(1)).toBe(40);
  });

  it('"can\'t attack or block alone"', () => {
    const shy = readCard('Test Shy', 'Creature — Dog', '{R}', "Test Shy can't attack or block alone.", '3/3');
    expect(blockChoices(playTable({ battlefield: [[ox], [shy]] }), [['Test Ox', 1]])).toEqual({});
    const t = playTable({ battlefield: [[ox], [shy, cub]] });
    expect(() => fight(t, [['Test Ox', 1]], [['Test Shy', 'Test Ox']])).toThrow(/can't block alone/);
    const u = playTable({ battlefield: [[ox], [shy, cub]] });
    fight(u, [['Test Ox', 1]], [['Test Shy', 'Test Ox'], ['Test Cub', 'Test Ox']]);
    expect(countNamed(u, 'Test Ox')).toBe(0);
    const alone = playTable({ battlefield: [[shy], []] });
    expect(() => fight(alone, [['Test Shy', 1]])).toThrow();
    const pair = playTable({ battlefield: [[shy, cub], []] });
    fight(pair, [['Test Shy', 1], ['Test Cub', 1]]);
    expect(pair.life(1)).toBe(36);
  });

  it('and another defending player\'s blocker is no company (CR 802.4b)', () => {
    const shy = readCard('Test Shy', 'Creature — Dog', '{R}', "Test Shy can't attack or block alone.", '3/3');
    const start = () => playTable({ players: 3, battlefield: [[ox, cub], [readCard('Test Guard', 'Creature — Human', '{W}', '', '1/3')], [shy, readCard('Test Mate', 'Creature — Dog', '{R}', '', '1/1')]] });
    const attacks: [string, number][] = [['Test Ox', 2], ['Test Cub', 1]];
    const guard: [string, string] = ['Test Guard', 'Test Cub'];
    expect(() => fight(start(), attacks, [guard, ['Test Shy', 'Test Ox']])).toThrow(/can't block alone/);
    const t = start();
    fight(t, attacks, [guard, ['Test Shy', 'Test Ox'], ['Test Mate', 'Test Ox']]);
    expect(countNamed(t, 'Test Ox')).toBe(0);
  });

  it('"can\'t block creatures with power 2 or greater"', () => {
    const meek = readCard('Test Meek', 'Creature — Dog', '{R}', "Test Meek can't block creatures with power 2 or greater.", '1/1');
    expect(blockChoices(playTable({ battlefield: [[ox, cub], [meek]] }), [['Test Ox', 1], ['Test Cub', 1]])).toEqual({ 'Test Meek': ['Test Cub'] });
  });

  it('"can\'t be blocked except by Walls"', () => {
    const sly = readCard('Test Sly', 'Creature — Cat', '{R}', "Test Sly can't be blocked except by Walls.", '2/2');
    expect(blockChoices(playTable({ battlefield: [[sly], [wall, cub]] }), [['Test Sly', 1]])).toEqual({ 'Test Fence': ['Test Sly'] });
  });

  it.each([[true, 35, 0], [false, 40, 5]])('"as though it weren\'t blocked": %s', (yes, life, dealt) => {
    const worm = readCard('Test Worm', 'Creature — Wurm', '{G}', "You may have Test Worm assign its combat damage as though it weren't blocked.", '5/5');
    const t = playTable({ battlefield: [[worm], [readCard('Test Big', 'Creature — Wall', '{W}', '', '0/9')]] });
    fight(t, [['Test Worm', 1]], [['Test Big', 'Test Worm']], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined));
    expect(t.life(1)).toBe(life);
    expect(t.sc.find('Test Big').damage).toBe(dealt);
  });
  it('and it is not asked when nothing blocks', () => {
    const worm = readCard('Test Worm', 'Creature — Wurm', '{G}', "You may have Test Worm assign its combat damage as though it weren't blocked.", '5/5');
    const t = playTable({ battlefield: [[worm], []] });
    fight(t, [['Test Worm', 1]]);
    expect(t.asked.some((p) => p.body.k === 'yesNo')).toBe(false);
    expect(t.life(1)).toBe(35);
  });

  it('a size with "plus 1"', () => {
    const lump = readCard('Test Lump', 'Creature — Ooze', '{G}', "Test Lump's power is equal to the number of creatures you control and its toughness is equal to that number plus 1.", '*/1+*');
    const t = playTable({ battlefield: [[lump, ox], []] });
    const c = chars(t.sc.state, t.sc.lib, t.sc.id('Test Lump'));
    expect([c.power, c.toughness]).toEqual([2, 3]);
  });
});
