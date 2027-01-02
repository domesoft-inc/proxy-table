// Assist (CR 702.132a): another player pays part of a spell's generic mana.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { defaultStops } from './state.js';
import { basic } from './testing/scenario.js';
import { playTable, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';

const spell = readCard('Test Barn', 'Sorcery', '{5}{G}', "Assist (Another player can pay up to {3} of this spell's cost.)\nYou gain 4 life.");
const forests = (n: number) => Array(n).fill(basic('Forest'));
const table = (mine: number, theirs: number) => playTable({ pools: ['', ''], hands: [[spell], []], battlefield: [forests(mine), forests(theirs)] });
const tapped = (t: PlayTable, seat: number): number => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.controller === seat && t.sc.state.objects[id]!.status.tapped).length;
/** Asks the only other player, who pays so much of it. */
const help = (n: number, seen: string[] = []): Chooser => (p) => {
  if (p.body.k === 'modes') { seen.push(p.seat + ': ' + p.body.texts.length); return { k: 'modes', modes: [0] }; }
  if (p.body.k === 'chooseNumber') { seen.push(p.seat + ': up to ' + p.body.max); return { k: 'chooseNumber', n }; }
  return undefined;
};

describe('assist', () => {
  it('the other player taps their own lands for what they say, the caster for the rest', () => {
    const t = table(6, 4);
    const seen: string[] = [];
    t.cast(0, 'Test Barn', help(2, seen));
    expect([seen, tapped(t, 0), tapped(t, 1), t.life(0)]).toEqual([['0: 1', '1: up to 3'], 4, 2, 44]);
  });
  it('no more than they have, and nothing unless they agree', () => {
    const seen: string[] = [];
    const t = table(6, 1);
    t.cast(0, 'Test Barn', help(0, seen));
    expect([seen, tapped(t, 0), tapped(t, 1)]).toEqual([['0: 1', '1: up to 1'], 6, 0]);
  });
  it('the caster need not ask, and is not asked when nobody could pay', () => {
    const t = table(6, 3);
    t.cast(0, 'Test Barn');
    expect([tapped(t, 0), tapped(t, 1)]).toEqual([6, 0]);
    const seen: string[] = [];
    table(6, 0).cast(0, 'Test Barn', help(1, seen));
    expect(seen).toEqual([]);
  });
  it('is offered with too little mana of one\'s own when others could make it up', () => {
    const offered = (t: PlayTable) => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast');
    expect([offered(table(3, 3)), offered(table(3, 2)), offered(table(2, 9))]).toEqual([true, false, false]);
    const t = table(3, 3);
    t.cast(0, 'Test Barn', help(3));
    expect(t.life(0)).toBe(44);
  });
  it('X is chosen first, with what the others could pay of it', () => {
    const more = readCard('Test Pit', 'Sorcery', '{X}{G}', "Assist (Another player can pay up to {X} of this spell's cost. You choose the value of X.)\nYou gain X life.");
    const t = playTable({ pools: ['', ''], hands: [[more], []], battlefield: [forests(2), forests(3)] });
    let max: number | null = null;
    t.cast(0, 'Test Pit', (p, x) => { if (p.body.k === 'x') { max = p.body.max; return { k: 'x', x: 4 }; } return help(3)(p, x); });
    expect([max, t.life(0), tapped(t, 1)]).toEqual([4, 44, 3]);
  });
});

describe('assist and the "pass until" buttons', () => {
  it.each(['endOfTurn', 'myTurn', 'change'] as const)('the player asked to help is asked while they pass (%s)', (k) => {
    const t = table(6, 4);
    const { state } = t.sc;
    const passUntil = k === 'change' ? { k, sinceSeq: state.eventSeq } : { k, turn: state.turn.number };
    t.d.act(1, { t: 'setStops', stops: { ...defaultStops(), passUntil } });
    const seen: string[] = [];
    t.cast(0, 'Test Barn', help(2, seen));
    expect([seen, tapped(t, 0), tapped(t, 1), t.life(0)]).toEqual([['0: 1', '1: up to 3'], 4, 2, 44]);
    // A question ends "until something changes", and neither of the others (passUntil.test.ts).
    expect(t.sc.state.players[1]!.stops.passUntil?.k).toBe(k === 'change' ? undefined : k);
  });
});
