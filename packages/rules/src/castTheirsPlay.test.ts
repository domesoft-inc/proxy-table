// "Target opponent whose turn it is may cast a spell from their hand without paying its mana cost" (CR
// 608.2g, 115.1), with a copy of it for you (CR 707.10) or a card, and unspent mana that becomes
// colorless instead of being lost (CR 106.4, 614.1a), from invented card text.
import { describe, expect, it } from 'vitest';
import { both, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, expectInvariants, type CardSpec } from './testing/scenario.js';
import type { Action } from './actions.js';
import { defaultAnswer, waitingOn } from './engine.js';

const lib = [basic('Forest', 'L1'), basic('Forest', 'L2'), basic('Forest', 'L3')];
const envoy = readCard('Test Envoy', 'Creature \u{2014} Advisor', '{2}', '{T}: Target opponent whose turn it is may cast a spell from their hand without paying its mana cost. If they do, you copy that spell. You may choose new targets for the copy. If they don\'t, you draw a card.', '2/2');
const gain = readCard('Test Balm', 'Instant', '{5}{W}', 'You gain 3 life.');

describe('an opponent casts a spell for free', () => {
  // It is seat 1's turn when seat 0's creature asks.
  const table = (): PlayTable => playTable({ turn: { active: 1 }, battlefield: [[envoy], []], hands: [[], [gain]], libraries: [lib, lib.map((c) => ({ ...c }))] });
  const run = (yes: boolean): PlayTable => {
    const t = table();
    for (let i = 0; i < 20 && t.sc.state.turn.priority !== 0; i++) t.d.pass(t.sc.state.turn.priority as number);
    const choose: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: yes ? p.body.from.slice(0, 1) : [] } : undefined);
    t.activate(0, 'Test Envoy', 0, both(choose, say(yes)));
    return t;
  };
  it('and you copy it', () => {
    const t = run(true);
    expect([t.life(0), t.life(1), t.hand(0).length, t.hand(1).length]).toStrictEqual([43, 43, 0, 0]);
    expectInvariants(t.sc.state, t.sc.lib);
  });
  it('or does not, and you draw', () => {
    const t = run(false);
    expect([t.life(0), t.life(1), t.hand(0).length, t.hand(1).length]).toStrictEqual([40, 40, 1, 1]);
  });
  it('asks the opponent alone, and only shows them their own hand', () => {
    const asked = run(true).asked.filter((p) => p.body.k === 'chooseObjects');
    expect(asked.map((p) => [p.seat, p.private])).toStrictEqual([[1, true]]);
  });
  it('has no target on your own turn', () => {
    const t = playTable({ battlefield: [[envoy], []], hands: [[], [gain]] });
    expect(() => t.activate(0, 'Test Envoy', 0)).toThrow();
  });
});

describe('unspent mana', () => {
  const pool = (cards: CardSpec[]): string[] => {
    const t = playTable({ pools: ['GG', 'R'], battlefield: [cards, []], libraries: [lib, []] });
    for (let i = 0; i < 40 && t.sc.state.turn.step !== 'beginCombat'; i++) {
      const s = t.sc.state;
      const seat = waitingOn(s)[0]?.seat as number;
      t.d.act(seat, defaultAnswer(s, t.sc.lib, seat) as Action);
    }
    return t.sc.state.players.map((p) => p.pool.map((u) => u.type).join(''));
  };
  it('becomes colorless, only yours', () => {
    expect([pool([readCard('Test Void', 'Enchantment', '{1}', 'If you would lose unspent mana, that mana becomes colorless instead.')]), pool([])]).toStrictEqual([['CC', ''], ['', '']]);
  });
});
