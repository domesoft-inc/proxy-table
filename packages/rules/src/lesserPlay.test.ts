// "With lesser power", "with equal or lesser toughness", "with lesser mana value than the creature that died":
// than that of the one creature the event was about, as it last was on the battlefield (CR 608.2h).
import { describe, expect, it } from 'vitest';
import type { CardSpec } from './testing/scenario.js';
import { aimAt, playTable, read, readings, written } from './testing/play.js';
import { chars } from './characteristics.js';

const beast = (name: string, pt: string, cost = '{1}'): CardSpec => written(name, 'Creature — Bear', cost, '', { pt });
const end = written('End', 'Instant', '{0}', 'Destroy target creature.');
const names = (t: ReturnType<typeof playTable>, ids: readonly string[]): string[] => ids.map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();

describe('lesser than the creature that died', () => {
  it.each([
    ['return up to one other target creature card with lesser toughness from your graveyard to your hand.', ['Low']],
    ['return up to one other target creature card with equal or lesser toughness from your graveyard to your hand.', ['Even', 'Low']],
    ['mill two cards. Then return a creature card with lesser mana value than the creature that died from your graveyard to your hand.', ['Low', 'Milled']],
  ])('%s', (text, offered) => {
    const spec = written('Test Tree, Last', 'Creature — Treefolk', '{1}', 'Whenever Test Tree, Last or another creature you control dies, ' + text, { pt: '1/1' });
    const t = playTable({
      battlefield: [[read(spec), beast('Fallen', '2/3', '{3}')], []], hands: [[end], []],
      graveyards: [[beast('Low', '9/2', '{2}'), beast('Even', '1/3', '{3}'), beast('High', '1/4', '{4}')], []],
      libraries: [[beast('Milled', '1/1', '{1}'), beast('Milled High', '7/7', '{7}'), beast('Rest', '1/1')], []],
    });
    let asked: string[] = [];
    const fallen = t.sc.id('Fallen');
    t.cast(0, 'End', (p) => {
      const b = p.body;
      if (b.k === 'chooseObjects') asked = names(t, b.from);
      if (b.k !== 'targets') return undefined;
      const legal = b.legal.flat().flatMap((x) => ('obj' in x ? [x.obj] : []));
      if (legal.includes(fallen)) return aimAt(['Fallen'])(p, t);
      asked = names(t, legal);
      return undefined;
    });
    expect(asked).toStrictEqual(offered);
  });

  it('is judged by what the creature last was on the battlefield, not by the card it is now', () => {
    const spec = read(written('Test Tree', 'Creature — Treefolk', '{1}', 'Whenever another creature you control dies, return another target creature card with equal or lesser toughness from your graveyard to your hand.', { pt: '1/1' }));
    const t = playTable({ battlefield: [[spec, beast('Fallen', '2/3'), written('Test Banner', 'Enchantment', '{1}', 'Creatures you control get +1/+1.')], []], hands: [[end], []],
      graveyards: [[beast('High', '1/4'), beast('Higher', '1/5')], []] });
    t.cast(0, 'End', aimAt(['Fallen']));
    expect(names(t, t.hand(0))).toStrictEqual(['High']);
  });

  it('its own power, also after its name', () => {
    const spec = read(written('Shade, Test Steed', 'Legendary Creature — Horse', '{1}', 'Whenever Shade attacks, you may put a creature card with lesser power from your hand onto the battlefield tapped and attacking.', { pt: '3/3' }));
    expect(JSON.stringify(spec.extra)).toContain('"powerVs"');
  });

  it('an event about no single creature says nothing of whose', () => {
    for (const text of ['Whenever you gain life, return target creature card with lesser power from your graveyard to your hand.', 'Whenever one or more creatures you control die, return target creature card with lesser power from your graveyard to your hand.']) {
      expect(readings(written('Test Tree', 'Creature — Treefolk', '{1}', text, { pt: '1/1' }))).not.toContain('understood');
    }
  });
});
