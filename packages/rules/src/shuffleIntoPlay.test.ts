// "The owner of target permanent shuffles it into their library, then reveals the top card of
// their library. If it's a permanent card, they put it onto the battlefield." (CR 701.24, 701.20,
// 110.4, 111.7, 608.2b): the owner, not the controller, shuffles and reveals; a permanent card
// enters under that owner's control; any other card stays on top; a token's owner still shuffles.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, written, type PlayTable } from './testing/play.js';
import { placed, token, type CardSpec } from './testing/scenario.js';

const warp = () => written('Test Warp', 'Instant', '{2}{R}', "The owner of target permanent shuffles it into their library, then reveals the top card of their library. If it's a permanent card, they put it onto the battlefield.");
const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
const bear = () => written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const relics = (who: string): CardSpec[] => [1, 2, 3, 4].map((i) => written(who + ' Relic ' + i, 'Artifact', '{9}', ''));
const spells = (who: string): CardSpec[] => [1, 2, 3, 4].map((i) => written(who + ' Lesson ' + i, 'Sorcery', '{9}', 'Draw a card.'));
const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));
const of = (t: PlayTable, seat: number, zone: string): string[] => t.names(Object.values(t.sc.state.objects).filter((o) => o.zone === zone && (zone === 'battlefield' ? o.controller : o.owner) === seat).map((o) => o.id)).sort();

describe('"the owner of target permanent shuffles it into their library, then reveals the top card ... if it is a permanent card, they put it onto the battlefield"', () => {
  it('reads whole', () => {
    const a = warp().extra[0]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe("The owner of target permanent shuffles it into their library. Its owner reveals the top card of their library. If it's a permanent card, return it to the battlefield under its owner's control.");
  });

  it("the permanent is shuffled into its owner's library and the permanent card revealed from the top enters under that owner's control", () => {
    const t = playTable({ hands: [[warp()], []], battlefield: [[], [bear()]], libraries: [spells('My'), relics('Their')] });
    const events = t.cast(0, 'Test Warp', aimAt(['Test Bear']));
    expect(shuffles(events)).toStrictEqual([1]);
    // Five permanent cards were in that library: one of them, perhaps the Bear itself, is now on the battlefield.
    const there = of(t, 1, 'battlefield');
    expect(there).toHaveLength(1);
    expect(of(t, 1, 'library')).toHaveLength(4);
    expect([...there, ...of(t, 1, 'library')].sort()).toStrictEqual(['Test Bear', 'Their Relic 1', 'Their Relic 2', 'Their Relic 3', 'Their Relic 4']);
    expect(events.some((e) => e.e.k === 'reveal' && e.vis === 'public')).toBe(true);
    expect(of(t, 0, 'battlefield')).toStrictEqual([]);
  });

  it('a token: its owner still shuffles and reveals; a card that is no permanent card stays on top of the library', () => {
    const t = playTable({ hands: [[warp()], []], battlefield: [[], [token('Test Spirit', 1, 1)]], libraries: [relics('My'), spells('Their')] });
    const events = t.cast(0, 'Test Warp', aimAt(['Test Spirit']));
    expect(shuffles(events)).toStrictEqual([1]);
    expect(of(t, 1, 'battlefield')).toStrictEqual([]);
    expect(of(t, 1, 'library')).toHaveLength(4);
    expect(of(t, 1, 'graveyard')).toStrictEqual([]);
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
  });

  it("a permanent controlled by another player than its owner: the owner's library, and the card found is the owner's", () => {
    // Seat 1 controls a Bear that seat 0 owns.
    const t = playTable({ hands: [[warp()], []], battlefield: [[placed(bear(), { controller: 1 })], []], libraries: [relics('My'), spells('Their')] });
    const events = t.cast(0, 'Test Warp', aimAt(['Test Bear']));
    expect(shuffles(events)).toStrictEqual([0]);
    expect(of(t, 0, 'battlefield')).toHaveLength(1);
    expect(of(t, 1, 'battlefield')).toStrictEqual([]);
    expect(of(t, 1, 'library')).toHaveLength(4);
  });

  it('the target gone before it resolves: nobody shuffles and nothing is revealed', () => {
    const t = playTable({ hands: [[warp(), snuff()], []], battlefield: [[], [bear()]], libraries: [spells('My'), relics('Their')] });
    t.put(0, 'Test Warp', aimAt(['Test Bear']));
    const events = t.cast(0, 'Test Snuff', aimAt(['Test Bear']));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(shuffles(events)).toStrictEqual([]);
    expect(of(t, 1, 'battlefield')).toStrictEqual([]);
  });
});
