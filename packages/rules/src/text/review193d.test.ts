// Readings and explanations a review of the card reader found wrong, of the text alone.
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from '../ir.js';
import { compileText } from './compile.js';
import { costText, explainAbility } from './explain.js';

const read = (text: string, isSpell = true): AbilityIR | undefined => compileText(text, isSpell ? { isSpell } : {})[0];
/** What is said of the whole text, when it was understood; its confidence otherwise. */
const says = (text: string, isSpell = true): string => { const a = read(text, isSpell); return a === undefined || a.conf !== 'understood' ? String(a?.conf) : explainAbility(a); };
const bare = (a: AbilityIR | undefined): string => JSON.stringify({ ...a, span: undefined });
/** The words are read, and what is said of them reads as the same thing. */
const comesBack = (text: string, isSpell = true): void => {
  const a = read(text, isSpell);
  expect(a?.conf, text).toBe('understood');
  expect(bare(read(says(text, isSpell), isSpell)), text).toBe(bare(a));
};

describe('G25: where an ability works from, beside a quoted one', () => {
  const zone = (text: string): unknown => { const a = read(text, false); return a?.kind === 'activated' ? a.zone : a?.conf; };
  it('is said by its own words only (CR 113.6)', () => {
    expect(zone('{T}: Target creature gains "{2}: Put this card from your hand onto the battlefield." until end of turn.')).toBeUndefined();
    expect(zone('{2}: Put this card from your hand onto the battlefield.')).toBe('hand');
  });
});

describe('G26: "X can\'t be 0" of a quoted ability', () => {
  it('stays with that ability (CR 107.3a, 113.3)', () => {
    const a = read('{T}: Target creature gains "{X}: This creature gets +X/+0 until end of turn. X can\'t be 0." until end of turn.', false);
    expect(a).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'grant', abilities: [{ xMin: 1 }] }] } });
    expect(a).not.toHaveProperty('xMin');
    expect(read("{X}: ~ gets +X/+0 until end of turn. X can't be 0.", false)).toMatchObject({ conf: 'understood', xMin: 1 });
  });
});

describe('G29: the number of card types among cards in a graveyard', () => {
  it('is said as that amount, not as one', () => {
    expect(says('Draw cards equal to the number of card types among cards in your graveyard.')).toBe('Draw cards equal to the number of card types among cards in your graveyard.');
    for (const text of ['You gain X life, where X is the number of card types among cards in all graveyards.', "Mill cards equal to the number of card types among cards in your opponents' graveyards.",
      'Create X 1/1 green Elf creature tokens, where X is the number of card types among cards in your graveyard.', '~ deals X damage to any target, where X is the number of card types among cards in your graveyard.',
      'Put X +1/+1 counters on target creature, where X is the number of card types among cards in your graveyard.']) comesBack(text);
  });
  it('and what is counted one by one is still "for each"', () => {
    expect(says('Draw cards equal to the number of creatures you control.')).toBe('Draw a card for each creature you control.');
  });
});

describe('G30: what a shortfall of lands does', () => {
  const words = 'Look at the top five cards of your library. Put up to two land cards from among them onto the battlefield tapped and the rest on the bottom of your library.';
  it('is part of what is said', () => {
    const short = ' If you put fewer than two lands onto the battlefield this way, proliferate a number of times equal to the difference.';
    expect(says(words + short)).toContain('proliferate a number of times equal to the difference');
    comesBack(words + short);
    expect(says(words)).not.toContain('proliferate');
  });
});

describe('G31: cards that share a land type', () => {
  it('are said to once', () => {
    const words = 'Search your library for up to two basic land cards that share a land type, put them onto the battlefield tapped, then shuffle.';
    expect(says(words).match(/share a land type/g)).toHaveLength(1);
    comesBack(words);
    comesBack('Search your library for up to two land cards that each have different names, put them onto the battlefield tapped, then shuffle.');
  });
});

describe('G32: a cost that is waterbend in part (CR 701.67a)', () => {
  it('is said with that part apart', () => {
    expect(says('{2}, Waterbend {3}: Draw a card.', false)).toBe('{2}, Waterbend {3}: Draw a card.');
    for (const cost of ['{2}, Waterbend {3}', '{U}, Waterbend {3}, {T}', 'Waterbend {X}', '{3}, Waterbend {3}', 'Waterbend {5}']) comesBack(cost + ': Draw a card.', false);
  });
  it('also when the mana has become one amount, or less than the part', () => {
    expect(costText({ mana: [{ kind: 'generic', n: 5 }], waterbend: [{ kind: 'generic', n: 3 }], parts: [] })).toBe('{2}, Waterbend {3}');
    expect(costText({ mana: [{ kind: 'generic', n: 2 }], waterbend: [{ kind: 'generic', n: 3 }], parts: [] })).toBe('Waterbend {2}');
    expect(costText({ mana: [], parts: [] })).toBe('{0}');
  });
});

describe('G33: "create or sacrifice a token" in a list of events, or during a turn', () => {
  it('is said with all of them', () => {
    const when = (events: string): string => 'Whenever you ' + events + ', draw a card.';
    for (const events of ['create or sacrifice a token', 'create or sacrifice a token or you proliferate', 'create or sacrifice a creature token during your turn or you proliferate', 'proliferate or you create or sacrifice a token']) {
      expect(says(when(events), false)).toBe(when(events));
      comesBack(when(events), false);
    }
  });
});

describe('G37: "if it was a creature"', () => {
  it('is of what the instruction before moved, else of what the event was about (CR 608.2h)', () => {
    expect(read('Exile target permanent. If it was a creature, you gain 3 life.')).toMatchObject({ effect: { steps: [{}, { cond: { c: 'result', of: 'exiled', was: true } }] } });
    expect(read("Return target permanent to its owner's hand. If it was attacking, you gain 3 life.")).toMatchObject({ effect: { steps: [{}, { cond: { c: 'result', of: 'returned', was: true } }] } });
    expect(read('When ~ dies, draw a card if it was a creature.', false)).toMatchObject({ effect: { steps: [{ cond: { c: 'is', what: { name: 'itLki' } } }] } });
    for (const text of ['Exile target permanent. If it was a creature, you gain 3 life.', "Return target permanent to its owner's hand. If it was attacking, you gain 3 life."]) expect(says(text)).toBe(text);
    expect(says('When ~ dies, if it was a creature, draw a card.', false)).toBe('When ~ dies, if it was a creature, draw a card.');
  });
  it('is left to the players after a target that was not kept in mind', () => {
    expect(says('When ~ dies, exile target permanent. If it was a creature, you gain 3 life.', false)).toContain('If it was a creature');
    expect(says('When ~ dies, destroy target permanent. If it was a creature, you gain 3 life.', false)).toBe('none');
  });
});

describe('G42: "exile a nonland card from it", and one more sentence', () => {
  const hand = 'Target opponent reveals their hand. ';
  const does = (words: string): unknown => { const a = read(hand + words); return a?.kind === 'spell' && a.conf === 'understood' ? a.effect.steps.map((s) => s.op) : a?.conf; };
  it('is never made a discard', () => {
    expect(does('Exile a nonland card from it. That player discards that card.')).toBe('none');
    expect(does('You choose a nonland card from it. Exile that card. That player discards that card.')).toBe('none');
    expect(does('Exile a nonland card from it.')).toStrictEqual(['look', 'chooses', 'exile']);
    expect(does('You choose a nonland card from it. That player discards that card.')).toStrictEqual(['look', 'chooses', 'discard']);
    expect(does('You choose a nonland card from it. That player exiles that card, then draws a card.')).toStrictEqual(['look', 'chooses', 'exile']);
  });
});

describe('G44: "each taking {2} off"', () => {
  it('is kept as the amount it is', () => {
    const words = (off: string): string => 'As an additional cost to cast ~, you may sacrifice any number of nonland permanents, each taking ' + off + ' off.';
    for (const off of ['{1}', '{2}']) { expect(says(words(off), false)).toBe(words(off)); comesBack(words(off), false); }
    expect(says(words('{G}'), false)).toBe('none');
  });
});

describe('G46: "target spell or creature with flying"', () => {
  const target = (words: string): unknown => { const a = read('Return ' + words + " to its owner's hand."); const s = a?.kind === 'spell' && a.conf === 'understood' ? a.effect.steps[0] : undefined; return s?.op === 'returnToHand' && s.what.t === 'target' ? [s.what.req.filter, s.what.req.or] : a?.conf; };
  it('is read with what qualifies it (CR 115.2)', () => {
    expect(target('target spell or creature with flying')).toStrictEqual([{ zone: 'stack' }, { types: ['creature'], keyword: 'flying' }]);
    expect(target('target spell or white creature')).toStrictEqual([{ zone: 'stack' }, { types: ['creature'], colors: ['W'] }]);
    expect(target('target spell or creature')).toStrictEqual([{ zone: 'stack' }, { types: ['creature'] }]);
    expect(target('target nonland permanent or spell')).toStrictEqual([{ zone: 'stack' }, { not: { types: ['land'] } }]);
  });
  it('a mana value or a color said last is asked of the spell too', () => {
    expect(target('target spell or nonland permanent with mana value 3 or less')).toStrictEqual([{ manaValue: ['<=', 3], zone: 'stack' }, { not: { types: ['land'] }, manaValue: ['<=', 3] }]);
    expect(target("target spell or permanent that's red or green")).toStrictEqual([{ colors: ['R', 'G'], zone: 'stack' }, { colors: ['R', 'G'] }]);
  });
  it('what may be said of either is left to the players', () => {
    expect(target("target spell or creature that isn't legendary")).toBe('none');
  });
  it('who controls it, said last, is asked of the spell too', () => {
    expect(target('target spell or nonland permanent an opponent controls')).toStrictEqual([{ controller: 'opponent', zone: 'stack' }, { not: { types: ['land'] }, controller: 'opponent' }]);
  });
});

describe('G49: a copy that "enters with an additional +1/+1 counter on it"', () => {
  it('is said as it is read', () => {
    comesBack("Create a token that's a copy of target creature you control, except it enters with an additional +1/+1 counter on it.");
    comesBack("Create a token that's a copy of target creature you control, except it isn't legendary, and it enters with an additional +1/+1 counter on it.");
  });
});
