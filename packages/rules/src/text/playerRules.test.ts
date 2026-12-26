// The reader for rules about players, cost changes that count and winning or losing (grammar/
// playerRules.ts): what each wording compiles to, that it is explained in words that read back
// to the same thing, and that wording with anything left over stays unread.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects/automatic.js';
import type { AbilityIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const strip = (x: unknown): unknown => (Array.isArray(x) ? x.map(strip)
  : x !== null && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'span').map(([k, v]) => [k, strip(v)])) : x);
const one = (text: string, isSpell = false): AbilityIR => {
  const got = compileText(text, { isSpell });
  expect(got, text).toHaveLength(1);
  return got[0] as AbilityIR;
};
/** Read whole, carried out by the engine, and explained in words that read back to the same ability. */
const reads = (text: string, isSpell = false): unknown => {
  const a = one(text, isSpell);
  expect([a.conf, isAutomatic(a)], text).toStrictEqual(['understood', true]);
  const english = explainAbility(a);
  expect(strip(compileText(english, { isSpell })), text + ' -> ' + english).toStrictEqual(strip([a]));
  return strip(a);
};
const rules = (text: string): unknown => (reads(text) as { mods: { rule: unknown }[] }).mods.map((m) => m.rule);
const steps = (text: string): unknown => (reads(text, true) as { effect: { steps: unknown[] } }).effect.steps;

describe('rules about players as static abilities (CR 101.2, 613.11)', () => {
  it.each([
    ["Players can't gain life.", [{ k: 'playerCant', who: 'eachPlayer', what: 'gainLife' }]],
    ["Your opponents can't gain life.", [{ k: 'playerCant', who: 'eachOpponent', what: 'gainLife' }]],
    ["Players can't draw cards.", [{ k: 'playerCant', who: 'eachPlayer', what: 'drawCards' }]],
    ["Each opponent can't draw more than one card each turn.", [{ k: 'playerCant', who: 'eachOpponent', what: 'drawCards', limitPerTurn: 1 }]],
    ["Players can't draw cards or gain life.", [{ k: 'playerCant', who: 'eachPlayer', what: 'drawCards' }, { k: 'playerCant', who: 'eachPlayer', what: 'gainLife' }]],
    ["Players can't search libraries.", [{ k: 'playerCant', who: 'eachPlayer', what: 'search' }]],
    ["You can't get poison counters.", [{ k: 'playerCant', who: 'you', what: 'getCounters', counterKind: 'poison' }]],
    ["Your opponents can't cast more than one spell each turn.", [{ k: 'playerCant', who: 'eachOpponent', what: 'cast', limitPerTurn: 1 }]],
    ["Players can't cast noncreature spells.", [{ k: 'playerCant', who: 'eachPlayer', what: 'cast', filter: { not: { types: ['creature'] } } }]],
    ["You can't cast creature spells.", [{ k: 'playerCant', who: 'you', what: 'cast', filter: { types: ['creature'] } }]],
    ["Activated abilities can't be activated.", [{ k: 'playerCant', who: 'eachPlayer', what: 'activate' }]],
    ["Players can't play lands from graveyards.", [{ k: 'playerCant', who: 'eachPlayer', what: 'playLand', from: ['graveyard'] }]],
    ["You can't lose the game, and your opponents can't win the game.", [{ k: 'playerCant', who: 'you', what: 'loseGame' }, { k: 'playerCant', who: 'eachOpponent', what: 'winGame' }]],
    ["Opponents can't gain control of permanents you own.", [{ k: 'playerCant', who: 'eachOpponent', what: 'gainControl', owned: true }]],
    ['You have hexproof.', [{ k: 'playerCant', who: 'you', what: 'beTargeted', by: 'opponents' }]],
    ['You have shroud.', [{ k: 'playerCant', who: 'you', what: 'beTargeted', by: 'anyone' }]],
    ["Players' life totals can't change.", [{ k: 'lifeCantChange', who: 'eachPlayer' }]],
    ["Your life total can't change.", [{ k: 'lifeCantChange', who: 'you' }]],
    ["Your life total can't be reduced by sources other than combat damage.", [{ k: 'lifeCantChange', who: 'you', only: 'lose', exceptCombatDamage: true }]],
  ])('%s', (text, want) => {
    expect(rules(text)).toStrictEqual(want);
  });

  it('other spellings of the same: a typed apostrophe, "cannot", "may not", a flavour label in front', () => {
    expect(rules("Your opponents can´t cast more than one spell each turn.")).toStrictEqual([{ k: 'playerCant', who: 'eachOpponent', what: 'cast', limitPerTurn: 1 }]);
    expect(rules("Players' life totals cannot change.")).toStrictEqual([{ k: 'lifeCantChange', who: 'eachPlayer' }]);
    expect(rules('~ may not be sacrificed.')).toStrictEqual([{ k: 'objectCant', affected: { t: 'self' }, what: 'beSacrificed' }]);
    expect(strip(one("7. SILENCED – Players can't gain life.")))
      .toMatchObject({ kind: 'static', conf: 'understood', mods: [{ rule: { k: 'playerCant', who: 'eachPlayer', what: 'gainLife' } }] });
  });

  it('"while you control ~" adds nothing to a permanent\'s own rule; a condition is kept', () => {
    expect(strip(one("You can't lose the game while you control ~."))).toStrictEqual({ kind: 'static', conf: 'understood', mods: [{ rule: { k: 'playerCant', who: 'you', what: 'loseGame' } }] });
    expect(reads("Players can't gain life as long as you control a Swamp.")).toMatchObject({ cond: { c: 'controls', filter: { subtypes: ['Swamp'] } } });
  });

  it('a spell\'s rule that works on the stack (CR 113.6)', () => {
    expect(reads("As long as ~ is on the stack, your opponents can't cast spells or activate abilities.", true)).toStrictEqual({
      kind: 'static', conf: 'understood', zone: 'stack',
      mods: [{ rule: { k: 'playerCant', who: 'eachOpponent', what: 'cast' } }, { rule: { k: 'playerCant', who: 'eachOpponent', what: 'activate' } }],
    });
  });
});

describe('rules about objects (CR 614.17, 115, 701.21)', () => {
  it.each([
    ["~ can't be sacrificed.", [{ k: 'objectCant', affected: { t: 'self' }, what: 'beSacrificed' }]],
    ["Creatures you control can't get -1/-1 counters.", [{ k: 'objectCant', affected: { filter: { types: ['creature'], controller: 'you' } }, what: 'getCounters', counterKind: '-1/-1' }]],
    ["~ can't be the target of black or red spells your opponents control.", [{ k: 'objectCant', affected: { t: 'self' }, what: 'beTargeted', by: { spells: { colors: ['B', 'R'] }, who: 'opponents' } }]],
    ["Enchanted creature can't be the target of spells.", [{ k: 'objectCant', affected: { t: 'enchanted' }, what: 'beTargeted', by: { spells: {}, who: 'anyone' } }]],
    ["Spells can't be countered.", [{ k: 'objectCant', affected: { filter: { zone: 'stack' } }, what: 'beCountered' }]],
  ])('%s', (text, want) => {
    expect(rules(text)).toStrictEqual(want);
  });
});

describe('cost changes (CR 601.2f, 118.7)', () => {
  const G1 = [{ kind: 'generic', n: 1 }];
  it.each([
    ['~ costs {1} less to cast for each artifact you control.', { k: 'costChange', spells: {}, who: 'you', self: true, delta: G1, reduce: true, per: { count: { types: ['artifact'], controller: 'you' } } }],
    ['~ costs X less to cast, where X is the greatest power among Dragon creatures you control.',
      { k: 'costChange', spells: {}, who: 'you', self: true, delta: G1, reduce: true, per: { total: 'power', of: { types: ['creature'], subtypes: ['Dragon'], controller: 'you' }, greatest: true } }],
    ['~ costs {1}{G} more to cast for each target beyond the first.',
      { k: 'costChange', spells: {}, who: 'you', self: true, delta: [{ kind: 'generic', n: 1 }, { kind: 'color', c: 'G' }], reduce: false, per: { targets: 'beyondFirst' } }],
    ['The first spell you cast each turn costs {1} less to cast for each creature you control.',
      { k: 'costChange', spells: {}, who: 'you', nth: 1, delta: G1, reduce: true, per: { count: { types: ['creature'], controller: 'you' } } }],
    ['The first creature spell you cast each turn costs {2} less to cast.', { k: 'costChange', spells: { types: ['creature'] }, who: 'you', nth: 1, delta: [{ kind: 'generic', n: 2 }], reduce: true }],
    ['Spells you cast cost {1} more to cast for each spell you have already cast this turn.', { k: 'costChange', spells: {}, who: 'you', delta: G1, reduce: false, per: { happened: 'spell', who: 'you' } }],
    ['Instants and sorceries you cast cost {1} less to cast for each +1/+1 counter on ~.',
      { k: 'costChange', spells: { types: ['instant', 'sorcery'] }, who: 'you', delta: G1, reduce: true, per: { countersOn: { t: 'self' }, kind: '+1/+1' } }],
    ['Creature spells cost {1} more to cast.', { k: 'costChange', spells: { types: ['creature'] }, who: 'eachPlayer', delta: G1, reduce: false }],
  ])('%s', (text, want) => {
    expect(rules(text)).toStrictEqual([want]);
  });

  it('other spellings: "1 generic mana", X without its comma, "your first spell you cast each turn cost"', () => {
    expect(rules('Spells you cast cost 1 Generic mana more for each spell you have already cast this turn.'))
      .toStrictEqual([{ k: 'costChange', spells: {}, who: 'you', delta: [{ kind: 'generic', n: 1 }], reduce: false, per: { happened: 'spell', who: 'you' } }]);
    expect(rules('Your first spell you cast each turn cost X less to cast where X is the number of creatures you control.'))
      .toStrictEqual([{ k: 'costChange', spells: {}, who: 'you', nth: 1, delta: [{ kind: 'generic', n: 1 }], reduce: true, per: { count: { types: ['creature'], controller: 'you' } } }]);
  });
});

describe('instructions: a rule for a while, winning and losing (CR 611.2, 104.2b, 104.3e)', () => {
  it.each([
    ["Players can't gain life this turn.", [{ op: 'playerRule', who: 'eachPlayer', rule: { k: 'playerCant', who: 'eachPlayer', what: 'gainLife' }, dur: 'untilEOT' }]],
    ["Until end of turn, you can't gain life.", [{ op: 'playerRule', who: 'you', rule: { k: 'playerCant', who: 'you', what: 'gainLife' }, dur: 'untilEOT' }]],
    ['You may play an additional land this turn.', [{ op: 'playerRule', who: 'you', rule: { k: 'extraLandDrops', who: 'you', n: 1 }, dur: 'untilEOT' }]],
    ['Spells cost {1} less to cast this turn.', [{ op: 'playerRule', who: 'eachPlayer', rule: { k: 'costChange', spells: {}, who: 'eachPlayer', delta: [{ kind: 'generic', n: 1 }], reduce: true }, dur: 'untilEOT' }]],
    ['Dragon spells you cast this turn cost {2} less to cast.', [{ op: 'playerRule', who: 'you', rule: { k: 'costChange', spells: { subtypes: ['Dragon'] }, who: 'you', delta: [{ kind: 'generic', n: 2 }], reduce: true }, dur: 'untilEOT' }]],
    ['You win the game.', [{ op: 'winGame', who: 'you' }]],
    ['Each opponent loses the game.', [{ op: 'loseGame', who: 'eachOpponent' }]],
  ])('%s', (text, want) => {
    expect(steps(text)).toStrictEqual(want);
  });

  it('a player an instruction names: "target opponent can\'t cast ... until your next turn", "target player loses the game"', () => {
    expect(steps("Target opponent can't cast spells with mana value 4 or greater until your next turn.")).toMatchObject([
      { op: 'playerRule', who: 'targetOpponent', rule: { k: 'playerCant', what: 'cast', filter: { manaValue: ['>=', 4] } }, dur: 'untilYourNextTurn', whoRef: { t: 'target', i: 0 } },
    ]);
    expect(steps('Target player loses the game.')).toMatchObject([{ op: 'loseGame', who: 'targetPlayer', whoRef: { t: 'target', i: 0 } }]);
  });

  it('in abilities: an intervening "if you control ~" is about the permanent itself; "that player" is the one hit', () => {
    expect(strip(one('At the beginning of your end step, if you control ~, you win the game.'))).toMatchObject({
      kind: 'triggered', conf: 'understood', ifCond: { c: 'controls', filter: { nameIsSelf: true } }, effect: { steps: [{ op: 'winGame', who: 'you' }] },
    });
    expect(strip(one('Whenever ~ deals combat damage to a player, that player loses the game.'))).toMatchObject({ kind: 'triggered', conf: 'understood', effect: { steps: [{ op: 'loseGame', who: 'thatPlayer' }] } });
    expect(strip(one('{T}: You may play an additional land this turn.'))).toMatchObject({ kind: 'activated', conf: 'understood', effect: { steps: [{ op: 'playerRule', rule: { k: 'extraLandDrops', n: 1 } }] } });
  });
});

describe('what stays unread (a wrong reading is worse than "by hand")', () => {
  it.each([
    // Words left over after a rule this reader knows.
    "As long as ~ is untapped, all players can't cast spells during their main phase except for creature spells and can't activate abilities of noncreature permanents.",
    "Players can't gain life unless they pay {2}.",
    "Players can't cast more than one noncreature artifact spell each turn.",
    // A win condition that is a state of the game, not an event.
    'If a player has no cards in their hand, they win the game.',
    // X without what it is; a count the engine cannot make as a cost is worked out.
    '~ costs X less to cast.',
    '~ costs {1} less to cast for each card you drew this turn.',
    // A condition written after a cost change, and costs of abilities.
    '~ costs {2} less to cast if you control a Wizard.',
    'Its Adapt and Monstrosity abilities cost {2} less to activate.',
    // "You cast" is part of the subject: the second half is not said of all such spells.
    "Spells with flash you cast cost {1} less to cast and can't be countered.",
  ])('%s', (text) => {
    for (const a of compileText(text)) expect([a.conf, isAutomatic(a)], text).not.toStrictEqual(['understood', true]);
  });

  it('a permanent rule without an end is no instruction of a spell (CR 611.2a)', () => {
    for (const a of compileText("Players can't gain life.", { isSpell: true })) expect(a.conf).not.toBe('understood');
  });

  it('"wins" or "loses the game" beside words that were not read is not carried out on its own: the whole stays by hand', () => {
    const got = compileText('Sing the song of the tallest creature. Then you lose the game.', { isSpell: true });
    expect(got.map((a) => a.conf)).toStrictEqual(['none']);
    expect(JSON.stringify(got)).not.toContain('loseGame');
  });
});
