// "If that spell is countered this way, put it ... instead of into its owner's graveyard" (CR 614.1a, 701.6a).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const TAIL = " instead of into that player's graveyard.";
const deny = (text: string) => readCard('Test Denial', 'Instant', '{U}', 'Counter target spell. ' + text);
const BEAST = "If an artifact or creature spell is countered this way, put that card onto the battlefield under your control instead of into its owner's graveyard.";
/** Seat 0 casts it, seat 1 counters it; mode is the answer to a choice of places. */
const counterIt = (text: string, what: 'Test Elk' | 'Test Rite', mode = 0): PlayTable => {
  const t = playTable({ hands: [[creature('Test Elk', '{G}', 2, 2), sorcery('Test Rite', '{G}')], [deny(text)]], libraries: [[sorcery('Test Page', '{1}')], []] });
  t.put(0, what);
  t.d.pass(0);
  t.cast(1, 'Test Denial', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [mode] } : undefined));
  return t;
};
/** From the top down. */
const library = (t: PlayTable) => t.names(t.sc.state.zones.library[0] ?? []).reverse();

it.each([
  ["put it into its owner's hand", 0, 'hand', ['Test Page']],
  ["put it on the bottom of its owner's library", 0, 'library', ['Test Page', 'Test Elk']],
  ["put it on top of its owner's library", 0, 'library', ['Test Elk', 'Test Page']],
  ["put that card on your choice of the top or bottom of its owner's library", 0, 'library', ['Test Elk', 'Test Page']],
  ["put that card on your choice of the top or bottom of its owner's library", 1, 'library', ['Test Page', 'Test Elk']],
])('%s (choice %i)', (where, mode, zone, cards) => {
  const t = counterIt('If that spell is countered this way, ' + where + TAIL, 'Test Elk', mode);
  expect([t.sc.find('Test Elk').zone, t.sc.find('Test Elk').owner, library(t)]).toStrictEqual([zone, 0, cards]);
  expect(t.asked.filter((p) => p.body.k === 'modes').map((p) => p.seat)).toStrictEqual(where.includes('choice') ? [1] : []);
});

it('a creature spell comes to the one who countered it, any other goes to the graveyard', () => {
  const t = counterIt(BEAST, 'Test Elk');
  expect([t.sc.find('Test Elk').zone, t.sc.find('Test Elk').controller]).toStrictEqual(['battlefield', 1]);
  expect(counterIt(BEAST, 'Test Rite').sc.find('Test Rite').zone).toBe('graveyard');
});

it('a permanent spell is exiled and may be cast from there; any other is not', () => {
  const text = "If a permanent spell is countered this way, exile it instead of putting it into its owner's graveyard. You may cast that card without paying its mana cost for as long as it remains exiled.";
  const t = counterIt(text, 'Test Elk');
  expect(t.sc.find('Test Elk').zone).toBe('exile');
  expect(counterIt(text, 'Test Rite').sc.find('Test Rite').zone).toBe('graveyard');
});

describe('in words', () => {
  it.each(["If that spell is countered this way, put it into its owner's hand", "If that spell is countered this way, put it on your choice of the top or bottom of its owner's library", 'If an artifact or creature spell is countered this way, put it onto the battlefield under your control'])('%s', (text) => {
    const full = 'Counter target spell. ' + text + " instead of into its owner's graveyard.";
    expect(explainAbility(readCard('Test Denial', 'Instant', '{U}', full).extra[0]!)).toBe(full);
  });
  it.each(["Counter target spell. If that spell is countered this way, put it into your hand instead of into that player's graveyard.", "Counter target spell. If a spell you control is countered this way, put it into its owner's hand instead of into that player's graveyard."])('not read: %s', (text) =>
    expect(written('Test Denial', 'Instant', '{U}', text).extra.every(isAutomatic)).toBe(false));
});
