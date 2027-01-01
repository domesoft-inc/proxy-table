// What follows damage a shield prevents, at once (CR 615.5): that much damage to the controller of its
// source or to a target, counters, life for one kind of source only. And one damage to a player and to what
// is theirs, hexproof for a player and their permanents, the greatest number a player discarded.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import { both, playTable, playedWhole, readCard, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const reads = (text: string, type = 'Instant'): boolean => { const a = written('Test Words', type, '{1}', text).extra; return a.length > 0 && a.every(isAutomatic); };
const spell = (name: string, text: string) => readCard(name, 'Instant', '{1}', text);
const player = (p: number) => (q: Prompt): Answer | undefined => (q.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: p }]] } : undefined);
const life = (t: PlayTable, p: number): number => t.sc.state.players[p]?.life ?? 0;
const pinger = (cost: string, colorName: string) => readCard(colorName + ' Pinger', 'Creature — Goblin', cost, '{0}: ~ deals 3 damage to any target.', '1/4');
const source = (t: PlayTable, name: string) => (q: Prompt): Answer | undefined =>
  (q.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id(name)] } : undefined);
/** The other player's first ability, once the one whose turn it is has passed. */
const theirs = (t: PlayTable, name: string, choose: (q: Prompt) => Answer | undefined): void => { t.d.pass(0); t.activate(1, name, 0, choose); };

describe('damage dealt back by a shield', () => {
  const palm = spell('Test Palm', "The next time a source of your choice would deal damage to you this turn, prevent that damage. If damage is prevented this way, ~ deals that much damage to that source's controller.");
  it('to the controller of the source, once, and with nothing on the stack for it', () => {
    const t = playTable({ hands: [[palm], []], battlefield: [[], [placed(pinger('{R}', 'Red'), {})]] });
    const [me, them] = [life(t, 0), life(t, 1)];
    t.cast(0, 'Test Palm', source(t, 'Red Pinger'));
    theirs(t, 'Red Pinger', player(0));
    expect([me - life(t, 0), them - life(t, 1)]).toStrictEqual([0, 3]);
    theirs(t, 'Red Pinger', player(0));
    expect([me - life(t, 0), them - life(t, 1)]).toStrictEqual([3, 3]);
  });
  it('only for damage from a red source, where it says so; all of it is prevented either way', () => {
    const passage = spell('Test Passage', "The next time a source of your choice would deal damage to you this turn, prevent that damage. If damage from a red source is prevented this way, ~ deals that much damage to the source's controller.");
    for (const [cost, name, lost] of [['{R}', 'Red', 3], ['{G}', 'Green', 0]] as const) {
      const t = playTable({ hands: [[passage], []], battlefield: [[], [placed(pinger(cost, name), {})]] });
      const [me, them] = [life(t, 0), life(t, 1)];
      t.cast(0, 'Test Passage', source(t, name + ' Pinger'));
      theirs(t, name + ' Pinger', player(0));
      expect([me - life(t, 0), them - life(t, 1)]).toStrictEqual([0, lost]);
    }
  });
  it('to a target chosen as it is cast: as much as it prevented, each time until it is used up', () => {
    const deflect = spell('Test Deflection', 'Prevent the next 4 damage that would be dealt to you and/or permanents you control this turn. If damage is prevented this way, ~ deals that much damage to any target.');
    const t = playTable({ hands: [[deflect], []], battlefield: [[], [placed(pinger('{R}', 'Red'), {}), placed(creature('Test Wall', '{2}', 0, 9), {})]] });
    const me = life(t, 0);
    t.cast(0, 'Test Deflection', (q) => (q.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Wall') }]] } : undefined));
    theirs(t, 'Red Pinger', player(0));
    expect([me - life(t, 0), t.sc.find('Test Wall').damage]).toStrictEqual([0, 3]);
    theirs(t, 'Red Pinger', player(0));
    expect([me - life(t, 0), t.sc.find('Test Wall').damage]).toStrictEqual([2, 4]);
  });
});

describe('damage a spell deals later, by an ability it made (CR 603.7d, 608.2h)', () => {
  const ward = spell('Test Ward', 'Prevent the next 3 damage that would be dealt to you this turn. When damage is prevented this way, ~ deals that much damage to any target.');
  it('the spell is the source, as it last was: with the lifelink it was given, and nobody is asked to deal it', () => {
    const choir = readCard('Test Choir', 'Enchantment', '{W}', 'Instant and sorcery spells you control have lifelink.');
    for (const [theirsToo, gained] of [[[], 0], [[placed(choir, {})], 3]] as const) {
      const t = playedWhole({ hands: [[ward], []], battlefield: [[...theirsToo], [placed(pinger('{R}', 'Red'), {})]] });
      const [me, them] = [life(t, 0), life(t, 1)];
      t.cast(0, 'Test Ward');
      theirs(t, 'Red Pinger', (q) => player(q.seat === 1 ? 0 : 1)(q));
      expect([life(t, 0) - me, them - life(t, 1)]).toStrictEqual([gained, 3]);
    }
  });
  it('and at the beginning of the next end step', () => {
    const late = readCard('Test Late', 'Sorcery', '{1}', 'You gain 1 life. At the beginning of the next end step, ~ deals 2 damage to each opponent.');
    const t = playedWhole({ hands: [[late], []] });
    const them = life(t, 1);
    t.cast(0, 'Test Late');
    for (let i = 0; i < 40 && life(t, 1) === them; i++) { if (t.sc.state.pending) t.settle(); else t.d.pass(t.sc.state.turn.priority ?? 0); }
    expect(them - life(t, 1)).toBe(2);
  });
});

describe('counters for the damage prevented', () => {
  it('by a shield for the next 3 damage', () => {
    const faith = spell('Test Faith', 'Prevent the next 3 damage that would be dealt to target creature this turn. For each 1 damage prevented this way, put a +1/+1 counter on that creature.');
    const t = playTable({ hands: [[faith], []], battlefield: [[placed(creature('Test Cub', '{G}', 1, 4), {})], [placed(readCard('Test Cannon', 'Artifact', '{1}', '{0}: ~ deals 5 damage to any target.'), {})]] });
    const cub = (q: Prompt): Answer | undefined => (q.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Cub') }]] } : undefined);
    t.cast(0, 'Test Faith', cub);
    theirs(t, 'Test Cannon', cub);
    expect([t.sc.find('Test Cub').counters['+1/+1'], t.sc.find('Test Cub').damage]).toStrictEqual([3, 2]);
  });
  it('by a permanent on itself, for noncombat damage only', () => {
    const hydra = readCard('Test Hydra', 'Creature — Hydra', '{G}', 'If noncombat damage would be dealt to ~, prevent that damage. Put a +1/+1 counter on ~ for each 1 damage prevented this way.', '2/2');
    const t = playTable({ battlefield: [[placed(hydra, {})], [placed(pinger('{R}', 'Red'), {})]] });
    theirs(t, 'Red Pinger', (q) => (q.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Hydra') }]] } : undefined));
    expect([t.sc.find('Test Hydra').counters['+1/+1'], t.sc.find('Test Hydra').damage]).toStrictEqual([3, 0]);
  });
});

describe('a player and what is theirs', () => {
  it('one damage to a player and each creature they control', () => {
    const quake = spell('Test Quake', '~ deals 1 damage to target player and each creature that player controls.');
    const t = playTable({ hands: [[quake], []], battlefield: [[placed(creature('Test Own', '{G}', 1, 1), {})], [placed(creature('Test Their', '{G}', 1, 1), {})]] });
    const [me, them] = [life(t, 0), life(t, 1)];
    t.cast(0, 'Test Quake', player(1));
    expect([me - life(t, 0), them - life(t, 1)]).toStrictEqual([0, 1]);
    expect([t.sc.find('Test Own').zone, t.sc.find('Test Their').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
  it('hexproof until end of turn: neither the player nor the permanent can be the target of an opponent', () => {
    const plating = spell('Test Plating', 'You and permanents you control gain hexproof until end of turn.');
    const t = playTable({ hands: [[plating], []], battlefield: [[placed(creature('Test Own', '{G}', 1, 1), {})], [placed(pinger('{R}', 'Red'), {})]] });
    t.cast(0, 'Test Plating');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Own')).keywords).toContain('hexproof');
    expect(() => theirs(t, 'Red Pinger', player(0))).toThrow('answer was refused');
  });
  it('as many cards as the player who discarded most', () => {
    const fall = readCard('Test Fall', 'Sorcery', '{1}', 'Each player discards their hand, then draws cards equal to the greatest number of cards a player discarded this way.');
    const land = basic('Forest', 'Test Grove');
    const t = playTable({ hands: [[fall, land], [land, land, land]], libraries: [[land, land, land, land, land], [land, land, land, land, land]] });
    const had = [0, 1].map((p) => (t.sc.state.zones.library[p] ?? []).length);
    t.cast(0, 'Test Fall', both());
    expect([0, 1].map((p) => (had[p] ?? 0) - (t.sc.state.zones.library[p] ?? []).length)).toStrictEqual([3, 3]);
  });
});

describe('not read', () => {
  it.each([
    // Two such shields that never run out could answer each other without end.
    'Prevent all damage that would be dealt to you this turn. If damage is prevented this way, ~ deals that much damage to any target.',
    // A triggered ability (CR 615.13), and one creature is meant that need not be one.
    'Prevent all damage that would be dealt to you this turn by a source of your choice. Whenever damage from a red source is prevented this way this turn, you gain that much life.',
    'Prevent the next 3 damage that would be dealt to any target this turn. For each 1 damage prevented this way, put a +1/+1 counter on that creature.',
    '~ deals 2 damage to target creature and each creature they control.',
    '~ deals 2 damage to each opponent and each creature that player controls.',
  ])('%s', (text) => expect(reads(text)).toBe(false));
});
