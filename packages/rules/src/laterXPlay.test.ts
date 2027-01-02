// "If X is three or more" after the sentence that said what X is, "if X is greater than or equal to the number of cards
// in your library, you win the game", and winning by counters of any kind or by cards in hand (CR 104.2b, 107.3, 608.2c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, countersOf, fight, playedWhole, readings, say, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const wood = (n: number, tag = 'A'): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const ORACLE = 'When ~ enters, look at the top X cards of your library, where X is your devotion to blue. Put up to one of them on top of your library and the rest on the bottom of your library in a random order. If X is greater than or equal to the number of cards in your library, you win the game.';
const PURSUIT = "Whenever you attack, put X +1/+1 counters on target attacking creature, where X is the number of permanents you've sacrificed this turn. If X is three or more, that creature gains lifelink until end of turn.";
const TOAD = 'Whenever ~ attacks, you win the game if there are twenty or more counters on it or you have twenty or more cards in hand.';
const GLORY = 'At the beginning of your upkeep, if you control no permanents other than this enchantment and have no cards in hand, you win the game.';
const won = (t: PlayTable): readonly number[] => t.sc.state.result?.winners ?? [];

describe('near misses stay by hand', () => {
  it.each([
    'When ~ enters, draw X cards, where X is the number of cards in your hand. If X is three or more, you gain 2 life.',
    'When ~ enters, if X is three or more, you gain 2 life. Then draw X cards, where X is the number of lands you control.',
    'When ~ enters, you gain X life, where X is the number of lands you control. Then draw X cards, where X is the number of Islands you control. If X is three or more, you lose 2 life.',
  ])('%s', (text) => expect(readings(written('Test Card', 'Enchantment', '{1}', text))).not.toEqual(['understood']));
});

describe('at the table', () => {
  it('wins with as many blue mana symbols as cards in the library, not with fewer', () => {
    const run = (cards: number): readonly number[] => {
      const t = playedWhole({ hands: [[written('Test Seer', 'Creature — Merfolk', '{U}{U}', ORACLE, { pt: '1/3' })], []], libraries: [wood(cards), wood(9, 'B')] });
      t.cast(0, 'Test Seer', say(true));
      return won(t);
    };
    expect([run(3), run(2), run(1), run(0)]).toEqual([[], [0], [0], [0]]);
  });
  it('three sacrificed: three counters and lifelink; two: two counters', () => {
    const run = (n: number): [number, boolean] => {
      const t = playedWhole({ hands: [[written('Test Rite', 'Sorcery', '{0}', 'Sacrifice ' + n + ' artifacts.')], []], battlefield: [[written('Test Host', 'Enchantment', '{1}', PURSUIT), written('Test Ox', 'Creature — Ox', '{1}', '', { pt: '2/2' }), ...Array.from({ length: 3 }, (_x, i) => written('Test Cog ' + i, 'Artifact', '{1}', ''))], []] });
      t.cast(0, 'Test Rite');
      fight(t, [['Test Ox', 1]], [], aimAt(['Test Ox']));
      return [countersOf(t, 'Test Ox'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).keywords.includes('lifelink')];
    };
    expect([run(3), run(2)]).toEqual([[3, true], [2, false]]);
  });
  it('twenty counters of any kinds, or twenty cards in hand', () => {
    const run = (counters: Record<string, number>, hand: number): readonly number[] => {
      const t = playedWhole({ battlefield: [[written('Test Toad', 'Creature — Frog', '{1}', TOAD, { pt: '1/1' })], []], hands: [wood(hand, 'H'), []] });
      Object.assign(t.sc.find('Test Toad').counters, counters);
      fight(t, [['Test Toad', 1]], [], say(true));
      return won(t);
    };
    expect([run({ '+1/+1': 12, oil: 8 }, 0), run({}, 20), run({ '+1/+1': 19 }, 7)]).toEqual([[0], [0], []]);
  });
  it('nothing else on your side and an empty hand', () => {
    const run = (land: boolean, hand: number): readonly number[] => {
      const t = playedWhole({ turn: { active: 1 }, battlefield: [[written('Test Void', 'Enchantment', '{1}', GLORY), ...(land ? wood(1) : [])], []], hands: [wood(hand, 'H'), []], libraries: [wood(9), wood(9, 'B')] });
      t.d.passAll((s) => s.turn.active === 0 && s.turn.step === 'draw');
      t.settle(say(true));
      return won(t);
    };
    expect([run(false, 0), run(true, 0), run(false, 1)]).toEqual([[0], [], []]);
  });
});
