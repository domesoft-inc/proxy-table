// Clashing and "repeat this process" (CR 701.30, 608.2c), odd or even (CR 608.2d), and what depends on who
// controls the creature an ability was about (CR 608.2h).
import { describe, expect, it } from 'vitest';
import type { Prompt } from './prompts.js';
import { both, countersOf, pick, playTable, readCard, readings, say, written, type Chooser } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const costing = (name: string, cost: string) => creature(name, cost, 1, 1);
const greed = () => readCard('Test Avarice', 'Sorcery', '{3}{B}', 'You lose 2 life and draw two cards, then clash with an opponent. If you win, repeat this process.');

describe('clash with an opponent', () => {
  const table = (mine: ReturnType<typeof creature>[], theirs: ReturnType<typeof creature>[]) => playTable({ hands: [[greed()], []], libraries: [mine, theirs] });
  it('is repeated while the controller wins; each player puts their card where they like', () => {
    const t = table([basic('Swamp'), basic('Swamp'), costing('Test Six', '{6}'), basic('Swamp'), costing('Test One', '{1}'), basic('Plains')], [costing('Test Three', '{3}'), costing('Test Four', '{4}')]);
    const seen: Prompt[] = [];
    // Both put the first card on the bottom, and the opponent leaves the second one on top.
    const choose: Chooser = (p, x) => { if (p.body.k !== 'chooseObjects') return undefined; seen.push(p); return x.names(p.body.from)[0] === 'Test Four' ? { k: 'chooseObjects', objs: [] } : { k: 'chooseObjects', objs: [...p.body.from] }; };
    t.cast(0, 'Test Avarice', choose);
    // Won with 6 against 3, then lost with 1 against 4... after drawing two each time.
    expect(t.life(0)).toBe(36);
    expect(t.names(t.hand(0))).toStrictEqual(['Swamp', 'Swamp', 'Swamp', 'Test One']);
    expect(seen.map((p) => p.seat)).toStrictEqual([0, 1, 0, 1]);
    expect(t.names(t.sc.state.zones.library[1] as string[])).toStrictEqual(['Test Three', 'Test Four']);
  });
  it('a tie is won by nobody, and an empty library reveals nothing', () => {
    const tie = table([basic('Swamp'), basic('Swamp'), basic('Swamp')], [basic('Forest')]);
    tie.cast(0, 'Test Avarice');
    expect(tie.life(0)).toBe(38);
    const empty = table([basic('Swamp'), basic('Swamp')], [basic('Forest')]);
    empty.cast(0, 'Test Avarice');
    expect(empty.life(0)).toBe(38);
  });
  it('winning may do something else', () => {
    const t = playTable({ hands: [[readCard('Test Duel', 'Instant', '{R}', 'Clash with an opponent. If you win, you gain 3 life.')], []], libraries: [[costing('Test Two', '{2}')], [basic('Forest')]] });
    t.cast(0, 'Test Duel');
    expect(t.life(0)).toBe(43);
  });
});

describe('odd or even', () => {
  const theory = () => readCard('Test Theory', 'Instant', '{U}', "You may put a +1/+1 counter on a creature. Then choose odd or even. Return each creature with power of the chosen quality to its owner's hand.");
  const play = (word: number) => {
    const t = playTable({ hands: [[theory()], []], battlefield: [[placed(creature('Test Two', '{1}', 2, 2), {})], [placed(creature('Test Nought', '{1}', 0, 2), {}), placed(creature('Test Three', '{1}', 3, 3), {}), placed(creature('Test Four', '{1}', 4, 4), {})]] });
    t.cast(0, 'Test Theory', both(say(true), pick('Test Four'), (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: word === 0 ? 'odd' : 'even' } : undefined)));
    return t.names(t.sc.state.zones.battlefield);
  };
  it('zero is even; the counter counts', () => {
    expect(play(0)).toStrictEqual(['Test Two', 'Test Nought']);
    expect(play(1)).toStrictEqual(['Test Three', 'Test Four']);
  });
});

describe('if you control that creature', () => {
  const witch = () => readCard('Test Witch', 'Creature — Goblin', '{B}', "Whenever one or more -1/-1 counters are put on a creature, draw a card if you control that creature. If you don't control it, its controller loses 1 life.", '4/4');
  const wither = () => readCard('Test Wither', 'Instant', '{B}', 'Put two -1/-1 counters on target creature.');
  it('draws for yours, also one that died of them, and costs the controller of another 1 life', () => {
    const go = (at: string) => {
      const t = playTable({ hands: [[wither()], []], libraries: [[basic('Swamp'), basic('Swamp')], []], battlefield: [[placed(witch(), {}), placed(creature('Test Imp', '{B}', 2, 2), {})], [placed(creature('Test Yak', '{1}', 2, 2), {})]] });
      t.cast(0, 'Test Wither', (p, x) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: x.sc.id(at) }]] } : undefined));
      return [t.hand(0).length, t.life(0), t.life(1)];
    };
    expect(go('Test Witch')).toStrictEqual([1, 40, 40]);
    expect(go('Test Imp')).toStrictEqual([1, 40, 40]);
    expect(go('Test Yak')).toStrictEqual([0, 40, 39]);
  });
  it('a counter on a creature of anybody is a choice, no target', () => {
    const t = playTable({ hands: [[readCard('Test Gift', 'Instant', '{G}', 'Put a +1/+1 counter on a creature.')], []], battlefield: [[], [placed(creature('Test Yak', '{1}', 2, 2), {})]] });
    t.cast(0, 'Test Gift');
    expect(countersOf(t, 'Test Yak')).toBe(1);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    'Draw a card. If you win, repeat this process.',
    'Choose a number from 1 to 3. Destroy each creature with power of the chosen quality.',
    'Destroy each creature with power of the chosen quality.',
    'Repeat this process.',
    'Clash with target player.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Sorcery', '{3}{U}', text)).every((c) => c === 'none')).toBe(true);
  });
});
