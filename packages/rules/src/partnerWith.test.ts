// "Partner with <name>" also stands for a triggered ability (CR 702.124j): when the permanent
// enters, target player may search their library for the card of that name, reveal it, put it
// into their hand, then shuffle.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { aimAt, both, pick, playTable, say, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const reminder = '(When this creature enters, target player may put Pal Two into their hand from their library, then shuffle.)';
const one = () => written('Pal One', 'Legendary Creature — Boar', '{1}{G}', 'Partner with Pal Two ' + reminder, { pt: '2/2' });
const two = () => written('Pal Two', 'Legendary Creature — Rhino', '{1}{R}', 'Partner with Pal One', { pt: '3/3' });
const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
const deck = (who: string): CardSpec[] => [basic('Forest', who + ' Forest'), basic('Island', who + ' Island')];
const shuffles = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []));
const yesNo = (t: PlayTable) => t.asked.filter((p) => p.body.k === 'yesNo');

describe('"partner with": the search as it enters', () => {
  it('the targeted player is asked, finds the named card, takes it and shuffles', () => {
    const t = playTable({ players: 3, hands: [[one()], [], []], libraries: [deck('My'), [...deck('Their'), two()], deck('Third')] });
    const offered: string[] = [];
    const events = t.cast(0, 'Pal One', both(aimAt([1]), say(true), (p, tt) => { if (p.body.k === 'chooseObjects') offered.push(...tt.names(p.body.from)); return undefined; }, pick('Pal Two')));
    expect(yesNo(t).map((p) => p.seat)).toStrictEqual([1]);
    expect(offered).toStrictEqual(['Pal Two']);
    expect(t.sc.find('Pal Two').zone).toBe('hand');
    expect(shuffles(events)).toStrictEqual([1]);
  });

  it('declining: no search and no shuffle', () => {
    const t = playTable({ hands: [[one()], []], libraries: [[...deck('My'), two()], deck('Their')] });
    const events = t.cast(0, 'Pal One', both(aimAt([0]), say(false)));
    expect(t.sc.find('Pal Two').zone).toBe('library');
    expect(shuffles(events)).toStrictEqual([]);
  });

  it('the named card not in that library: nothing is found and it is shuffled', () => {
    const t = playTable({ hands: [[one()], []], libraries: [deck('My'), deck('Their')] });
    const events = t.cast(0, 'Pal One', both(aimAt([0]), say(true)));
    expect(t.hand(0)).toStrictEqual([]);
    expect(shuffles(events)).toStrictEqual([0]);
  });

  it('the source gone before the ability resolves: the search still happens', () => {
    const t = playTable({ hands: [[one(), snuff()], []], libraries: [[...deck('My'), two()], deck('Their')] });
    t.put(0, 'Pal One');
    // The creature spell resolves; its ability is then on the stack with its target.
    t.d.pass(t.sc.state.turn.priority!);
    t.d.pass(t.sc.state.turn.priority!);
    expect(t.sc.find('Pal One').zone).toBe('battlefield');
    const aim = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: aim.id, answer: { k: 'targets', chosen: [[{ player: 0 }]] } });
    const events = t.cast(0, 'Test Snuff', both(aimAt(['Pal One']), say(true), pick('Pal Two')));
    expect(t.sc.find('Pal One').zone).toBe('graveyard');
    expect(t.sc.find('Pal Two').zone).toBe('hand');
    expect(shuffles(events)).toStrictEqual([0]);
  });
});
