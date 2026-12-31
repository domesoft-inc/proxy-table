// "That player exiles the top card of their library" (CR 406.1), ingest (CR 702.115) and provoke (CR 702.39), played.
import { describe, expect, it } from 'vitest';
import { explainAbility } from './text/explain.js';
import { compileText } from './text/compile.js';
import { aimAt, both, fight, playTable, readCard, say, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

type Card = ReturnType<typeof written>;
const man = (name: string, pt: string, text = ''): Card => written(name, 'Creature — Drone', '{1}', text, { pt });
const spell = (name: string, text: string): Card => readCard(name, 'Sorcery', '{0}', text);
const filler = spell('Test Filler', 'Draw a card.');
const table = (hand: Card[], mine: Card[] = [], theirs: Card[] = [], theirLibrary: Card[] = [filler, filler, filler]): PlayTable =>
  playTable({ hands: [hand, []], battlefield: [mine, theirs], libraries: [[filler, basic('Forest'), basic('Forest')], theirLibrary] });
const sizes = (t: PlayTable): number[] => [...t.sc.state.zones.library.map((l) => l.length), t.sc.state.zones.exile.length];

describe('reading', () => {
  it.each([
    'Whenever ~ deals combat damage to a player, that player exiles the top ten cards of their library.',
    'When ~ enters, each opponent discards a card, loses 2 life, and exiles the top three cards of their library.',
    "{T}: Exile the top card of target player's library. If it's a land card, you gain 1 life.",
    'Ingest', 'Provoke', 'All Sliver creatures have provoke.',
  ])('%s', (line) => {
    expect(compileText(line).map((a) => a.conf)).toStrictEqual(['understood']);
  });

  it.each([
    'Whenever you draw a card, exile the top card of your library face down in two piles.',
    'Whenever ~ deals combat damage to a player, that player exiles the top card of your library.',
    'Whenever ~ deals combat damage to a player, that player exiles the top four cards of their library. If two or more of those cards have the same name, repeat this process.',
  ])('not: %s', (line) => {
    expect(compileText(line).map((a) => a.conf)).not.toContain('understood');
  });

  it('says whose library', () => {
    expect(explainAbility(compileText("{T}: Exile the top card of target player's library.")[0] as never)).toContain("target player's library");
  });
});

describe('the top of a library', () => {
  it('goes to exile face up, gives no leave to play it, and "exiled this way" counts it', () => {
    const t = table([spell('Test Dig', "Exile the top two cards of target opponent's library. You gain 3 life for each land card exiled this way.")], [], [], [filler, basic('Forest'), basic('Forest')]);
    t.cast(0, 'Test Dig');
    expect([sizes(t), t.life(0), t.sc.state.ruleEffects]).toStrictEqual([[3, 1, 2], 43, []]);
  });

  it('of the player the damage was dealt to; ingest does the same, and an empty library loses nothing', () => {
    const t = table([], [man('Test Drone', '1/1', 'Ingest')]);
    fight(t, [['Test Drone', 1]]);
    expect(sizes(t)).toStrictEqual([3, 2, 1]);
    const u = table([], [man('Test Drone', '1/1', 'Ingest')], [], []);
    fight(u, [['Test Drone', 1]]);
    expect([sizes(u), u.life(1)]).toStrictEqual([[3, 0, 0], 39]);
  });

  it('not for a blocked one that deals its damage to a creature', () => {
    const t = table([], [man('Test Drone', '1/1', 'Ingest')], [man('Test Wall', '0/4')]);
    fight(t, [['Test Drone', 1]], [['Test Wall', 'Test Drone']]);
    expect(sizes(t)).toStrictEqual([3, 3, 0]);
  });
});

describe('provoke', () => {
  const setup = (): PlayTable => {
    const t = table([], [man('Test Bully', '3/3', 'Provoke')], [man('Test Hider', '1/1')]);
    t.sc.find('Test Hider').status.tapped = true;
    return t;
  };

  it('the tapped creature untaps and must block (CR 509.1c)', () => {
    const t = setup();
    expect(() => fight(t, [['Test Bully', 1]], [], both(aimAt(['Test Hider']), say(true)))).toThrow();
    const u = setup();
    fight(u, [['Test Bully', 1]], [['Test Hider', 'Test Bully']], both(aimAt(['Test Hider']), say(true)));
    expect([u.sc.find('Test Hider').zone, u.life(1)]).toStrictEqual(['graveyard', 40]);
  });

  it('left alone when the player says no', () => {
    const t = setup();
    fight(t, [['Test Bully', 1]], [], both(aimAt(['Test Hider']), say(false)));
    expect([t.sc.find('Test Hider').status.tapped, t.life(1)]).toStrictEqual([true, 37]);
  });
});
