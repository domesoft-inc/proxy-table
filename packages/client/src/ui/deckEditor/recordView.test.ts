// The record tab: the numbers out of the match history.
import type { MatchRecord } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { asFake } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { profile, resetLocal } from '../../progress/profile.js';
import { MAIN, setName } from './model.js';
import { RecordView, deckRecord } from './recordView.js';
import { makeCtx } from './ctxKit.js';
import { cardNamed } from './testKit.js';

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
    expect(r.opponents).toMatchObject([{ name: 'Bea', games: 2, wins: 1, also: [] }]);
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

describe('which games are this deck’s', () => {
  const opened = (games: MatchRecord[]) => {
    const made = makeCtx();
    made.state.deck = { ...made.state.deck, name: 'A' };
    const view = new RecordView(made.ctx, () => ({ people: games, bots: [] }));
    view.setVisible(true);
    const el = asFake(view.element);
    return { ...made, view, games: () => el.elements().find((e) => e.classList.contains('de-rec-stat'))?.textContent ?? el.textContent };
  };

  it('goes by the deck a game was recorded with, not by another deck of the same name', () => {
    const made = makeCtx();
    const id = made.state.deck.id;
    made.state.deck = { ...made.state.deck, name: 'A' };
    const view = new RecordView(made.ctx, () => ({ people: [{ ...match(1, 'win', 'A', {}), deckId: id }, { ...match(2, 'loss', 'A', {}), deckId: 'another-deck' }], bots: [] }));
    view.setVisible(true);
    const el = asFake(view.element);
    expect(el.elements().find((e) => e.classList.contains('de-rec-stat'))!.textContent).toBe('1game');
    expect(el.textContent).toContain('100%');
  });

  it('keeps a deck’s games when the deck is renamed', () => {
    const made = makeCtx();
    made.state.deck = { ...made.state.deck, name: 'A' };
    const view = new RecordView(made.ctx, () => ({ people: [{ ...match(1, 'win', 'A', {}), deckId: made.state.deck.id }], bots: [] }));
    view.setVisible(true);
    made.state.apply(setName(made.state.deck, 'B'));
    expect(asFake(view.element).elements().find((e) => e.classList.contains('de-rec-stat'))!.textContent).toBe('1game');
  });

  it('matches a game recorded before decks were told apart by its name', () => {
    const { games } = opened([match(1, 'win', 'A', {}), match(2, 'loss', 'Other', {})]);
    expect(games()).toBe('1game');
  });
});

describe('who you played', () => {
  const against = (at: number, name: string, playerId?: string): MatchRecord => {
    const m = match(at, 'win', 'A', {});
    m.table[1] = { name, deck: '', life: 1, won: false, you: false, ...(playerId ? { playerId } : {}) };
    return m;
  };

  it('keeps a renamed player on one row, under the newest name', () => {
    const r = deckRecord([against(2, 'Sammy', 'a'.repeat(32)), against(1, 'Sam', 'a'.repeat(32))]);
    expect(r.opponents).toMatchObject([{ name: 'Sammy', also: ['Sam'], games: 2, wins: 2 }]);
  });

  it('merges two rows and takes them apart again', async () => {
    const made = makeCtx();
    made.state.deck = { ...made.state.deck, name: 'A' };
    resetLocal();
    const view = new RecordView(made.ctx, () => ({ people: [against(1, 'Bobby'), against(2, 'Sam')], bots: [], same: profile().same }));
    view.setVisible(true);
    const el = asFake(view.element);
    const rows = () => el.elements().filter((e) => e.classList.contains('de-rec-merge')).length;
    const pick = el.find('merge', (x) => x.getAttribute('aria-label') === 'Same person as Bobby');
    pick.value = '0';
    pick.dispatch('change');
    await Promise.resolve();
    expect(rows()).toBe(1);
    const sep = el.find('separate', (x) => x.tagName.toLowerCase() === 'button' && x.textContent === 'Separate');
    sep.dispatch('click');
    await Promise.resolve();
    expect(rows()).toBe(2);
    view.dispose();
  });
});

describe('the name a deck’s games go by', () => {
  it('finds the games of a padded or unnamed deck', () => {
    for (const [deck, recorded] of [[' A ', ' A '], ['', 'Untitled deck']] as const) {
      const made = makeCtx();
      made.state.deck = { ...made.state.deck, name: deck };
      const game = { id: '1', at: 1, seconds: 60, outcome: 'win', players: 2, place: 1, deck: recorded, table: [], score: 0, xp: 0, rolls: 0, stats: { played: {}, ownTurns: 1 } };
      const view = new RecordView(made.ctx, () => ({ people: [game as never], bots: [] }));
      view.setVisible(true);
      expect(asFake(view.element).textContent).toContain('1 won');
    }
  });
});
