// What made the mana a spell takes (CR 106.3, 106.6, 601.2h), a limit to the counters on a permanent (CR 101.2, 122.1), and
// requirements to attack in a player's next turn (CR 508.1d, 611.2c).
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec, Placement } from './testing/scenario.js';
import { creature, placed } from './testing/scenario.js';
import { attackOptions } from './combat.js';
import { explainAbility } from './text/explain.js';

const beast = (text: string, cost = '{1}', name = 'Test Beast') => readCard(name, 'Creature — Beast', cost, text, '3/3');
const forest = (name = 'Forest'): CardSpec => readCard(name, 'Basic Land — Forest', '', '{T}: Add {G}.');
const grove = readCard('Grove', 'Land', '', '{T}: Add {G}.');
const elf = (name: string): CardSpec => readCard(name, 'Creature — Elf', '{G}', '{T}: Add {G}.', '1/1');
const said = (c: CardSpec): string => c.extra.map((a) => explainAbility(a)).join(' ');
const table = (mine: Placement[], theirs: Placement[] = [], hand: CardSpec[] = []): PlayTable =>
  playedWhole({ hands: [hand, []], battlefield: [mine, theirs], libraries: [0, 1].map(() => Array.from({ length: 8 }, () => creature('Filler', '{1}', 1, 1))) });
const broke = (t: PlayTable): PlayTable => { (t.sc.state.players[0] as { pool: unknown[] }).pool = []; return t; };
const tappedOf = (t: PlayTable): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.status.tapped).flatMap((id) => t.names([id])).sort();

describe('mana of one origin', () => {
  it('a creature pays, a land does not', () => {
    const only = beast('Spend only mana produced by creatures to cast this spell.', '{G}{G}');
    const t = broke(table([forest(), grove, elf('Elf'), elf('Doe')], [], [only]));
    t.cast(0, 'Test Beast');
    expect(tappedOf(t)).toEqual(['Doe', 'Elf']);
    expect(() => { const u = broke(table([forest(), grove, elf('Elf')], [], [only])); u.cast(0, 'Test Beast'); }).toThrow();
  });
  it('only basic lands', () => {
    const t = broke(table([grove, forest(), elf('Elf'), forest('Wood')], [], [beast('Spend only mana produced by basic lands to cast this spell.', '{G}{G}')]));
    t.cast(0, 'Test Beast');
    expect(tappedOf(t)).toEqual(['Forest', 'Wood']);
  });
  it('no mana at all: convoke pays', () => {
    const t = table([forest(), elf('Elf'), creature('Ox', '{G}', 3, 3)], [], [beast("You can't spend mana to cast this spell.\nConvoke", '{1}{G}')]);
    t.cast(0, 'Test Beast', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 2) } : undefined));
    expect(tappedOf(t)).toEqual(['Elf', 'Ox']);
  });
  it('the other cost only from Treasures', () => {
    expect(said(beast("You may pay {R}{G} rather than pay this spell's mana cost. Spend only mana produced by Treasures to cast it this way.", '{2}{R}{G}'))).toContain('{R}{G} (only mana produced by Treasures)');
  });
});

describe('no more counters than a number', () => {
  it('up to X, and no more than there is room for', () => {
    const text = "{X}, {T}: Put up to X +1/+0 counters on this creature. This ability can't cause the total number of +1/+0 counters on this creature to be greater than four. Activate only during your upkeep.";
    const t = table([placed(beast(text), { counters: { '+1/+0': 2 } }), ...[1, 2, 3].map((n) => forest('Forest' + n))]);
    for (let i = 0; i < 900 && !(t.sc.state.turn.active === 0 && t.sc.state.turn.step === 'upkeep' && t.sc.state.turn.number > 1); i++) { if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) t.settle(); else if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    t.activate(0, 'Test Beast', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 3 } : undefined));
    expect(t.sc.find('Test Beast').counters['+1/+0']).toBe(4);
  });
  it('by its own rule, also where they are doubled', () => {
    const mind = beast('This creature enters with three dream counters on it.\n{0}: Put a dream counter on this creature.\n{0}: Put two +1/+1 counters on this creature.\nThis creature can\'t have more than four dream counters on it.');
    const twice = readCard('Test Spring', 'Enchantment', '{1}', 'If an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead.');
    const t = table([twice], [], [mind]);
    t.cast(0, 'Test Beast');
    const before = t.sc.find('Test Beast').counters.dream ?? 0;
    expect(before).toBeLessThanOrEqual(4);
    t.activate(0, 'Test Beast', 1);
    t.activate(0, 'Test Beast', 2);
    expect(t.sc.find('Test Beast').counters).toEqual({ dream: 4, '+1/+1': 4 });
  });
});

describe("in a player's next turn", () => {
  const until = (t: PlayTable, seat: number, step: string): void => {
    for (let i = 0; i < 900; i++) {
      const s = t.sc.state;
      if (s.turn.active === seat && s.turn.step === step) return;
      if (s.pending || s.zones.stack.length > 0) t.settle(); else if (s.turn.priority !== null) t.d.pass(s.turn.priority);
    }
    throw new Error('that step did not come');
  };
  const sage = placed(written('Test Sage', 'Legendary Planeswalker — Test', '{3}', "[+2]: During target opponent's next turn, creatures that player controls attack ~ if able.", { loyalty: '4' }), { counters: { loyalty: 4 } });
  it('their creatures attack the planeswalker, also one that came later; the turn after they are free', () => {
    const t = table([sage], [creature('Ox', '{1}', 3, 3)]);
    t.activate(0, 'Test Sage', 0);
    until(t, 1, 'main1');
    expect(attackOptions(t.sc.state, t.sc.lib).map((o) => o.targets)).toEqual([[{ obj: t.sc.id('Test Sage') }]]);
    until(t, 1, 'end');
    // The default attack obeys.
    expect(t.sc.find('Test Sage').counters.loyalty).toBe(3);
    until(t, 0, 'main1');
    until(t, 1, 'main1');
    expect(attackOptions(t.sc.state, t.sc.lib)[0]?.targets.length).toBe(2);
  });
  it('"attacks if able": whoever it attacks', () => {
    const t = playedWhole({ hands: [[readCard('Test Word', 'Sorcery', '{0}', "During target player's next turn, creatures that player controls attack if able.")], []], battlefield: [[], [creature('Ox', '{1}', 3, 3)]], libraries: [0, 1].map(() => Array.from({ length: 8 }, () => creature('Filler', '{1}', 1, 1))) });
    t.cast(0, 'Test Word', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    until(t, 1, 'end');
    expect(t.life(0)).toBe(37);
  });
  it.each([
    ["[+2]: Up to one target creature an opponent controls attacks ~ during its controller's next turn if able.", "during its controller's next turn"],
    ["[+2]: During target player's next turn, each creature that player controls attacks if able.", "attacks during that player's next turn"],
  ])('%s', (text, words) => expect(said(readCard('Test Sage', 'Legendary Planeswalker — Test', '{3}', text))).toContain(words));
});
