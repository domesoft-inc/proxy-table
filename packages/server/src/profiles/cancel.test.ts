import { describe, expect, it } from 'vitest';
import { rulesGame } from '../game/rules/testkit.js';
import { newCount } from './counter.js';

/** What the room notes of every state it leaves behind (rules glimpse), with nothing going on. */
const quiet = { turn: { number: 1, step: 'main1', combat: null }, zones: { stack: [] } };

/** Stands in for the sending: every event that counts is one spell. */
const counter = (host: { game: unknown }) => (_all: unknown, _byHand?: unknown, counts: unknown[] = []): void => void ((host.game as { counts: ReturnType<typeof newCount>[] }).counts[0]!.stats.spells += counts.length);
const some = [{ e: { k: 'mana' } }];

describe('a cancelled cast', () => {
  it('counts nothing, however often it is tried', () => {
    const g = rulesGame();
    const host = (g as unknown as { g: { rules: unknown } }).g.rules as { game: unknown; commit(r: unknown, undoBy: null): void; send(e: unknown): void };
    const state = { ...quiet, casting: null, v: 1 };
    host.game = { state, lib: {}, undo: null, past: [], counts: [newCount()], brought: new Map(), result: 'taken' };
    // Only the bookkeeping around the counts is under test, not the sending.
    host.send = counter(host);
    for (let i = 0; i < 3; i++) {
      host.commit({ state: { ...quiet, casting: { seat: 0 }, v: 2 }, events: some }, null);
      host.commit({ state, events: [{ e: { k: 'cancelled' } }] }, null);
    }
    const spells = (): number => (host.game as { counts: ReturnType<typeof newCount>[] }).counts[0]!.stats.spells;
    expect(spells()).toBe(0);
    // The spell that offered the cast goes on, and what it does then did happen.
    host.commit({ state: { ...quiet, casting: { seat: 0 }, v: 2 }, events: some }, null);
    host.commit({ state, events: [...some, { e: { k: 'cancelled' } }, { e: { k: 'draw' } }] }, null);
    expect(spells()).toBe(1);
  });

  it('puts back nothing from an earlier cast when one begins and is cancelled inside a single action', () => {
    const g = rulesGame();
    const host = (g as unknown as { g: { rules: unknown } }).g.rules as { game: unknown; commit(r: unknown, undoBy: null): void; send(e: unknown): void };
    const state = { ...quiet, casting: null, v: 1 };
    host.game = { state, lib: {}, undo: null, past: [], counts: [newCount()], brought: new Map(), result: 'taken' };
    const game = host.game as { counts: ReturnType<typeof newCount>[]; beforeCast?: unknown };
    host.send = counter(host);
    // A cast that is made: what it counted stays, and its snapshot goes with it.
    host.commit({ state: { ...quiet, casting: { seat: 0 }, v: 2 }, events: some }, null);
    expect(game.beforeCast).toBeDefined();
    host.commit({ state, events: some }, null);
    expect(game.beforeCast).toBeUndefined();
    host.commit({ state, events: some }, null);
    expect(game.counts[0]!.stats.spells).toBe(3);
    // No cast was in progress before or after this action: there is no start of a cast to go back to.
    host.commit({ state, events: [{ e: { k: 'cancelled' } }] }, null);
    expect(game.counts[0]!.stats.spells).toBe(4);
  });

  it('keeps the start of a cast with the step an undo goes back to', () => {
    const g = rulesGame();
    const host = (g as unknown as { g: { rules: unknown } }).g.rules as { game: unknown; commit(r: unknown, undoBy: number | null): void; send(e: unknown): void; undo(seat: number): void };
    const state = { ...quiet, casting: null, v: 1 };
    const paying = { ...quiet, casting: { seat: 0 }, v: 2 };
    host.game = { state, lib: {}, undo: null, past: [], counts: [newCount(), newCount()], brought: new Map(), result: 'taken' };
    const game = host.game as { state: { casting: unknown }; counts: ReturnType<typeof newCount>[]; beforeCast?: unknown };
    host.send = counter(host);
    host.commit({ state: paying, events: some }, 0);
    // The cast is made, then its last step is undone: the cast is in progress again.
    host.commit({ state: { ...quiet, casting: null, v: 3 }, events: some }, 0);
    expect(game.beforeCast).toBeUndefined();
    host.undo(0);
    expect(game.state.casting).toEqual({ seat: 0 });
    expect(game.counts[0]!.stats.spells).toBe(1);
    host.commit({ state, events: [{ e: { k: 'cancelled' } }] }, 0);
    expect(game.counts[0]!.stats.spells).toBe(0);
  });
});
