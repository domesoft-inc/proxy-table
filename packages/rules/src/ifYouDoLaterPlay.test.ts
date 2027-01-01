// "If you do, ... at the beginning of the next end step" (CR 603.7, 608.2c): what was done is known now, the
// instruction waits; and what is said after the wait of the permanent that comes back then (CR 400.7).
import { describe, expect, it } from 'vitest';
import { countNamed, fight, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { hasKeyword } from './state.js';

const bear = (name: string, text = '', pt = '2/2'): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{G}', text, pt);
const charm = (text: string): ReturnType<typeof readCard> => readCard('Test Charm', 'Sorcery', '{G}', text);
/** To the next turn, everybody taking their default. */
const endTurn = (t: PlayTable): void => { const n = t.sc.state.turn.number; t.d.run((s) => s.turn.number > n); };
const RUSH = 'When Test Bear enters, you may have it get +4/+0 until end of turn. If you do, sacrifice it at the beginning of the next end step.';

describe('the instruction waits', () => {
  it('sacrificed at the end step, not before', () => {
    const t = playTable({ hands: [[bear('Test Bear', RUSH)], []] });
    t.cast(0, 'Test Bear', say(true));
    expect(countNamed(t, 'Test Bear')).toBe(1);
    endTurn(t);
    expect(countNamed(t, 'Test Bear')).toBe(0);
  });
  it('and not at all when it was not done', () => {
    const t = playTable({ hands: [[bear('Test Bear', RUSH)], []] });
    t.cast(0, 'Test Bear', say(false));
    endTurn(t);
    expect(countNamed(t, 'Test Bear')).toBe(1);
  });
  it('comes back with haste: said of what returns, not of the card in exile', () => {
    for (const text of ['Exile target creature. Return it to the battlefield under its owner\'s control at the beginning of the next end step. It gains haste.', 'You may exile target creature. If you do, return that card to the battlefield under its owner\'s control at the beginning of the next end step. It gains haste.']) {
      const t = playTable({ hands: [[charm(text)], []], battlefield: [[bear('Test Bear')], []] });
      t.cast(0, 'Test Charm', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
      expect(countNamed(t, 'Test Bear')).toBe(0);
      endTurn(t);
      expect(countNamed(t, 'Test Bear')).toBe(1);
      expect(hasKeyword(chars(t.sc.state, t.sc.lib, t.sc.find('Test Bear').id), 'haste')).toBe(true);
    }
  });
  it('a payment asked for at that time, and what happens without it', () => {
    const text = 'Exile target creature. At the beginning of the next end step, you may pay {1}. If you don\'t, return that card to the battlefield under its owner\'s control.';
    const t = playTable({ hands: [[charm(text)], []], battlefield: [[bear('Test Bear'), basic('Forest')], []] });
    t.cast(0, 'Test Charm');
    expect(countNamed(t, 'Test Bear')).toBe(0);
    endTurn(t);
    expect(countNamed(t, 'Test Bear')).toBe(1);
  });
  it('a copy made later', () => {
    const t = playTable({ battlefield: [[bear('Test Bear', 'Whenever Test Bear attacks, you may gain 1 life. If you do, create a 1/1 green Saproling creature token at the beginning of the next end step.')], []] });
    fight(t, [['Test Bear', 1]], [], say(true));
    expect([t.life(0), countNamed(t, 'Saproling')]).toStrictEqual([41, 0]);
    endTurn(t);
    expect(countNamed(t, 'Saproling')).toBe(1);
  });
});

describe('left by hand', () => {
  it('two instructions joined by "and", of which the last or both might wait', () => {
    expect(readings(written('Test Card', 'Creature — Bear', '{1}', 'Whenever Test Card attacks, you may draw a card. If you do, draw a card and lose 1 life at the beginning of the next end step.', { pt: '2/2' }))).not.toContain('understood');
  });
});
