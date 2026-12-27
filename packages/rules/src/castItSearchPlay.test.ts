// "When ~ enters, if you cast it, search your library for up to five Dragon cards not named ~ that
// each have different names, reveal them, put them into your hand, then shuffle" (CR 603.4, 601.2,
// 701.23, 201.2a): only a permanent that was cast triggers; none of the cards found has its name;
// no two of them have the same name, and an answer that names two such cards is refused.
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
/** Answers the search with one card offered of each of these names, and notes what was offered. */
const find = (names: string[], offered: string[] = []): Chooser => (prompt, t) => {
  if (prompt.body.k !== 'chooseObjects') return undefined;
  const body = prompt.body;
  offered.push(...t.names(body.from).sort());
  const one = names.flatMap((name) => body.from.find((id) => t.names([id])[0] === name) ?? []);
  return { k: 'chooseObjects', objs: one.slice(0, body.max) };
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

  it('two cards with one name chosen: the answer is refused and the question stays, until every card chosen has another name', () => {
    const t = playTable({ hands: [[god()], []], libraries: [library(), []] });
    const refused: string[] = [];
    castGod(t, (prompt, table) => {
      if (prompt.body.k !== 'chooseObjects') return undefined;
      const body = prompt.body;
      expect(body.differentNames).toBe(true);
      // Both Test Wyrms and a Test Drake A: within the five allowed, and every one of them offered.
      const twice = body.from.filter((id) => ['Test Wyrm', 'Test Drake A'].includes(table.names([id])[0] as string));
      expect(table.names(twice).sort()).toStrictEqual(['Test Drake A', 'Test Wyrm', 'Test Wyrm']);
      refused.push(table.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'chooseObjects', objs: twice } }));
      // Nothing has moved and the same question is still open.
      expect(handNames(table)).toStrictEqual([]);
      expect(table.sc.state.pending?.prompts.map((p) => p.id)).toContain(prompt.id);
      return find(['Test Wyrm', 'Test Drake A'])(prompt, table);
    });
    expect(refused).toStrictEqual(['Two of those have the same name: choose cards that each have a different name.']);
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
