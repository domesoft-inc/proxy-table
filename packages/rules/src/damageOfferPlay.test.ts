// "Any player may have ~ deal 5 damage to them. If no one does, ...": every player is asked in turn order, starting
// with the active player, and several may accept (CR 101.4, 608.2d).
import { describe, expect, it } from 'vitest';
import type { CardSpec } from './testing/scenario.js';
import { playTable, read, readings, written } from './testing/play.js';

const ox = written('Ox', 'Creature — Ox', '{2}', '', { pt: '1/1' });
const land = written('Forest', 'Basic Land — Forest', '', '');

type Table = ReturnType<typeof playTable>;
const controlled = (t: Table, seat: number): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat));

describe('"Any player may have ~ deal 5 damage to them. If no one does, ..."', () => {
  const dare = read(written('Test Dare', 'Sorcery', '{0}', 'Any player may have Test Dare deal 5 damage to them. If no one does, target player draws three cards.'));
  const some = read(written('Test Dare', 'Sorcery', '{0}', 'Any player may have Test Dare deal 5 damage to them. If a player does, you draw a card.'));
  const libraries: [CardSpec[], CardSpec[]] = [Array.from({ length: 5 }, () => land), []];

  /** Who is asked, in order, with these saying yes. */
  function dared(card: CardSpec, yes: number[]): { t: Table; asked: number[] } {
    const t = playTable({ hands: [[card], []], libraries });
    const asked: number[] = [];
    t.cast(0, 'Test Dare', (p) => {
      if (p.body.k === 'targets') return { k: 'targets', chosen: [[{ player: 0 }]] };
      if (p.body.k !== 'yesNo') return undefined;
      asked.push(p.seat);
      return { k: 'yesNo', yes: yes.includes(p.seat) };
    });
    return { t, asked };
  }

  it.each([[[], 40, 40, 3], [[1], 40, 35, 0], [[0], 35, 40, 0], [[0, 1], 35, 35, 0]])('%j accept: every player is asked in turn order, several may (CR 101.4)', (yes, mine, theirs, drawn) => {
    const { t, asked } = dared(dare, yes);
    expect(asked).toStrictEqual([0, 1]);
    expect([t.life(0), t.life(1), t.hand(0).length]).toStrictEqual([mine, theirs, drawn]);
  });
  it('is read of that offer only: what can happen once, or "that player" of several, stays by hand', () => {
    for (const text of [
      'Reveal the top card of your library. Any opponent may have you put that card into your graveyard. If a player does, Test Dare deals 2 damage to that player.',
      'Any player may have Test Dare deal 5 damage to them. If a player does, that player draws a card.',
    ]) expect(readings(written('Test Dare', 'Sorcery', '{0}', text))).toStrictEqual(['none']);
  });
  it('begins with the active player, whoever cast it', () => {
    const quick = read(written('Test Dare', 'Instant', '{0}', 'Any player may have Test Dare deal 5 damage to them. If no one does, you gain 1 life.'));
    const t = playTable({ hands: [[], [quick]], libraries });
    const asked: number[] = [];
    t.d.pass(0);
    t.cast(1, 'Test Dare', (p) => { if (p.body.k === 'yesNo') asked.push(p.seat); return undefined; });
    expect(asked).toStrictEqual([0, 1]);
    expect(t.life(1)).toBe(41);
  });
  it.each([[[], 0], [[0, 1], 1]])('"if a player does" happens once: %j', (yes, drawn) => {
    expect(dared(some, yes).t.hand(0)).toHaveLength(drawn);
  });
  it('the destruction that follows, with nothing regenerating', () => {
    const spec = read(written('Test Dare', 'Sorcery', '{0}', "Any player may have Test Dare deal 6 damage to them. If no one does, destroy all creatures. Creatures destroyed this way can't be regenerated."));
    expect(JSON.stringify(spec.extra)).toContain('"noRegenerate":true');
    const t = playTable({ battlefield: [[], [ox]], hands: [[spec], []] });
    t.cast(0, 'Test Dare');
    expect(controlled(t, 1)).toStrictEqual([]);
  });
});
