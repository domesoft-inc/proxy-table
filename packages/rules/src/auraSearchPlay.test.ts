import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const fox = written('Fox', 'Creature — Fox', '{W}', "Whenever an Aura you control enters, if you cast it, you may search your library for an Aura card with mana value less than or equal to that Aura and with a different name than each Aura you control, put that card onto the battlefield attached to this creature, then shuffle.", { pt: '2/2' });
const aura = (tag: string, cost: string) => written(tag, 'Enchantment — Aura', cost, 'Enchant creature');

describe('a cheaper Aura for the one cast', () => {
  it('fetches another name and attaches it to the source', () => {
    const t = playTable({ hands: [[aura('Big', '{2}{W}')], []], battlefield: [[fox], []], libraries: [[aura('Huge', '{5}{W}'), aura('Other', '{4}{W}'), aura('Small', '{W}')], []] });
    let offered: string[] = [];
    t.cast(0, 'Big', (p) => {
      if (p.body.k === 'targets') return { k: 'targets', chosen: [[{ obj: t.sc.id('Fox') }]] };
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
      if (p.body.k === 'chooseObjects') { offered = t.names(p.body.from); return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) }; }
      return undefined;
    });
    expect(offered).toEqual(['Small']);
    expect(t.sc.find('Small').attachedTo).toEqual({ obj: t.sc.id('Fox') });
  });
});
