// "As ~ enters, put N +1/+1 counters on it for each Beast card you reveal in your hand" (CR 614.1c, 702.38a).
import { describe, expect, it } from 'vitest';
import { defKey } from './library.js';
import { viewFor } from './view.js';
import { countersOf, pick, playTable, readCard, readings, written } from './testing/play.js';

const being = (name: string, kind = 'Beast', text = '') => readCard('Test ' + name, 'Creature — ' + kind, '{1}', text, '2/2');

describe('cards revealed as it enters', () => {
  const growing = being('Alpha', 'Beast', 'Amplify 2 (As this creature enters, put two +1/+1 counters on it for each Beast card you reveal in your hand.)');
  it('two counters for each one shown, of its kind only', () => {
    const t = playTable({ hands: [[growing, being('Ox'), being('Elk'), being('Newt', 'Newt')], []] });
    const events = t.cast(0, 'Test Alpha', (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      expect([p.private, t.names(p.body.from).sort()]).toEqual([true, ['Test Elk', 'Test Ox']]);
      return pick('Test Elk')(p, t);
    });
    expect(countersOf(t, 'Test Alpha')).toBe(2);
    // The one shown is named to all, and the other is not spoken of; neither stays revealed (CR 701.20a).
    expect(events.flatMap((e) => (e.e.k === 'reveal' ? [[e.e.to, e.was?.shown]] : []))).toEqual([['all', [defKey(0, 'Test Elk')]]]);
    const seen = (seat: number | null): string[] => ['Test Ox', 'Test Elk', 'Test Newt'].filter((name) => JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat)).includes(name));
    expect([seen(0), seen(1), seen(null)]).toEqual([['Test Ox', 'Test Elk', 'Test Newt'], [], []]);
  });
  it('is asked whatever the hand holds, and never with an empty one', () => {
    for (const [hand, asks] of [[[being('Newt', 'Newt')], 1], [[], 0]] as const) {
      const t = playTable({ hands: [[growing, ...hand], []] });
      let n = 0;
      t.cast(0, 'Test Alpha', (p) => { if (p.body.k === 'chooseObjects') n++; return undefined; });
      expect([n, countersOf(t, 'Test Alpha')]).toEqual([asks, 0]);
    }
  });
  it('either of two kinds; any number of other artifact cards', () => {
    const flock = being('Flock', 'Bird', 'As ~ enters, put a +1/+1 counter on it for each Bird and/or Soldier card you reveal in your hand.');
    const t = playTable({ hands: [[flock, being('Wren', 'Bird'), being('Scout', 'Soldier'), being('Ox')], []] });
    t.cast(0, 'Test Flock', pick('Test Wren', 'Test Scout'));
    expect(countersOf(t, 'Test Flock')).toBe(2);
    const golem = readCard('Test Golem', 'Artifact Creature — Golem', '{1}', 'As ~ enters, you may reveal any number of other artifact cards from your hand. ~ enters with a +1/+1 counter on it for each card revealed this way.', '1/1');
    const u = playTable({ hands: [[golem, written('Test Relic', 'Artifact', '{1}', '')], []] });
    u.cast(0, 'Test Golem', pick('Test Relic'));
    expect(countersOf(u, 'Test Golem')).toBe(1);
  });
  it('is not read of cards elsewhere', () => {
    expect(readings(written('Test Odd', 'Creature — Ox', '{1}', 'As ~ enters, put a +1/+1 counter on it for each Beast card you reveal in your library.', { pt: '1/1' }))).toEqual(['none']);
  });
});
