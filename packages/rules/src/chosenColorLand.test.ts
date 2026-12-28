// "As it enters, choose a color (other than green)" and "{T}: Add {G} or one mana of the chosen
// color" (CR 614.12, 106.5).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { explainAbility } from './text/explain.js';
import { playTable, written, type Chooser, type PlayTable } from './testing/play.js';

const thicket = () => written('Test Thicket', 'Land', '', 'As it enters, choose a color other than green.\n{T}: Add {G} or one mana of the chosen color.');
const tower = () => written('Test Spire', 'Land', '', '~ enters tapped. As it enters, choose a color.\n{T}: Add one mana of the chosen color.');
const choose = (color: 'U' | 'R', offered: string[] = []): Chooser => (p) => {
  if (p.body.k !== 'chooseColor') return undefined;
  offered.push(...p.body.options);
  return { k: 'chooseColor', color };
};
const enter = (t: PlayTable, name: string, choice: Chooser) => { t.d.act(0, { t: 'playLand', obj: t.sc.id(name), face: 'front' }); t.settle(choice); };
const pool = (t: PlayTable): string => t.sc.state.players[0]!.pool.map((m) => m.type).join('');

describe('a colour chosen as a land enters', () => {
  it('both lands read whole and read back', () => {
    for (const card of [thicket(), tower()]) {
      expect(card.extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual(card.extra.map(() => ['understood', true]));
    }
    expect(thicket().extra.map(explainAbility)).toStrictEqual(['As ~ enters, choose a color other than green.', '{T}: Add {G} or one mana of the chosen color.']);
  });

  it('green is not offered; the land makes green or the chosen colour', () => {
    const t = playTable({ pools: ['', ''], hands: [[thicket()], []] });
    const offered: string[] = [];
    enter(t, 'Test Thicket', choose('U', offered));
    expect(offered).toStrictEqual(['W', 'U', 'B', 'R']);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Thicket'), ability: 1, choice: 1 });
    expect(pool(t)).toBe('U');
  });

  it('enters tapped and still asks; no choice of green ruled out', () => {
    const t = playTable({ pools: ['', ''], hands: [[tower()], []] });
    const offered: string[] = [];
    enter(t, 'Test Spire', choose('R', offered));
    expect(offered).toStrictEqual(['W', 'U', 'B', 'R', 'G']);
    expect(t.sc.find('Test Spire').status.tapped).toBe(true);
  });
});
