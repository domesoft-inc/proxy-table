// "As long as ..., it ..." (text/grammar/static.ts whileAsIt), a pair of creatures said as a group, two
// conditions joined, and "a red or white permanent": read and played with invented cards (CR 611.3a, 702.95, 105.2).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, readCard, type PlayTable } from './testing/play.js';

const auto = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const kw = (t: PlayTable, name: string): string[] => [...of(t, name).keywords];
const ox = readCard('Test Ox', 'Creature — Ox', '{1}{G}', '', '2/2');
const cub = readCard('Test Cub', 'Creature — Bear', '{R}', '', '1/1');
const rock = readCard('Test Rock', 'Artifact', '{1}', '');

describe('reading', () => {
  it.each([
    'As long as ~ has three or more +1/+1 counters on it, it has flying and is a Knight in addition to its other types.',
    "As long as ~ has a counter on it, it can attack as though it didn't have defender.",
    "As long as ~ has three or more fire counters on it, it's an artifact creature.",
    "As long as ~ hasn't dealt damage yet, it has hexproof and can't be blocked.",
    'When ~ enters, exile target card from a graveyard.\nAs long as there are three or more cards exiled with ~, it gets +3/+3 and has hexproof.',
    'As long as you control a Desert or there is a Desert card in your graveyard, ~ gets +1/+0.',
    "As long as it's your turn and you control an Army, ~ is an artifact creature.",
    'As long as your life total is less than or equal to half your starting life total, ~ has indestructible.',
    'As long as you control exactly one creature, that creature gets +3/+1 and has lifelink.',
    '~ gets +1/+0 as long as you control a red or white permanent.',
    'As long as ~ is paired with another creature, both creatures have flying.',
    'As long as ~ is paired with another creature, each of those creatures gets +2/+2.',
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it('and a target of either colour', () => {
    expect(auto('Destroy target green or white creature.', true)).toBe(true);
    expect(auto('Destroy target green white creature.', true)).toBe(false);
  });

  it.each([
    // "It" is the other creature the condition names, or could be.
    'As long as you control a Bird, it has flying.',
    'As long as another creature has a +1/+1 counter on it, it has flying.',
    "As long as you control a creature with power greater than ~'s power, it has flying.",
    // Two creatures are not one.
    'As long as you control exactly two creatures, that creature gets +1/+1.',
  ])('is not read: %s', (text) => expect(auto(text)).toBe(false));

  it('says what it does', () => {
    const said = (text: string): string => compileText(text).map((a) => explainAbility(a)).join(' ');
    expect(said('As long as you control exactly one creature, that creature gets +3/+1.')).toContain('as long as you control exactly 1 creature');
    expect(said('~ gets +1/+0 as long as you control a red or white permanent.')).toContain('a red or white permanent');
  });
});

describe('playing', () => {
  it('"it" gains and loses with the counters', () => {
    const squire = readCard('Test Squire', 'Creature — Human', '{W}', 'As long as Test Squire has two or more +1/+1 counters on it, it has flying and is a Knight in addition to its other types.', '1/1');
    const t = playTable({ battlefield: [[squire], []] });
    expect(kw(t, 'Test Squire')).toEqual([]);
    t.sc.find('Test Squire').counters['+1/+1'] = 2;
    const u = playTable({ battlefield: [[squire], []] });
    u.sc.find('Test Squire').counters['+1/+1'] = 2;
    expect([kw(u, 'Test Squire'), of(u, 'Test Squire').subtypes]).toEqual([['flying'], ['Human', 'Knight']]);
  });

  it('exactly one creature, and that one only', () => {
    const lonely = readCard('Test Lonely', 'Enchantment', '{B}', 'As long as you control exactly one creature, that creature gets +3/+1 and has lifelink.');
    const t = playTable({ battlefield: [[lonely, ox], [cub]] });
    expect([of(t, 'Test Ox').power, kw(t, 'Test Ox'), of(t, 'Test Cub').power]).toEqual([5, ['lifelink'], 1]);
    const u = playTable({ battlefield: [[lonely, ox, cub], []] });
    expect([of(u, 'Test Ox').power, of(u, 'Test Cub').power]).toEqual([2, 1]);
  });

  it('either colour will do, and neither will not', () => {
    const brawler = readCard('Test Brawler', 'Creature — Orc', '{B}', 'As long as you control a red or white permanent, this creature gets +1/+0 and has first strike.', '2/2');
    expect(of(playTable({ battlefield: [[brawler, cub], []] }), 'Test Brawler').power).toBe(3);
    expect(of(playTable({ battlefield: [[brawler, ox], [cub]] }), 'Test Brawler').power).toBe(2);
    const doom = readCard('Test Doom', 'Instant', '{B}', 'Destroy target red or white creature.');
    const t = playTable({ hands: [[doom], []], battlefield: [[], [cub, ox, readCard('Test Monk', 'Creature — Monk', '{W}', '', '1/1')]] });
    t.put(0, 'Test Doom', (p, table) => { if (p.body.k === 'targets') expect(table.names(p.body.legal[0]!.flatMap((x) => ('obj' in x ? [x.obj] : []))).sort()).toEqual(['Test Cub', 'Test Monk']); return aimAt(['Test Cub'])(p, table); });
    t.settle();
    expect(t.sc.state.zones.battlefield.length).toBe(2);
  });

  it('both of a pair, and nobody without one', () => {
    const wing = readCard('Test Wing', 'Creature — Wizard', '{U}', 'Soulbond\nAs long as Test Wing is paired with another creature, both creatures have flying.', '1/1');
    const wolf = readCard('Test Wolf', 'Creature — Wolf', '{G}', 'Soulbond\nAs long as Test Wolf is paired with another creature, each of those creatures gets +4/+4.', '4/4');
    const choose = (p: import('./prompts.js').Prompt): import('./prompts.js').Answer | undefined => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined);
    const t = playTable({ hands: [[ox], []], battlefield: [[wing, rock], []] });
    expect(kw(t, 'Test Wing')).toEqual(['soulbond']);
    t.cast(0, 'Test Ox', choose);
    expect([kw(t, 'Test Wing'), kw(t, 'Test Ox')]).toEqual([['soulbond', 'flying'], ['flying']]);
    const u = playTable({ hands: [[ox], []], battlefield: [[wolf], []] });
    u.cast(0, 'Test Ox', choose);
    expect([of(u, 'Test Wolf').power, of(u, 'Test Ox').power]).toEqual([8, 6]);
  });

  it('half the starting life total', () => {
    const lord = readCard('Test Lord', 'Creature — God', '{B}', 'As long as your life total is less than or equal to half your starting life total, Test Lord has indestructible.', '1/1');
    const at = (life: number): string[] => { const t = playTable({ battlefield: [[lord], []], life: [life, 40] } as Parameters<typeof playTable>[0]); return kw(t, 'Test Lord'); };
    expect([at(21), at(20)]).toEqual([[], ['indestructible']]);
  });
});
