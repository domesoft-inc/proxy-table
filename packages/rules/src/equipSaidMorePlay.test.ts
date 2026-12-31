import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import { aimAt, playTable, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const gear = (name: string, text: string) => written(name, 'Artifact — Equipment', '{1}', text);
const rock = gear('Test Hoop', 'Equip {1}');
const ox = written('Test Ox', 'Creature — Ox', '{G}{W}', '', { pt: '4/4' });
const imp = written('Test Imp', 'Creature — Imp', '{1}', '', { pt: '1/1' });
const offers = (t: PlayTable, name: string): number => legalActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'activate' && h.action.obj === t.sc.id(name)).length;
const equip = (t: PlayTable, name: string, on: string): void => {
  const act = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && h.action.obj === t.sc.id(name))?.action;
  t.activate(0, name, act?.t === 'activate' ? act.ability : -1, aimAt([on]));
};
const size = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };

describe('equip with more said of it (CR 702.6a, 602.2b)', () => {
  /** What is left of five mana after equipping that creature. */
  const left = (text: string, on: string, others: ReturnType<typeof gear>[] = []) => {
    const card = gear('Test Blade', text);
    expect(readings(card)).toEqual(['understood']);
    const t = playTable({ battlefield: [[card, ox, imp, ...others], []], pools: ['CCCCC', ''] });
    equip(t, 'Test Blade', on);
    expect(t.sc.find('Test Blade').attachedTo).toEqual({ obj: t.sc.id(on) });
    return t.sc.state.players[0]!.pool.length;
  };

  it('costs less for each, or if', () => {
    const each = 'Equip {3}. This ability costs {1} less to activate for each other Equipment you control.';
    expect([left(each, 'Test Ox'), left(each, 'Test Ox', [rock])]).toEqual([2, 3]);
    expect(left('Equip {2}. This ability costs {2} less to activate if you have one or fewer cards in hand.', 'Test Ox')).toBe(5);
  });

  it('costs less by the creature it targets (CR 601.2f)', () => {
    const by = (text: string) => [left(text, 'Test Ox'), left(text, 'Test Imp')];
    expect(by('Equip {5}. This ability costs {X} less to activate, where X is the power of the creature it targets.')).toEqual([4, 1]);
    expect(by('Equip {4}. This ability costs {1} less to activate for each color of the creature it targets.')).toEqual([3, 1]);
    expect(by('Equip {3}. This ability costs {2} less to activate if it targets a colorless creature.')).toEqual([2, 4]);
  });

  it('is offered when only the best target makes it payable', () => {
    const blade = gear('Test Blade', 'Equip {5}. This ability costs {X} less to activate, where X is the power of the creature it targets.');
    const at = (who: typeof ox) => offers(playTable({ battlefield: [[blade, who], []], pools: ['C', ''] }), 'Test Blade');
    expect([at(ox), at(imp)]).toEqual([1, 0]);
  });

  it('only once each turn (CR 602.5b)', () => {
    const t = playTable({ battlefield: [[gear('Test Blade', 'Equip {0}. Activate only once each turn.'), ox, imp], []] });
    equip(t, 'Test Blade', 'Test Ox');
    expect([t.sc.find('Test Blade').attachedTo, offers(t, 'Test Blade')]).toEqual([{ obj: t.sc.id('Test Ox') }, 0]);
  });

  it('for either of two costs', () => {
    const card = gear('Test Blade', 'Equip {2} or {B}');
    expect(readings(card)).toEqual(['understood', 'understood']);
    const at = (pool: string) => offers(playTable({ battlefield: [[card, ox], []], pools: [pool, ''] }), 'Test Blade');
    expect([at('B'), at('CC'), at('C')]).toEqual([1, 1, 0]);
  });

  it('leaves what it cannot read by hand', () => {
    for (const text of ['Equip {3}. This ability costs {2} less to activate if it targets two creatures.', 'Equip {3}. This ability costs {1} less to activate for each friend of the creature it targets.', 'Equip {3}. Draw a card.'])
      expect(readings(gear('Test Blade', text))).toContain('none');
  });
});

describe('equipped creatures in general (CR 301.5)', () => {
  it('each creature with an Equipment on it, not only the one the source is on', () => {
    const lord = written('Test Smith', 'Creature — Cat', '{W}', 'Equipped creatures you control get +1/+1.', { pt: '2/2' });
    expect(readings(lord)).toEqual(['understood']);
    const t = playTable({ battlefield: [[lord, rock, ox, imp], []], pools: ['CC', ''] });
    equip(t, 'Test Hoop', 'Test Ox');
    expect([size(t, 'Test Ox'), size(t, 'Test Imp'), size(t, 'Test Smith')]).toEqual([[5, 5], [1, 1], [2, 2]]);
  });

  it('"equipped creature" alone is still the one it is attached to', () => {
    const t = playTable({ battlefield: [[gear('Test Blade', 'Equipped creature gets +2/+0.\nEquip {1}'), rock, ox, imp], []], pools: ['CC', ''] });
    equip(t, 'Test Hoop', 'Test Imp');
    equip(t, 'Test Blade', 'Test Ox');
    expect([size(t, 'Test Ox'), size(t, 'Test Imp')]).toEqual([[6, 4], [1, 1]]);
  });
});
