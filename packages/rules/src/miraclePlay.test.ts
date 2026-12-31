// Miracle (CR 702.94) from card text to the table.
import { describe, expect, it } from 'vitest';
import { viewFor } from './view.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';
import { basic } from './testing/scenario.js';

const wonder = readCard('Test Wonder', 'Sorcery', '{5}{W}', 'You gain 7 life.\nMiracle {W} (You may cast this card for its miracle cost when you draw it if it’s the first card you drew this turn.)');
const study = readCard('Test Study', 'Instant', '{U}', 'Draw two cards.');
const again = readCard('Test Study Again', 'Instant', '{U}', 'Draw two cards.');
const woods = Array.from({ length: 10 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const say = (yes: boolean, seen: string[] = []): Chooser => (p) => {
  if (p.body.k !== 'yesNo') return undefined;
  seen.push(p.title);
  return { k: 'yesNo', yes };
};
/** The first of a library is its top card. */
const table = (top: typeof woods): PlayTable => playTable({ hands: [[study, again]], libraries: [[...top, ...woods], woods] });

describe('Miracle (CR 702.94)', () => {
  it('is revealed as the first card drawn, before the rest of the draw, and cast for its cost', () => {
    const t = table([wonder]);
    const seen: string[] = [];
    let handThen = -1;
    t.cast(0, 'Test Study', (p, u) => { if (p.title === 'drawing a card') handThen = u.sc.state.zones.hand[0]!.length; return say(true, seen)(p, u); });
    expect([seen[0], handThen]).toStrictEqual(['drawing a card', 2]);
    expect([t.life(0), t.sc.find('Test Wonder').zone, t.sc.state.zones.hand[0]!.length]).toStrictEqual([47, 'graveyard', 2]);
  });
  it('stays hidden when it is not revealed, and the draw goes on', () => {
    const t = table([wonder]);
    t.cast(0, 'Test Study', say(false));
    expect([t.life(0), t.sc.find('Test Wonder').zone, t.sc.find('Test Wonder').revealedTo, t.sc.state.zones.hand[0]!.length]).toStrictEqual([40, 'hand', [], 3]);
  });
  it('tells the others nothing of the card while the player decides', () => {
    const t = table([wonder]);
    let others = '';
    t.cast(0, 'Test Study', (p, u) => { if (p.title === 'drawing a card') others = JSON.stringify(viewFor(u.sc.state, u.sc.lib, 1)); return say(false)(p, u); });
    expect(others).toContain('Test Study');
    expect(others).not.toContain('Test Wonder');
    expect(others).not.toContain('miracle');
  });
  it('is open to everyone only until its ability has left the stack: resolved, countered or gone (CR 702.94b)', () => {
    const seen = (t: PlayTable) => JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1)).includes('Test Wonder');
    const t = table([wonder]);
    const open: boolean[] = [];
    // Shown at the draw, then not cast as the ability resolves.
    t.cast(0, 'Test Study', (p, u) => { if (p.body.k !== 'yesNo') return undefined; open.push(seen(u)); return { k: 'yesNo', yes: p.title === 'drawing a card' }; });
    expect(open).toStrictEqual([false, true]);
    expect([t.sc.find('Test Wonder').zone, t.sc.find('Test Wonder').revealedTo, seen(t)]).toStrictEqual(['hand', [], false]);
    // While the ability waits on the stack the card lies open; countered, it is hidden again.
    const stop = readCard('Test Stop', 'Instant', '{U}', 'Counter target activated or triggered ability.');
    const u = playTable({ hands: [[study, stop]], libraries: [[wonder, ...woods], woods] });
    u.put(0, 'Test Study');
    u.d.run((s) => s.pending !== null, 300);
    u.d.act(0, { t: 'answer', prompt: u.sc.state.pending!.prompts[0]!.id, answer: { k: 'yesNo', yes: true } });
    expect([u.sc.state.zones.stack.length, seen(u)]).toStrictEqual([1, true]);
    u.put(0, 'Test Stop', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: u.sc.state.zones.stack[0]! }]] } : undefined));
    expect(seen(u)).toBe(true);
    u.settle();
    expect([u.sc.find('Test Wonder').zone, u.sc.find('Test Wonder').revealedTo, u.life(0)]).toStrictEqual(['hand', [], 40]);
  });
  it('is not asked for a card that was not the first of the turn', () => {
    const second = table([basic('Forest', 'First Wood'), wonder]);
    const seen: string[] = [];
    second.cast(0, 'Test Study', say(true, seen));
    expect([seen, second.life(0)]).toStrictEqual([[], 40]);
    const later = table([basic('Forest', 'First Wood'), basic('Forest', 'Second Wood'), wonder]);
    later.cast(0, 'Test Study', say(true, seen));
    later.cast(0, 'Test Study Again', say(true, seen));
    expect([seen, later.sc.find('Test Wonder').zone]).toStrictEqual([[], 'hand']);
  });
  it('works in the draw step, with targets', () => {
    const bolt = readCard('Test Spark', 'Sorcery', '{4}{R}{R}', 'Test Spark deals 5 damage to any target.\nMiracle {0}');
    const t = playTable({ libraries: [woods, [bolt, ...woods]] });
    const aim = aimAt([0]);
    t.d.run((s) => s.pending !== null && s.turn.active === 1, 300);
    expect(t.sc.state.pending?.prompts[0]).toMatchObject({ seat: 1, title: 'drawing a card', private: true });
    t.settle((p, s) => say(true)(p, s) ?? aim(p, s));
    expect(t.life(0)).toBe(35);
  });
  it('with {X} in the cost, X is chosen as it is cast (CR 107.3b)', () => {
    const t = playTable({ hands: [[study]], libraries: [[readCard('Test Host', 'Sorcery', '{X}{X}{W}{W}', 'You gain X life.\nMiracle {X}{W}'), ...woods], woods] });
    t.cast(0, 'Test Study', (p, u) => (p.body.k === 'x' ? { k: 'x', x: 2 } : say(true)(p, u)));
    expect(t.life(0)).toBe(42);
  });
  it('stops a player whose deck has such a card at every first draw, so that the stop says nothing of the card', () => {
    const plainOne = basic('Forest', 'First Wood');
    const told = (first: typeof wonder, last: typeof wonder) => {
      const t = playTable({ hands: [[study, again]], libraries: [[first, ...woods, last], woods] });
      let others = '';
      t.cast(0, 'Test Study', (p, u) => { if (p.title === 'drawing a card') others = JSON.stringify(viewFor(u.sc.state, u.sc.lib, 1)); return undefined; });
      return { others, asked: t.asked.filter((p) => p.body.k !== 'pay'), hand: t.hand(0).length };
    };
    const [plain, miracle] = [told(plainOne, wonder), told(wonder, plainOne)];
    expect(plain.asked).toMatchObject([{ seat: 0, private: true, title: 'drawing a card', body: { k: 'chooseObjects', from: [], max: 0 } }]);
    expect([plain.others !== '', plain.hand]).toStrictEqual([true, 3]);
    expect(plain.others).toBe(miracle.others);
    // Without such a card in the deck there is no stop.
    const none = playTable({ hands: [[study]], libraries: [woods, woods] });
    none.cast(0, 'Test Study');
    expect(none.asked.filter((p) => p.body.k !== 'pay')).toStrictEqual([]);
  });
  it('is left by hand on a land, and with a cost that is not one', () => {
    expect(readings(written('Test Field', 'Land', '', 'Miracle {W}'))).toStrictEqual(['none']);
    expect(readings(written('Test Odd', 'Sorcery', '{W}', 'Miracle with a bow'))[0]).toBe('none');
  });
});
