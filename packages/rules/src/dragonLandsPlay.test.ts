// Lands with a restricted mana ability and a card back from the graveyard, from invented card text:
// "Spend this mana only to cast a Dragon spell or an Omen spell" (CR 106.6) and "Return target
// Dragon creature card or Ugin planeswalker card from your graveyard to your hand" (CR 115.1).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { legalActions } from './engine.js';
import type { Seat } from './state.js';
import { aimAt, playTable, written, type PlayTable } from './testing/play.js';
import { type CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const read = (name: string, type: string, cost: string, text: string): CardSpec => {
  const card = written(name, type, cost, text);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name + ': ' + text).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const offered = (t: PlayTable, seat: Seat, name: string): boolean =>
  legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));

describe('"Spend this mana only to cast a Dragon spell or an Omen spell." (CR 106.6)', () => {
  const eye = read('Storm Eye', 'Land', '', '{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a Dragon spell or an Omen spell.');
  const whelp = written('Test Whelp', 'Creature — Dragon', '{R}', '', { pt: '1/1' });
  const sign = written('Test Sign', 'Sorcery — Omen', '{R}', 'Draw a card.');
  const ogre = written('Test Ogre', 'Creature — Ogre', '{R}', '', { pt: '2/2' });

  it('says the restriction back, for either kind of spell', () => {
    expect(eye.extra[1]).toMatchObject({ mana: true, effect: { steps: [{ op: 'addMana', choices: 'anyColor', restriction: { k: 'spells', filter: { subtypes: ['Dragon', 'Omen'] } } }] } });
    expect(explainAbility(eye.extra[1]!)).toBe('{T}: Add one mana of any color. Spend this mana only to cast Dragon or Omen spells.');
  });

  it('the coloured mana pays for a Dragon spell and for an Omen spell, and for nothing else', () => {
    const t = playTable({ pools: ['', ''], hands: [[whelp, sign, ogre], []], battlefield: [[eye], []] });
    expect([offered(t, 0, 'Test Whelp'), offered(t, 0, 'Test Sign'), offered(t, 0, 'Test Ogre')]).toStrictEqual([true, true, false]);
    t.cast(0, 'Test Whelp');
    expect(t.sc.find('Test Whelp').zone).toBe('battlefield');
    expect(t.sc.find('Storm Eye').status.tapped).toBe(true);
  });

  it('the other way: an Omen spell is paid for with it', () => {
    const t = playTable({ pools: ['', ''], hands: [[sign], []], battlefield: [[eye], []], libraries: [[ogre], []] });
    t.cast(0, 'Test Sign');
    expect(t.sc.find('Test Sign').zone).toBe('graveyard');
    expect(t.sc.find('Test Ogre').zone).toBe('hand');
  });
});

describe('"Return target Dragon creature card or Ugin planeswalker card from your graveyard to your hand." (CR 115.1)', () => {
  const haven = read('Spirit Refuge', 'Land', '', '{T}: Add {C}.\n{2}, {T}, Sacrifice this land: Return target Dragon creature card or Ugin planeswalker card from your graveyard to your hand.');
  const whelp = written('Test Whelp', 'Creature — Dragon', '{R}', '', { pt: '1/1' });
  const sage = written('Test Sage', 'Legendary Planeswalker — Ugin', '{4}', '', { loyalty: '4' });
  const ogre = written('Test Ogre', 'Creature — Ogre', '{R}', '', { pt: '2/2' });
  const banner = written('Test Banner', 'Kindred Enchantment — Dragon', '{2}', '');
  const other = written('Test Walker', 'Legendary Planeswalker — Elspeth', '{4}', '', { loyalty: '4' });
  const table = () => playTable({ battlefield: [[haven], []], graveyards: [[whelp, sage, ogre, banner, other], [written('Their Whelp', 'Creature — Dragon', '{R}', '', { pt: '1/1' })]] });

  it('only those two kinds of card in your own graveyard can be the target', () => {
    const t = table();
    let legal: string[] = [];
    t.activate(0, 'Spirit Refuge', 1, (p, tt) => {
      if (p.body.k === 'targets') legal = tt.names(p.body.legal[0]!.map((x) => ('obj' in x ? x.obj : ''))).sort();
      return aimAt(['Test Whelp'])(p, tt);
    });
    expect(legal).toStrictEqual(['Test Sage', 'Test Whelp']);
    expect(t.sc.find('Test Whelp').zone).toBe('hand');
    expect(t.sc.find('Spirit Refuge').zone).toBe('graveyard');
  });

  it('the other way: the planeswalker card comes back', () => {
    const t = table();
    t.activate(0, 'Spirit Refuge', 1, aimAt(['Test Sage']));
    expect([t.sc.find('Test Sage').zone, t.sc.find('Test Whelp').zone]).toStrictEqual(['hand', 'graveyard']);
  });
});
