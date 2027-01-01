import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { defaultAnswer, waitingOn } from './index.js';
import { isProtected } from './playerRules.js';
import { basic, creature } from './testing/scenario.js';
import { aimAt, playTable, written, type PlayTable } from './testing/play.js';

// Protection from everything for a player other than the one who made the effect (CR 702.16j), a life
// total that can't change (CR 119.7, 119.8) and their permanents phased out (CR 702.26), until that player's next turn.

const VEIL = "Choose target opponent. Until that player's next turn, they gain protection from everything and their life total can't change. All nonland permanents they control phase out.";
const reads = (type: string, text: string): boolean => written('Test Words', type, '{1}', text).extra?.every(isAutomatic) ?? false;

/** Passes and takes what is proposed until it is this player's turn. */
function toTurnOf(t: PlayTable, seat: number): void {
  for (let i = 0; i < 600 && t.sc.state.turn.active !== seat; i++) {
    const { state } = t.sc;
    const who = waitingOn(state)[0]?.seat ?? 0;
    const next = defaultAnswer(state, t.sc.lib, who);
    if (!next) throw new Error('nothing to do');
    t.d.act(who, next);
  }
}

describe('reading them', () => {
  it.each([
    ['Instant', VEIL],
    ['Artifact', '{2}, {T}, Exile this artifact: You gain protection from everything until your next turn.'],
    ['Artifact', 'When this artifact enters, if you cast it, you gain protection from everything until your next turn.'],
    ['Instant', "Until end of turn, your life total can't change, and permanents you control gain hexproof and indestructible."],
    ['Instant', 'Choose target opponent. That player draws a card.'],
  ])('%s: %s', (type, text) => { expect(reads(type, text)).toBe(true); });
  it.each([
    // An ability is nothing a player can be given.
    ['Instant', 'Target opponent gains flying until end of turn.'],
    ['Instant', 'You gain protection from everything.'],
    ['Instant', "Choose target opponent. Until that player's next turn, they gain protection from everything and their hand size can't change."],
  ])('leaves by hand %s: %s', (type, text) => { expect(reads(type, text)).toBe(false); });
});

describe('playing them', () => {
  const Veil = written('Test Veil', 'Instant', '{1}', VEIL);
  const Spark = written('Test Spark', 'Instant', '{1}', '~ deals 3 damage to any target.');
  const Storm = written('Test Storm', 'Sorcery', '{1}', '~ deals 2 damage to each player.');
  const Drain = written('Test Drain', 'Sorcery', '{1}', 'Each player loses 2 life. Each player gains 5 life.');
  const Hex = written('Test Hex', 'Enchantment — Aura Curse', '{1}', 'Enchant player\nAt the beginning of enchanted player\'s upkeep, that player loses 1 life.');
  const forests = Array.from({ length: 5 }, () => basic('Forest'));
  const table = () => playTable({
    players: 3, libraries: [forests, forests, forests],
    hands: [[Veil, Hex, Spark, Storm, Drain], [], []],
    battlefield: [[creature('Test Ox', '{1}', 2, 2)], [creature('Test Mole', '{1}', 1, 1)], [creature('Test Elk', '{1}', 3, 3), basic('Forest')]],
  });
  const field = (t: PlayTable) => t.names(t.sc.state.zones.battlefield).sort();

  it('the opponent chosen, and nobody else, is out of reach', () => {
    const t = table();
    t.cast(0, 'Test Hex', aimAt([2]));
    expect(field(t)).toContain('Test Hex');
    t.cast(0, 'Test Veil', aimAt([2]));
    // Their nonland permanents phase out; the Aura on them goes (CR 303.4c, 702.16c).
    expect(field(t)).toStrictEqual(['Forest', 'Test Mole', 'Test Ox']);
    expect(t.names(t.sc.state.zones.graveyard[0] ?? [])).toContain('Test Hex');
    const life = [0, 1, 2].map((s) => t.life(s));
    t.cast(0, 'Test Storm');
    t.cast(0, 'Test Drain');
    expect([0, 1, 2].map((s) => t.life(s) - (life[s] ?? 0))).toStrictEqual([1, 1, 0]);
    let legal: unknown[] = [];
    t.cast(0, 'Test Spark', (p) => { if (p.body.k !== 'targets') return undefined; legal = [...(p.body.legal[0] ?? [])]; return { k: 'targets', chosen: [[{ player: 1 }]] }; });
    expect(legal).toContainEqual({ player: 1 });
    expect(legal).not.toContainEqual({ player: 2 });
  });

  it("it lasts through another player's turn and ends as that player's next turn begins", () => {
    const t = table();
    t.cast(0, 'Test Veil', aimAt([2]));
    toTurnOf(t, 1);
    expect([isProtected(t.sc.state, 2), field(t).includes('Test Elk')]).toStrictEqual([true, false]);
    toTurnOf(t, 2);
    expect([isProtected(t.sc.state, 2), field(t).includes('Test Elk')]).toStrictEqual([false, true]);
    expect(t.sc.state.playerRules ?? []).toStrictEqual([]);
  });

  it('"until your next turn" of an ability ends with its own controller\'s turn', () => {
    const Case = written('Test Case', 'Artifact', '{1}', '{2}, {T}, Exile this artifact: You gain protection from everything until your next turn.');
    const t = playTable({ battlefield: [[Case], []], libraries: [forests, forests] });
    t.activate(0, 'Test Case', 0);
    toTurnOf(t, 1);
    expect(isProtected(t.sc.state, 0)).toBe(true);
    toTurnOf(t, 0);
    expect(isProtected(t.sc.state, 0)).toBe(false);
  });

  it('a life total that cannot change pays no life either', () => {
    const Vow = written('Test Vow', 'Instant', '{1}', "Until end of turn, your life total can't change, and permanents you control gain hexproof and indestructible.");
    const Altar = written('Test Altar', 'Artifact', '{1}', 'Pay 2 life: Draw a card.');
    const t = playTable({ hands: [[Vow]], battlefield: [[Altar]] });
    t.cast(0, 'Test Vow');
    expect(() => t.activate(0, 'Test Altar', 0)).toThrow();
    expect([t.life(0), t.hand(0).length]).toStrictEqual([40, 0]);
  });
});
