// "Discard one or more land cards. When you do, return up to that many ..." (CR 603.12), "you may play
// cards exiled with ~" while you've sacrificed a nontoken permanent (CR 607.2a, 611.3a), and "each
// discard a card or sacrifice a permanent" with the land cards that went to graveyards (CR 101.4).
import { describe, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './engine.js';
import { legalActions } from './index.js';
import { fight, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const faun = () => readCard('Test Faun', 'Creature — Satyr', '{3}{G}', 'When Test Faun enters, you may discard one or more land cards. When you do, return up to that many target nonland permanent cards from your graveyard to your hand.', '4/3');
const razer = () => readCard('Test Razer', 'Creature — Insect', '{2}{R}', "Whenever you sacrifice a nontoken permanent, exile the top card of your library.\nDuring your turn, as long as you've sacrificed a nontoken permanent this turn, you may play cards exiled with Test Razer.\n{T}, Sacrifice a land: Add {R}{R}.", '3/3');
const waker = () => readCard('Test Waker', 'Creature — Insect', '{3}{B}', 'Whenever Test Waker attacks, you and defending player each discard a card or sacrifice a permanent. You draw a card for each land card put into a graveyard this way.', '4/4');
const ids = (t: PlayTable, ...names: string[]) => names.map((n) => t.sc.id(n));
const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);

describe('as many as were discarded', () => {
  const table = () => playTable({ hands: [[faun(), basic('Forest'), basic('Swamp'), basic('Plains'), creature('Test Bear', '{1}', 2, 2)], []], graveyards: [[creature('Test Ox', '{1}', 2, 2), creature('Test Elk', '{1}', 2, 2), creature('Test Cat', '{1}', 2, 2)], []] });
  it('two lands discarded: up to two targets, chosen after the discard', () => {
    const t = table();
    const seen: unknown[] = [];
    t.cast(0, 'Test Faun', (p) => {
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
      if (p.body.k === 'chooseObjects') { seen.push([p.body.min, t.names(p.body.from).sort()]); return { k: 'chooseObjects', objs: ids(t, 'Forest', 'Swamp') }; }
      if (p.body.k === 'targets') { seen.push([p.body.reqs[0]?.min, p.body.reqs[0]?.max]); return { k: 'targets', chosen: [ids(t, 'Test Ox', 'Test Cat').map((obj) => ({ obj }))] }; }
      return undefined;
    });
    expect(seen).toStrictEqual([[1, ['Forest', 'Plains', 'Swamp']], [0, 2]]);
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Plains', 'Test Bear', 'Test Cat', 'Test Ox']);
  });
  it('declined, or with no land to discard, nothing triggers', () => {
    const t = table();
    t.cast(0, 'Test Faun', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [ids(t, 'Test Ox').map((obj) => ({ obj }))] } : undefined));
    expect(t.hand(0)).toHaveLength(4);
    const u = playTable({ hands: [[faun()], []], graveyards: [[creature('Test Ox', '{1}', 2, 2)], []] });
    u.cast(0, 'Test Faun', yes);
    expect(u.hand(0)).toHaveLength(0);
    expect(u.asked.some((p) => p.body.k === 'targets')).toBe(false);
  });
});

describe('cards exiled with it, while something was sacrificed', () => {
  const token = 'Create a Treasure token.';
  const table = () => playTable({ battlefield: [[placed(razer(), {}), basic('Mountain'), basic('Mountain')], []], hands: [[written('Test Hoard', 'Sorcery', '{R}', token), written('Test Rite', 'Sorcery', '{R}', 'Sacrifice a land.')], []], libraries: [[basic('Swamp'), creature('Test Bear', '{1}', 2, 2)], []] });
  const mayPlay = (t: PlayTable, name: string) => legalActions(t.sc.state, t.sc.lib, 0).some((a) => (a.action.t === 'cast' || a.action.t === 'playLand') && a.obj === t.sc.id(name));
  it('may be played in your turn once a nontoken permanent was sacrificed, lands too, and not by another player or in another turn', () => {
    const t = table();
    t.cast(0, 'Test Rite', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    const top = t.sc.state.zones.exile;
    expect(top).toHaveLength(1);
    const name = t.names(top)[0]!;
    expect(mayPlay(t, name)).toBe(true);
    while (t.sc.state.turn.active === 0) { const w = waitingOn(t.sc.state)[0]!; t.d.act(w.seat, defaultAnswer(t.sc.state, t.sc.lib, w.seat)!); }
    expect(legalActions(t.sc.state, t.sc.lib, 1).some((a) => a.obj === top[0])).toBe(false);
    expect(mayPlay(t, name)).toBe(false);
  });
  it('a sacrificed token is not enough: nothing is exiled', () => {
    const t = table();
    t.cast(0, 'Test Hoard');
    const treasure = t.sc.state.zones.battlefield.find((id) => t.names([id])[0] === 'Treasure')!;
    const a = legalActions(t.sc.state, t.sc.lib, 0).find((x) => x.obj === treasure);
    t.d.act(0, a!.action);
    t.settle();
    expect(t.sc.state.zones.battlefield).not.toContain(treasure);
    expect(t.sc.state.zones.exile).toHaveLength(0);
  });
});

describe('a card or a permanent', () => {
  const table = () => playTable({ players: 3, battlefield: [[placed(waker(), {})], [placed(creature('Test Ogre', '{1}', 3, 3), {}), basic('Island')], [basic('Swamp')]], hands: [[basic('Forest'), basic('Plains')], [creature('Test Cat', '{1}', 1, 1)], [basic('Mountain')]], libraries: [Array.from({ length: 5 }, () => creature('Test Elk', '{1}', 1, 1)), [], []] });
  const gives = (mine: string, theirs: string): Chooser => (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id(p.seat === 0 ? mine : theirs)] } : undefined);
  it('each chooses either; land cards count wherever they came from, and only you and the defending player are asked', () => {
    const t = table();
    fight(t, [['Test Waker', 1]], [], gives('Forest', 'Island'));
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Plains', 'Test Elk', 'Test Elk']);
    expect(t.names(t.hand(1))).toStrictEqual(['Test Cat']);
    expect(t.hand(2)).toHaveLength(1);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => [p.seat, p.private])).toStrictEqual([[0, true], [1, true]]);
  });
  it('no land card, no draw', () => {
    const t = table();
    fight(t, [['Test Waker', 1]], [], gives('Test Waker', 'Test Cat'));
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Forest', 'Plains']);
    expect(t.names(t.sc.state.zones.graveyard[1]!)).toStrictEqual(['Test Cat']);
  });
});

describe('near misses', () => {
  const says = (text: string) => readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' }));
  it('are left to the players', () => {
    // Nothing on the card exiles anything.
    expect(says('You may play cards exiled with Test Odd.')).toStrictEqual(['none']);
    // Nothing says how many.
    expect(says('When Test Odd enters, destroy up to that many target creatures.')).toStrictEqual(['none']);
    expect(says('When Test Odd enters, you may tap Test Odd. When you do, destroy up to that many target creatures.')).toStrictEqual(['none']);
    expect(says('When Test Odd attacks, you and defending player each discard a card or lose 2 life.')).toStrictEqual(['none']);
  });
});
