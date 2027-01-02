// "At the beginning of the next end step, if any of those cards remain exiled, ..." (CR 603.4, 603.7, 400.7): what was not played by then.
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { countNamed, playedWhole, readCard, written } from './testing/play.js';
import { basic, creature, sorcery } from './testing/scenario.js';

const TEXT = 'Exile the top three cards of your library. You may play those cards this turn. At the beginning of the next end step, if any of those cards remain exiled, ';
const SPAWN = 'put them into your graveyard, then create a 0/1 colorless Eldrazi Spawn creature token for each card put into your graveyard this way. Those tokens have "Sacrifice this token: Add {C}."';
/** Plays so many of the three, then goes on to the next turn. */
const play = (then: string, used: number) => {
  const t = playedWhole({ hands: [[readCard('Test Glance', 'Sorcery', '{0}', TEXT + then)], []], libraries: [[basic('Forest', 'My Forest'), creature('Ox A', '{1}', 2, 2), creature('Ox B', '{1}', 2, 2), ...[1, 2, 3].map((n) => sorcery('Page ' + n, '{1}'))], [sorcery('Far Page', '{1}'), sorcery('Far Page B', '{1}')]] });
  t.cast(0, 'Test Glance');
  if (used > 0) { t.d.act(0, { t: 'playLand', obj: t.sc.id('My Forest'), face: 'front' }); t.settle(); }
  if (used > 1) t.cast(0, 'Ox A');
  if (used > 2) t.cast(0, 'Ox B');
  const now = t.sc.state.turn.number;
  t.d.run((s) => s.turn.number !== now, 2000);
  return t;
};

describe('if any of those cards remain exiled', () => {
  it.each([[0, 3], [1, 2], [2, 1], [3, 0]])('%i played: %i put away, and as many tokens', (used, left) => {
    const t = play(SPAWN, used);
    expect([countNamed(t, 'Eldrazi Spawn'), t.sc.state.zones.exile.length, t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([left, 0, left + 1]);
  });
  it('the tokens have what is said of them', () => {
    const t = play(SPAWN, 2);
    t.d.run((st) => st.turn.priority === 0, 200);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Eldrazi Spawn'), ability: 0, choice: null });
    expect(countNamed(t, 'Eldrazi Spawn')).toBe(0);
  });
  it.each([[2, 41], [3, 40]])('another instruction, done once or not at all: %i played', (used, life) => { expect(play('you gain 1 life.', used).life(0)).toBe(life); });
  it('is explained', () => {
    const a = readCard('Test Glance', 'Sorcery', '{0}', TEXT + 'you gain 1 life.').extra[0];
    expect(a && explainAbility(a)).toContain('if any of those cards are still exiled, you gain 1 life');
  });
  it('stays unread where no card was exiled', () => {
    expect(written('Test Glance', 'Sorcery', '{0}', 'Draw a card. At the beginning of the next end step, if any of those cards remain exiled, you gain 1 life.').extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});
