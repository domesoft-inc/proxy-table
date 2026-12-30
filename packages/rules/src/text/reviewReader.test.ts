// Wordings a review found read wrongly: each is read as its words say, or left by hand as a whole
// line (docs/RULES-ENGINE.md section 3.1). Invented wordings only.
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const one = (text: string, opts: Parameters<typeof compileText>[1] = {}): AbilityIR => {
  const all = compileText(text, opts);
  expect(all.length, text).toBe(1);
  return all[0] as AbilityIR;
};
const understood = (text: string, opts: Parameters<typeof compileText>[1] = {}): AbilityIR => {
  const a = one(text, opts);
  expect(a.conf, text).toBe('understood');
  return a;
};

describe('"is put into exile from the battlefield" says where it went', () => {
  it('the trigger keeps the zone and the explanation says it', () => {
    const a = understood('When ~ is put into exile from the battlefield, you gain 5 life.');
    expect(a.kind === 'triggered' && a.when).toStrictEqual({ ev: 'leaves', filter: { nameIsSelf: true }, to: ['exile'] });
    expect(explainAbility(a)).toBe('When ~ is put into exile from the battlefield, you gain 5 life.');
    const b = understood('When ~ dies or is put into exile from the battlefield, you gain 5 life.');
    expect(b.kind === 'triggered' && b.when).toStrictEqual({ ev: 'leaves', filter: { nameIsSelf: true }, to: ['graveyard', 'exile'] });
    expect(explainAbility(b)).toBe('When ~ dies or is put into exile from the battlefield, you gain 5 life.');
  });
});

describe('"during their main phases" after a list is said of the whole list (CR 505.1)', () => {
  const rules = (text: string): unknown[] => {
    const a = one(text);
    return a.kind === 'static' && a.conf === 'understood' ? a.mods.map((m) => ('rule' in m ? m.rule : m)) : [];
  };
  it('both casting and activating are limited to the main phases', () => {
    expect(rules("Your opponents can't cast spells or activate abilities during their main phases.")).toStrictEqual([
      { k: 'playerCant', who: 'eachOpponent', what: 'cast', during: 'ownMain' },
      { k: 'playerCant', who: 'eachOpponent', what: 'activate', during: 'ownMain' },
    ]);
  });
  it('one thing is still read alone', () => {
    expect(rules("Your opponents can't cast spells during their main phases.")).toStrictEqual([{ k: 'playerCant', who: 'eachOpponent', what: 'cast', during: 'ownMain' }]);
  });
  it('"unless they\'re mana abilities" is said of abilities only, and of one kind of them', () => {
    expect(rules("Players can't cast spells or activate abilities unless they're mana abilities.")).toStrictEqual([
      { k: 'playerCant', who: 'eachPlayer', what: 'cast' },
      { k: 'playerCant', who: 'eachPlayer', what: 'activate', exceptMana: true },
    ]);
    // Two kinds of abilities before it: which of them it is said of is not the reader's to guess.
    expect(one("Players can't activate abilities of artifacts or activate abilities of creatures unless they're mana abilities.").conf).toBe('none');
    expect(one("Players can't gain life or cast spells unless they're mana abilities.").conf).toBe('none');
  });
  it('a second "can\'t" starts a list of its own', () => {
    expect(rules("Your opponents can't cast spells during their main phases and can't activate abilities.")).toStrictEqual([
      { k: 'playerCant', who: 'eachOpponent', what: 'cast', during: 'ownMain' },
      { k: 'playerCant', who: 'eachOpponent', what: 'activate' },
    ]);
    expect(rules("Your opponents can't cast spells and can't activate abilities during their main phases.")).toStrictEqual([
      { k: 'playerCant', who: 'eachOpponent', what: 'cast' },
      { k: 'playerCant', who: 'eachOpponent', what: 'activate', during: 'ownMain' },
    ]);
  });
});

describe('paying life to cast "from your graveyard" is not casting from hand (CR 601.2a, 118.9)', () => {
  const text = 'Once during each of your turns, you may cast a creature spell from your graveyard by paying life equal to its mana value rather than paying its mana cost.';
  it('the zone is not dropped: the line is by hand', () => {
    const a = one(text);
    expect(a.conf).toBe('none');
    expect(JSON.stringify(a)).not.toContain('"zone":"hand"');
  });
  it('without a zone it is still the hand', () => {
    const a = understood('Once during each of your turns, you may cast a creature spell by paying life equal to its mana value rather than paying its mana cost.');
    expect(a.kind === 'static' && a.mods).toStrictEqual([{ rule: { k: 'castFrom', zone: 'hand', cards: { types: ['creature'] }, who: 'you', oncePerTurn: true, yourTurn: true, payLife: true } }]);
  });
  it('several spells are not one a turn', () => {
    expect(one('Once during each of your turns, you may cast creature spells by paying life equal to its mana value rather than paying its mana cost.').conf).toBe('none');
  });
});

describe('"This ability costs {1} less to activate" belongs to the ability it stands in (CR 113.3, 601.2f)', () => {
  const quoted = '{3}: Draw a card. This ability costs {1} less to activate if you control a Zombie.';
  const less = { n: 1, cond: { c: 'controls', filter: { subtypes: ['Zombie'] } } };
  const granted = (a: AbilityIR): AbilityIR[] => (a.kind === 'activated' && a.effect.steps[0]?.op === 'grant' ? a.effect.steps[0].abilities : []);
  it.each([
    '{2}, {T}: Target creature gains "' + quoted + '" until end of turn.',
    '{2}, {T}: Target creature gains "' + quoted + '"',
  ])('%s', (text) => {
    const a = one(text);
    // The outer ability has no discount, read or by hand.
    expect(a.kind === 'activated' && 'less' in a).toBe(false);
    if (a.conf !== 'understood') return;
    expect(granted(a)).toMatchObject([{ kind: 'activated', less }]);
  });
  it('at the end of its own ability it is still read', () => {
    expect(understood(quoted)).toMatchObject({ kind: 'activated', less });
  });
});

describe('"for each opponent" and "for any number of opponents" are two readings (CR 601.2c)', () => {
  const req = (text: string) => {
    const a = understood(text, { isSpell: true });
    const s = a.kind === 'spell' ? a.effect.steps[0] : undefined;
    return s?.op === 'destroy' && s.what.t === 'target' ? { min: s.what.req.min, max: s.what.req.max, onePer: s.what.req.onePer, said: explainAbility(a) } : null;
  };
  it('the printed "target" stays required for each opponent', () => {
    expect(req('For each opponent, destroy target creature that player controls.')).toStrictEqual({ min: 1, max: 1, onePer: 'opponent', said: 'Destroy target creature that player controls (for each opponent).' });
  });
  it('"up to one target" and "any number of opponents" stay optional, and say so', () => {
    expect(req('For each opponent, destroy up to one target creature that player controls.')).toStrictEqual({ min: 0, max: 1, onePer: 'opponent', said: 'Destroy up to one target creature that player controls (for each opponent).' });
    expect(req('For any number of opponents, destroy target creature that player controls.')).toStrictEqual({ min: 0, max: 1, onePer: 'opponent', said: 'Destroy target creature that player controls (for any number of opponents).' });
  });
});

describe('a reference with nothing to refer to is not read (CR 608.2c)', () => {
  it.each<[string, boolean]>([
    ['Put a +1/+1 counter on each of those creatures.', true],
    ['Draw a card. Put a +1/+1 counter on each of them.', true],
    ['Draw a card. When that creature dies this turn, draw a card.', true],
    ['{T}: You gain 1 life. When that creature dies this turn, draw a card.', false],
    // What was destroyed is not there to get a counter.
    ['Destroy target creature. Put a +1/+1 counter on each of them.', true],
    ['Exile up to two target creatures. Put a +1/+1 counter on each of those creatures.', true],
  ])('%s', (text, isSpell) => {
    const a = one(text, { isSpell });
    expect(a.conf).toBe('none');
    expect(JSON.stringify(a)).not.toContain('"t":"it"');
  });
  it.each<[string, boolean]>([
    ['Tap up to two target creatures and put a stun counter on each of them.', true],
    ['Whenever one or more Soldiers you control deal combat damage to a player, put a +1/+1 counter on each of those creatures.', false],
    ['{T}: ~ deals 1 damage to target creature. When that creature dies this turn, draw a card.', false],
  ])('still read: %s', (text, isSpell) => {
    const a = understood(text, { isSpell });
    expect(JSON.stringify(a)).not.toMatch(/"noun"|"each":true/);
  });
});

describe('"A and B if C" after "Otherwise," (CR 608.2c)', () => {
  const lead = 'If you control a Dragon, draw two cards. Otherwise, ';
  const noCreatures = { c: 'not', cond: { c: 'controls', filter: { types: ['creature'] } } };
  it('with only "and" between them nobody can say what the condition is said of: by hand', () => {
    // Without "Otherwise," the same sentence is conditional as a whole; here the one card known to
    // use the wording means the last instruction alone. Neither is guessed.
    expect(one(lead + 'you lose 2 life and discard a card if you control no creatures.', { isSpell: true }).conf).toBe('none');
  });
  it('a comma or "then" sets the first instruction apart, as it does without "Otherwise,"', () => {
    const split = [{ op: 'loseLife', who: 'you', n: 2 }, { op: 'if', cond: noCreatures, then: { steps: [{ op: 'discard', who: 'you', n: 1 }] } }];
    for (const tail of ['you lose 2 life, then discard a card if you control no creatures.', 'you lose 2 life, and discard a card if you control no creatures.']) {
      const a = understood(lead + tail, { isSpell: true });
      expect(a.kind === 'spell' && a.effect.steps[0], tail).toMatchObject({ op: 'if', otherwise: { steps: split } });
    }
    const plain = understood('You lose 2 life, then discard a card if you control no creatures.', { isSpell: true });
    expect(plain.kind === 'spell' && plain.effect.steps).toMatchObject(split);
  });
  it('one instruction with a condition is that instruction under the condition', () => {
    const a = understood(lead + 'discard a card if you control no creatures.', { isSpell: true });
    expect(a.kind === 'spell' && a.effect.steps[0]).toMatchObject({ op: 'if', otherwise: { steps: [{ op: 'if', cond: noCreatures, then: { steps: [{ op: 'discard', who: 'you', n: 1 }] } }] } });
  });
});

describe('"Wall creature or artifact": the subtype is said of the creature only (CR 205.3)', () => {
  it.each([
    ['Destroy target Wall creature or artifact.', 'Wall', 'artifact'],
    ['Destroy target Dragon creature or planeswalker.', 'Dragon', 'planeswalker'],
  ])('%s', (text, sub, other) => {
    const a = one(text, { isSpell: true });
    // An artifact that is no Wall must be a legal target, or the line is the players'.
    expect(JSON.stringify(a)).not.toContain('"types":["creature","' + other + '"],"subtypes":["' + sub + '"]');
    if (a.conf !== 'understood') return;
    const s = a.kind === 'spell' ? a.effect.steps[0] : undefined;
    expect(s?.op === 'destroy' && s.what.t === 'target' && s.what.req.filter).toStrictEqual({ anyOf: [{ types: ['creature'], subtypes: [sub] }, { types: [other] }] });
  });
});

describe('a capitalised word is not a creature type by its capital alone (CR 205.3m)', () => {
  it('"that isn\'t a Rat, Squirrel or Blue": a colour is no subtype, and the line is by hand', () => {
    const a = one("Destroy each creature that isn't a Rat, Squirrel or Blue.", { isSpell: true });
    expect(a.conf).toBe('none');
    expect(JSON.stringify(a)).not.toContain('"Blue"');
    const b = understood("Destroy each creature that isn't a Rat, Squirrel, or Elves.", { isSpell: true });
    expect(b.kind === 'spell' && b.effect.steps).toStrictEqual([{ op: 'destroy', what: { t: 'each', filter: { types: ['creature'], not: { subtypes: ['Rat', 'Squirrel', 'Elf'] } } } }]);
  });
  it.each([['Amass Glass 2.', 'Glass'], ['Amass Elves 2.', 'Elf'], ['Amass Zombies 2.', 'Zombie']])('%s makes a %s Army', (text, type) => {
    const a = understood(text, { isSpell: true });
    expect(JSON.stringify(a)).toContain('"subtypes":["' + type + '","Army"]');
    expect(explainAbility(a)).toContain(type + ' Army');
  });
  it('"Amass Blue 2." is not read', () => {
    expect(one('Amass Blue 2.', { isSpell: true }).conf).toBe('none');
  });
});

describe('"for each land you control, create a token that\'s a copy of it" (CR 608.2c, 707.2)', () => {
  const copies = [{ op: 'token', n: 1, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'each', filter: { types: ['land'], controller: 'you' } } } }];
  it('"it" is each of them when nothing else was named', () => {
    const a = understood("For each land you control, create a token that's a copy of it.", { isSpell: true });
    expect(a.kind === 'spell' && a.effect.steps).toStrictEqual(copies);
    const b = understood("At the beginning of your upkeep, for each land you control, create a token that's a copy of it.");
    expect(b.kind === 'triggered' && b.effect.steps).toStrictEqual(copies);
  });
  it.each<[string, boolean]>([
    ["Exile target creature. For each land you control, create a token that's a copy of it.", true],
    ["Whenever a creature enters, for each land you control, create a token that's a copy of it.", false],
  ])('after something "it" could mean, it is not guessed: %s', (text, isSpell) => {
    expect(one(text, { isSpell }).conf).toBe('none');
  });
  it('"that permanent" says which', () => {
    const a = understood("Exile target creature. For each land you control, create a token that's a copy of that permanent.", { isSpell: true });
    expect(a.kind === 'spell' && a.effect.steps.slice(1)).toStrictEqual(copies);
  });
});

describe('the explanation says what the reading does', () => {
  const bare = (a: AbilityIR): unknown => JSON.parse(JSON.stringify(a, (k, x: unknown) => (k === 'span' || k === 'why' || k === 'texts' ? undefined : x)));
  const OWN_WORDS = ['Choose any number of tokens', 'Search your library for a Forest card', "When ~ enters, create a token that's a copy of target creature, except"];
  it.each<[string, string, boolean]>([
    ['Whenever ~ attacks, each opponent loses life equal to the number of creatures attacking them.', 'Whenever ~ attacks, each opponent loses life equal to the number of creatures attacking them.', false],
    ["Choose any number of artifact tokens and/or creature tokens you control with different names. For each of them, create a token that's a copy of it.", "Choose any number of tokens you control that are artifacts or creatures with different names. Create a token that's a copy of each of them.", true],
    ['Exile each creature without a +1/+1 counter on it.', 'Exile each creature without a +1/+1 counter on it.', true],
    ['If a nontoken creature an opponent controls would die, instead exile that card and create a 2/2 black Zombie creature token.', 'If a nontoken creature an opponent controls would die, instead exile that card and create a 2/2 black Zombie creature token.', false],
    ['Until end of turn, if one or more tokens would be created under your control, twice that many of those tokens are created instead.', 'Until end of turn, if one or more tokens would be created under your control, twice that many of those tokens are created instead.', true],
    ['If you would create a Clue, Food, or Treasure token, instead create one of each.', 'If you would create a Clue, Food, or Treasure token, instead create one of each.', false],
    ['Search your library for a Forest card and a Plains card, put them onto the battlefield tapped, then shuffle.', 'Search your library for a Forest card and a Plains card, put them onto the battlefield tapped.', true],
    ['Whenever you attack with ~ and/or your commander, draw a card.', 'Whenever you attack with ~ and/or your commander, draw a card.', false],
    ['At the beginning of your second main phase, draw a card.', 'At the beginning of your second main phase, draw a card.', false],
    ['Target creature has base power and base toughness each equal to its mana value until end of turn.', 'Target creature has base power and base toughness each equal to its mana value until end of turn.', true],
    ['Creatures you control have base power and base toughness each equal to their mana value.', 'Creatures you control have base power and base toughness each equal to their mana value.', false],
    ["When ~ enters, create a token that's a copy of target creature, except it's a 1/1 black Zombie creature in addition to its other types.", "When ~ enters, create a token that's a copy of target creature, except it's 1/1 and it's black and it's a Zombie creature in addition to its other types.", false],
  ])('%s', (text, said, isSpell) => {
    const a = understood(text, { isSpell });
    expect(explainAbility(a)).toBe(said);
    // What it says reads back to the same ability, except where the explanation uses words of its own.
    if (OWN_WORDS.some((w) => said.startsWith(w))) return;
    expect(bare(understood(said, { isSpell }))).toStrictEqual(bare(a));
  });
});

describe('one X is one amount, and one target (CR 107.3i, 115.1)', () => {
  const count = 'the number of creatures target player controls';
  const numbers = (text: string): number[] => [...JSON.stringify(understood(text, { isSpell: true })).matchAll(/"t":"target","i":(-?\d+)/g)].map((m) => Number(m[1]));
  it.each<[string, number[]]>([
    ['Draw X cards and gain X life, where X is ' + count + '.', [0, 0]],
    ['Target creature gets +X/+X until end of turn, where X is ' + count + '.', [0, 1, 1]],
    // Printed twice, it is two targets, which may be two players (CR 115.3).
    ['Draw cards equal to ' + count + '. You gain life equal to ' + count + '.', [0, 1]],
    ['Choose one or both —\n• You gain life equal to ' + count + '.\n• You lose life equal to ' + count + '.', [0, 1]],
  ])('%s', (text, expected) => {
    expect(numbers(text)).toStrictEqual(expected);
  });
});

describe('a keyword action done twice has a target each time (CR 115.1)', () => {
  const survey = (text: string, says: string): number[] => {
    const a = understood(text, { isSpell: true, keywords: { survey: says } });
    return [...JSON.stringify(a).matchAll(/"t":"target","i":(-?\d+)/g)].map((m) => Number(m[1]));
  };
  const count = 'the number of creatures target player controls';
  it('and one X within it is still one target', () => {
    expect(survey('Survey. Survey.', 'Draw cards equal to ' + count + '.')).toStrictEqual([0, 1]);
    expect(survey('Survey twice.', 'Draw cards equal to ' + count + '.')).toStrictEqual([0, 1]);
    expect(survey('Survey. Survey.', 'Draw X cards and gain X life, where X is ' + count + '.')).toStrictEqual([0, 0, 1, 1]);
  });
});

describe('a limit on activating may follow the discount (CR 602.5)', () => {
  const quoted = '{3}: Draw a card. This ability costs {1} less to activate if you control a Zombie.';
  const less = { n: 1, cond: { c: 'controls', filter: { subtypes: ['Zombie'] } } };
  it('both are read, in either order', () => {
    expect(understood(quoted + ' Activate only as a sorcery.')).toMatchObject({ kind: 'activated', less, timing: 'sorcery' });
    expect(understood(quoted + ' Activate only once each turn.')).toMatchObject({ kind: 'activated', less, limit: 'oncePerTurn' });
    expect(understood('{3}: Draw a card. Activate only as a sorcery. This ability costs {1} less to activate if you control a Zombie.')).toMatchObject({ kind: 'activated', less, timing: 'sorcery' });
  });
  it('a discount inside quotation marks stays with the quoted ability, whatever follows', () => {
    const a = one('{2}, {T}: Target creature gains "' + quoted + '" until end of turn. Activate only as a sorcery.');
    expect('less' in a).toBe(false);
  });
});

describe('what the words can and cannot mean (CR 608.2c)', () => {
  const copy = "For each land you control, create a token that's a copy of it.";
  it('creatures just returned to the battlefield can be spoken of', () => {
    understood('Return up to two target creature cards from your graveyard to the battlefield. Put a +1/+1 counter on each of them.', { isSpell: true });
    expect(one("Return up to two target creatures to their owners' hands. Put a +1/+1 counter on each of them.", { isSpell: true }).conf).toBe('none');
  });
  it.each([
    'Choose one —\n• Destroy target creature.\n• ' + copy,
    'Choose one —\n• ' + copy + '\n• Destroy target creature.',
  ])('one mode names nothing for another: %s', (text) => {
    understood(text, { isSpell: true });
  });
  it('"if you do" still speaks of what was done', () => {
    understood("You may sacrifice a creature. If you do, you gain life equal to that creature's power.", { isSpell: true });
  });
  it.each(['you gain life', 'you lose life', 'you draw a card'])('"whenever %s" is about no object', (event) => {
    expect(JSON.stringify(understood('Whenever ' + event + ', ' + copy.replace('For', 'for')))).toContain('"copyOf":{"t":"each"');
  });
});

describe('"Until end of turn, A gets ... and can\'t ...": the time said first and a time said again (CR 611.2a)', () => {
  const said = (text: string): unknown[] => {
    const a = one(text, { isSpell: true });
    return a.conf === 'understood' && a.kind === 'spell' ? a.effect.steps.map((s) => [s.op, 'dur' in s ? s.dur : null]) : [a.conf];
  };
  it.each<[string, unknown[]]>([
    // The second instruction says its own time.
    ["Until end of turn, target creature gets +2/+0 and can't be blocked this turn.", [['pump', 'untilEOT'], ['rule', 'untilEOT']]],
    ["Until end of turn, target creature gets +2/+0 and can't block until your next turn.", [['pump', 'untilEOT'], ['rule', 'untilYourNextTurn']]],
    ["Until end of turn, creatures you control get +2/+2 and can't be blocked by Walls this turn.", [['pump', 'untilEOT'], ['combatRule', 'untilEOT']]],
    // The reader goes on right after it, not some words later.
    ["Until end of turn, target creature gets +2/+0 and can't block this turn, then draw a card.", [['pump', 'untilEOT'], ['rule', 'untilEOT'], ['draw', null]]],
    ["Until end of turn, target creature gets +2/+0 and can't block this turn, then you gain 2 life and draw a card.", [['pump', 'untilEOT'], ['rule', 'untilEOT'], ['gainLife', null], ['draw', null]]],
    // Only the time at the start: it is said of both, as before.
    ["Until end of turn, creatures you control get +2/+2 and can't be blocked by Walls.", [['pump', 'untilEOT'], ['combatRule', 'untilEOT']]],
    ["Until your next turn, target creature gets +1/+1 and can't be blocked by more than one creature.", [['pump', 'untilYourNextTurn'], ['combatRule', 'untilYourNextTurn']]],
    ["Target creature gets +2/+0 until end of turn and can't be blocked this turn.", [['pump', 'untilEOT'], ['rule', 'untilEOT']]],
    ["Until your next turn, target creature gets +2/+0 and can't attack or block.", [['pump', 'untilYourNextTurn'], ['rule', 'untilYourNextTurn'], ['rule', 'untilYourNextTurn']]],
    // No time that reads for the second instruction: never one without an end.
    ["Until end of turn, target creature gets +2/+0 and can't be countered.", ['none']],
    ["Until end of turn, target creature gets +2/+0 and can't block this turn and frobnicates.", ['none']],
  ])('%s', (text, expected) => {
    expect(said(text)).toStrictEqual(expected);
  });
});

describe('how many modes the header asks for (CR 700.2)', () => {
  const list = '\n• Draw a card.\n• You gain 2 life.\n• Create a Treasure token.';
  const HEADERS: [string, number, number][] = [
    ['choose one', 1, 1], ['choose two', 2, 2], ['choose three', 3, 3], ['choose one or more', 1, 3], ['choose any number', 0, 3],
    ['choose up to one', 0, 1], ['choose up to two', 0, 2], ['choose two of them', 2, 2],
  ];
  const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
  const modal = (text: string, isSpell = false) => {
    const a = understood(text, { isSpell });
    const steps = a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered' ? a.effect.steps : [];
    const s = steps[steps.length - 1];
    // What the explanation says is the same number.
    if (steps.length === 1) expect(explainAbility(a)).toBe(text.replace(' of them', ''));
    return s?.op === 'modal' ? [steps.length, s.min, s.max, s.modes.length] : null;
  };
  it.each(HEADERS)('%s: a spell, a triggered and an activated ability alike', (header, min, max) => {
    expect(modal(cap(header) + ' —' + list, true)).toStrictEqual([1, min, max, 3]);
    expect(modal('When ~ enters, ' + header + ' —' + list)).toStrictEqual([1, min, max, 3]);
    expect(modal('{2}, {T}: ' + cap(header) + ' —' + list)).toStrictEqual([1, min, max, 3]);
  });
  it('"one or both" of two', () => {
    const two = ' —\n• Draw a card.\n• You gain 2 life.';
    expect([modal('When ~ enters, choose one or both' + two), modal('{T}: Choose one or both' + two)]).toStrictEqual([[1, 1, 2, 2], [1, 1, 2, 2]]);
  });
  it('after another instruction, and after a condition', () => {
    expect(modal('{2}, {T}: Draw a card, then choose two —' + list)).toStrictEqual([2, 2, 2, 3]);
    expect(modal('When ~ enters, if you control a Forest, choose two —' + list)).toStrictEqual([1, 2, 2, 3]);
  });
  it('"you may choose two" of a trigger: two or none, never one', () => {
    const a = understood('When ~ enters, you may choose two —' + list);
    expect(a.kind === 'triggered' && a.effect.steps).toMatchObject([{ op: 'modal', min: 2, max: 2, orNone: true }]);
    expect(JSON.stringify(understood('When ~ enters, choose two —' + list))).not.toContain('orNone');
  });
  it('modes without bullets under "Choose up to two —" are modes, not three instructions', () => {
    const a = understood('Choose up to two —\nDraw a card.\nYou gain 2 life.\nCreate a Treasure token.', { isSpell: true });
    expect(a.kind === 'spell' && a.effect.steps).toMatchObject([{ op: 'modal', min: 0, max: 2 }]);
  });
  it('modes picked at random, or not chosen before this turn, and a line about choosing both, are as they were', () => {
    const step = (text: string) => { const a = understood(text); return a.kind === 'triggered' || a.kind === 'activated' ? a.effect.steps : []; };
    expect(step('When ~ enters, choose two at random —' + list)).toMatchObject([{ op: 'modal', min: 2, max: 2, random: true }]);
    expect(step("{2}: Choose one that hasn't been chosen this turn —" + list)).toMatchObject([{ op: 'modal', min: 1, max: 1, unchosenThisTurn: true }]);
    expect(step('When ~ enters, choose one —\n• Draw a card.\n• You gain 2 life.\nIf you control a Forest, you may choose both instead.')).toMatchObject([{ op: 'modal', min: 1, max: 1, maxIf: { max: 2 } }]);
  });
  it.each([
    'When ~ enters, choose four —' + list,
    '{T}: You may choose two —' + list,
    'When ~ enters, target opponent chooses two —' + list,
    'When ~ enters, you may pay {2}. If you do, choose two —' + list,
    "{2}: Choose two that haven't been chosen this turn —" + list,
    'When ~ enters, choose two. You may choose the same mode more than once.' + list,
  ])('a header not read is by hand with its modes: %s', (text) => {
    expect(one(text).conf).toBe('none');
  });
  it('"choose up to two target creatures" is no header', () => {
    expect(one('Choose up to two target creatures. Frobnicate them.', { isSpell: true }).conf).toBe('none');
    const a = compileText('Choose up to two target creatures.\nDraw a card.', { isSpell: true });
    expect(JSON.stringify(a)).not.toContain('"modal"');
  });
});
