// "When ~ enters, if you cast it, search your library for up to five Dragon cards not named ~ that
// each have different names, reveal them, put them into your hand, then shuffle" (CR 603.4, 601.2,
// 701.23, 201.2a): only a permanent that was cast triggers; none of the cards found has its name;
// no two of them have the same name.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const god = () => written('Test God', 'Legendary Creature — Dragon God', '{2}{W}{U}{B}{R}{G}',
  'Flying\nWhen Test God enters, if you cast it, search your library for up to five Dragon cards not named Test God that each have different names, reveal them, put them into your hand, then shuffle.', { pt: '7/7' });
const dragon = (name: string) => written(name, 'Creature — Dragon', '{1}{R}', 'Flying', { pt: '2/2' });
const raise = () => written('Test Raise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield.');
const library = (): CardSpec[] => [
  dragon('Test Wyrm'), dragon('Test Wyrm'), dragon('Test Drake A'), dragon('Test Drake B'), dragon('Test Drake C'), dragon('Test Drake D'), dragon('Test Drake E'),
  god(), written('Test Ogre', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' }), basic('Mountain', 'Spare Mountain'),
];
/** Casts the Test God in hand (there is another in the library, so not by name) and carries everything to the end. */
const castGod = (t: PlayTable, choose?: Chooser): GameEvent[] => [...t.d.act(0, { t: 'cast', obj: t.hand(0)[0] as string, face: 'front' }).events, ...t.settle(choose)];
const onBattlefield = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const handNames = (t: PlayTable): string[] => t.names(t.hand(0)).sort();
/** Answers the search with every card offered that has one of these names (two of them when two are offered), and notes what was offered. */
const find = (names: string[], offered: string[] = []): Chooser => (prompt, t) => {
  if (prompt.body.k !== 'chooseObjects') return undefined;
  offered.push(...t.names(prompt.body.from).sort());
  return { k: 'chooseObjects', objs: prompt.body.from.filter((id) => names.includes(t.names([id])[0] as string)).slice(0, prompt.body.max) };
};

describe('"when ~ enters, if you cast it, search for up to five Dragon cards not named ~ that each have different names"', () => {
  it('reads whole', () => {
    const a = god().extra[1]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('When ~ enters, if you cast it, search your library for up to 5 Dragon cards not named ~ that each have different names, reveal them, put them into your hand. Shuffle your library.');
  });

  it('cast: Dragons with other names are offered, up to five with five different names; they are revealed and the library is shuffled', () => {
    const t = playTable({ hands: [[god()], []], libraries: [library(), []] });
    const offered: string[] = [];
    const events = castGod(t, find(['Test Wyrm', 'Test Drake A', 'Test Drake B', 'Test Drake C', 'Test Drake D', 'Test Drake E'], offered));
    // Neither the second Test God nor the Ogre nor the land.
    expect(offered).toStrictEqual(['Test Drake A', 'Test Drake B', 'Test Drake C', 'Test Drake D', 'Test Drake E', 'Test Wyrm', 'Test Wyrm']);
    const prompt = t.asked.find((p) => p.body.k === 'chooseObjects')!;
    expect(prompt.body.k === 'chooseObjects' ? [prompt.body.min, prompt.body.max] : []).toStrictEqual([0, 5]);
    expect(handNames(t)).toHaveLength(5);
    expect(new Set(handNames(t)).size).toBe(5);
    expect(events.some((e) => e.e.k === 'shuffle' && e.vis === 'public')).toBe(true);
    expect(events.filter((e) => e.e.k === 'reveal' && e.vis === 'public').length).toBeGreaterThan(0);
  });

  it('two cards with one name chosen: only one of them is found', () => {
    const t = playTable({ hands: [[god()], []], libraries: [library(), []] });
    castGod(t, find(['Test Wyrm', 'Test Drake A']));
    expect(handNames(t)).toStrictEqual(['Test Drake A', 'Test Wyrm']);
  });

  it('finding nothing is allowed', () => {
    const t = playTable({ hands: [[god()], []], libraries: [library(), []] });
    castGod(t);
    expect(onBattlefield(t)).toStrictEqual(['Test God']);
    expect(handNames(t)).toStrictEqual([]);
    expect(Object.values(t.sc.state.objects).filter((o) => o.zone === 'library' && o.owner === 0)).toHaveLength(10);
  });

  it('put onto the battlefield without being cast: no trigger, no search', () => {
    const t = playTable({ hands: [[raise()], []], graveyards: [[god()], []], libraries: [library().filter((_c, i) => i !== 7), []] });
    t.cast(0, 'Test Raise', aimAt(['Test God']));
    expect(onBattlefield(t)).toStrictEqual(['Test God']);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects')).toStrictEqual([]);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand' || p.body.k === 'confirmReading')).toStrictEqual([]);
    expect(handNames(t)).toStrictEqual([]);
  });
});
