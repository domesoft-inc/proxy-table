// What a static ability asks and counts of a face-down permanent: that it is a 2/2 creature with no name, colour, subtype,
// ability or mana cost, never what its card says (CR 708.2), until it is turned face up (CR 708.8).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playableActions } from './casting.js';
import { compileCard } from './text/compile.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, playedWhole, readCard, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';
import type { Card } from '@proxytable/shared';

const secret = readCard('Test Secret', 'Legendary Artifact Creature — Goblin', '{4}{R}', 'Flying', '5/5');
const unveil = readCard('Test Unveil', 'Instant', '{0}', 'Turn target face-down creature face up.');
const watcher = (text: string) => readCard('Test Watcher', 'Creature — Ox', '{1}{G}', text, '1/1');
const power = (t: PlayTable, name = 'Test Watcher'): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const beside = (asks: CardSpec, down: boolean, ...more: CardSpec[]): PlayTable => {
  const t = playedWhole({ players: 3, hands: [[unveil], [], []], battlefield: [[asks, secret, ...more], [], []] });
  t.sc.find('Test Secret').status.faceDown = down;
  t.sc.state.v += 1;
  return t;
};
const table = (text: string, down: boolean): PlayTable => beside(watcher(text), down);
const faceDown: Chooser = (p) => (p.title === 'choosing how to cast a spell' && p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => x.includes('face down'))] } : undefined);

/** What is asked, with the watcher's power beside the card face up and beside the same card face down. */
const ASKED: readonly (readonly [string, number, number])[] = [
  ['As long as you control a red creature, ~ gets +3/+0.', 4, 1],
  ['As long as you control a colorless creature, ~ gets +3/+0.', 1, 4],
  ['As long as you control a Goblin, ~ gets +3/+0.', 4, 1],
  ['As long as you control an artifact, ~ gets +3/+0.', 4, 1],
  ['As long as you control a noncreature artifact, ~ gets +3/+0.', 1, 1],
  ['As long as you control another nonartifact creature, ~ gets +3/+0.', 1, 4],
  ['As long as you control a legendary creature, ~ gets +3/+0.', 4, 1],
  ['As long as you control a creature with mana value 5 or greater, ~ gets +3/+0.', 4, 1],
  ['As long as you control a creature with power 4 or greater, ~ gets +3/+0.', 4, 1],
  ['As long as you control a creature with toughness 4 or greater, ~ gets +3/+0.', 4, 1],
  ['As long as you control a creature with flying, ~ gets +3/+0.', 4, 1],
  ['As long as you control another creature without flying, ~ gets +3/+0.', 1, 4],
  ['~ gets +1/+0 for each Goblin you control.', 2, 1],
  ["~ gets +1/+0 for each creature you control that's a Goblin.", 2, 1],
  ['~ gets +1/+0 for each artifact you control.', 2, 1],
  ['~ gets +1/+0 for each nonland permanent you control.', 3, 3],
  ['~ gets +1/+0 for each color among permanents you control.', 3, 2],
  ["~ gets +X/+0, where X is your devotion to red.", 2, 1],
  ['~ gets +X/+0, where X is the greatest mana value among permanents you control.', 6, 3],
];

describe('conditions and counts of static abilities (CR 611.3a)', () => {
  it.each(ASKED)('%s', (text, up, down) => {
    expect([power(table(text, false)), power(table(text, true))]).toEqual([up, down]);
  });

  it.each(ASKED.filter(([, up, down]) => up !== down))('at once as it is turned face up (CR 708.8): %s', (text, up, down) => {
    const t = table(text, true);
    expect(power(t)).toBe(down);
    t.cast(0, 'Test Unveil', aimAt(['Test Secret']));
    expect(power(t)).toBe(up);
  });
});

describe('what a static ability changes', () => {
  it.each([
    ['Artifact creatures you control get +1/+1.', 6, 2], ['Goblins you control get +1/+1.', 6, 2], ['Red creatures you control get +1/+1.', 6, 2],
    ['Creatures you control with flying get +1/+1.', 6, 2], ['Creatures you control without flying get +1/+1.', 5, 3],
    ['Nonartifact creatures you control get +1/+1.', 5, 3], ['Colorless creatures you control get +1/+1.', 5, 3],
  ] as const)('%s', (text, up, down) => {
    expect([power(table(text, false), 'Test Secret'), power(table(text, true), 'Test Secret')]).toEqual([up, down]);
  });
});

describe('more that a static ability asks', () => {
  it('a name: face down it has none (CR 708.2)', () => {
    const text = 'As long as you control a creature named Test Secret, ~ gets +3/+0.';
    const card = written('Test Watcher', 'Creature — Ox', '{1}{G}', text, { pt: '1/1' });
    const extra = compileCard({ ...card.card, cmc: 0, printings: [] } as unknown as Card, null, { names: ['Test Watcher', 'Test Secret'] }).faces[0]!.abilities;
    expect(extra.map((a) => a.conf)).toEqual(['understood']);
    expect([false, true].map((down) => power(beside({ ...card, extra }, down)))).toEqual([4, 1]);
  });

  it('the power it has face down, a 2/2 unless what turned it down says more (CR 708.2a)', () => {
    const two = table('As long as you control another creature with power 2, ~ gets +3/+0.', true);
    expect(power(two)).toBe(4);
    for (const [text, want] of [['As long as you control a Cyberman, ~ gets +3/+0.', 4], ['As long as you control an artifact, ~ gets +3/+0.', 4], ['As long as you control a Goblin, ~ gets +3/+0.', 1], ['As long as you control a creature with power 5 or greater, ~ gets +3/+0.', 4]] as const) {
      const t = table(text, true);
      t.sc.find('Test Secret').downAs = { types: ['artifact'], subtypes: ['Cyberman'], power: 5, toughness: 5 };
      expect(power(t), text).toBe(want);
    }
  });

  it('the ward {2} of a cloaked one, which a manifested one has not (CR 701.58a)', () => {
    for (const [mark, want] of [['cloaked', 4], ['disguised', 4], ['manifested', 1]] as const) {
      const t = table('As long as you control a creature with ward, ~ gets +3/+0.', true);
      t.sc.find('Test Secret').designations = [mark];
      expect(power(t), mark).toBe(want);
    }
  });

  it('the mana value of a commander, which is face down 0', () => {
    const text = '~ gets +X/+0, where X is the greatest mana value of a commander you own on the battlefield or in the command zone.';
    const own = (down: boolean): number | null => {
      const t = playedWhole({ battlefield: [[watcher(text), { ...secret, commander: true }], []] });
      t.sc.find('Test Secret').status.faceDown = down;
      t.sc.state.v += 1;
      return power(t);
    };
    expect([own(false), own(true)]).toEqual([6, 1]);
  });

  it('a rule that holds under a condition, and a cost counted', () => {
    const beast = readCard('Test Beast', 'Creature — Beast', '{5}', '', '3/3');
    const castable = (down: boolean): boolean => {
      const t = playedWhole({ pools: ['CCCC', ''], hands: [[beast], []], battlefield: [[watcher('Creature spells you cast cost {1} less to cast for each artifact you control.'), secret], []] });
      t.sc.find('Test Secret').status.faceDown = down;
      t.sc.state.v += 1;
      return playableActions(t.sc.state, t.sc.lib, 0).some((a) => a.action.t === 'cast');
    };
    expect([castable(false), castable(true)]).toEqual([true, false]);
  });
});

describe('a spell cast face down (CR 708.4)', () => {
  const lurker = readCard('Test Lurker', 'Artifact Creature — Goblin', '{4}{R}', 'Morph {R}', '5/5');
  it.each([
    ["As long as you've cast a red spell this turn, ~ gets +3/+0.", 4, 1], ["As long as you've cast an artifact spell this turn, ~ gets +3/+0.", 4, 1],
    ["As long as you've cast a creature spell with mana value 4 or greater this turn, ~ gets +3/+0.", 4, 1],
    ['As long as an artifact entered the battlefield under your control this turn, ~ gets +3/+0.', 4, 1],
  ] as const)('%s', (text, up, down) => {
    const cast = (how?: Chooser): number | null => {
      const t = playedWhole({ hands: [[lurker], []], battlefield: [[watcher(text)], []] });
      t.cast(0, 'Test Lurker', how);
      expect(t.sc.find('Test Lurker')).toMatchObject({ zone: 'battlefield', status: { faceDown: how !== undefined } });
      return power(t);
    };
    expect([cast(), cast(faceDown)]).toEqual([up, down]);
  });
});

describe('what the others can tell from it (CR 708.5)', () => {
  it('nothing sent names the card, and the number shown is the same whatever lies there', () => {
    const t = playedWhole({ players: 3, hands: [[readCard('Test Lurker', 'Artifact Creature — Goblin', '{4}{R}', 'Morph {R}', '5/5')], [], []], battlefield: [[watcher('~ gets +X/+0, where X is the greatest mana value among permanents you control.')], [], []] });
    const events = t.cast(0, 'Test Lurker', faceDown);
    expect(power(t)).toBe(3);
    for (const seat of [1, 2, null]) {
      const view = viewFor(t.sc.state, t.sc.lib, seat);
      expect(view.battlefield.find((x) => x.id === t.sc.id('Test Watcher'))?.rules?.pt).toEqual([3, 1]);
      expect(JSON.stringify([view, eventsFor(t.sc.state, t.sc.lib, seat, events)])).not.toMatch(/Lurker|Goblin/);
    }
  });
});
