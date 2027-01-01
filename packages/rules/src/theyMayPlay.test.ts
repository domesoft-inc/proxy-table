// "Whenever an artifact or creature an opponent controls enters untapped, they may tap that permanent. If they don't, ...",
// "its controller may sacrifice it", "that opponent may pay {X}. If they don't, they can't attack you this combat" (CR 608.2c-d, 118.12).
import { describe, expect, it } from 'vitest';
import { aimAt, both, fight, playedWhole, readings, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';


const wood = (tag: string): CardSpec[] => Array.from({ length: 6 }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const say = (yes: boolean): Chooser => (p) => (p.body.k === 'yesNo' || p.body.k === 'pay' ? (p.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined) : undefined);
const tokens = (t: PlayTable): number => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token').length;

describe('an opponent whose permanent entered may tap it', () => {
  const host = written('Test Host', 'Enchantment', '{0}', "Whenever an artifact or creature an opponent controls enters untapped, they may tap that permanent. If they don't, you create a 1/1 white Vampire creature token with lifelink.");
  const run = (card: CardSpec, yes: boolean): [boolean | undefined, number, number[]] => {
    const t = playedWhole({ hands: [[], [card]], battlefield: [[host], []], turn: { active: 1 }, libraries: [wood('A'), wood('B')] });
    t.cast(1, 'Test Thing', say(yes));
    return [t.sc.find('Test Thing').status?.tapped, tokens(t), t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)];
  };
  it('tapped: no token; not tapped: a token; entering tapped is not spoken of', () => {
    expect(run(creature('Test Thing', '{0}', 2, 2), true)).toEqual([true, 0, [1]]);
    expect(run(creature('Test Thing', '{0}', 2, 2), false)).toEqual([false, 1, [1]]);
    expect(run(written('Test Thing', 'Artifact', '{0}', 'This artifact enters tapped.'), true)).toEqual([true, 0, []]);
    expect(run(written('Test Thing', 'Enchantment', '{0}', ''), true)).toEqual([false, 0, []]);
  });
});

describe('the controller of the target may sacrifice it', () => {
  const host = written('Test Host', 'Creature — Dog', '{0}', "Whenever this creature attacks, choose up to one target nonland permanent. Its controller may sacrifice it. If they don't, this creature deals 5 damage to that player.", { pt: '1/1' });
  const run = (choose: Chooser, yes: boolean): [string, number, number] => {
    const t = playedWhole({ battlefield: [[host], [written('Test Relic', 'Artifact', '{1}', '')]], libraries: [wood('A'), wood('B')] });
    fight(t, [['Test Host', 1]], [], both(choose, say(yes)));
    return [t.sc.find('Test Relic').zone, t.life(0), t.life(1)];
  };
  it('sacrificed, 5 damage, or nothing chosen', () => {
    expect([run(aimAt(['Test Relic']), true), run(aimAt(['Test Relic']), false), run(aimAt([]), false)]).toEqual([['graveyard', 40, 39], ['battlefield', 40, 34], ['battlefield', 40, 39]]);
  });
});

describe('pay or do not attack', () => {
  const text = "At the beginning of combat on each opponent's turn, if you're the monarch, that opponent may pay {X}, where X is the number of cards in their hand. If they don't, they can't attack you this combat.";
  it('is read', () => expect(readings(written('Test Host', 'Enchantment', '{0}', text))).toEqual(['understood']));
  it.each([[1, true], [0, false]])('with %i lands to pay with', (lands, attacks) => {
    const t = playedWhole({ players: 3, pools: ['', '', ''], turn: { active: 1 }, hands: [[], [basic('Island')], []], libraries: [wood('A'), wood('B'), wood('C')],
      battlefield: [[written('Test Host', 'Enchantment', '{0}', text + '\nWhen ~ enters, you become the monarch.')], [creature('Test Two', '{2}', 2, 2), ...(lands ? [basic('Plains')] : [])], []] });
    t.sc.state.monarch = 0;
    t.settle();
    t.d.act(1, { t: 'fix', op: { op: 'setStep', step: 'beginCombat', active: 1 } });
    t.settle(say(true));
    let refused = false;
    try { fight(t, [['Test Two', 0]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined)); } catch { refused = true; }
    expect([t.life(0), refused || t.life(0) === 40]).toEqual(attacks ? [38, false] : [40, true]);
  });
});
