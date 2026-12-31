import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const vapors = written('Vapors', 'Sorcery', '{B}', 'Each player reveals their hand, chooses one card of each color from it, then discards all other nonland cards.');
const teach = written('Teach', 'Sorcery', '{G}', 'Search your library for up to four land cards with different names and reveal them. An opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest onto the battlefield tapped, then shuffle.');
const offer = written('Offer', 'Sorcery', '{G}', 'Tempting offer — Search your library for a land card and put it onto the battlefield. Each opponent may search their library for a land card and put it onto the battlefield. For each opponent who searches a library this way, search your library for a land card and put it onto the battlefield. Then each player who searched a library this way shuffles.');
const red = (n: string) => written(n, 'Instant', '{R}', '');
const land = (n: string) => written(n, 'Land', '', '');

describe('sentences that ask several players', () => {
  it('keeps one card of each color and the lands', () => {
    const t = playTable({ hands: [[vapors, red('A'), red('B'), land('Plot')], [red('C'), red('D')]] });
    t.cast(0, 'Vapors');
    expect([t.sc.state.zones.hand[0]!.length, t.sc.state.zones.hand[1]!.length]).toEqual([2, 1]);
  });

  it('gives an opponent the choice of two lands to bin', () => {
    const t = playTable({ hands: [[teach], []], libraries: [[land('L1'), land('L2'), land('L3'), land('L4')], []] });
    t.cast(0, 'Teach');
    expect([t.sc.state.zones.graveyard[0]!.length, t.sc.state.zones.battlefield.length]).toEqual([3, 2]);
  });

  it('pays the caster a land for each opponent who takes the offer', () => {
    const t = playTable({ hands: [[offer], []], libraries: [[land('M1'), land('M2')], [land('N1')]] });
    t.cast(0, 'Offer', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.state.zones.battlefield.length).toBe(3);
  });
});
