// Exert (CR 701.43): offered as an attack is declared, its linked trigger, and the untap step it costs.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { basic, creature } from './testing/scenario.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { fight, playTable, readCard, readings, written } from './testing/play.js';
import { viewFor } from './view.js';

const bear = (name: string) => creature(name, '{1}{G}', 2, 2);

const BRUTE = 'You may exert ~ as it attacks. When you do, it deals 4 damage to target non-Dragon creature an opponent controls.';
const brute = () => readCard('Test Brute', 'Creature — Dragon', '{3}{R}', 'Haste\n' + BRUTE, '4/4');
const exerting = (yes: boolean): Chooser => (p, t) => (p.title === 'choosing which attackers to exert' && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: yes ? p.body.from : [] } : undefined);
const marked = (t: PlayTable): number => t.asked.filter((p) => p.title === 'choosing which attackers to exert').length;
/** Everybody takes their defaults until that turn's first main phase. */
const deck = () => Array.from({ length: 5 }, () => basic('Forest'));
const goTo = (t: PlayTable, turn: number): void => { t.d.run((s) => s.turn.number >= turn && s.turn.step === 'main1'); expect(t.sc.state.turn.number).toBe(turn); };

describe('"You may exert ~ as it attacks. When you do, ..." (CR 701.43d)', () => {
  it('exerted: the linked trigger, and it stays tapped through its controller\'s next untap step only', () => {
    const t = playTable({ battlefield: [[brute()], [bear('Test Ant')]], libraries: [deck(), deck()] });
    fight(t, [['Test Brute', 1]], [], exerting(true));
    expect(t.sc.find('Test Ant').zone).toBe('graveyard');
    const turn = t.sc.state.turn.number;
    goTo(t, turn + 1);
    expect(t.sc.find('Test Brute').status.tapped).toBe(true);
    goTo(t, turn + 2);
    expect(t.sc.find('Test Brute').status.tapped).toBe(true);
    goTo(t, turn + 4);
    expect(t.sc.find('Test Brute').status.tapped).toBe(false);
  });

  it('not exerted: no trigger, and it untaps', () => {
    const t = playTable({ battlefield: [[brute()], [bear('Test Ant')]], libraries: [deck(), deck()] });
    fight(t, [['Test Brute', 1]], [], exerting(false));
    expect([marked(t), t.sc.find('Test Ant').zone]).toStrictEqual([1, 'battlefield']);
    goTo(t, t.sc.state.turn.number + 2);
    expect(t.sc.find('Test Brute').status.tapped).toBe(false);
  });

  it('asked before the cost of attacking is paid, and lost with a declaration taken back', () => {
    const toll = readCard('Test Toll', 'Enchantment', '{W}', "Creatures can't attack you unless their controller pays {2} for each of those creatures.");
    const t = playTable({ battlefield: [[brute(), basic('Mountain'), basic('Mountain')], [bear('Test Ant'), toll]] });
    let back = true;
    fight(t, [['Test Brute', 1]], [], (p, x) => { if (p.body.k === 'pay' && back) { back = false; return { k: 'pay', plan: null, back: true }; } return exerting(true)(p, x); });
    expect(marked(t)).toBe(2);
    expect(t.sc.state.ruleEffects.filter((e) => e.rule === 'doesntUntap')).toHaveLength(1);
    expect(t.sc.find('Test Ant').zone).toBe('graveyard');
  });

  it('"Whenever you exert a creature" sees it, and "if ~ hasn\'t been exerted this turn" is asked once a turn', () => {
    const horn = readCard('Test Horn', 'Artifact', '{2}', 'Whenever you exert a creature, you gain 3 life.');
    const again = readCard('Test Zealot', 'Creature — Human', '{2}{R}', "Vigilance\nIf ~ hasn't been exerted this turn, you may exert it as it attacks. When you do, untap all other creatures you control and after this phase, there is an additional combat phase.", '4/1');
    const t = playTable({ battlefield: [[again, horn, bear('Test Ant')], []] });
    // It attacks in both combats, and is offered in the first only.
    fight(t, [['Test Zealot', 1], ['Test Ant', 1]], [], exerting(true));
    expect([marked(t), t.life(0), t.life(1)]).toStrictEqual([1, 43, 40 - 2 * (4 + 2)]);
  });

  it('the computer player exerts what it may', () => {
    const t = playTable({ battlefield: [[brute()], [bear('Test Ant')]], libraries: [deck(), deck()] });
    let move: unknown = null;
    fight(t, [['Test Brute', 1]], [], (p, x) => {
      if (p.title === 'choosing which attackers to exert') move = decide(viewFor(x.sc.state, x.sc.lib, 0), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      return exerting(true)(p, x);
    });
    expect(move).toMatchObject({ t: 'answer', answer: { k: 'chooseObjects', objs: [t.sc.id('Test Brute')] } });
  });

  it('near misses are not read', () => {
    for (const s of ['You may exert ~ as it attacks. If you do, it gets +1/+1 until end of turn.', 'You may exert ~ as it blocks. When you do, draw a card.', 'You may exert ~ as it attacks. When you do, frobnicate it.']) {
      expect(readings(written('Test Odd', 'Creature — Cat', '{W}', s, { pt: '1/1' })), s).toContain('none');
    }
  });
});
