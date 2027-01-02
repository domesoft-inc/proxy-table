// "The exiled card" is the one the same ability exiled, whatever was sacrificed in between and whatever its source had
// exiled before (CR 406.6, 607.2a, 608.2c, 609.4b).
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { aimAt, both, fight, playedWhole, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const bear = (name: string) => readCard(name, 'Creature — Bear', '{1}{G}', '', '2/2');
const TAIL = "exile the top card of that player's library. Then you may sacrifice another creature or artifact. If you do, you may play the exiled card this turn, and mana of any type can be spent to cast it.";
const raider = readCard('Test Raider', 'Creature — Pirate', '{1}', 'Whenever ~ deals combat damage to a player, ' + TAIL, '2/2');
const playable = (t: PlayTable, seat = 0): string[] => t.names(legalActions(t.sc.state, t.sc.lib, seat).flatMap((a) => ('obj' in a && typeof a.obj === 'string' && t.sc.state.objects[a.obj]?.zone === 'exile' ? [a.obj] : [])));
/** Sacrifices the card of that name, or nothing. */
const giving = (name: string | null): Chooser => both(say(name !== null), (p, t) => (p.body.k === 'chooseObjects' && p.body.min > 0 && name !== null ? { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0] === name) } : undefined));

describe('after a sacrifice', () => {
  const table = (...more: ReturnType<typeof bear>[]): PlayTable => playedWhole({ pools: ['', ''], battlefield: [[raider, bear('Test Snack'), ...more, basic('Island', 'I1'), basic('Island', 'I2')]], libraries: [[basic('Forest')], [bear('Test Loot'), bear('Test Next')]] });
  it('the library’s card may be cast, with any mana, and not what was sacrificed', () => {
    const t = table();
    fight(t, [['Test Raider', 1]], [], giving('Test Snack'));
    expect([t.sc.find('Test Loot').zone, t.sc.find('Test Snack').zone, t.sc.find('Test Next').zone]).toEqual(['exile', 'graveyard', 'library']);
    expect(playable(t)).toEqual(['Test Loot']);
    t.cast(0, 'Test Loot');
    expect([t.sc.find('Test Loot').zone, t.sc.find('Test Loot').controller, t.sc.find('Test Loot').owner]).toEqual(['battlefield', 0, 1]);
  });
  it('the sacrificed one goes into exile as well: it is still not the exiled card', () => {
    const t = table(readCard('Test Void', 'Enchantment', '{1}', 'If a creature would die, exile it instead.'));
    fight(t, [['Test Raider', 1]], [], giving('Test Snack'));
    expect(t.sc.find('Test Snack').zone).toBe('exile');
    expect(playable(t)).toEqual(['Test Loot']);
  });
  it('nothing sacrificed: nobody plays it', () => {
    const t = table();
    fight(t, [['Test Raider', 1]], [], giving(null));
    expect([t.sc.find('Test Loot').zone, playable(t), playable(t, 1)]).toEqual(['exile', [], []]);
  });
});

describe('one exiled by the same permanent before', () => {
  const ability = (end: string) => readCard('Test Cage', 'Artifact', '{1}', "{0}: Exile the top card of target opponent's library. Then you may sacrifice another creature or artifact. If you do, you may " + end);
  const table = (end: string): PlayTable => playedWhole({ battlefield: [[ability(end), bear('Test Snack')]], libraries: [[basic('Forest')], [bear('Test First'), bear('Test Second'), bear('Test Third')]] });
  it('is not the exiled card now: a leave for the turn', () => {
    const t = table('play the exiled card this turn, and mana of any type can be spent to cast it.');
    t.activate(0, 'Test Cage', 0, both(aimAt([1]), giving(null)));
    t.activate(0, 'Test Cage', 0, both(aimAt([1]), giving('Test Snack')));
    expect(['Test First', 'Test Second'].map((n) => t.sc.find(n).zone)).toEqual(['exile', 'exile']);
    expect(playable(t)).toEqual(['Test Second']);
    // Nor is one exiled later.
    t.activate(0, 'Test Cage', 0, both(aimAt([1]), giving(null)));
    expect(playable(t)).toEqual(['Test Second']);
  });
  it('nor where it is cast at once', () => {
    const t = table('cast the exiled card without paying its mana cost.');
    t.activate(0, 'Test Cage', 0, both(aimAt([1]), giving(null)));
    t.activate(0, 'Test Cage', 0, both(aimAt([1]), giving('Test Snack')));
    expect(['Test First', 'Test Second'].map((n) => t.sc.find(n).zone)).toEqual(['exile', 'battlefield']);
  });
});

it('the moment said first, and for a price', () => {
  const t = playedWhole({ battlefield: [[readCard('Test Cage', 'Artifact', '{1}', '{0}: Exile the top card of your library. You may pay {1}. If you do, until end of turn, you may play the exiled card.')]], libraries: [[bear('Test Loot')], []] });
  t.activate(0, 'Test Cage', 0, say(true));
  expect(playable(t)).toEqual(['Test Loot']);
});
it('nothing exiled it: left to the players', () =>
  expect(readings(written('Test Words', 'Sorcery', '{0}', 'Draw a card. You may play the exiled card this turn.'))).toEqual(['none']));
