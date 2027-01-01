// The counts of a game are made from a room's real events, as its host hands them over: the events a seat is SENT leave out
// the key of the physical card (a seat could follow a card by it), and the counting needs that key to tell a card from a token.
import { describe, expect, it } from 'vitest';
import type { Action, SeatView } from '@proxytable/rules';
import { act, sit } from '../testkit.js';
import { defaultMove, lastView, rulesCards, rulesDeck, rulesRegistry, type RulesMsg } from '../game/rules/testkit.js';
import type { Count } from './counter.js';

describe('what a rules room counts for a player', () => {
  it('counts the lands played and the spells cast, by name, though no move sent to a seat carries the key of its card', () => {
    const { reg } = rulesRegistry(7);
    const room = reg.create('CNTS', 'rules')!;
    const seats = [sit(room, 'Ann'), sit(room, 'Bob')];
    for (const [s, p] of seats.entries()) {
      act(room, p, { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } as never);
      act(room, p, rulesDeck('S' + s));
    }
    act(room, seats[0]!, { t: 'start' });
    const view = (s: number): SeatView => lastView(seats[s]!.got)!;
    const send = (s: number, action: Action): void => act(room, seats[s]!, { t: 'rules', action, v: view(s).v } as never);
    const counts = (): Count[] => ((room.game as unknown as { g: { rules: { game: { counts: Count[] } } } }).g.rules.game.counts);

    // Each seat plays a land when it may, casts what it can, and otherwise answers or passes as a simple client would.
    // Until a creature has been cast from a hand: a commander cast from the command zone is known to all anyway.
    const fromHand = (): string[] => counts().flatMap((c) => Object.keys(c.stats.played).filter((name) => /N\d\d\d$/.test(name)));
    let asked = 0;
    for (let step = 0; step < 900 && fromHand().length === 0; step++) {
      const s = view(0).waiting[0]?.seat ?? 0;
      const v = view(s);
      const hand = (h: { action: Action }): boolean => h.action.t === 'cast' && v.hand.some((c) => c.id === (h.action as { obj: string }).obj && /N\d\d\d$/.test(c.def?.name ?? ''));
      const hint = v.myPrompt ? undefined : (v.myActions.find((h) => h.action.t === 'playLand') ?? v.myActions.find(hand));
      if (hint?.action.t === 'cast') asked++;
      const move = hint?.action ?? defaultMove(v);
      if (!move) break;
      send(s, move);
    }

    const total = { spells: 0, lands: 0, played: 0 };
    for (const c of counts()) {
      total.spells += c.stats.spells;
      total.lands += c.stats.lands;
      total.played += Object.keys(c.stats.played).length;
    }
    expect(asked).toBeGreaterThan(0);
    expect(total.lands).toBeGreaterThan(0);
    expect(fromHand().length).toBeGreaterThan(0);
    expect(total.spells).toBeGreaterThan(0);
    expect(total.played).toBeGreaterThan(0);

    // What was SENT still names no physical card in a move, but for a commander leaving the command zone.
    for (const p of seats) {
      for (const m of p.got as RulesMsg[]) {
        if (m.t !== 'rulesEvents') continue;
        for (const ev of m.events as { e: { k: string; card?: string | null; from?: string } }[]) {
          if (ev.e.k === 'zone' && ev.e.from !== 'command') expect(ev.e.card).toBeNull();
        }
      }
    }
  });
});
