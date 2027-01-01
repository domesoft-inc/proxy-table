// "Those tokens" with nothing behind the words (CR 608.2c): not read, whatever "it" would be.
import { describe, expect, it } from 'vitest';
import { countNamed, playTable, readCard, written, type PlayTable } from '../testing/play.js';
import { basic, creature } from '../testing/scenario.js';
import { chars } from '../characteristics.js';

const conf = (type: string, text: string): string[] => written('Test Probe', type, '{1}', text, type === 'Creature' ? { pt: '1/1' } : {}).extra.map((a) => a.conf);
const hasty = (t: PlayTable, id: string): boolean => chars(t.sc.state, t.sc.lib, id as never).keywords.includes('haste');

describe('"those ..." means what the ability spoke of before', () => {
  it.each([
    ['Sorcery', 'Draw a card. Those tokens gain haste until end of turn.'],
    ['Sorcery', 'Draw a card. Those creatures gain haste until end of turn.'],
    ['Sorcery', 'Those creatures gain haste until end of turn.'],
    ['Sorcery', 'Untap those creatures.'],
    ['Creature', '{2}: Those creatures get +1/+1 until end of turn.'],
    ['Creature', '{2}, Sacrifice this creature: Those creatures get +1/+1 until end of turn.'],
    ['Creature', 'When ~ enters, those tokens gain flying until end of turn.'],
    ['Creature', 'When ~ enters, you gain 3 life. Those creatures can\'t block this turn.'],
    ['Sorcery', 'Untap all creatures you control. Those tokens gain haste until end of turn.'],
  ])('%s: "%s" is left to the players', (type, text) => {
    expect(conf(type, text)).toStrictEqual(['none']);
  });

  it.each([
    ['Sorcery', 'Create two 1/1 red Goblin creature tokens. Those tokens gain haste until end of turn.'],
    ['Sorcery', 'Untap all creatures you control. Those creatures gain haste until end of turn.'],
    ['Creature', 'Whenever one or more Goblins you control attack, put a +1/+1 counter on each of those creatures.'],
    ['Instant', 'Exile up to two target creatures you control, then return those cards to the battlefield under their owner\'s control.'],
  ])('%s: "%s" is read', (type, text) => {
    expect(conf(type, text)).toStrictEqual(['understood']);
  });

  it('and falls on the tokens just made, not on other creatures', () => {
    const t = playTable({ hands: [[readCard('Test Rally', 'Sorcery', '{R}', 'Create two 1/1 red Goblin creature tokens. Those tokens gain haste until end of turn.')], []], battlefield: [[creature('Test Ox', '{1}', 2, 2)], []], libraries: [[basic('Forest')], []] });
    t.cast(0, 'Test Rally');
    const mine = t.sc.state.zones.battlefield;
    expect(countNamed(t, 'Goblin')).toBe(2);
    expect(mine.filter((id) => hasty(t, id)).map((id) => t.names([id])[0])).toStrictEqual(['Goblin', 'Goblin']);
  });
});
