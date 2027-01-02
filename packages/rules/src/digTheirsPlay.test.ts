// Cards of another player's library exiled face down for you to play, and a card its owner may play for more (CR 406.3, 601.2f).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const lib = [creature('Test Elk', '{1}{G}', 2, 2), basic('Forest'), creature('Test Ox', '{1}', 1, 1), creature('Test Owl', '{1}', 1, 1)];
const mayCast = (t: PlayTable, seat: number, name: string): boolean => playableActions(t.sc.state, t.sc.lib, seat).some((h) => h.obj !== null && t.names([h.obj])[0] === name && h.action.t === 'cast');
const noHands = (t: PlayTable): void => expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);

describe("the top cards of an opponent's library", () => {
  const card = readCard('Test Pry', 'Sorcery', '{B}', "Look at the top three cards of target opponent's library, exile one of them face down, then put the rest on the bottom of that library in a random order. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.");
  const play = (): PlayTable => {
    const t = playTable({ hands: [[card], []], libraries: [[], lib] });
    t.cast(0, 'Test Pry', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Elk')] } : undefined));
    return t;
  };
  it('one is exiled, which only the one who looked may see and cast; the rest go to the bottom', () => {
    const t = play();
    noHands(t);
    const elk = t.sc.find('Test Elk');
    expect([elk.zone, elk.status.faceDown, t.names(t.sc.state.zones.library[1] ?? []).at(-1)]).toEqual(['exile', true, 'Test Owl']);
    expect([JSON.stringify(viewFor(t.sc.state, t.sc.lib, 0)).includes('Test Elk'), JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1)).includes('Test Elk')]).toEqual([true, false]);
    expect([mayCast(t, 0, 'Test Elk'), mayCast(t, 1, 'Test Elk')]).toEqual([true, false]);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => [p.seat, p.private])).toEqual([[0, true]]);
  });
  it('it is cast, and comes under the control of its caster', () => {
    const t = play();
    t.cast(0, 'Test Elk');
    expect([t.sc.find('Test Elk').zone, t.sc.find('Test Elk').controller, t.sc.find('Test Elk').status.faceDown]).toEqual(['battlefield', 0, false]);
  });
  it('any number of them, and the others back in the order chosen', () => {
    const sift = readCard('Test Sift', 'Sorcery', '{B}', "Look at the top four cards of target player's library. Exile any number of those cards, then put the rest back in any order.");
    const t = playTable({ hands: [[sift], []], libraries: [[], lib] });
    let asked = 0;
    const aim = aimAt([1]);
    const choose: Chooser = (p, table) => (p.body.k !== 'chooseObjects' ? aim(p, table) : { k: 'chooseObjects', objs: (asked++ === 0 ? ['Test Elk', 'Test Ox'] : ['Test Owl', 'Forest']).map((n) => t.sc.id(n)) });
    t.cast(0, 'Test Sift', choose);
    noHands(t);
    expect([t.names(t.sc.state.zones.library[1] ?? []), t.sc.find('Test Elk').zone, t.sc.find('Test Ox').zone]).toEqual([['Forest', 'Test Owl'], 'exile', 'exile']);
  });
  it('any number of them under it and the others on top: you say which stay, and both orders', () => {
    const sink = readCard('Test Sink', 'Sorcery', '{B}', "Look at the top four cards of target player's library. Put any number of them on the bottom of that library in any order and the rest on top of the library in any order.");
    const t = playTable({ hands: [[sink], []], libraries: [[], [...lib, basic('Swamp')]] });
    let asked = 0;
    const aim = aimAt([1]);
    t.cast(0, 'Test Sink', (p, table) => (p.body.k !== 'chooseObjects' ? aim(p, table) : { k: 'chooseObjects', objs: (asked++ === 0 ? ['Test Ox', 'Test Elk'] : ['Test Owl', 'Forest']).map((n) => t.sc.id(n)) }));
    noHands(t);
    expect(t.names(t.sc.state.zones.library[1] ?? []).reverse()).toEqual(['Test Ox', 'Test Elk', 'Swamp', 'Test Owl', 'Forest']);
  });
  it('a search exiles it face down', () => {
    const grasp = readCard('Test Grasp', 'Sorcery', '{B}', "Search target opponent's library for a card and exile it face down. Then that player shuffles. You may play that card for as long as it remains exiled.");
    const t = playTable({ hands: [[grasp], []], libraries: [[], lib] });
    t.cast(0, 'Test Grasp', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Ox')] } : undefined));
    noHands(t);
    expect([t.sc.find('Test Ox').status.faceDown, mayCast(t, 0, 'Test Ox'), JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1)).includes('Test Ox')]).toEqual([true, true, false]);
  });
});

describe('its owner may play it for as long as it remains exiled', () => {
  const card = readCard('Test Partition', 'Instant', '{W}', 'Exile target nonland permanent. For as long as that card remains exiled, its owner may play it. A spell cast by an opponent this way costs {2} more to cast.');
  const run = (whose: 0 | 1, pool: string) => {
    const elk = [creature('Test Elk', '{1}{G}', 2, 2)];
    const t = playTable({ hands: [[card], []], battlefield: whose === 0 ? [elk, []] : [[], elk], pools: [whose === 0 ? 'W' + pool : 'W', whose === 1 ? pool : ''], turn: { active: whose, priority: 0 } });
    t.cast(0, 'Test Partition');
    noHands(t);
    return t;
  };
  it('an opponent pays {2} more', () => {
    expect([mayCast(run(1, 'GGG'), 1, 'Test Elk'), mayCast(run(1, 'GGGG'), 1, 'Test Elk')]).toEqual([false, true]);
    const t = run(1, 'GGGGG');
    t.cast(1, 'Test Elk');
    expect([t.sc.find('Test Elk').zone, t.sc.state.players[1]?.pool.length]).toEqual(['battlefield', 1]);
  });
  it('you do not', () => expect([mayCast(run(0, 'G'), 0, 'Test Elk'), mayCast(run(0, 'GG'), 0, 'Test Elk')]).toEqual([false, true]));
  it('a token exiled is no card, and nothing is left to the players', () => {
    const t = playTable({ hands: [[readCard('Test Take', 'Instant', '{W}', 'Exile target nonland permanent. You may cast that card for as long as it remains exiled, and mana of any type can be spent to cast that spell.')], []], battlefield: [[], [{ ...creature('Test Elk', '{1}', 2, 2), card: { ...creature('Test Elk', '{1}', 2, 2).card, isToken: true } }]] });
    t.cast(0, 'Test Take');
    noHands(t);
  });
});
