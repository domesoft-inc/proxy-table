// Dungeons (CR 309, 701.49) and the initiative (CR 727), from card text to the table.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { DUNGEONS, DUNGEON_NAMES } from './dungeons.js';
import type { DungeonName } from './dungeons.js';
import { apply } from './engine.js';
import { countNamed, countersOf, fight, pick, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const delve = readCard('Test Delve', 'Sorcery', '{0}', 'Venture into the dungeon.');
const banner = readCard('Test Banner', 'Sorcery', '{0}', 'You take the initiative.');
const ox = creature('Test Ox', '{1}', 2, 2);
const woods = Array.from({ length: 30 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
/** Ventures n times, each time with another copy of the card. */
const delves = (n: number) => Array.from({ length: n }, (_x, i) => ({ ...delve, card: { ...delve.card, name: 'Test Delve ' + i } }));

/** Answers a choice of dungeon or room with the first of these words that is offered. */
const go = (...words: string[]): Chooser => (p) => {
  if (p.body.k !== 'modes') return undefined;
  const { texts } = p.body;
  return { k: 'modes', modes: [Math.max(0, texts.findIndex((x) => words.some((w) => x.startsWith(w))))] };
};
const room = (t: PlayTable, seat = 0) => viewFor(t.sc.state, t.sc.lib, 1).players[seat]?.dungeon?.room;
const put = (t: PlayTable, name: DungeonName, at: number, seat = 0) => t.d.act(0, { t: 'fix', op: { op: 'dungeon', seat, name, room: at } });
const say = (...choosers: Chooser[]): Chooser => (p, t) => { for (const c of choosers) { const a = c(p, t); if (a) return a; } return undefined; };

describe('venturing (CR 701.49, 309.5)', () => {
  it('enters a dungeon of the player\'s choice on its first room, whose ability triggers, and goes on where the arrows lead', () => {
    const t = playTable({ hands: [delves(3)], libraries: [woods, woods] });
    t.cast(0, 'Test Delve 0', go('Dungeon of the Mad Mage'));
    expect([room(t), t.life(0)]).toStrictEqual(['Yawning Portal', 41]);
    // One arrow: nothing to ask but the scry.
    t.cast(0, 'Test Delve 1');
    expect(room(t)).toBe('Dungeon Level');
    t.cast(0, 'Test Delve 2', go('Goblin Bazaar'));
    expect([room(t), countNamed(t, 'Treasure')]).toStrictEqual(['Goblin Bazaar', 1]);
    const offered = t.asked.filter((p) => p.body.k === 'modes').map((p) => (p.body.k === 'modes' ? p.body.texts.length : 0));
    expect(offered).toStrictEqual([3, 2]);
  });
  it('completes the dungeon once the last room\'s ability has left the stack, not before (CR 309.6)', () => {
    const watcher = readCard('Test Watcher', 'Creature — Wolf', '{1}', "Whenever you complete a dungeon, create a 2/2 green Wolf creature token.\nTest Watcher gets +1/+1 as long as you've completed a dungeon.", '1/1');
    const t = playTable({ hands: [delves(2)], battlefield: [[watcher]], libraries: [woods, woods] });
    put(t, 'Lost Mine of Phandelver', 4);
    t.put(0, 'Test Delve 0');
    t.d.run((s) => s.zones.stack.length === 1 && s.players[0]?.dungeon?.room === 6, 50);
    expect([room(t), t.sc.state.players[0]?.dungeons]).toStrictEqual(['Temple of Dumathoin', undefined]);
    const hand = t.hand(0).length;
    t.settle();
    expect([room(t), t.sc.state.players[0]?.dungeons, countNamed(t, 'Wolf'), t.hand(0).length - hand]).toStrictEqual([undefined, ['Lost Mine of Phandelver'], 1, 1]);
    expect(viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.rules?.name === 'Test Watcher')?.rules?.pt).toStrictEqual([2, 2]);
    // The next venture enters a new one.
    t.cast(0, 'Test Delve 1', go('Tomb'));
    expect([room(t), t.life(0), t.life(1)]).toStrictEqual(['Trapped Entry', 39, 39]);
  });
  it('a room ability triggers once more for each "trigger an additional time"', () => {
    const guide = readCard('Test Guide', 'Creature — Human', '{1}', 'Room abilities of dungeons you own trigger an additional time.', '1/1');
    const t = playTable({ hands: [delves(1)], battlefield: [[guide], [guide]], libraries: [woods, woods] });
    t.cast(0, 'Test Delve 0', go('Dungeon of the Mad Mage'));
    expect(t.life(0)).toBe(42);
  });
  it('the Mad Wizard\'s Lair shows three cards and one of them may be cast for nothing; they are hidden again', () => {
    const beast = creature('Test Beast', '{9}', 5, 5);
    const t = playTable({ hands: [delves(1)], libraries: [[beast, ...woods], woods] });
    put(t, 'Dungeon of the Mad Mage', 8);
    let shown = '';
    t.cast(0, 'Test Delve 0', say((p, u) => { if (p.body.k === 'yesNo' || p.body.k === 'chooseObjects') shown += JSON.stringify(viewFor(u.sc.state, u.sc.lib, 1)); return undefined; },
      (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined), (p, u) => (p.body.k === 'chooseObjects' ? pick('Test Beast')(p, u) : undefined)));
    expect(shown).toContain('Test Beast');
    expect([t.sc.find('Test Beast').zone, t.hand(0).length, t.hand(0).every((id) => t.sc.state.objects[id]?.revealedTo !== 'all')]).toStrictEqual(['battlefield', 2, true]);
    expect(t.sc.state.players[0]?.dungeons).toStrictEqual(['Dungeon of the Mad Mage']);
  });
  it('the Tomb: each player loses 2 life or gives something up, the Oubliette takes four things, the Cradle makes its God', () => {
    const t = playTable({ hands: [delves(3)], battlefield: [[ox, basic('Swamp'), readCard('Test Cup', 'Artifact', '{1}', '')], [ox]], libraries: [woods, woods] });
    put(t, 'Tomb of Annihilation', 2);
    t.cast(0, 'Test Delve 0', (p) => (p.seat === 1 && p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect([room(t), t.life(0), t.life(1), countNamed(t, 'Test Ox')]).toStrictEqual(['Sandfall Cell', 38, 40, 1]);
    put(t, 'Tomb of Annihilation', 1);
    t.cast(0, 'Test Delve 1', go('Oubliette'));
    expect([t.hand(0).length, t.sc.state.zones.battlefield.length]).toStrictEqual([0, 0]);
  });
  it('the Undercity\'s last room puts a creature onto the battlefield with three counters and hexproof', () => {
    const t = playTable({ hands: [delves(1)], libraries: [[...woods.slice(0, 5), ox, ...woods.slice(5)], woods] });
    put(t, 'Undercity', 8);
    t.cast(0, 'Test Delve 0');
    const seen = viewFor(t.sc.state, t.sc.lib, 1).battlefield.find((o) => o.rules?.name === 'Test Ox');
    expect([countersOf(t, 'Test Ox'), JSON.stringify(seen?.rules).includes('hexproof')]).toStrictEqual([3, true]);
    expect(t.sc.state.zones.library[0]).toHaveLength(30);
  });
  it('every room\'s arrows lead somewhere, and only the last has none', () => {
    for (const name of DUNGEON_NAMES) {
      const rooms = DUNGEONS[name];
      expect(new Set(rooms.flatMap((r) => r.to)).size, name).toBe(rooms.length - 1);
      expect(rooms.map((r, i) => r.to.every((x) => x > i && x < rooms.length) && (r.to.length === 0) === (i === rooms.length - 1)).every(Boolean), name).toBe(true);
    }
  });
});

describe('the initiative (CR 727)', () => {
  it('taken: into Undercity, also when the player has it already (CR 727.5)', () => {
    const second = readCard('Test Banner Two', 'Sorcery', '{0}', 'You take the initiative.');
    const t = playTable({ hands: [[banner, second]], libraries: [woods, woods] });
    t.cast(0, 'Test Banner', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect([room(t), t.hand(0).length, viewFor(t.sc.state, t.sc.lib, 1).players[0]?.initiative]).toStrictEqual(['Secret Entrance', 2, true]);
    t.cast(0, 'Test Banner Two', go('Lost Well'));
    expect(room(t)).toBe('Lost Well');
  });
  it('a player in another dungeon goes on in that one (CR 701.49d)', () => {
    const t = playTable({ hands: [[banner]], libraries: [woods, woods] });
    put(t, 'Dungeon of the Mad Mage', 1);
    t.cast(0, 'Test Banner');
    expect(room(t)).toBe('Dungeon Level');
  });
  it('several creatures that deal combat damage take it once, and their player ventures once', () => {
    const t = playTable({ battlefield: [[ox, creature('Test Yak', '{1}', 1, 1)]], libraries: [woods, woods] });
    t.d.act(0, { t: 'fix', op: { op: 'initiative', seat: 1 } });
    expect(t.sc.state.players[1]?.dungeon).toBeUndefined();
    fight(t, [['Test Ox', 1], ['Test Yak', 1]]);
    expect([t.sc.state.initiative, room(t), room(t, 1)]).toStrictEqual([0, 'Secret Entrance', undefined]);
  });
  it('ventures in the upkeep of the player who has it', () => {
    const t = playTable({ libraries: [woods, woods] });
    t.d.act(0, { t: 'fix', op: { op: 'initiative', seat: 1 } });
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.zones.stack.length === 0, 300);
    expect(room(t, 1)).toBe('Secret Entrance');
  });
  it('goes to the active player when its holder leaves, who ventures (CR 727.4)', () => {
    const t = playTable({ players: 3, libraries: [woods, woods, woods] });
    t.d.act(0, { t: 'fix', op: { op: 'initiative', seat: 2 } });
    t.d.act(2, { t: 'concede' });
    t.settle();
    expect([t.sc.state.initiative, room(t)]).toStrictEqual([0, 'Secret Entrance']);
  });
});

describe('by hand, and the computer player', () => {
  it('a fix sets the room, the dungeons completed and the initiative, and triggers nothing; a wrong room is refused', () => {
    const t = playTable({ libraries: [woods, woods] });
    put(t, 'Dungeon of the Mad Mage', 9);
    t.d.act(0, { t: 'fix', op: { op: 'dungeonDone', seat: 1, name: 'Undercity', done: true } });
    expect(t.sc.state.zones.stack).toHaveLength(0);
    const v = viewFor(t.sc.state, t.sc.lib, null).players;
    expect(v[1]?.dungeonsDone).toStrictEqual(['Undercity']);
    expect(apply(t.sc.state, t.sc.lib, 0, { t: 'fix', op: { op: 'dungeon', seat: 0, name: 'Undercity', room: 12 } }, t.sc.state.v).ok).toBe(false);
    t.d.act(0, { t: 'fix', op: { op: 'dungeonDone', seat: 1, name: 'Undercity', done: false } });
    t.d.act(0, { t: 'fix', op: { op: 'dungeon', seat: 0, name: null, room: 1 } });
    expect([t.sc.state.players[0]?.dungeon, t.sc.state.players[1]?.dungeons]).toStrictEqual([undefined, undefined]);
  });
  it('the computer player goes through a dungeon to its end', () => {
    // Enough for the longest way through any of them.
    const t = playTable({ hands: [delves(10)], battlefield: [[ox], [ox]], libraries: [woods, woods] });
    const own: string[] = [];
    const bot: Chooser = (p, u) => {
      const a = decide(viewFor(u.sc.state, u.sc.lib, p.seat), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.4 });
      if (p.body.k === 'modes') own.push(a?.t === 'answer' && a.prompt === p.id ? a.answer.k : 'none');
      return a?.t === 'answer' ? a.answer : undefined;
    };
    for (let i = 0; i < 10 && !t.sc.state.players[0]?.dungeons?.length; i++) t.cast(0, 'Test Delve ' + i, bot);
    // Each choice of a dungeon or a room was answered by the computer player, not by the default.
    expect(own.length).toBeGreaterThan(1);
    expect(own.filter((k) => k !== 'modes')).toEqual([]);
    expect(t.sc.state.players[0]?.dungeons).toHaveLength(1);
  });
});

describe('what cards say of them', () => {
  const all = (text: string) => readings(written('Test Card', 'Creature — Elf', '{1}', text, { pt: '1/1' }));
  it('is read', () => {
    for (const text of ['Whenever this creature attacks, venture into the dungeon. (Reminder.)', 'When this creature enters, you take the initiative.', "When Test Card enters, if you haven't completed Tomb of Annihilation, return Test Card to its owner's hand and venture into the dungeon.",
      'Whenever Test Card attacks, if you have the initiative, draw a card.', '{T}: Add {C}. If you have the initiative, add {C}{C} instead.', 'Room abilities of dungeons you own trigger an additional time.']) expect(all(text), text).toStrictEqual(['understood']);
  });
  it('near misses are not', () => {
    for (const text of ['Whenever this creature attacks, venture into the Baldur dungeon.', 'When this creature enters, take the initiative token.', 'Whenever you have completed three dungeons, draw a card.', 'Room abilities trigger an additional time.']) expect(all(text), text).not.toContain('understood');
  });
});
