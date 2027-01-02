// "Whenever the chosen player casts a spell": the player chosen as the source entered (CR 607.2d, 614.12).
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { countersOf, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const EACH = 'Whenever the chosen player casts a spell, put a charge counter on Test Watcher.';
const watcher = readCard('Test Watcher', 'Artifact', '{1}', 'As Test Watcher enters, choose a player.\n' + EACH);
const gain = (name: string): ReturnType<typeof readCard> => readCard(name, 'Instant', '{W}', 'You gain 1 life.');
const choose = (seat: number): Chooser => (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);

describe('the chosen player of an event', () => {
  it('is said, and is nobody on a card that chooses none', () => {
    expect(explainAbility(watcher.extra[1] as (typeof watcher.extra)[number])).toBe('Whenever the chosen player casts a spell, put a charge counter on ~.');
    expect(readings(written('Test Card', 'Artifact', '{1}', EACH.replace('Test Watcher', 'Test Card')))).toStrictEqual(['partial']);
  });
  it('is that one and no other', () => {
    const t = playTable({ players: 3, hands: [[watcher, gain('Test Mine')], [gain('Test First')], [gain('Test Second')]] });
    t.cast(0, 'Test Watcher', choose(1));
    const counters = (): number => countersOf(t, 'Test Watcher', 'charge');
    t.cast(0, 'Test Mine');
    expect(counters()).toBe(0);
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Test First');
    expect(counters()).toBe(1);
    t.d.act(0, { t: 'pass' });
    t.d.act(1, { t: 'pass' });
    t.cast(2, 'Test Second');
    expect([t.life(2), counters()]).toEqual([41, 1]);
  });
});
