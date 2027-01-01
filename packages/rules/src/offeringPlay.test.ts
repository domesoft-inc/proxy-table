// Offering (CR 702.48), another cost that gives the spell flash, and a flash that bounds X.
import { expect, it } from 'vitest';
import { countNamed, option, playedWhole, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { castProblem } from './casting.js';

const PATRON = readCard('Old Patron', 'Creature — Spirit', '{5}{R}{R}', 'You may cast this spell any time you could cast an instant by sacrificing a Goblin and paying the difference in mana costs between this and the sacrificed Goblin. Mana cost includes color.', '5/5');

it('the artifact kind is read too, and not when two things are named', () => {
  readCard('Forge Patron', 'Creature — Dragon', '{7}{R}{R}', 'You may cast this spell as though it had flash by sacrificing an artifact and paying the difference in mana costs between this and the sacrificed artifact. Mana cost includes color.', '5/5');
  expect(() => readCard('Odd Patron', 'Creature — Dragon', '{7}{R}{R}', 'You may cast this spell as though it had flash by sacrificing an artifact and paying the difference in mana costs between this and the sacrificed creature. Mana cost includes color.', '5/5')).toThrow();
});

it('in another player\'s turn only with a Goblin sacrificed, whose whole mana cost comes off', () => {
  const board = (own: ReturnType<typeof creature>[]) => playedWhole({ hands: [[], [PATRON]], battlefield: [[], own], pools: ['', 'RRRR'], turn: { active: 0, step: 'main1', priority: 1 } });
  const none = board([creature('Ox', '{2}{R}', 2, 2)]);
  expect(castProblem(none.sc.state, none.sc.lib, 1, none.sc.id('Old Patron'), 'front')).not.toBeNull();
  // {5}{R}{R} less {2}{R} is {3}{R}: the four red mana there are.
  const t = board([creature('Raider', '{2}{R}', 2, 2, { subtypes: ['Goblin'] }), creature('Ox', '{2}{R}', 2, 2)]);
  t.cast(1, 'Old Patron');
  expect([countNamed(t, 'Old Patron'), countNamed(t, 'Raider'), countNamed(t, 'Ox')]).toEqual([1, 0, 1]);
  expect(t.sc.state.players[1]?.pool.length).toBe(0);
});

it('beside the ordinary way in your own turn: the caster says which', () => {
  for (const [way, left, raiders] of [[0, 8, 1], [1, 11, 0]] as const) {
    const t = playedWhole({ hands: [[PATRON], []], battlefield: [[creature('Raider', '{2}{R}', 2, 2, { subtypes: ['Goblin'] })], []] });
    t.cast(0, 'Old Patron', option(way));
    expect([countNamed(t, 'Old Patron'), countNamed(t, 'Raider'), t.sc.state.players[0]?.pool.length]).toEqual([1, raiders, left]);
  }
});

it('a cost of nothing that gives flash gives it to that cost alone', () => {
  const cat = readCard('Ambush Cat', 'Creature — Cat', '{1}{G}{W}', 'If you control a Forest and a Plains, you may cast Ambush Cat without paying its mana cost and as though it had flash.', '2/3');
  const board = (lands: string[]) => playedWhole({ hands: [[], [cat]], battlefield: [[], lands.map((l) => basic(l as 'Forest'))], turn: { active: 0, step: 'main1', priority: 1 } });
  const t = board(['Forest', 'Plains']);
  t.cast(1, 'Ambush Cat');
  expect(countNamed(t, 'Ambush Cat')).toBe(1);
  expect(t.sc.state.players[1]?.pool.length).toBe(15);
  const no = board(['Forest']);
  expect(castProblem(no.sc.state, no.sc.lib, 1, no.sc.id('Ambush Cat'), 'front')).not.toBeNull();
});

it('"as though it had flash if X is 3 or less" bounds X at those times alone', () => {
  const study = readCard('Silver Study', 'Sorcery', '{X}{U}', 'You may cast this spell as though it had flash if X is 3 or less.\nDraw X cards.');
  const most = (active: 0 | 1): number | undefined => {
    const t = playedWhole({ hands: [[], [study]], libraries: [[], Array.from({ length: 20 }, () => basic('Island'))], turn: { active, step: 'main1', priority: 1 } });
    t.cast(1, 'Silver Study');
    const body = t.asked.find((p) => p.body.k === 'x')?.body;
    return body?.k === 'x' ? body.max ?? undefined : undefined;
  };
  expect(most(0)).toBe(3);
  expect(most(1)).toBeGreaterThan(3);
});
