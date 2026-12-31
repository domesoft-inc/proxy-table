// "For as long as you control ~", "for as long as ~ remains tapped" (CR 611.2b) and "You may choose not
// to untap ~ during your untap step" (CR 502.3), played.
import { describe, expect, it } from 'vitest';
import { chars, controllerOf } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const STAY = 'You may choose not to untap ~ during your untap step.\n';
const man = (name: string, pt = '2/2', text = ''): ReturnType<typeof written> => written(name, 'Creature — Soldier', '{1}', text, { pt });
const jailer = written('Test Jailer', 'Creature — Wizard', '{1}', "When Test Jailer enters, tap target creature an opponent controls. That creature doesn't untap during its controller's untap step for as long as you control Test Jailer.", { pt: '1/1' });
const thief = written('Test Thief', 'Artifact', '{1}', STAY.replaceAll('~', 'Test Thief') + '{T}: Gain control of target creature for as long as Test Thief remains tapped.');
const holder = written('Test Holder', 'Creature — Wizard', '{1}', 'You may choose not to untap Test Holder during your untap step.\n{T}: Gain control of target creature for as long as you control Test Holder and Test Holder remains tapped.', { pt: '1/1' });
const swipe = readCard('Test Swipe', 'Sorcery', '{0}', 'Gain control of target creature.');
const kill = readCard('Test Kill', 'Instant', '{0}', 'Destroy target creature.');
const back = readCard('Test Back', 'Sorcery', '{U}', 'Draw a card.');

const table = (mine: ReturnType<typeof man>[], theirs: ReturnType<typeof man>[], hands: ReturnType<typeof man>[][] = [[], []], libraries = [[back, back, back, back], [back, back, back, back]]): PlayTable =>
  playTable({ battlefield: [mine, theirs], hands, libraries, pools: ['WWWUUUBBBRRRGGG', 'WWWUUUBBBRRRGGG'] });
const isTapped = (t: PlayTable, name: string): boolean => t.sc.find(name, { zone: 'battlefield' }).status.tapped;
const whose = (t: PlayTable, name: string): number => controllerOf(t.sc.state, t.sc.lib, t.sc.find(name));
/** Passes until the next turn's first main phase, answering what the untap step asks. */
const nextTurn = (t: PlayTable, choose: Chooser = () => undefined): string[] => {
  const was = t.sc.state.turn.number;
  const titles: string[] = [];
  for (let i = 0; i < 80 && (t.sc.state.turn.number === was || t.sc.state.turn.step !== 'main1'); i++) {
    t.settle((p, x) => { titles.push(p.title); return choose(p, x); });
    if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority);
  }
  return titles;
};
const UNTAPPING = 'choosing what stays tapped';
const letGo: Chooser = (p) => (p.title === UNTAPPING ? { k: 'chooseObjects', objs: [] } : undefined);

describe('reading', () => {
  it.each([
    '{T}: Gain control of target creature for as long as ~ remains tapped.',
    '{T}: Gain control of target creature for as long as you control ~ and ~ remains tapped.',
    '{2}{W}, {T}: Target Soldier creature gets +2/+2 and has vigilance for as long as ~ remains tapped.',
    "{T}: Tap target land. It doesn't untap during its controller's untap step for as long as ~ remains tapped.",
    'When ~ enters, exile the top card of your library. You may play that card for as long as you control ~.',
    'You may choose not to untap ~ during your untap step.',
    '{T}: Gain control of target creature with power less than or equal to the number of Islands you control.',
  ])('%s', (line) => {
    const card = written('Test Relic', 'Artifact', '{1}', line.replaceAll('~', 'Test Relic'));
    expect(readings(card)).toStrictEqual(['understood']);
  });

  it.each([
    'You may choose not to untap target creature during your untap step.',
    '{T}: Gain control of target creature for as long as target land remains tapped.',
    '{T}: Gain control of target creature for as long as it remains tapped.',
    "{T}: Target creature doesn't untap during its controller's untap step for as long as you control a Wizard.",
  ])('not: %s', (line) => {
    expect(readings(written('Test Relic', 'Artifact', '{1}', line.replaceAll('~', 'Test Relic')))).not.toContain('understood');
  });

  it('says how long it lasts', () => {
    const said = (c: typeof thief): string[] => c.extra.map((a) => explainAbility(a));
    expect(said(holder)).toStrictEqual([expect.stringContaining('You may choose not to untap ~ during your untap step'), expect.stringContaining('for as long as you control ~ and ~ remains tapped')]);
  });
});

describe('"for as long as you control ~"', () => {
  it('keeps the creature tapped through its untap steps, and lets go as the source dies', () => {
    const t = table([], [man('Test Elk')], [[jailer, kill], []]);
    t.cast(0, 'Test Jailer', aimAt(['Test Elk']));
    nextTurn(t);
    expect(isTapped(t, 'Test Elk')).toBe(true);
    nextTurn(t);
    t.cast(0, 'Test Kill', aimAt(['Test Jailer']));
    nextTurn(t);
    expect([isTapped(t, 'Test Elk'), t.sc.state.ruleEffects]).toStrictEqual([false, []]);
  });

  it('ends as another player takes the source', () => {
    const t = table([], [man('Test Elk')], [[jailer], [swipe]]);
    t.cast(0, 'Test Jailer', aimAt(['Test Elk']));
    nextTurn(t);
    t.cast(1, 'Test Swipe', aimAt(['Test Jailer']));
    expect([isTapped(t, 'Test Elk'), t.sc.state.ruleEffects]).toStrictEqual([true, []]);
  });

  it('lets the card be played while it is there, and no longer', () => {
    const scout = written('Test Scout', 'Creature — Scout', '{1}', 'When Test Scout enters, exile the top card of your library. You may play that card for as long as you control Test Scout.', { pt: '1/1' });
    const t = table([], [], [[scout, kill], []], [[basic('Forest'), back], [back]]);
    t.cast(0, 'Test Scout');
    expect(t.sc.state.ruleEffects.map((e) => [e.rule, e.youControl])).toStrictEqual([['mayPlay', true]]);
    t.cast(0, 'Test Kill', aimAt(['Test Scout']));
    expect([t.sc.state.ruleEffects, t.sc.find('Forest').zone]).toStrictEqual([[], 'exile']);
  });
});

describe('"for as long as ~ remains tapped"', () => {
  it('the choice comes with the untap step; what holds a creature is left tapped unless the player says otherwise', () => {
    const t = table([thief, man('Test Rat')], [man('Test Elk')]);
    t.activate(0, 'Test Thief', 1, aimAt(['Test Elk']));
    expect(whose(t, 'Test Elk')).toBe(0);
    expect(nextTurn(t)).not.toContain(UNTAPPING);
    expect(nextTurn(t)).toContain(UNTAPPING);
    expect([isTapped(t, 'Test Thief'), whose(t, 'Test Elk')]).toStrictEqual([true, 0]);
    nextTurn(t);
    nextTurn(t, letGo);
    expect([isTapped(t, 'Test Thief'), whose(t, 'Test Elk')]).toStrictEqual([false, 1]);
  });

  it('an untapped one asks nothing, and one tapped for nothing is proposed to untap', () => {
    const t = table([thief], [man('Test Elk')]);
    nextTurn(t);
    expect(nextTurn(t)).not.toContain(UNTAPPING);
    t.sc.find('Test Thief').status.tapped = true;
    nextTurn(t);
    expect(nextTurn(t)).toContain(UNTAPPING);
    expect(isTapped(t, 'Test Thief')).toBe(false);
  });

  it('does nothing at all when it is untapped as the effect would begin (CR 611.2b)', () => {
    const idle = written('Test Idler', 'Artifact', '{1}', '{2}: Gain control of target creature for as long as Test Idler remains tapped.');
    const t = table([idle], [man('Test Elk')]);
    t.activate(0, 'Test Idler', 0, aimAt(['Test Elk']));
    expect([whose(t, 'Test Elk'), t.sc.state.effects]).toStrictEqual([1, []]);
  });

  it('with "you control ~ and", it also ends as another player takes the source', () => {
    const t = table([holder], [man('Test Elk')], [[], [swipe]]);
    t.activate(0, 'Test Holder', 1, aimAt(['Test Elk']));
    nextTurn(t);
    expect(whose(t, 'Test Elk')).toBe(0);
    t.cast(1, 'Test Swipe', aimAt(['Test Holder']));
    expect([whose(t, 'Test Holder'), whose(t, 'Test Elk'), isTapped(t, 'Test Holder')]).toStrictEqual([1, 1, true]);
  });

  it('a creature is made bigger until the source untaps', () => {
    const banner = written('Test Banner', 'Artifact', '{1}', 'You may choose not to untap Test Banner during your untap step.\n{2}, {T}: Target creature gets +1/+3 and has flying for as long as Test Banner remains tapped.');
    const t = table([banner, man('Test Rat')], []);
    const rat = (): unknown[] => { const d = chars(t.sc.state, t.sc.lib, t.sc.find('Test Rat').id); return [d.power, d.toughness, d.keywords.includes('flying')]; };
    t.activate(0, 'Test Banner', 1, aimAt(['Test Rat']));
    nextTurn(t);
    nextTurn(t);
    expect(rat()).toStrictEqual([3, 5, true]);
    nextTurn(t);
    nextTurn(t, letGo);
    expect(rat()).toStrictEqual([2, 2, false]);
  });
});

it('"with power less than or equal to the number of Islands you control" is counted as it is aimed and again as it resolves (CR 608.2b)', () => {
  const lure = written('Test Lure', 'Artifact', '{1}', '{T}: Gain control of target creature with power less than or equal to the number of Islands you control.');
  const t = table([lure, basic('Island'), basic('Island')], [man('Test Elk'), man('Test Giant', '3/3')]);
  expect(() => t.activate(0, 'Test Lure', 0, aimAt(['Test Giant']))).toThrow();
  const u = table([lure, basic('Island'), basic('Island')], [man('Test Elk'), man('Test Giant', '3/3')]);
  u.activate(0, 'Test Lure', 0, aimAt(['Test Elk']));
  expect(whose(u, 'Test Elk')).toBe(0);
});
