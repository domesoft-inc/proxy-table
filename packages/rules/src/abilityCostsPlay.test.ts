import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import { aimAt, playTable, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { Seat } from './state.js';

const lord = (text: string) => { const c = written('Test Warden', 'Creature — Cat', '{W}', text, { pt: '2/2' }); expect(readings(c)).toEqual(['understood']); return c; };
const well = written('Test Well', 'Artifact', '{2}', '{2}: You gain 1 life.');
const free = written('Test Fount', 'Artifact', '{2}', '{T}: You gain 1 life.');
const dart = written('Test Dart', 'Artifact', '{2}', '{1}: Test Dart deals 1 damage to target creature.');
const mill = written('Test Mill', 'Artifact', '{2}', '{1}, {T}: Add {G}{G}.');
const ox = written('Test Ox', 'Creature — Ox', '{G}', '', { pt: '4/4' });
const page = written('Test Page', 'Sorcery', '{G}', 'Cycling {2}');

const act = (t: PlayTable, seat: Seat, name: string) => legalActions(t.sc.state, t.sc.lib, seat).find((h) => h.action.t === 'activate' && h.action.obj === t.sc.id(name))?.action;
/** How much of its pool a seat spends on that ability; null when it is not offered. */
const spends = (t: PlayTable, seat: Seat, name: string, on?: string): number | null => {
  const a = act(t, seat, name);
  if (a?.t !== 'activate') return null;
  const pool = () => t.sc.state.players[seat]!.pool.length;
  const before = pool();
  t.activate(seat, name, a.ability, on === undefined ? undefined : aimAt([on]));
  return before - pool();
};

describe('what abilities cost (CR 601.2f, 602.2b)', () => {
  it('more for everybody, and an ability that costs no mana then does; mana abilities as printed', () => {
    const tax = lord("Activated abilities cost {2} more to activate unless they're mana abilities.");
    const t = playTable({ battlefield: [[tax, well, free, mill], []], pools: ['CCCCCCCC', ''] });
    expect([spends(t, 0, 'Test Well'), spends(t, 0, 'Test Fount')]).toEqual([4, 2]);
    expect(t.life(0)).toBe(42);
    const u = playTable({ battlefield: [[tax, free], []], pools: ['C', ''] });
    expect(spends(u, 0, 'Test Fount')).toBeNull();
  });

  it('more for opponents by what they target, and not for its controller', () => {
    const board = (first: Seat) => playTable({ turn: { active: 0, priority: first }, battlefield: [[lord('Abilities your opponents activate that target a Cat you control cost {2} more to activate.'), dart, ox], [written('Test Spear', 'Artifact', '{2}', '{1}: Test Spear deals 1 damage to target creature.')]], pools: ['CCCCC', 'CCCCC'] });
    expect([spends(board(1), 1, 'Test Spear', 'Test Ox'), spends(board(1), 1, 'Test Spear', 'Test Warden')]).toEqual([1, 3]);
    expect(spends(board(0), 0, 'Test Dart', 'Test Ox')).toBe(1);
  });

  it('less for cycling, and only for that', () => {
    const t = playTable({ hands: [[page], []], battlefield: [[lord('Cycling abilities you activate cost {1} less to activate.'), well], []], libraries: [[ox], []], pools: ['CCC', ''] });
    expect([spends(t, 0, 'Test Page'), spends(t, 0, 'Test Well')]).toEqual([1, 2]);
  });

  it('less for ninjutsu, exhaust and equip abilities, each apart (CR 702.49, 702.177, 702.6)', () => {
    const drill = written('Test Drill', 'Artifact', '{1}', 'Exhaust — {3}: You gain 1 life.');
    const hoop = written('Test Hoop', 'Artifact — Equipment', '{1}', 'Equip {3}');
    const run = (text: string) => {
      const t = playTable({ battlefield: [[lord(text), drill, hoop], []], pools: ['CCCCCCCC', ''] });
      return [spends(t, 0, 'Test Drill'), spends(t, 0, 'Test Hoop', 'Test Warden')];
    };
    expect(run('Exhaust abilities of other permanents you control cost {2} less to activate.')).toEqual([1, 3]);
    expect(run('Equip abilities you activate of other Equipment cost {1} less to activate.')).toEqual([3, 2]);
    expect(run('Ninjutsu abilities you activate cost {1} less to activate.')).toEqual([3, 3]);
  });

  it('for the permanent an Aura is on, never below one mana', () => {
    const aura = written('Test Rune', 'Enchantment — Aura', '{0}', "Enchant artifact\nEnchanted artifact's activated abilities cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana.");
    expect(readings(aura)).not.toContain('none');
    const t = playTable({ hands: [[aura], []], battlefield: [[well, written('Test Spring', 'Artifact', '{2}', '{2}: You gain 1 life.')], []], pools: ['CCCCC', ''] });
    t.cast(0, 'Test Rune', aimAt(['Test Well']));
    expect([spends(t, 0, 'Test Well'), spends(t, 0, 'Test Spring')]).toEqual([1, 2]);
  });

  it('what is said before two statics holds for both (CR 611.3a)', () => {
    const taker = written('Test Taker', 'Creature — Cat', '{W}', "During your turn, spells your opponents cast cost {1} more to cast and abilities your opponents activate cost {1} more to activate unless they're mana abilities.", { pt: '2/2' });
    expect(readings(taker)).toEqual(['understood', 'understood']);
    // It is the first player's turn: the tax counts only when that player has it.
    const mine = playTable({ turn: { active: 0, priority: 1 }, battlefield: [[taker], [well]], pools: ['', 'CCCCC'] });
    const theirs = playTable({ battlefield: [[well], [taker]], pools: ['CCCCC', ''] });
    expect([spends(mine, 1, 'Test Well'), spends(theirs, 0, 'Test Well')]).toEqual([3, 2]);
  });

  it('leaves by hand what would make mana abilities dearer, or everybody\'s cheaper', () => {
    for (const text of ['Activated abilities of white enchantments cost {3} more to activate.', 'Activated abilities cost {2} less to activate.', 'Cycling abilities you activate cost {W} less to activate.'])
      expect(readings(written('Test Warden', 'Creature — Cat', '{W}', text, { pt: '2/2' }))).toContain('none');
  });
});

describe('either of two things', () => {
  const cat = (text: string) => { const c = written('Test Warden', 'Creature — Cat', '{W}', text, { pt: '2/2' }); expect(readings(c)).not.toContain('none'); return c; };

  it('historic spells cost less: artifacts, legendaries and Sagas (CR 700.6)', () => {
    const rest = (type: string) => {
      const t = playTable({ hands: [[written('Test Thing', type, '{2}', '', type.includes('Creature') ? { pt: '1/1' } : {})], []], battlefield: [[cat('Historic spells you cast cost {1} less to cast.')], []], pools: ['CC', ''] });
      t.cast(0, 'Test Thing');
      return t.sc.state.players[0]!.pool.length;
    };
    expect([rest('Artifact'), rest('Legendary Creature — Ox'), rest('Creature — Ox')]).toEqual([1, 1, 0]);
  });

  it('affinity for what is said, without reminder text (CR 702.41a)', () => {
    const t = playTable({ hands: [[written('Test Thing', 'Sorcery', '{3}', 'Affinity for artifact creatures\nYou gain 1 life.')], []], battlefield: [[well, written('Test Golem', 'Artifact Creature — Golem', '{1}', '', { pt: '1/1' })], []], pools: ['CCC', ''] });
    t.cast(0, 'Test Thing');
    expect(t.sc.state.players[0]!.pool.length).toBe(1);
  });

  it('enchanted or equipped creatures (CR 301.5, 303.4)', () => {
    const hoop = written('Test Hoop', 'Artifact — Equipment', '{1}', 'Equip {1}');
    const veil = written('Test Veil', 'Enchantment — Aura', '{0}', 'Enchant creature');
    const t = playTable({ hands: [[veil], []], battlefield: [[cat('Creatures you control that are enchanted or equipped get +1/+1.'), hoop, ox, well, written('Test Imp', 'Creature — Imp', '{1}', '', { pt: '1/1' })], []], pools: ['CCCC', ''] });
    t.cast(0, 'Test Veil', aimAt(['Test Imp']));
    spends(t, 0, 'Test Hoop', 'Test Ox');
    const size = (n: string) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power;
    expect([size('Test Imp'), size('Test Ox'), size('Test Warden')]).toEqual([2, 5, 2]);
  });
});
