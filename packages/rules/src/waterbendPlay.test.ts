import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { playTable, readings, written, type PlayTable } from './testing/play.js';
import type { Prompt } from './prompts.js';
import { basic } from './testing/scenario.js';

const eel = written('River Eel', 'Creature — Fish', '{U}', 'Waterbend {3}: Draw a card.', { pt: '1/1' });
const surge = written('Spare Surge', 'Sorcery', '{U}', 'As an additional cost to cast this spell, waterbend {3}.\nDraw a card.');
const rock = written('Plain Rock', 'Artifact', '{1}', '');

const tapAll = (p: Prompt, _t: PlayTable) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects' as const, objs: p.body.from.slice(0, p.body.max) } : undefined);
const floating = (t: PlayTable): number => t.sc.state.players[0]?.pool.length ?? 0;

describe('waterbend', () => {
  it('is read as a waterbend cost', () => {
    expect(readings(eel)).toEqual(['understood']);
    expect(explainAbility(eel.extra[0]!)).toContain('Waterbend {3}');
    expect(readings(surge)).toEqual(['understood', 'understood']);
  });

  it('lets artifacts and creatures pay the generic mana of an ability', () => {
    const t = playTable({ battlefield: [[eel, rock, basic('Forest', 'Spare Land')], []], libraries: [[rock, rock], []] });
    const before = floating(t);
    t.activate(0, 'River Eel', 0, tapAll);
    t.settle(tapAll);
    expect(t.sc.find('Plain Rock', { zone: 'battlefield' }).status.tapped).toBe(true);
    expect(t.sc.find('River Eel', { zone: 'battlefield' }).status.tapped).toBe(true);
    expect(t.sc.find('Spare Land').status.tapped).toBe(false);
    expect(before - floating(t)).toBe(1);
  });

  it('lets them pay an additional cost of a spell', () => {
    const t = playTable({ hands: [[surge], []], battlefield: [[eel, rock], []], libraries: [[eel, eel], []] });
    const before = floating(t);
    t.cast(0, 'Spare Surge', tapAll);
    t.settle(tapAll);
    expect(t.sc.find('Plain Rock', { zone: 'battlefield' }).status.tapped).toBe(true);
    expect(before - floating(t)).toBe(2);
  });
});

describe('exhaust', () => {
  it('can be activated only once', () => {
    const boat = written('Small Sub', 'Creature — Fish', '{U}', 'Exhaust — Waterbend {1}: Put a +1/+1 counter on Small Sub.', { pt: '1/1' });
    const t = playTable({ battlefield: [[boat], []] });
    expect(readings(boat)).toEqual(['understood']);
    t.activate(0, 'Small Sub', 0);
    t.settle();
    expect(() => t.activate(0, 'Small Sub', 0)).toThrow();
    expect(t.sc.find('Small Sub').counters['+1/+1']).toBe(1);
  });
});

describe('paying a waterbend cost as a spell resolves', () => {
  const sift = written('Slow Sift', 'Sorcery', '{U}', 'Draw two cards. Then discard a card unless you waterbend {2}.');
  const scout = written('Tide Scout', 'Creature — Human', '{U}', 'As an additional cost to cast this spell, you may waterbend {2}.\nWhen Tide Scout enters, draw a card, then discard a card unless her additional cost was paid.', { pt: '1/1' });
  const yes = (p: Prompt) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : undefined);

  it('keeps the cards when it is paid', () => {
    const t = playTable({ hands: [[sift], []], libraries: [[rock, rock, rock], []] });
    t.cast(0, 'Slow Sift', yes);
    t.settle(yes);
    expect(t.hand(0)).toHaveLength(2);
  });

  it('remembers on the permanent that the additional cost was paid', () => {
    const t = playTable({ hands: [[scout], []], libraries: [[rock, rock], []] });
    t.cast(0, 'Tide Scout', yes);
    t.settle(yes);
    expect(t.hand(0)).toHaveLength(1);
  });
});

describe('waterbend X', () => {
  const sage = written('Tide Sage', 'Creature — Human', '{U}', "Waterbend {X}: Creatures you control have base power and toughness X/X until end of turn. X can't be 0.", { pt: '1/1' });

  it('sets the base size to the X paid, which must be at least 1', () => {
    const t = playTable({ battlefield: [[sage, rock], []] });
    t.activate(0, 'Tide Sage', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 4 } : tapAll(p, t)));
    t.settle();
    const c = chars(t.sc.state, t.sc.lib, t.sc.id('Tide Sage'));
    expect([c.power, c.toughness]).toEqual([4, 4]);
    expect(t.asked.find((p) => p.body.k === 'x')?.body).toMatchObject({ min: 1 });
  });
});
