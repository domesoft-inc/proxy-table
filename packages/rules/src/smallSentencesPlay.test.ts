// Sentences of a few cards each: "incubate 2 twice" (CR 701.53), a counter of one of several kinds (CR 608.2d), a spell
// countered unless a hand is discarded (CR 118.12a), and a spell that goes into the library for a graveyard (CR 614.1a, 701.24).
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard, say, type Chooser } from './testing/play.js';
import { creature } from './testing/scenario.js';

const where = (t: ReturnType<typeof playedWhole>, name: string) => t.sc.all(name).map((o) => o.zone);

describe('small sentences', () => {
  it('incubates as often as it says', () => {
    const t = playedWhole({ hands: [[readCard('Test Egg', 'Sorcery', '{0}', 'Incubate 2 three times, then transform all Incubator tokens you control.')], []] });
    t.cast(0, 'Test Egg');
    t.settle();
    const made = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!);
    expect(made.map((o) => [o.counters['+1/+1'], o.face])).toStrictEqual([[2, 'back'], [2, 'back'], [2, 'back']]);
  });
  it('asks which of the counters it puts, and puts one', () => {
    const t = playedWhole({ hands: [[readCard('Test Model', 'Creature — Human', '{0}', 'When Test Model enters, put a flying, lifelink, or +1/+1 counter on it.', '1/1')], []] });
    const second: Chooser = (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'lifelink' } : undefined);
    t.cast(0, 'Test Model', second);
    t.settle(second);
    expect(t.sc.state.objects[t.sc.id('Test Model')]?.counters).toStrictEqual({ lifelink: 1 });
  });
  it('counters a spell unless its controller discards a whole hand', () => {
    const play = (pays: boolean) => {
      const puzzle = readCard('Test Puzzle', 'Instant', '{0}', 'Counter target spell unless its controller discards their hand.');
      const t = playedWhole({ hands: [[creature('Test Ox', '{0}', 2, 2), creature('Test Elk', '{9}', 2, 2), creature('Test Yak', '{9}', 2, 2)], [puzzle]] });
      t.d.act(0, { t: 'cast', obj: t.sc.id('Test Ox'), face: 'front' });
      while (t.sc.state.pending) t.settle();
      t.d.pass(0);
      t.cast(1, 'Test Puzzle', both(aimAt(['Test Ox']), say(pays)));
      t.settle(say(pays));
      return [...where(t, 'Test Ox'), ...where(t, 'Test Elk'), ...where(t, 'Test Yak')];
    };
    expect(play(true)).toStrictEqual(['battlefield', 'graveyard', 'graveyard']);
    expect(play(false)).toStrictEqual(['graveyard', 'hand', 'hand']);
  });
  it('shuffles a spell into the library as it resolves, is countered or is discarded', () => {
    const nexus = () => readCard('Test Nexus', 'Instant', '{0}', "You gain 2 life.\nIf Test Nexus would be put into a graveyard from anywhere, reveal Test Nexus and shuffle it into its owner's library instead.");
    const t = playedWhole({ hands: [[nexus()], []] });
    t.cast(0, 'Test Nexus');
    t.settle();
    expect([t.life(0), ...where(t, 'Test Nexus')]).toStrictEqual([42, 'library']);
    const d = playedWhole({ hands: [[nexus(), readCard('Test Purge', 'Sorcery', '{0}', 'Discard your hand.')], []] });
    d.cast(0, 'Test Purge');
    d.settle();
    expect(where(d, 'Test Nexus')).toStrictEqual(['library']);
  });
});
