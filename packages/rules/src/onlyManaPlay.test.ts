// "Spend only black mana on X", "Spend only mana of the chosen color to activate this ability" (CR 107.3, 601.2f), and "the
// revealed card's mana value" of a card shown to pay for the spell (CR 601.2b, 608.2h).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { aimAt, both, pick, playedWhole, readCard, written, type Chooser } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const lib = () => [basic('Forest'), basic('Forest'), basic('Forest'), basic('Forest')];
const lands = (...names: string[]) => names.map((n) => basic(n as 'Forest'));
/** The greatest X offered, and then that one. */
const greatest = (seen: number[]): Chooser => (p) => { if (p.body.k !== 'x') return undefined; const x = p.body.max ?? -1; seen.push(x); return { k: 'x', x }; };
const conf = (type: string, text: string): string[] => written('Test Card', type, '{X}{B}', text, type === 'Creature' ? { pt: '1/1' } : {}).extra.map((a) => a.conf);

/** What mana every seat has floating in these games (playTable) is in the way here: the lands alone pay. */
const poor = (t: ReturnType<typeof playedWhole>) => { for (const p of t.sc.state.players) p.pool = []; return t; };

describe('"Spend only black mana on X"', () => {
  it.each([
    [['Swamp', 'Swamp', 'Forest', 'Forest'], 2],
    [['Forest', 'Forest'], 0],
    [['Swamp', 'Swamp', 'Swamp'], 3],
  ])('of an ability, with %j: %i', (have, x) => {
    const t = poor(playedWhole({ hands: [[], []], battlefield: [[readCard('Test Rats', 'Creature — Rat', '{2}{B}', '{X}: ~ deals X damage to target player. Spend only black mana on X.', '1/1'), ...lands(...have)], []], libraries: [lib(), lib()], life: [20, 20] }));
    const seen: number[] = [];
    t.activate(0, 'Test Rats', 0, both(greatest(seen), aimAt([1])));
    expect([seen, t.life(1)]).toStrictEqual([[x], 20 - x]);
  });
  it.each([
    [['Swamp', 'Swamp', 'Swamp', 'Forest', 'Forest'], 2],
    [['Swamp', 'Forest', 'Forest', 'Forest'], 0],
  ])('of a spell for {X}{1}{B}, with %j: %i', (have, x) => {
    const drain = readCard('Test Drain', 'Sorcery', '{X}{1}{B}', 'Spend only black mana on X.\n~ deals X damage to target player.');
    const t = poor(playedWhole({ hands: [[drain], []], battlefield: [lands(...have), []], libraries: [lib(), lib()], life: [20, 20] }));
    const seen: number[] = [];
    t.cast(0, 'Test Drain', both(greatest(seen), aimAt([1])));
    expect([seen, t.life(1)]).toStrictEqual([[x], 20 - x]);
  });
});

describe('"Spend only mana of the chosen color to activate this ability"', () => {
  const throne = () => readCard('Test Throne', 'Artifact', '{0}', 'As ~ enters, choose a color.\n{2}: Draw a card. Spend only mana of the chosen color to activate this ability.');
  const table = () => { const t = playedWhole({ hands: [[throne()], []], battlefield: [lands('Swamp', 'Swamp', 'Forest'), []], libraries: [lib(), lib()] }); return t; };
  const choose = (c: string): Chooser => (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: c as 'B' } : undefined);
  it('with two of that color', () => {
    const t = table();
    t.cast(0, 'Test Throne', choose('B'));
    poor(t).activate(0, 'Test Throne', 1);
    expect(t.hand(0).length).toBe(1);
  });
  // (A cost nobody can pay is asked for with nothing suggested: the test table has no answer to give.)
  it('not with one', () => {
    const t = table();
    t.cast(0, 'Test Throne', choose('G'));
    poor(t);
    expect(playableActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'activate')).toStrictEqual([]);
    expect(() => poor(t).activate(0, 'Test Throne', 1)).toThrow('no default');
  });
});

describe("the revealed card's power and mana value", () => {
  const shows = (text: string) => readCard('Test Show', 'Sorcery', '{0}', 'As an additional cost to cast this spell, reveal a creature card from your hand.\n' + text);
  it('a number of it', () => {
    const t = playedWhole({ hands: [[shows("You gain life equal to the revealed card's mana value."), creature('Big Ox', '{4}{G}', 5, 5), creature('Small Ox', '{1}', 1, 1)], []], libraries: [lib(), lib()], life: [20, 20] });
    t.cast(0, 'Test Show', pick('Big Ox'));
    expect(t.life(0)).toBe(25);
  });
  it.each([[2, 'exile'], [3, 'battlefield']])('against a power of %i', (power, zone) => {
    const t = playedWhole({ hands: [[shows("Exile target creature if its power is less than or equal to the revealed card's power."), creature('Shown Ox', '{1}', 2, 2)], []], battlefield: [[], [creature('Their Ox', '{1}', power, 4)]], libraries: [lib(), lib()] });
    t.cast(0, 'Test Show', both(aimAt(['Their Ox']), pick('Shown Ox')));
    expect(t.sc.find('Their Ox').zone).toBe(zone);
  });
  it('each one below it', () => {
    const t = playedWhole({ hands: [[shows("Exile each creature with mana value less than the revealed card's mana value."), creature('Shown Ox', '{2}', 2, 2)], []], battlefield: [[], [creature('One', '{1}', 1, 1), creature('Two', '{2}', 1, 1)]], libraries: [lib(), lib()] });
    t.cast(0, 'Test Show', pick('Shown Ox'));
    expect([t.sc.find('One').zone, t.sc.find('Two').zone]).toStrictEqual(['exile', 'battlefield']);
  });
});

it.each([
  ['Creature', '{2}: ~ gets +1/+1 until end of turn. Spend only black mana on X.'],
  ['Creature', '{2}: Draw a card. Spend only mana of the chosen color to activate this ability.'],
  ['Creature', '{X}: Draw a card. Spend only snow mana on X.'],
  ['Sorcery', "You gain life equal to the revealed card's mana value."],
])('left to the players: %s %s', (type, text) => { expect(conf(type, text)).toStrictEqual([expect.stringMatching(/none|partial/)]); });
