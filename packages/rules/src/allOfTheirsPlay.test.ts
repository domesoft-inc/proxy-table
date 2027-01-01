// Groups of permanents: "all nonland permanents target player controls", "put all creatures on the bottom of their
// owners' libraries", "each nonland permanent that's not historic" (CR 115.1, 401.4, 700.6).
import { describe, expect, it } from 'vitest';
import { basic } from './testing/scenario.js';
import { aimAt, both, countNamed, playTable, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const ox = (name: string) => written('Test ' + name, 'Creature — Ox', '{G}', '', { pt: '2/2' });
const wand = (name: string) => written('Test ' + name, 'Artifact', '{1}', '');
const legend = written('Test Queen', 'Legendary Creature — Ox', '{G}', '', { pt: '2/2' });
const spell = (text: string) => readCard('Test Sweep', 'Sorcery', '{W}', text);
const names = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.library[seat] as string[]).reverse();
const deck = Array(2).fill(written('Card Back', 'Sorcery', '{U}', 'Draw a card.'));

describe('groups of permanents', () => {
  it('all nonland permanents one player controls, to their owners\' hands', () => {
    const t = playTable({ hands: [[spell("Return all nonland permanents target player controls to their owner's hand.")], []], battlefield: [[ox('Mine')], [ox('Ox'), wand('Wand'), basic('Forest')]] });
    t.cast(0, 'Test Sweep', aimAt([1]));
    expect([t.names(t.hand(1)).sort(), countNamed(t, 'Forest'), countNamed(t, 'Test Mine')]).toEqual([['Test Ox', 'Test Wand'], 1, 1]);
  });
  it('what is not historic', () => {
    const t = playTable({ hands: [[spell("Return each nonland permanent that's not historic to its owner's hand.")], []], battlefield: [[ox('Mine'), legend], [wand('Wand'), basic('Forest')]] });
    t.cast(0, 'Test Sweep');
    expect([t.names(t.hand(0)), countNamed(t, 'Test Queen'), countNamed(t, 'Test Wand'), countNamed(t, 'Forest')]).toEqual([['Test Mine'], 1, 1, 1]);
  });
  for (const [where, mine] of [['the bottom', ['Card Back', 'Card Back', 'Test B', 'Test A']], ['top', ['Test B', 'Test A', 'Card Back', 'Card Back']]] as const) {
    it('on ' + where + ': each owner says in which order theirs lie', () => {
      const t = playTable({ libraries: [deck, deck], hands: [[spell('Put all creatures on ' + where + " of their owners' libraries.")], []], battlefield: [[ox('A'), ox('B')], [ox('C'), wand('Wand')]] });
      const asked: number[] = [];
      t.cast(0, 'Test Sweep', both((p, tab) => {
        if (p.body.k !== 'chooseObjects') return undefined;
        asked.push(p.seat);
        return { k: 'chooseObjects', objs: p.body.from.filter((id) => tab.names([id])[0] === 'Test B') };
      }));
      expect([asked, names(t, 0), names(t, 1).includes('Test C'), countNamed(t, 'Test Wand')]).toEqual([[0], mine, true, 1]);
    });
  }
  it('is not read of cards in other zones', () => {
    expect(readings(written('Test Odd', 'Sorcery', '{W}', "Put all creature cards in exile on the bottom of their owners' libraries."))).not.toEqual(['understood']);
  });
});
