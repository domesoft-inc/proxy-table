// Every matcher of object filters asks what a filter says: "with no abilities" of a target and of what a trigger is about
// (casting.ts, triggers.ts), and mana value, combat and this turn of an "as long as" condition (statics.ts).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, blockChoices, fight, playedWhole, read, readCard, written } from './testing/play.js';

const being = (name: string, text = '', cost = '{1}{G}') => readCard('Test ' + name, 'Creature — Bear', cost, text, '2/2');
const bear = being('Bear');
const kite = being('Kite', 'Flying');
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const castable = (t: PlayTable): string[] => playableActions(t.sc.state, t.sc.lib, 0).flatMap((a) => (a.action.t === 'cast' && a.obj !== null ? t.names([a.obj]) : []));
/** What the spell may be aimed at, as its question for targets says. */
const offered = (t: PlayTable, name: string): string[] => {
  t.d.act(0, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  const body = t.sc.state.pending?.prompts[0]?.body;
  return body?.k === 'targets' ? body.legal.flat().flatMap((x) => ('obj' in x ? t.names([x.obj]) : [])).sort() : [];
};

describe('a target with no abilities (CR 113.3, 115.1)', () => {
  const end = readCard('Test End', 'Instant', '{0}', 'Destroy target creature with no abilities.');
  const wake = readCard('Test Wake', 'Instant', '{0}', 'Destroy target creature with abilities.');

  it('only a creature without any is offered, and the other is refused', () => {
    const t = playedWhole({ hands: [[end], []], battlefield: [[], [bear, kite]] });
    expect(offered(t, 'Test End')).toEqual(['Test Bear']);
    const prompt = t.sc.state.pending!.prompts[0]!;
    t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Kite') }]] } });
    t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear') }]] } });
    t.settle();
    expect(there(t)).toEqual(['Test Kite']);
  });

  it('with no such creature the spell cannot be cast', () => {
    expect(castable(playedWhole({ hands: [[end], []], battlefield: [[], [kite]] }))).toEqual([]);
    expect(castable(playedWhole({ hands: [[end], []], battlefield: [[], [bear]] }))).toEqual(['Test End']);
  });

  it('one that has an ability by then is no legal target any more (CR 608.2b)', () => {
    const lift = readCard('Test Lift', 'Instant', '{0}', 'Target creature gains flying until end of turn.');
    const t = playedWhole({ hands: [[end, lift], []], battlefield: [[], [bear]] });
    t.put(0, 'Test End', aimAt(['Test Bear']));
    t.cast(0, 'Test Lift', aimAt(['Test Bear']));
    expect(there(t)).toEqual(['Test Bear']);
  });

  it('"with abilities" is the other half', () => {
    expect(offered(playedWhole({ hands: [[wake], []], battlefield: [[], [bear, kite]] }), 'Test Wake')).toEqual(['Test Kite']);
  });
});

it('a trigger about a creature with no abilities (CR 603.2)', () => {
  const shrine = readCard('Test Shrine', 'Enchantment', '{0}', 'Whenever a creature with no abilities enters, you gain 1 life.\nWhenever a creature with no abilities dies, you gain 10 life.');
  const fall = readCard('Test Fall', 'Sorcery', '{0}', 'Destroy target creature.');
  const gained = (made: ReturnType<typeof being>): number[] => {
    const t = playedWhole({ hands: [[made, fall], []], battlefield: [[shrine], []] });
    const [start, name] = [t.life(0), made.card.name];
    t.cast(0, name);
    const entered = t.life(0) - start;
    t.cast(0, 'Test Fall', aimAt([name]));
    return [entered, t.life(0) - start - entered];
  };
  expect(gained(bear)).toEqual([1, 10]);
  expect(gained(kite)).toEqual([0, 0]);
});

describe('"as long as" conditions ask the whole description (CR 611.3a)', () => {
  const watcher = (cond: string) => being('Watcher', 'As long as ' + cond + ', ~ has flying.');
  const flies = (t: PlayTable): boolean => chars(t.sc.state, t.sc.lib, t.sc.id('Test Watcher')).keywords.includes('flying');
  const beside = (cond: string, ...others: ReturnType<typeof being>[]): boolean => flies(playedWhole({ battlefield: [[watcher(cond), ...others], []] }));
  const giant = being('Giant', '', '{4}{G}');

  it('a mana value, a number or odd and even (CR 202.3)', () => {
    const large = 'you control a creature with mana value 4 or greater';
    expect([beside(large, bear), beside(large, giant)]).toEqual([false, true]);
    const odd = 'you control a creature with an odd mana value';
    expect([beside(odd, bear), beside(odd, giant)]).toEqual([false, true]);
  });

  it('the back face of a transformed card has the mana value of its front (CR 202.3b)', () => {
    const turning = read(written('Test Sleeper', 'Creature — Bear', '{4}{G}', '{0}: Transform ~.', { pt: '2/2', back: being('Sleeper Awake', '', '') }));
    const t = playedWhole({ battlefield: [[watcher('you control a creature with mana value 4 or greater'), turning], []] });
    t.activate(0, 'Test Sleeper', 0);
    expect(t.names(t.sc.state.zones.battlefield)).toContain('Test Sleeper Awake');
    expect(flies(t)).toBe(true);
  });

  it('a base power that an effect has set is not taken for the printed one (CR 208.4b, 613.4b)', () => {
    const small = readCard('Test Small', 'Enchantment', '{0}', 'Creatures have base power and toughness 1/1.');
    const t = playedWhole({ battlefield: [[being('Watcher', 'As long as you control a creature with base power 1, ~ gets +3/+3.'), bear, small], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Watcher')).power).toBe(4);
  });

  it('what lies face down has mana value 0, whatever the card is (CR 708.2)', () => {
    const veiled = being('Veiled', 'Morph {4}{G}', '{4}{G}');
    for (const [cond, want] of [['you control a creature with mana value 0', true], ['you control a creature with mana value 4 or greater', false]] as const) {
      const t = playedWhole({ battlefield: [[watcher(cond), veiled], []] });
      expect(flies(t), cond).toBe(!want);
      t.sc.find('Test Veiled').status.faceDown = true;
      t.sc.state.v += 1;
      expect(flies(t), cond).toBe(want);
    }
  });

  it('a spell cast this turn has the X announced for it (CR 202.3e)', () => {
    const grower = readCard('Test Grower', 'Creature — Ox', '{X}{G}', '', '2/2');
    for (const [x, want] of [[4, true], [1, false]] as const) {
      const t = playedWhole({ hands: [[grower], []], battlefield: [[watcher("you've cast a creature spell with mana value 4 or greater this turn")], []] });
      t.cast(0, 'Test Grower', (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined));
      expect([t.names(t.sc.state.zones.battlefield).includes('Test Grower'), flies(t)], 'X=' + x).toEqual([true, want]);
    }
  });

  it('a 0/0 that lives on having entered this turn lives until the turn ends (CR 704.3, 704.5f)', () => {
    const seed = (name: string, text: string) => readCard(name, 'Creature — Plant', '{0}', text, '0/0');
    const lord = readCard('Test Spring', 'Enchantment', '{0}', 'Creatures that entered this turn get +1/+1.');
    for (const text of ['As long as you control a creature that entered this turn, ~ gets +1/+1.', '~ gets +1/+1 as long as it entered this turn.', '']) {
      const t = playedWhole({ hands: [[seed('Test Seed', text)], []], battlefield: [text === '' ? [lord] : [], []] });
      t.cast(0, 'Test Seed');
      expect(there(t), text).toContain('Test Seed');
      const now = t.sc.state.turn.number;
      t.d.run((s) => s.turn.number > now && s.turn.priority !== null);
      expect(there(t), text).not.toContain('Test Seed');
    }
  });

  it('a trigger sees the entrant as it is, having entered this turn (CR 603.2, 603.6a)', () => {
    const shrine = readCard('Test Shrine', 'Enchantment', '{0}', 'Whenever a creature with flying enters, you gain 1 life.');
    const wings = 'As long as you control a creature that entered this turn, ~ has flying.';
    const gained = (made: ReturnType<typeof being>, name: string, ...others: ReturnType<typeof being>[]): number => {
      const t = playedWhole({ hands: [[made], []], battlefield: [[shrine, ...others], []] });
      const start = t.life(0);
      t.cast(0, name);
      return t.life(0) - start;
    };
    expect(gained(bear, 'Test Bear')).toBe(0);
    for (const text of ['Flying', wings, '~ has flying as long as it entered this turn.']) expect(gained(being('Moth', text), 'Test Moth'), text).toBe(1);
    // Given by another permanent, whose condition (or whose description) is about the entrant.
    for (const text of ['As long as you control a creature that entered this turn, creatures you control have flying.', 'Creatures that entered this turn have flying.']) expect(gained(bear, 'Test Bear', readCard('Test Gale', 'Enchantment', '{0}', text)), text).toBe(1);
    // Tokens, two at once: each is seen.
    const swarm = readCard('Test Swarm', 'Sorcery', '{0}', 'Create two 1/1 green Insect creature tokens.');
    expect(gained(swarm, 'Test Swarm', being('Gale', 'As long as you control a creature that entered this turn, creatures you control have flying.'))).toBe(2);
  });

  it('"it" is what the ability changes (CR 611.3a)', () => {
    const t = playedWhole({ hands: [[being('Newt', '~ has flying as long as it entered this turn.'), readCard('Test Cloak', 'Enchantment — Aura', '{0}', 'Enchant creature\nEnchanted creature has reach as long as it entered this turn.')], []],
      battlefield: [[being('Old', "~ has flying as long as it's modified.")], []] });
    const has = (name: string): string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
    t.cast(0, 'Test Newt');
    t.cast(0, 'Test Cloak', aimAt(['Test Newt']));
    expect([has('Test Newt').sort(), has('Test Old')]).toEqual([['flying', 'reach'], []]);
    t.sc.find('Test Old').counters['+1/+1'] = 1;
    t.sc.state.v += 1;
    expect(has('Test Old')).toEqual(['flying']);
    const now = t.sc.state.turn.number;
    t.d.run((s) => s.turn.number > now);
    expect(has('Test Newt')).toEqual([]);
  });

  it('"it" in what it cannot do (CR 509.1b)', () => {
    const t = playedWhole({ battlefield: [[bear], [being('Idle', "~ can't block unless it entered this turn."), being('Wall')]] });
    expect(Object.keys(blockChoices(t, [['Test Bear', 1]]))).toEqual(['Test Wall']);
  });

  it('attacking, and having attacked this turn (CR 508.1)', () => {
    for (const [cond, after] of [['you control an attacking creature', false], ['you control a creature that attacked this turn', true]] as const) {
      const t = playedWhole({ battlefield: [[watcher(cond), bear], [being('Wall')]] });
      expect(flies(t), cond).toBe(false);
      blockChoices(t, [['Test Bear', 1]]);
      expect(flies(t), cond).toBe(true);
      fight(t, []);
      expect([t.sc.state.turn.step, flies(t)], cond).toEqual(['main2', after]);
    }
  });

  it('blocking (CR 509.1)', () => {
    const t = playedWhole({ battlefield: [[bear], [watcher('you control a blocking creature'), being('Wall')]] });
    blockChoices(t, [['Test Bear', 1]]);
    expect(flies(t)).toBe(false);
    const prompt = t.sc.state.pending!.prompts[0]!;
    t.d.act(1, { t: 'answer', prompt: prompt.id, answer: { k: 'blockers', blocks: [{ id: t.sc.id('Test Wall'), attackers: [t.sc.id('Test Bear')] }] } });
    expect(flies(t)).toBe(true);
  });

  it('having entered this turn, until the turn ends (CR 400.7)', () => {
    for (const cond of ['~ entered this turn', 'you control a creature that entered this turn']) {
      expect(beside(cond, bear), cond).toBe(false);
      const t = playedWhole({ hands: [[watcher(cond)], []], battlefield: [[bear], []] });
      t.cast(0, 'Test Watcher');
      expect(flies(t), cond).toBe(true);
      const now = t.sc.state.turn.number;
      t.d.run((s) => s.turn.number > now);
      expect(flies(t), cond).toBe(false);
    }
  });

  it('having crewed the source this turn (CR 702.122c)', () => {
    const cart = readCard('Test Cart', 'Artifact — Vehicle', '{2}', 'This Vehicle gets +1/+1 for each creature you control that crewed it this turn.\nCrew 2', '1/1');
    const t = playedWhole({ battlefield: [[cart, bear, kite], []] });
    const power = (): number | null => chars(t.sc.state, t.sc.lib, t.sc.id('Test Cart')).power;
    t.activate(0, 'Test Cart', chars(t.sc.state, t.sc.lib, t.sc.id('Test Cart')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect(power()).toBe(2);   // One of the two did.
  });
});
