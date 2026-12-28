// The record tab: the numbers out of the match history.
import type { MatchRecord } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { asFake } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { MAIN } from './model.js';
import { RecordView, deckRecord } from './recordView.js';
import { cardNamed, makeCtx } from './testKit.js';

useFakeDom();

const match = (at: number, outcome: MatchRecord['outcome'], deck: string, played: Record<string, number>): MatchRecord => ({
  id: String(at), at, seconds: 600, outcome, players: 2, place: outcome === 'win' ? 1 : 2, deck,
  table: [{ name: 'Me', deck: '', life: 1, won: outcome === 'win', you: true }, { name: 'Bea', deck: '', life: 1, won: false, you: false }],
  score: 0, xp: 0, rolls: 0, stats: { played, ownTurns: 8 } as unknown as MatchRecord['stats'],
});

describe('a deck’s record', () => {
  it('adds up wins, opponents and cards played', () => {
    const r = deckRecord([match(1, 'win', 'A', { Plains: 2 }), match(2, 'loss', 'A', { Plains: 1 })]);
    expect(r).toMatchObject({ games: 2, wins: 1, losses: 1, winRate: 0.5, averagePlace: 1.5, averageMinutes: 10, averageTurns: 8, form: ['loss', 'win'] });
    expect(r.opponents).toEqual([{ name: 'Bea', games: 2, wins: 1 }]);
    expect(r.played.get('Plains')).toEqual({ times: 3, games: 2 });
  });

  it('counts bot games with the rest, or leaves either kind out', () => {
    const made = makeCtx();
    made.state.deck = { ...made.state.deck, name: 'A' };
    const view = new RecordView(made.ctx, () => ({ people: [match(1, 'win', 'A', {})], bots: [match(2, 'loss', 'A', {}), match(3, 'loss', 'A', {})] }));
    view.setVisible(true);
    const el = asFake(view.element);
    const choose = (value: string) => {
      const select = el.find('against', (x) => x.getAttribute('aria-label') === 'Against whom');
      select.value = value;
      select.dispatch('change');
    };
    const games = () => el.elements().find((e) => e.classList.contains('de-rec-stat'))!.textContent;
    expect(games()).toBe('3games');
    choose('People only');
    expect(games()).toBe('1game');
    choose('Bots only');
    expect(games()).toBe('2games');
  });

  it('shows only the games of the deck that is open, and what was never played', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.deck = { ...made.state.deck, name: 'A' };
    const view = new RecordView(made.ctx, () => ({ people: [match(1, 'win', 'A', {}), match(2, 'loss', 'Other', {})], bots: [] }));
    view.setVisible(true);
    const text = asFake(view.element).textContent;
    expect(text).toContain('100%');
    expect(text).toContain('Never played yet (1)');
  });
});
