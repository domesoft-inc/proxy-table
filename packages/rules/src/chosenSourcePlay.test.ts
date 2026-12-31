// A source of damage chosen as an effect resolves (CR 609.7a): the next time it would deal damage
// (CR 615.8), or everything it deals this turn, with its properties asked again then (CR 609.7b).
import { describe, expect, it } from 'vitest';
import { SOURCE_TITLE } from './promptTitles.js';
import { compileCard } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const payPlan: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
/** Names the source when asked for it. */
const against = (name: string): Chooser => (prompt, t) => (prompt.title === SOURCE_TITLE ? { k: 'chooseObjects', objs: [t.sc.id(name)] } : undefined);
const circle = (text: string) => placed(readCard('Test Circle', 'Enchantment', '{1}{W}', text), {});
const pinger = (name: string, cost = '{R}') => placed(readCard(name, 'Creature — Goblin', cost, '{0}: ' + name + ' deals 3 damage to any target.', '1/1'), {});
const turnTo = (t: PlayTable, seat: 0 | 1): void => { if (t.sc.state.turn.priority !== seat) t.d.pass(t.sc.state.turn.priority as 0 | 1); };
const hit = (t: PlayTable, by: 0 | 1, name: string, at: string | number) => (turnTo(t, by), t.activate(by, name, 0, both(payPlan, aimAt([at as never]))));
/** Notes the names offered as sources, as they are asked about. */
const noting = (into: string[][]): Chooser => (prompt, t) => { if (prompt.title === SOURCE_TITLE && prompt.body.k === 'chooseObjects') into.push(t.names(prompt.body.from)); return undefined; };

describe('the next time a source of your choice would deal damage', () => {
  it('all of its next damage to you, once; another source is not stopped', () => {
    const t = playTable({ battlefield: [[circle('{1}: The next time a source of your choice would deal damage to you this turn, prevent that damage.')], [pinger('Test Imp'), pinger('Test Ogre')]] });
    t.activate(0, 'Test Circle', 0, both(payPlan, against('Test Ogre')));
    hit(t, 1, 'Test Imp', 0);
    expect(t.life(0)).toBe(37);
    hit(t, 1, 'Test Ogre', 1);   // not to you: the shield stays
    hit(t, 1, 'Test Ogre', 0);
    expect(t.life(0)).toBe(37);
    hit(t, 1, 'Test Ogre', 0);
    expect([t.life(0), t.life(1)]).toStrictEqual([34, 37]);
  });

  it('only a source of that color can be chosen, and nothing happens without one', () => {
    const red = circle('{1}: The next time a red source of your choice would deal damage to you this turn, prevent that damage.');
    const offered: string[][] = [];
    const t = playTable({ battlefield: [[red], [pinger('Test Imp'), pinger('Test Ogre'), pinger('Test Elf', '{G}')]] });
    t.activate(0, 'Test Circle', 0, both(payPlan, both(noting(offered), against('Test Imp'))));
    expect(offered).toStrictEqual([['Test Imp', 'Test Ogre']]);
    const none = playTable({ battlefield: [[red], [pinger('Test Elf', '{G}')]] });
    none.activate(0, 'Test Circle', 0, payPlan);
    expect(none.sc.state.shields ?? []).toStrictEqual([]);
    hit(none, 1, 'Test Elf', 0);
    expect(none.life(0)).toBe(37);
  });

  it('a source that is no longer of the color is not stopped, and the shield is not used up (CR 609.7b)', () => {
    const paint = readCard('Test Paint', 'Instant', '{U}', 'Target creature becomes blue until end of turn.');
    const t = playTable({ hands: [[paint], []], battlefield: [[circle('{1}: The next time a red source of your choice would deal damage to you this turn, prevent that damage.')], [pinger('Test Imp')]] });
    t.activate(0, 'Test Circle', 0, payPlan);
    t.cast(0, 'Test Paint', both(payPlan, aimAt(['Test Imp'])));
    hit(t, 1, 'Test Imp', 0);
    expect(t.life(0)).toBe(37);
    expect(t.sc.state.shields?.[0]?.left).toBeGreaterThan(0);
  });

  it('a spell on the stack is offered first; a creature spell is also the creature it becomes (CR 609.7a)', () => {
    const newcomer = readCard('Test Newcomer', 'Creature — Goblin', '{R}', 'When Test Newcomer enters, it deals 4 damage to any target.', '1/1');
    const t = playTable({ turn: { active: 1, priority: 1 }, hands: [[], [newcomer]], battlefield: [[circle('{1}: The next time a source of your choice would deal damage to you this turn, prevent that damage.')], [pinger('Test Imp')]] });
    const offered: string[][] = [];
    t.put(1, 'Test Newcomer', payPlan);
    t.d.pass(1);
    t.activate(0, 'Test Circle', 0, both(payPlan, both(noting(offered), aimAt([0]))));
    expect(offered[0]?.[0]).toBe('Test Newcomer');
    expect(t.sc.find('Test Newcomer').zone).toBe('battlefield');
    expect(t.life(0)).toBe(40);
  });

  it('to a target, and with nobody named to anything at all, as one event', () => {
    const guard = readCard('Test Guard', 'Creature — Cleric', '{W}', '{W}, {T}: The next time a source of your choice would deal damage to any target this turn, prevent that damage.', '2/2');
    const t = playTable({ battlefield: [[placed(guard, {})], [pinger('Test Imp')]] });
    t.activate(0, 'Test Guard', 0, both(payPlan, both(against('Test Imp'), aimAt(['Test Guard']))));
    hit(t, 1, 'Test Imp', 'Test Guard');
    expect(t.sc.find('Test Guard').damage).toBe(0);
    const sweep = readCard('Test Sweep', 'Creature — Goblin', '{R}', '{0}: Test Sweep deals 1 damage to each player.', '1/1');
    const u = playTable({ battlefield: [[circle('{0}: The next time a red source of your choice would deal damage this turn, prevent that damage.')], [placed(sweep, {})]] });
    u.activate(0, 'Test Circle', 0);
    turnTo(u, 1);
    u.activate(1, 'Test Sweep', 0);
    expect([u.life(0), u.life(1)]).toStrictEqual([40, 40]);
    turnTo(u, 1);
    u.activate(1, 'Test Sweep', 0);
    expect([u.life(0), u.life(1)]).toStrictEqual([39, 39]);
  });
});

describe('all damage a source of your choice would deal this turn', () => {
  it('every time, until the turn ends', () => {
    const veil = readCard('Test Veil', 'Instant', '{W}', 'Prevent all damage a source of your choice would deal this turn.');
    const t = playTable({ hands: [[veil], []], battlefield: [[], [pinger('Test Imp'), pinger('Test Ogre')]] });
    t.cast(0, 'Test Veil', both(payPlan, against('Test Imp')));
    for (const at of [0, 0, 1]) hit(t, 1, 'Test Imp', at);
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 40]);
    hit(t, 1, 'Test Ogre', 0);
    expect(t.life(0)).toBe(37);
  });
  it('of a target creature, combat damage only', () => {
    const t = playTable({ hands: [[readCard('Test Calm', 'Instant', '{W}', 'Prevent all combat damage target creature would deal this turn.')], []], battlefield: [[], [pinger('Test Imp')]] });
    t.cast(0, 'Test Calm', both(payPlan, aimAt(['Test Imp'])));
    expect(t.sc.state.shields).toMatchObject([{ combat: true, side: 'by', objs: [t.sc.id('Test Imp')] }]);
    hit(t, 1, 'Test Imp', 0);
    expect(t.life(0)).toBe(37);
  });
});

describe('the words', () => {
  it.each([
    'The next time a source of your choice of the chosen color would deal damage to you this turn, prevent that damage.',
    'The next time a black or red source of your choice would deal damage to you this turn, prevent that damage.',
    'The next time a creature of your choice with shadow would deal damage to you this turn, prevent that damage.',
    'Prevent all damage that would be dealt to you this turn by a source of your choice.',
  ])('%s is explained in words that read the same', (text) => {
    const spec = written('Test Mark', 'Enchantment', '{W}', 'As Test Mark enters, choose a color.\n{1}: ' + text);
    const [, a] = spec.extra;
    expect(a?.conf).toBe('understood');
    const again = compileCard({ ...spec.card, text: 'As Test Mark enters, choose a color.\n' + explainAbility(a as never), cmc: 0, printings: [] } as never).faces[0]?.abilities[1];
    expect({ ...again, span: 0 }).toStrictEqual({ ...a, span: 0 });
  });
  it.each([
    'The next time a source of your choice would deal damage to you this turn, prevent half that damage, rounded down.',
    'The next time a source of your choice would deal damage to you, prevent that damage.',
    'The next time an unblocked creature of your choice would deal combat damage to you this turn, prevent all but 1 of that damage.',
    'The next time a creature of the chosen type would deal damage to you this turn, prevent that damage.',
    'Prevent all damage a source of your choice would deal to you.',
  ])('not read: %s', (text) => {
    expect(readings(written('Test Odd', 'Enchantment', '{W}', '{1}: ' + text))).toStrictEqual(['none']);
  });
});
