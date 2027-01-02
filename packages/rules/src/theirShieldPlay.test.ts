// Protection from everything and a life total that can't change for another player, until that player's own next turn
// (CR 702.16j, 119.7, 611.2a-b).
import { describe, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './index.js';
import { isProtected } from './playerRules.js';
import { aimAt, playedWhole, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const pile = (n: string) => Array.from({ length: 6 }, (_x, i) => basic('Forest', n + i));
const drain = readCard('Test Drain', 'Sorcery', '{0}', 'Each player loses 2 life.');
const spark = readCard('Test Spark', 'Instant', '{0}', '~ deals 3 damage to any target.');
const table = (text: string): PlayTable => playedWhole({ players: 3, hands: [[readCard('Test Word', 'Sorcery', '{0}', text), drain, spark], [{ ...drain, card: { ...drain.card, name: 'Test Drain 2' } }]], libraries: [pile('A'), pile('B'), pile('C')] });
function toTurnOf(t: PlayTable, seat: number): void {
  for (let i = 0; i < 900 && t.sc.state.turn.active !== seat; i++) {
    const who = waitingOn(t.sc.state)[0]?.seat ?? 0;
    const next = defaultAnswer(t.sc.state, t.sc.lib, who);
    if (!next) throw new Error('nothing to do');
    t.d.act(who, next);
  }
}
const shields = (t: PlayTable): boolean[] => [0, 1, 2].map((s) => isProtected(t.sc.state, s));
const lost = (t: PlayTable): number[] => { const b = [0, 1, 2].map((s) => t.life(s)); t.cast(0, 'Test Drain'); return b.map((n, s) => n - t.life(s)); };
const SAFE = 'gains protection from everything';
const FIXED = "life total can't change";

describe('protection from everything', () => {
  it("the opponent aimed at, through another player's turn, until their own begins", () => {
    const t = table(`Target opponent ${SAFE} until their next turn.`);
    t.cast(0, 'Test Word', aimAt([2]));
    expect(shields(t)).toEqual([false, false, true]);
    // Protection stops damage and targeting and no loss of life (CR 702.16b, 702.16e).
    expect(lost(t)).toEqual([2, 2, 2]);
    let legal: unknown[] = [];
    t.cast(0, 'Test Spark', (p) => { if (p.body.k !== 'targets') return undefined; legal = [...(p.body.legal[0] ?? [])]; return { k: 'targets', chosen: [[{ player: 1 }]] }; });
    expect([legal.some((x) => JSON.stringify(x) === '{"player":1}'), legal.some((x) => JSON.stringify(x) === '{"player":2}')]).toEqual([true, false]);
    toTurnOf(t, 1);
    expect(shields(t)).toEqual([false, false, true]);
    toTurnOf(t, 2);
    expect(shields(t)).toEqual([false, false, false]);
    expect(t.sc.state.playerRules ?? []).toEqual([]);
  });
  it('the player whose turn comes first is the first to lose it', () => {
    const t = table(`Target opponent ${SAFE} until their next turn.`);
    t.cast(0, 'Test Word', aimAt([1]));
    toTurnOf(t, 1);
    expect(shields(t)).toEqual([false, false, false]);
  });
  it('"target player", and you yourself: until your next turn, not this one', () => {
    const t = table(`Target player ${SAFE} until their next turn.`);
    t.cast(0, 'Test Word', aimAt([0]));
    toTurnOf(t, 2);
    expect(shields(t)).toEqual([true, false, false]);
    toTurnOf(t, 0);
    expect(shields(t)).toEqual([false, false, false]);
  });
});

describe('with a life total that stays', () => {
  it.each([
    `Target opponent ${SAFE} until their next turn and their ${FIXED} until their next turn.`,
    `Target opponent ${SAFE} and their ${FIXED} until their next turn.`,
    `Target opponent ${SAFE} until their next turn. Their ${FIXED} until their next turn.`,
    `Target opponent's ${FIXED} and they gain protection from everything until their next turn.`,
    `Until their next turn, target opponent ${SAFE} and their ${FIXED}.`,
    `Until target opponent's next turn, that player's ${FIXED} and that player ${SAFE}.`,
  ])('%s', (text) => {
    const t = table(text);
    t.cast(0, 'Test Word', aimAt([2]));
    expect([shields(t), lost(t)]).toEqual([[false, false, true], [2, 2, 0]]);
    toTurnOf(t, 2);
    expect([shields(t), t.sc.state.playerRules ?? []]).toEqual([[false, false, false], []]);
  });
  it('the life total alone', () => {
    const t = table(`Target opponent's ${FIXED} until their next turn.`);
    t.cast(0, 'Test Word', aimAt([1]));
    expect([shields(t), lost(t)]).toEqual([[false, false, false], [2, 0, 2]]);
  });
});

it.each([
  `Target opponent ${SAFE}.`,
  `Target opponent ${SAFE} until their next turn and their hand size can't change.`,
  `You gain protection from everything until their next turn.`,
  `Target opponent ${SAFE} until your opponent's next turn.`,
])('left to the players: %s', (text) => expect(readings(written('Test Words', 'Sorcery', '{0}', text))).toEqual(['none']));
