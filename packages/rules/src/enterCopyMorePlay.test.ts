// "You may have ~ enter as a copy of ..., except ..." with the exceptions printed cards give (CR 614.1c, 707.9),
// read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { countersOf, pick, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { creature } from './testing/scenario.js';

const conf = (text: string): string[] => readings(written('Test Mimic', 'Creature — Shapeshifter', '{2}{U}', text, { pt: '0/0' }));
const mimic = (words: string, pt = '0/0', more = '') => readCard('Test Mimic', 'Creature — Shapeshifter', '{U}', 'You may have Test Mimic enter as a copy of ' + words + more, pt);
const bear = creature('Test Bear', '{1}{G}', 2, 2, { subtypes: ['Bear'] });
const see = (t: PlayTable, id: string) => chars(t.sc.state, t.sc.lib, id);
/** The mimic after it entered as a copy of what was picked. */
const become = (words: string, mine: Parameters<typeof playTable>[0], what: string, pt?: string, more?: string) => {
  const card = mimic(words, pt, more);
  const t = playTable({ ...mine, hands: [[card], []] });
  const before = new Set(t.sc.state.zones.battlefield);
  t.cast(0, 'Test Mimic', pick(what));
  const id = t.sc.state.zones.battlefield.find((x) => !before.has(x)) as string;
  return { t, id, d: see(t, id) };
};

describe('entering as a copy, with exceptions (CR 707.9)', () => {
  it('goes on without saying "it" again', () => {
    const { d } = become("any creature on the battlefield, except it isn't legendary, is an artifact in addition to its other types, and has haste.", { battlefield: [[creature('Test Queen', '{G}', 4, 4, { supertypes: ['legendary'] })], []] }, 'Test Queen');
    expect([d.name, d.supertypes, [...d.types].sort(), d.keywords]).toStrictEqual(['Test Queen', [], ['artifact', 'creature'], ['haste']]);
  });
  it('has the other abilities of its own card, but does not copy again', () => {
    const { d } = become("another creature you control, except it has Test Mimic's other abilities.", { battlefield: [[bear], []] }, 'Test Bear', '0/0', '\nVigilance');
    expect([d.name, d.power, d.keywords, d.abilities.length]).toStrictEqual(['Test Bear', 2, ['vigilance'], 1]);
  });
  it('is a Vehicle and no creature any more (CR 205.1a)', () => {
    const { d } = become("a creature an opponent controls, except it's a Vehicle artifact with crew 3 and it loses all other card types.", { battlefield: [[], [bear]] }, 'Test Bear');
    expect([d.types, d.subtypes]).toStrictEqual([['artifact'], ['Vehicle']]);
    expect(d.abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === 'crew')).toBe(true);
  });
  it('is legendary and snow, or black besides its own color', () => {
    const snow = become("a permanent you control, except it's legendary and snow in addition to its other types.", { battlefield: [[bear], []] }, 'Test Bear').d;
    expect([...snow.supertypes].sort()).toStrictEqual(['legendary', 'snow']);
    const dead = become("any creature card in a graveyard, except it's a 4/4 black Zombie in addition to its other colors and types.", { graveyards: [[bear], []] }, 'Test Bear').d;
    expect([dead.power, [...dead.colors].sort(), [...dead.subtypes].sort()]).toStrictEqual([4, ['B', 'G'], ['Bear', 'Zombie']]);
  });
  it('keeps the size of its own card', () => {
    const { d } = become("an artifact or creature you control, except its power and toughness are equal to Test Mimic's power and toughness.", { battlefield: [[bear], []] }, 'Test Bear', '7/5');
    expect([d.name, d.power, d.toughness]).toStrictEqual(['Test Bear', 7, 5]);
  });
  it('enters with a shield counter only when the copied creature is yours', () => {
    const words = 'any creature on the battlefield, except it enters with a shield counter on it if you control that creature.';
    const got = [0, 1].map((seat) => { const { t, id } = become(words, { battlefield: seat === 0 ? [[bear], []] : [[], [bear]] }, 'Test Bear'); return t.sc.state.objects[id]?.counters.shield ?? 0; });
    expect(got).toStrictEqual([1, 0]);
  });
  it('exiles the copied card by an ability of its own (CR 603.12), and not when nothing was copied', () => {
    const words = 'any creature card in a graveyard, except its name is Test Mimic. When you do, exile that card.';
    const { t, d } = become(words, { graveyards: [[bear], []] }, 'Test Bear', '1/1');
    expect([d.name, d.power, t.names(t.sc.state.zones.exile)]).toStrictEqual(['Test Mimic', 2, ['Test Bear']]);
    const none = playTable({ hands: [[mimic(words, '1/1')], []], graveyards: [[bear], []] });
    none.cast(0, 'Test Mimic', pick());
    expect([none.sc.state.zones.exile.length, countersOf(none, 'Test Mimic')]).toStrictEqual([0, 0]);
  });
  it('is not read with an exception it does not know', () => {
    for (const w of ["except it has that creature's other abilities.", "except it's a Vehicle artifact with crew 3 and it loses all abilities.", 'except it enters with a shield counter on it if you own that creature.']) expect(conf('You may have Test Mimic enter as a copy of any creature on the battlefield, ' + w)).not.toContain('understood');
    expect(conf('You may have Test Mimic enter as a copy of any creature on the battlefield. When you do, exile that card.')).not.toContain('understood');
  });
});
