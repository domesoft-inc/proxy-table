// "Shuffle ~ and target creature into their owners' libraries", said also as "put ... on top of ..., then those players shuffle"
// (CR 400.3, 701.24); "if that creature has a +1/+1 counter on it" (CR 122.1, 608.2h); "the damage can't be prevented" (CR 615.12).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard, written } from './testing/play.js';
import { creature, placed, sorcery } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const byHand = (text: string, type = 'Instant') => written('Test Page', type, '{0}', text).extra.some((a) => !isAutomatic(a));
const page = () => sorcery('Page', '{1}');
const zones = (t: PlayTable, ...names: string[]) => names.map((n) => t.sc.find(n).zone);

describe("into their owners' libraries", () => {
  const stalker = (text: string) => readCard('Test Stalker', 'Creature — Elemental', '{U}', text, '3/3');
  it.each([
    '{0}: Shuffle this creature and target creature into their owners\' libraries.',
    '{0}: Put this creature and target creature on top of their owners\' libraries, then those players shuffle their libraries.',
  ])('each into its own, each shuffled once: %s', (text) => {
    const t = playTable({ battlefield: [[stalker(text)], [creature('Far Elk', '{G}', 3, 3), creature('Far Cat', '{G}', 3, 3)]], libraries: [[page()], [page()]] });
    const events = t.activate(0, 'Test Stalker', 0, aimAt(['Far Elk']));
    expect(zones(t, 'Test Stalker', 'Far Elk', 'Far Cat')).toStrictEqual(['library', 'library', 'battlefield']);
    expect([t.sc.find('Test Stalker').owner, t.sc.find('Far Elk').owner]).toStrictEqual([0, 1]);
    expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(2);
  });
  it('a spell that shuffles itself in', () => {
    const t = playTable({ hands: [[readCard('Test Calm', 'Sorcery', '{0}', "Shuffle ~ and up to three target cards from a single graveyard into their owners' libraries.")], []], graveyards: [[], [creature('Dead Elk', '{G}', 1, 1), creature('Dead Cat', '{G}', 1, 1)]], libraries: [[page()], [page()]] });
    t.cast(0, 'Test Calm', aimAt(['Dead Elk']));
    expect(zones(t, 'Test Calm', 'Dead Elk', 'Dead Cat')).toStrictEqual(['library', 'library', 'graveyard']);
  });
  it('"it" is the one named first', () => {
    const a = stalker("{0}: Put this creature and each creature blocking or blocked by it on top of their owners' libraries, then those players shuffle.").extra[0];
    expect(a?.kind === 'activated' && a.effect.steps).toStrictEqual([{ op: 'shuffleInto', what: { t: 'several', of: [{ t: 'self' }, { t: 'each', filter: { types: ['creature'], inCombatWith: { t: 'self' } } }] } }]);
    expect(explainAbility(a!)).toBe("{0}: Shuffle ~ and each creature blocking or blocked by ~ into their owners' libraries.");
    const b = stalker("{0}: Put this creature and each creature it's blocking on top of their owners' libraries, then those players shuffle.").extra[0];
    expect(b?.kind === 'activated' && b.effect.steps).toStrictEqual([{ op: 'shuffleInto', what: { t: 'several', of: [{ t: 'self' }, { t: 'each', filter: { types: ['creature'], attacking: true, inCombatWith: { t: 'self' } } }] } }]);
  });
  it('without the shuffle they stay on top', () => {
    const t = playTable({ battlefield: [[stalker("{0}: Put this creature and target creature on top of their owners' libraries.")], [creature('Far Elk', '{G}', 3, 3)]], libraries: [[page()], [page()]] });
    expect(t.activate(0, 'Test Stalker', 0, aimAt(['Far Elk'])).filter((e) => e.e.k === 'shuffle')).toHaveLength(0);
    expect(zones(t, 'Test Stalker', 'Far Elk')).toStrictEqual(['library', 'library']);
  });
});

describe('"has a +1/+1 counter on it"', () => {
  it.each([[0, 40], [2, 41]])('with %i of them', (n, life) => {
    const elk = placed(creature('Own Elk', '{G}', 1, 1), { counters: n > 0 ? { '+1/+1': n } : {} });
    const t = playTable({ hands: [[readCard('Test Snake', 'Instant', '{0}', 'Destroy target creature. If that creature had a +1/+1 counter on it, you gain 1 life.')], []], battlefield: [[], [elk]] });
    t.cast(0, 'Test Snake', aimAt(['Own Elk']));
    expect([t.sc.find('Own Elk').zone, t.life(0)]).toStrictEqual(['graveyard', life]);
  });
});

it("\"the damage can't be prevented\"", () => {
  const steps = (text: string) => { const a = readCard('Test Slide', 'Instant', '{0}', text).extra[0]; return a?.kind === 'spell' ? a.effect.steps : null; };
  expect(steps("~ deals 4 damage to target creature. The damage can't be prevented.")).toMatchObject([{ op: 'damage', n: 4, unpreventable: true }]);
  expect(byHand("Tap target creature. The damage can't be prevented.")).toBe(true);
});
