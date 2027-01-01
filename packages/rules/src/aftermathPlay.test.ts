// Aftermath (CR 702.127a): the second half of a split card is cast from a graveyard and from nowhere else, and is exiled
// afterwards; mayhem with no cost (CR 702.187c): a land played from the graveyard on the turn it was discarded.
import { describe, expect, it } from 'vitest';
import type { ActionHint } from './contracts.js';
import { legalActions } from './engine.js';
import { aimAt, playedWhole, read, readCard, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const deck = (n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const two = read(written('Test Ember // Test Ash', 'Instant // Sorcery', '{1}{R} // {3}{U}',
  'Test Ember deals 2 damage to any target.\n\n---\n\nAftermath (Cast this spell only from your graveyard. Then exile it.)\nDraw two cards.', { layout: 'aftermath' }));
const labels = (t: PlayTable, seat = 0): string[] => legalActions(t.sc.state, t.sc.lib, seat).filter((h: ActionHint) => h.action.t === 'cast').map((h) => h.label);

describe('aftermath (CR 702.127a)', () => {
  it('has the one half cast from hand, the other from the graveyard only, and exiles it then', () => {
    const t = playedWhole({ hands: [[two], []], libraries: [deck(), deck()] });
    const name = 'Test Ember // Test Ash';
    expect(labels(t)).toEqual(['Cast Test Ember']);
    t.cast(0, name, aimAt([1]));
    expect(t.life(1)).toBe(38);
    expect(t.names(t.sc.state.zones.graveyard[0] ?? [])).toEqual([name]);
    expect(labels(t)).toEqual(['Cast Test Ash']);
    const before = t.hand(0).length;
    t.cast(0, name, undefined, 'back');
    expect(t.hand(0).length).toBe(before + 2);
    expect(t.names(t.sc.state.zones.exile)).toEqual([name]);
  });
  it('is exiled when it is countered as well', () => {
    const no = readCard('Test No', 'Instant', '{U}', 'Counter target spell.');
    const t = playedWhole({ hands: [[], [no]], graveyards: [[two], []], libraries: [deck(), deck()] });
    const id = t.put(0, 'Test Ember // Test Ash', undefined, 'back');
    t.d.pass(0);
    t.cast(1, 'Test No', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    expect(t.names(t.sc.state.zones.exile)).toEqual(['Test Ember // Test Ash']);
    expect(t.hand(0).length).toBe(0);
  });
});

describe('mayhem with no cost (CR 702.187c)', () => {
  const works = readCard('Test Works', 'Land', '', '{T}: Add {U}.\nMayhem (You may play this card from your graveyard if you discarded it this turn. Timing rules still apply.)');
  const sift = readCard('Test Sift', 'Sorcery', '{R}', 'Discard a card.');
  const lands = (t: PlayTable): string[] => legalActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'playLand').map((h) => t.names([h.obj as string])[0] as string);
  it('lets the land be played from there on that turn only', () => {
    const t = playedWhole({ hands: [[sift, works], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Sift');
    expect(lands(t)).toEqual(['Test Works']);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Works'), face: 'front' });
    expect(t.names(t.sc.state.zones.battlefield)).toEqual(['Test Works']);
    const old = playedWhole({ graveyards: [[works], []], libraries: [deck(), deck()] });
    expect(lands(old)).toEqual([]);
  });
});
