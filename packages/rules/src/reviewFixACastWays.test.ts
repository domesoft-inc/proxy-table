// Casting from a graveyard or exile by somebody else's leave (castWays.ts): a card's own "from your graveyard" stays its owner's, and a
// leave for the normal cost also lets a card be cast converted (CR 702.34a, 702.146a, 702.162a, 118.9).
import { describe, expect, it } from 'vitest';
import { castProblem } from './casting.js';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import type { PlayTable } from './testing/play.js';
import { playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const wood = Array.from({ length: 6 }, (_x, i) => basic('Forest', 'W' + i));
const may = (t: PlayTable, seat: number, name: string, face: 'front' | 'back' = 'front'): boolean => castProblem(t.sc.state, t.sc.lib, seat, t.sc.id(name), face) === null;
const offered = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.obj === t.sc.id(name));

describe('a leave for some cards of any graveyard', () => {
  const warden = readCard('Test Warden', 'Enchantment', '{1}', 'You may cast creature spells from any graveyard.');
  const song = readCard('Test Song', 'Sorcery', '{1}{U}', 'You gain 1 life.\nFlashback {U}');
  const shade = readCard('Test Shade', 'Creature — Spirit', '{2}', 'You may cast this card from your graveyard by paying {U} rather than paying its mana cost.', '1/1');
  const table = (mine: CardSpec[], theirs: CardSpec[], rules: CardSpec[] = [warden]) => playedWhole({ battlefield: [rules, []], graveyards: [mine, theirs], libraries: [wood, wood] });

  it("does not let an opponent's card be cast for its flashback (CR 702.34a)", () => {
    const t = table([], [song, creature('Test Elk', '{G}', 2, 2)]);
    expect([may(t, 0, 'Test Song'), offered(t, 'Test Song'), may(t, 0, 'Test Elk')]).toStrictEqual([false, false, true]);
    expect(may(table([song], []), 0, 'Test Song')).toBe(true);
  });
  it("nor an opponent's creature for what it says of its own graveyard: only for its mana cost", () => {
    const t = table([], [shade]);
    t.cast(0, 'Test Shade');
    expect(t.asked.filter((p) => p.body.k === 'modes')).toHaveLength(0);
    expect(t.sc.state.players[0]!.pool).toHaveLength(13);
  });
});

describe('cast converted by a leave for the normal cost (CR 702.162a)', () => {
  const robot: CardSpec = {
    ...readCard('Test Robot', 'Artifact Creature — Robot', '{4}{R}', 'More Than Meets the Eye {2}{R}', '3/4'),
    back: readCard('Test Racer', 'Artifact — Vehicle', '', 'Living metal', '3/2'),
  };
  const spare = [robot, ...wood];
  it('from exile', () => {
    const t = playedWhole({ hands: [[readCard('Test Dig', 'Sorcery', '{0}', 'Exile the top card of your library. You may cast it this turn.')], []], libraries: [spare, wood] });
    t.cast(0, 'Test Dig');
    expect(t.sc.find('Test Robot').zone).toBe('exile');
    expect(may(t, 0, 'Test Robot', 'back')).toBe(true);
    const pool = t.sc.state.players[0]!.pool.length;
    t.cast(0, 'Test Robot', undefined, 'back');
    expect([chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[0]!).name, pool - t.sc.state.players[0]!.pool.length]).toStrictEqual(['Test Racer', 3]);
  });
  it('from a graveyard and from the top of the library', () => {
    const yard = readCard('Test Keeper', 'Enchantment', '{1}', 'You may cast artifact spells from your graveyard.');
    const top = readCard('Test Spire', 'Enchantment', '{1}', 'You may look at the top card of your library any time.\nYou may cast artifact spells from the top of your library.');
    expect(may(playedWhole({ battlefield: [[yard], []], graveyards: [[robot], []], libraries: [wood, wood] }), 0, 'Test Robot', 'back')).toBe(true);
    expect(may(playedWhole({ battlefield: [[top], []], libraries: [spare, wood] }), 0, 'Test Robot', 'back')).toBe(true);
    expect(may(playedWhole({ battlefield: [[], []], graveyards: [[robot], []], libraries: [wood, wood] }), 0, 'Test Robot', 'back')).toBe(false);
  });
  it('not by one that has the spell cast for nothing (CR 118.9a)', () => {
    const t = playedWhole({ hands: [[readCard('Test Dig', 'Sorcery', '{0}', 'Exile the top card of your library. You may cast it this turn without paying its mana cost.')], []], libraries: [spare, wood] });
    t.cast(0, 'Test Dig');
    expect([may(t, 0, 'Test Robot'), may(t, 0, 'Test Robot', 'back')]).toStrictEqual([true, false]);
  });
});
