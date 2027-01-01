// Leave for a while to cast a kind of spell, or so many cards (CR 601.2a, 611.2): from one's own graveyard, from among
// cards just exiled, from among cards a permanent has exiled.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const elk = creature('Test Elk', '{G}', 2, 2);
const wolf = creature('Test Wolf', '{G}', 2, 2);
const song = readCard('Test Song', 'Sorcery', '{R}', 'You gain 3 life.');
const relic = (effect: string) => readCard('Test Relic', 'Artifact', '{1}', '{T}: ' + effect);
const can = (t: PlayTable, name: string): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj !== null && t.names([h.obj])[0] === name && (h.action.t === 'cast' || h.action.t === 'playLand'));
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;

describe('from the graveyard this turn', () => {
  it('"a creature spell": one of them, and nothing else', () => {
    const t = playTable({ pools: ['GGR', ''], battlefield: [[relic('You may cast a creature spell from your graveyard this turn.')], []], graveyards: [[elk, wolf, song], []] });
    expect(can(t, 'Test Elk')).toBe(false);
    t.activate(0, 'Test Relic', 0);
    expect(['Test Elk', 'Test Wolf', 'Test Song'].map((n) => can(t, n))).toEqual([true, true, false]);
    t.cast(0, 'Test Elk');
    expect([zoneOf(t, 'Test Elk'), can(t, 'Test Wolf')]).toEqual(['battlefield', false]);
  });
  it('"creature spells": each of them, also with the permanent gone, and not the next turn', () => {
    const t = playTable({ pools: ['GG', ''], battlefield: [[readCard('Test Relic', 'Artifact', '{1}', 'Sacrifice ~: You may cast creature spells from your graveyard this turn.')], []], graveyards: [[elk, wolf], []] });
    t.activate(0, 'Test Relic', 0);
    t.cast(0, 'Test Elk');
    t.cast(0, 'Test Wolf');
    expect(zoneOf(t, 'Test Wolf')).toBe('battlefield');
    const later = playTable({ battlefield: [[relic('You may cast creature spells from your graveyard this turn.')], []], graveyards: [[elk], []] });
    later.activate(0, 'Test Relic', 0);
    expect(later.sc.state.playerRules).toHaveLength(1);
    advance(later, (s) => s.turn.active === 1);
    expect(later.sc.state.playerRules ?? []).toHaveLength(0);
  });
  it('lands and spells, and what would go to the graveyard is exiled', () => {
    const will = readCard('Test Will', 'Sorcery', '{R}', 'Until end of turn, you may play lands and cast spells from your graveyard.\nIf a card would be put into your graveyard from anywhere this turn, exile that card instead.');
    const t = playTable({ pools: ['RR', ''], hands: [[will], []], graveyards: [[basic('Forest'), song], []] });
    t.cast(0, 'Test Will');
    expect(zoneOf(t, 'Test Will')).toBe('exile');
    t.cast(0, 'Test Song');
    expect([t.life(0), zoneOf(t, 'Test Song'), can(t, 'Forest')]).toEqual([43, 'exile', true]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' });
    expect(zoneOf(t, 'Forest')).toBe('battlefield');
  });
});

describe('from among the cards just exiled', () => {
  const dig = (leave: string) => readCard('Test Dig', 'Sorcery', '{R}', 'Exile the top three cards of your library. ' + leave);
  const after = (leave: string, pool: string, top = [elk, wolf, song]): PlayTable => {
    const t = playTable({ pools: ['R' + pool, ''], hands: [[dig(leave)], []], libraries: [top, []] });
    t.cast(0, 'Test Dig');
    return t;
  };
  it('"green spells": only those', () => {
    const t = after('You may cast green spells from among them this turn.', 'GGR');
    expect(['Test Elk', 'Test Wolf', 'Test Song'].map((n) => can(t, n))).toEqual([true, true, false]);
  });
  it('"one of those cards": a land counts as the one', () => {
    const t = after('You may play one of those cards this turn.', 'G', [basic('Forest'), elk, song]);
    expect([can(t, 'Forest'), can(t, 'Test Elk')]).toEqual([true, true]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' });
    expect(can(t, 'Test Elk')).toBe(false);
  });
  it('"up to two of those cards"', () => {
    const t = after('You may play up to two of those cards until the end of your next turn.', 'GGR');
    t.cast(0, 'Test Elk');
    expect(can(t, 'Test Wolf')).toBe(true);
    t.cast(0, 'Test Wolf');
    expect(can(t, 'Test Song')).toBe(false);
  });
  it('one of them for nothing', () => {
    const t = after('Until end of turn, you may play one of those cards without paying its mana cost.', '');
    t.cast(0, 'Test Elk');
    expect([zoneOf(t, 'Test Elk'), can(t, 'Test Wolf')]).toEqual(['battlefield', false]);
  });
});

it('"a creature spell from among cards exiled with ~ without paying its mana cost"', () => {
  const box = readCard('Test Box', 'Artifact', '{1}', '{0}: Exile the top card of your library.\n{T}: Until end of turn, you may cast a creature spell from among cards exiled with ~ without paying its mana cost.');
  const t = playTable({ battlefield: [[box], []], libraries: [[elk, song, wolf], []] });
  for (let i = 0; i < 3; i++) t.activate(0, 'Test Box', 0);
  t.activate(0, 'Test Box', 1);
  expect(['Test Elk', 'Test Wolf', 'Test Song'].map((n) => can(t, n))).toEqual([true, true, false]);
  t.cast(0, 'Test Elk');
  expect([zoneOf(t, 'Test Elk'), can(t, 'Test Wolf')]).toEqual(['battlefield', false]);
});

it('sorceries as though they had flash until your next turn', () => {
  const t = playTable({ pools: ['R', ''], battlefield: [[relic('Until your next turn, you may cast sorcery spells as though they had flash.')], []], hands: [[song], []] });
  t.activate(0, 'Test Relic', 0);
  expect(t.sc.state.playerRules?.[0]?.duration).toBe('untilYourNextTurn');
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep' && s.turn.priority === 0);
  t.sc.state.players[0]!.pool = [{ type: 'R', snow: false, source: null, restriction: null }];
  expect(can(t, 'Test Song')).toBe(true);
});

it.each([
  'You may cast a creature spell from a graveyard this turn.',
  'You may cast a creature spell with mana value X from your graveyard this turn.',
  'Exile the top three cards of your library. You may cast happy spells from among them this turn.',
])('not: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).not.toEqual(['understood']);
});

it('"one of those cards" after two instructions that exile is not read as the last one alone', () => {
  const odd = written('Test Odd', 'Creature — Elk', '{1}', 'When ~ dies, exile it. If you do, exile the top card of your library. Until the end of your next turn, you may play one of those cards.', { pt: '1/1' });
  expect(readings(odd)).not.toEqual(['understood']);
});

it('cards of its own that ~ has exiled face down are played by its leave', () => {
  const box = readCard('Test Box', 'Artifact', '{1}', '{0}: Look at the top card of your library, then exile it face down. (You may look at it any time.)\n{T}: Until end of turn, you may play cards you own exiled with ~.');
  const t = playTable({ pools: ['G', ''], battlefield: [[box], []], libraries: [[elk], []] });
  t.activate(0, 'Test Box', 0);
  const id = t.sc.state.zones.exile[0] as string;
  expect([t.sc.state.objects[id]?.status.faceDown, playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === id)]).toEqual([true, false]);
  t.activate(0, 'Test Box', 1);
  expect(playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === id && h.action.t === 'cast')).toBe(true);
  t.cast(0, 'Test Elk');
  expect([zoneOf(t, 'Test Elk'), t.sc.find('Test Elk').status.faceDown]).toEqual(['battlefield', false]);
});
