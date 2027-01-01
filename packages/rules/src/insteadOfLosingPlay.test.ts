// "If you would lose the game, instead exile ~ and your life total becomes N", and the next time this turn (CR 104.3, 614.1a):
// for every way to lose but conceding, and not when another player wins.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, playedWhole, readCard, readings, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const throne = readCard('Test Throne', 'Artifact', '{4}', 'If you would lose the game, instead exile ~ and your life total becomes 1.');
const angel = readCard('Test Seraph', 'Creature — Angel', '{7}', 'If you would lose the game, instead exile this creature and your life total becomes equal to your starting life total.', '5/5');
const reversal = readCard('Test Reversal', 'Instant', '{0}', 'The next time you would lose the game this turn, instead draw two cards and your life total becomes 1.');
const zap = readCard('Test Zap', 'Instant', '{0}', 'Target player loses 50 life.');
const venom = readCard('Test Venom', 'Instant', '{0}', 'Target player gets ten poison counters.');
const doom = readCard('Test Doom', 'Sorcery', '{0}', 'Target player loses the game.');
const draws = readCard('Test Draws', 'Sorcery', '{0}', 'Target player draws a card.');
const cards = (n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => readCard('Test Card ' + i, 'Sorcery', '{9}', ''));
const named = (c: CardSpec): string => c.card.name;
const out = (t: PlayTable, seat: number): string => t.sc.state.players[seat]!.status;
const on = (t: PlayTable, name: string): boolean => t.sc.state.zones.battlefield.some((id) => t.names([id])[0] === name);
const inExile = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);

describe('"if you would lose the game, instead ..."', () => {
  const run = (spell: CardSpec, theirs: CardSpec[], library: CardSpec[] = cards(5)): PlayTable => {
    const t = playedWhole({ hands: [[spell], []], battlefield: [[], theirs], libraries: [cards(5), library] });
    t.cast(0, named(spell), (p, table) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : aimAt([1])(p, table)));
    return t;
  };
  it('at 0 life: exiled, and the life total is 1', () => {
    const t = run(zap, [throne]);
    expect([out(t, 1), t.life(1), on(t, 'Test Throne'), inExile(t)]).toEqual(['playing', 1, false, ['Test Throne']]);
    expect(out(run(zap, []), 1)).toBe('lost');
  });
  it('the starting life total', () => {
    const t = run(zap, [angel]);
    expect([out(t, 1), t.life(1), on(t, 'Test Seraph')]).toEqual(['playing', 40, false]);
  });
  it('by drawing from an empty library, and by an effect that says so', () => {
    for (const [spell, library] of [[draws, []], [doom, cards(5)]] as const) {
      const t = run(spell, [throne], [...library]);
      expect([named(spell), out(t, 1), t.life(1), on(t, 'Test Throne')]).toEqual([named(spell), 'playing', 1, false]);
    }
  });
  it('by poison: saved once, but the counters are still there and the next check is another loss (CR 704.5c)', () => {
    const t = run(venom, [throne]);
    expect([out(t, 1), on(t, 'Test Throne')]).toEqual(['lost', false]);
  });
  it('with two or more of them the player who would lose says which applies, and only that one is spent (CR 616.1)', () => {
    const glass = readCard('Test Glass', 'Artifact', '{5}', 'If you would lose the game, instead shuffle your hand, your graveyard, and all permanents you own into your library, then draw seven cards and your life total becomes 20.');
    const pick = (spell: CardSpec, name: string, theirs: CardSpec[]): PlayTable => {
      const t = playedWhole({ hands: [[spell], []], battlefield: [[], theirs], libraries: [cards(5), cards(9)] });
      let asked = 0;
      t.cast(0, named(spell), (p, table) => {
        if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
        if (p.body.k !== 'replacement') return aimAt([1])(p, table);
        asked += 1;
        expect([p.seat, p.body.options.length]).toEqual([1, theirs.length]);
        return { k: 'replacement', choice: p.body.options.findIndex((o) => o.startsWith(name)) };
      });
      expect(asked).toBe(1);
      return t;
    };
    for (const spell of [zap, doom]) {
      const one = pick(spell, 'Test Throne', [throne, angel, glass]);
      expect([out(one, 1), one.life(1), inExile(one), on(one, 'Test Seraph'), on(one, 'Test Glass')]).toEqual(['playing', 1, ['Test Throne'], true, true]);
      const other = pick(spell, 'Test Seraph', [throne, angel, glass]);
      expect([other.life(1), inExile(other), on(other, 'Test Throne')]).toEqual([40, ['Test Seraph'], true]);
      const anew = pick(spell, 'Test Glass', [throne, angel, glass]);
      expect([anew.life(1), anew.hand(1).length, inExile(anew), on(anew, 'Test Throne')]).toEqual([20, 7, [], false]);
    }
  });
  it('two players saved by the same check each say their own, and one with nothing loses', () => {
    const all = readCard('Test All', 'Sorcery', '{0}', 'Each player loses 50 life.');
    const t = playedWhole({ players: 3, hands: [[all], [], []], battlefield: [[throne, angel], [throne, angel], []], libraries: [cards(5), cards(5), cards(5)] });
    const seats: number[] = [];
    t.cast(0, 'Test All', (p) => {
      if (p.body.k !== 'replacement') return undefined;
      seats.push(p.seat);
      return { k: 'replacement', choice: p.body.options.findIndex((o) => o.startsWith(p.seat === 0 ? 'Test Seraph' : 'Test Throne')) };
    });
    expect([seats, [0, 1, 2].map((s) => out(t, s)), t.life(0), t.life(1)]).toEqual([[0, 1], ['playing', 'playing', 'lost'], 40, 1]);
  });
  it('a spell goes on with its next instruction once that is answered', () => {
    const more = readCard('Test More', 'Sorcery', '{0}', 'Target player loses the game. You gain 3 life.');
    const t = playedWhole({ hands: [[more], []], battlefield: [[], [throne, angel]], libraries: [cards(5), cards(5)] });
    const seen: string[] = [];
    t.cast(0, 'Test More', (p, table) => { seen.push(p.body.k + ' ' + t.life(0)); return p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'replacement' ? { k: 'replacement', choice: 0 } : aimAt([1])(p, table); });
    expect([seen, t.life(0), t.life(1)]).toEqual([['targets 40', 'yesNo 40', 'replacement 40'], 43, 1]);
  });
  it('one that dies in the same check still stands in for the loss', () => {
    const both = readCard('Test Both', 'Sorcery', '{0}', 'Target player loses 50 life. All creatures get -9/-9 until end of turn.');
    const t = run(both, [angel]);
    expect([out(t, 1), t.life(1), on(t, 'Test Seraph')]).toEqual(['playing', 40, false]);
  });
  it('not of an opponent, not for a player who concedes, and not when somebody wins', () => {
    const t = playedWhole({ hands: [[zap], []], battlefield: [[throne], []] });
    t.cast(0, 'Test Zap', aimAt([1]));
    expect([out(t, 1), on(t, 'Test Throne')]).toEqual(['lost', true]);
    const c = playedWhole({ hands: [[], []], battlefield: [[], [throne]] });
    c.d.act(1, { t: 'concede' });
    expect(out(c, 1)).toBe('left');
    const sage = readCard('Test Sage', 'Creature — Human', '{1}', 'If you would draw a card while your library has no cards in it, you win the game instead.', '1/1');
    const w = playedWhole({ hands: [[draws], []], battlefield: [[sage], [throne]], libraries: [[], cards(3)] });
    w.cast(0, 'Test Draws', aimAt([0]));
    expect([w.sc.state.result?.winners, out(w, 0)]).toEqual([[0], 'playing']);
  });
});

describe('"the next time you would lose the game this turn"', () => {
  const again = (times: number): PlayTable => {
    const t = playedWhole({ hands: [[reversal, zap, readCard('Test Zap Two', 'Instant', '{0}', 'Target player loses 50 life.')], []], libraries: [cards(9), cards(9)] });
    t.cast(0, 'Test Reversal');
    t.cast(0, 'Test Zap', aimAt([0]));
    if (times > 1) t.cast(0, 'Test Zap Two', aimAt([0]));
    return t;
  };
  it('once', () => {
    const t = again(1);
    expect([out(t, 0), t.life(0), t.hand(0).length]).toEqual(['playing', 1, 3]);
    expect(out(again(2), 0)).toBe('lost');
  });
  it('says so', () => {
    expect(reversal.extra.map((a) => explainAbility(a)).join(' ')).toMatch(/the next time you would lose the game this turn, instead draw two cards and your life total becomes 1/i);
  });
});

it.each(['If you would lose the game, instead draw a card.', 'If you would lose the game, instead your life total becomes 20.', 'If an opponent would lose the game, instead exile ~ and your life total becomes 1.', 'The next time you would lose the game this turn, instead destroy target creature and your life total becomes 1.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Artifact', '{1}', text))).not.toContain('understood');
});
