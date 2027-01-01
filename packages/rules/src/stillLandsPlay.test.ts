// "They become 5/5 Elemental creatures. They're still lands." (CR 205.1b) of what the sentence before was about.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, playedWhole, readCard, written } from './testing/play.js';
import { creature } from './testing/scenario.js';

const land = (name: string) => readCard(name, 'Basic Land \u{2014} Forest', '', '');
const play = (text: string, choose?: Chooser) => {
  const t = playedWhole({ hands: [[readCard('Test Word', 'Sorcery', '{0}', text)], []], battlefield: [[land('Glade A'), land('Glade B'), land('Glade C'), creature('Ox A', '{1}', 2, 2)], []], libraries: [[land('Deep A'), land('Deep B')], []] });
  t.cast(0, 'Test Word', choose);
  return t;
};
const shape = (t: PlayTable, name: string) => { const c = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [c.types.includes('land'), c.types.includes('creature'), c.power ?? 0]; };

describe("they're still lands", () => {
  it.each(['They', 'Those lands'])('%s: the two that were untapped, and no other', (they) => {
    const t = play("Untap up to two target lands you control. " + they + " become 5/5 Elemental creatures with haste until end of turn. They're still lands.", aimAt(['Glade A', 'Glade B']));
    expect(['Glade A', 'Glade B', 'Glade C'].map((n) => shape(t, n))).toStrictEqual([[true, true, 5], [true, true, 5], [true, false, 0]]);
  });
  const found = "Search your library for any number of basic land cards, put them onto the battlefield, then shuffle. Those lands become 4/4 Elemental creatures with trample. They're still lands.";
  const take = (n: number): Chooser => (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, n) } : undefined);
  it('those found, and no land that was there before', () => {
    const t = play(found, take(2));
    expect(['Deep A', 'Deep B', 'Glade A'].map((n) => shape(t, n))).toStrictEqual([[true, true, 4], [true, true, 4], [true, false, 0]]);
  });
  it('with none found nothing becomes anything', () => {
    const t = play(found, take(0));
    expect([shape(t, 'Glade A'), shape(t, 'Ox A')]).toStrictEqual([[true, false, 0], [false, true, 2]]);
  });
  it('"they" that are somebody stay unread', () => {
    expect(written('Test Word', 'Sorcery', '{0}', "Target player gains 2 life. They become 5/5 Elemental creatures. They're still lands.").extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});
