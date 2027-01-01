// THE RULE of the card-text reader (docs/RULES-ENGINE.md section 3.1): nothing of a printed line
// runs by itself unless every word of the line was read. A line with unread words is one
// instruction by hand that shows the whole line; a trigger whose event or condition was not read
// whole is no trigger at all. Invented wordings only.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects.js';
import type { AbilityIR, StepIR } from '../ir.js';
import { dataSpan } from '../ir.js';
import { compileText, hasUnread, readWholeOrByHand } from './compile.js';
import { explainAbility } from './explain.js';

const one = (text: string, opts: Parameters<typeof compileText>[1] = {}): AbilityIR => {
  const all = compileText(text, opts);
  expect(all.length, text).toBe(1);
  return all[0] as AbilityIR;
};
const steps = (a: AbilityIR): StepIR[] => (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered' ? a.effect.steps : []);
const byHand = (a: AbilityIR, text: string): void => {
  expect(a.conf).toBe('none');
  expect(steps(a)).toStrictEqual([{ op: 'manual', text }]);
  expect(isAutomatic(a)).toBe(false);
};

describe('class 1: read instructions never run around an unread part', () => {
  it('a condition that was not read takes the whole line by hand; the event still triggers', () => {
    const text = 'When ~ dies, draw a card if it was frobnicated. Otherwise, each opponent loses 1 life.';
    const a = one(text);
    expect(a.kind).toBe('triggered');
    expect(a.kind === 'triggered' && a.when).toStrictEqual({ ev: 'dies', filter: { nameIsSelf: true } });
    byHand(a, text);
    expect(explainAbility(a)).toBe('When ~ dies: by hand — ' + text);
  });

  it('a spell with one unread sentence is by hand as a whole, and no target is the engine\'s to choose', () => {
    const text = 'Exile target creature. Its controller may frobnicate their library for a basic land card, put that card onto the battlefield tapped, then shuffle.';
    const a = one(text, { isSpell: true });
    expect(a.kind).toBe('spell');
    byHand(a, text);
    expect(JSON.stringify(a)).not.toContain('"t":"target"');
  });

  it('an activated ability keeps its cost and nothing else', () => {
    const text = '{1}, {T}: Draw a card, then frobnicate the widget.';
    const a = one(text);
    expect(a.kind === 'activated' && a.cost).toMatchObject({ tap: true });
    expect(a.kind === 'activated' && a.mana).toBe(false);
    byHand(a, text);
  });

  it('an unread part of the cost leaves the effect by hand too', () => {
    byHand(one('{2}, Frobnicate a widget: Draw a card.'), '{2}, Frobnicate a widget: Draw a card.');
  });

  it('a mode that was not read takes the modes with it, and the line shown has them', () => {
    const text = 'When ~ enters, choose one —\n• Draw a card.\n• Frobnicate the widget.';
    byHand(one(text), text);
  });

  it('words before "choose one —" are not dropped', () => {
    const a = one('At the beginning of your upkeep, you may pay {2}. If you do, choose one —\n• Draw a card.\n• You gain 2 life.');
    expect(isAutomatic(a)).toBe(false);
    expect(steps(a).every((s) => s.op === 'manual')).toBe(true);
  });

  it('a static ability with unread words applies nothing', () => {
    expect(one('Creatures you control get +1/+1 and frobnicate the widget.').kind).toBe('unread');
  });

  it('a quoted ability is a line of its own: given as written, and by hand when it has unread words', () => {
    const a = one('Creatures you control have "{T}: Frobnicate the widget."');
    expect(a.kind).toBe('static');
    const given = a.kind === 'static' && a.mods[0] && !('rule' in a.mods[0]) && a.mods[0].modify.k === 'addAbilities' ? a.mods[0].modify.abilities[0] : undefined;
    expect(given?.kind).toBe('activated');
    expect(steps(given as AbilityIR)).toStrictEqual([{ op: 'manual', text: '{T}: Frobnicate the widget.' }]);
    // In an effect, the line that hands it out is by hand with it.
    const made = one('When ~ enters, create a 1/1 white Soldier creature token with "{T}: Frobnicate the widget."');
    expect(steps(made).map((s) => s.op)).toStrictEqual(['manual']);
  });

  it('a keyword list is one ability for each keyword (CR 702.1): the known ones stay', () => {
    expect(compileText('Flying, Siphon').map((a) => a.kind)).toStrictEqual(['keyword', 'unread']);
  });

  it('lines read whole are untouched', () => {
    for (const text of ['When ~ enters, draw a card.', '{T}: Add {G}.', 'Whenever ~ attacks, you may draw a card. If you do, discard a card.']) {
      const a = one(text);
      expect([a.conf, isAutomatic(a)], text).toStrictEqual(['understood', true]);
    }
  });
});

describe('class 2: a trigger event is read to its comma or not at all', () => {
  const when = (text: string) => { const a = one(text); return a.kind === 'triggered' ? a.when : a.kind; };

  it('who is attacked is part of the event (CR 506.2, 508.1b)', () => {
    expect(when('Whenever a creature attacks you or a planeswalker you control, you may draw a card.')).toStrictEqual({ ev: 'attacks', filter: { types: ['creature'] }, defender: 'youOrYours' });
    expect(when('Whenever a creature attacks you, you gain 1 life.')).toStrictEqual({ ev: 'attacks', filter: { types: ['creature'] }, defender: 'you' });
    expect(when('Whenever a creature attacks one of your opponents or a planeswalker an opponent controls, that creature gets +2/+0 until end of turn.')).toMatchObject({ defender: 'notYouOrTheirs' });
    expect(when('Whenever ~ attacks a player, draw a card.')).toMatchObject({ defender: 'player' });
    expect(when('Whenever you attack a player, put a charge counter on ~.')).toMatchObject({ oneOrMore: true, defender: 'player' });
    expect(explainAbility(one('Whenever a creature attacks you or a planeswalker you control, you may draw a card.'))).toBe('Whenever a creature attacks you or a planeswalker you control, you may draw a card.');
  });

  it('whom the damage is dealt to is part of the event (CR 120.1)', () => {
    expect(when('Whenever a creature deals combat damage to you, destroy that creature.')).toStrictEqual({ ev: 'dealsDamage', filter: { types: ['creature'] }, whose: 'your', combat: true });
    expect(when('Whenever a creature deals combat damage to one of your opponents, draw a card.')).toMatchObject({ whose: 'opponent', combat: true });
    expect(explainAbility(one('Whenever a creature deals combat damage to you, destroy that creature.'))).toBe('Whenever a creature deals combat damage to you, destroy it.');
  });

  it('"put into your graveyard from the battlefield" is your graveyard only, not any creature dying', () => {
    expect(when('Whenever a creature is put into your graveyard from the battlefield, you gain 1 life.')).toStrictEqual({ ev: 'putIntoGraveyard', filter: { types: ['creature'] }, whose: 'your', from: ['battlefield'] });
    expect(when('Whenever a creature is put into a graveyard from the battlefield, you gain 1 life.')).toStrictEqual({ ev: 'dies', filter: { types: ['creature'] } });
  });

  it('"for the first time each turn" is once each turn (CR 603.2h), where it can mean nothing else', () => {
    const a = one('Whenever ~ attacks for the first time each turn, untap it.');
    expect(a.kind === 'triggered' && [a.when, a.limit]).toStrictEqual([{ ev: 'attacks', filter: { nameIsSelf: true } }, 'oncePerTurn']);
    expect(explainAbility(a)).toBe('Whenever ~ attacks, untap it. This ability triggers only once each turn.');
    // With a condition its attacks are counted: the first one, whether or not the condition held for it.
    const b = one('Whenever ~ attacks for the first time each turn, if you control a Mountain, untap it.');
    expect(b.kind === 'triggered' && [b.when, b.limit]).toStrictEqual([{ ev: 'attacks', filter: { nameIsSelf: true }, nth: 1 }, undefined]);
    expect(explainAbility(b)).toContain('for the first time each turn');
    // Said of any creature, the words could mean more than one thing: unread.
    expect(one('Whenever a creature you control attacks for the first time each turn, draw a card.').kind).toBe('unread');
  });

  it('the first time of an event that is not about the card is the event\'s own count, never "once each turn"', () => {
    // The card may arrive after the first time: an ability that has not triggered yet proves nothing.
    const gain = one('Whenever you gain life for the first time each turn, surveil 1.');
    expect(gain.kind === 'triggered' && [gain.when, gain.limit]).toStrictEqual([{ ev: 'gainsLife', whose: 'your', nth: 1 }, undefined]);
    expect(explainAbility(gain)).toBe('Whenever you gain life for the first time each turn, surveil 1.');
    const lose = one('Whenever you lose life for the first time each turn, draw a card.');
    expect(lose.kind === 'triggered' && [lose.when, lose.limit]).toStrictEqual([{ ev: 'losesLife', whose: 'your', nth: 1 }, undefined]);
    // Events the turn keeps no such count of are not read.
    for (const text of [
      'Whenever enchanted creature attacks for the first time each turn, draw a card.',
      'Whenever one or more creatures you control attack for the first time each turn, draw a card.',
      'Whenever a creature you control blocks for the first time each turn, draw a card.',
      'Whenever you gain life for the second time each turn, draw a card.',
    ]) expect(one(text).kind, text).toBe('unread');
  });

  it('a line put back together keeps the modes written under it', () => {
    const text = '{T}: Add {G}. Whenever a zorp happens, choose one —\n• Draw a card.\n• You gain 2 life.';
    const a = one(text);
    expect(a.kind === 'activated' && a.cost).toMatchObject({ tap: true });
    byHand(a, text);
    expect(a.span.text).toBe(text);
    // Read whole, the same line is two abilities and the modes are the second one's.
    const read = compileText(text.replace('a zorp happens', 'a creature dies'));
    expect(read.map((x) => [x.kind, x.conf])).toStrictEqual([['activated', 'understood'], ['triggered', 'understood']]);
    expect(steps(read[1] as AbilityIR)).toMatchObject([{ op: 'modal' }]);
  });

  it('abilities that stay apart: the one by hand shows its own sentence with the modes and the rider under it', () => {
    const second = 'Whenever a creature dies, choose one —\n• Draw a card.\n• Frobnicate the widget.';
    const all = compileText('{T}: Add {G}. ' + second);
    expect(all.map((x) => [x.kind, x.conf])).toStrictEqual([['activated', 'understood'], ['triggered', 'none']]);
    byHand(all[1] as AbilityIR, second);
    expect([all[0]?.span.text, all[1]?.span.text]).toStrictEqual(['{T}: Add {G}.', second]);
    const rider = 'Whenever a creature dies, choose one —\n• Draw a card.\n• Frobnicate the widget.\nIf you control a Plains, you may choose both.';
    byHand(compileText('{T}: Add {G}. ' + rider)[1] as AbilityIR, rider);
  });

  it('an event with words the reader has no place for never triggers by itself', () => {
    for (const text of [
      'When ~ enters face down, create a Food token.',
      'Whenever a land you control enters tapped and crooked, choose one —\n• Untap that land.\n• Draw a card.',
      'Whenever you cast a spell with {X} in its mana cost and its text, draw a card.',
      'Whenever ~ attacks while no other creatures are frobnicated, put a stun counter on it.',
      'Whenever a creature attacks the frobnicated player, put a +1/+1 counter on it.',
      'Whenever an opponent draws a card except the first one they draw in each of their end steps, you gain 1 life.',
      'When ~ enters, if you control a Mountain and a frobnicated widget, draw a card.',
    ]) expect(one(text).kind, text).toBe('unread');
  });

  it('a comma left out is no harm when every word after the event reads', () => {
    expect(when('When ~ enters draw a card.')).toStrictEqual({ ev: 'enters', filter: { nameIsSelf: true } });
    expect(when('Whenever ~ attacks you may draw a card.')).toStrictEqual({ ev: 'attacks', filter: { nameIsSelf: true } });
  });
});

describe('class 3: a sentence that speaks of the one before it stays with its line', () => {
  it('a rider on a mana ability is not dropped: the line is by hand', () => {
    const text = '{T}: Add {G}. When that mana is spent to cast a creature spell, it gains haste until end of turn.';
    byHand(one(text), text);
  });

  it('"when ... this way" is no standing trigger', () => {
    for (const text of [
      '{R}: ~ gets +1/+0 until end of turn. When its power becomes 3 this way, it deals 3 damage to any target.',
      '{T}: Draw a card, then discard a card. When you mill a nonland card this way, put two charge counters on up to one target artifact.',
    ]) {
      const all = compileText(text);
      expect(all.map((a) => a.kind), text).toStrictEqual(['activated']);
      byHand(all[0] as AbilityIR, text);
    }
  });

  it('a second sentence nobody reads takes its line with it', () => {
    const text = '{T}: Add {G}. Whenever a zorp happens, draw a card.';
    byHand(one(text), text);
  });

  it('two abilities written on one line stay two when each reads as one', () => {
    const both = compileText('When ~ enters, draw a card. When ~ dies, each opponent loses 1 life.');
    expect(both.map((a) => [a.kind, a.conf])).toStrictEqual([['triggered', 'understood'], ['triggered', 'understood']]);
    const second = compileText('When ~ enters, draw a card. When ~ dies, frobnicate the widget.');
    expect(second.map((a) => [a.kind, a.conf])).toStrictEqual([['triggered', 'understood'], ['triggered', 'none']]);
    expect(steps(second[1] as AbilityIR)).toStrictEqual([{ op: 'manual', text: 'When ~ dies, frobnicate the widget.' }]);
  });
});

describe('the guard: an ability with unread words has no automatic instruction', () => {
  const WORDINGS: [string, { isSpell?: boolean }?][] = [
    ['When ~ enters, draw a card, then frobnicate.'],
    ['When ~ enters, frobnicate, then draw a card.'],
    ['When ~ enters, you may frobnicate. If you do, draw a card.'],
    ['When ~ enters, you may draw a card. If you do, frobnicate.'],
    ['When ~ enters, if you frobnicated this turn, draw a card.'],
    ['When ~ dies, draw a card if it was frobnicated. Otherwise, each opponent loses 1 life.'],
    ['Whenever ~ attacks, it gets +1/+1 until end of turn for each frobnicated widget.'],
    ['Whenever ~ attacks and isn\'t frobnicated, draw a card.'],
    ['Whenever a creature attacks you or a frobnicator you control, draw a card.'],
    ['Whenever ~ deals combat damage to a player who frobnicated, draw a card.'],
    ['At the beginning of your upkeep, draw a card unless you frobnicate.'],
    ['At the beginning of your upkeep, frobnicate. Then draw a card.'],
    ['At the beginning of your end step, create a 1/1 white Soldier creature token, where X is the number of frobs.'],
    ['{T}: Add {G}. Spend this mana only to frobnicate.'],
    ['{T}: Add {G}. When that mana is spent to cast a creature spell, it gains haste until end of turn.'],
    ['{1}: ~ gets +1/+0 until end of turn. When its power becomes 3 this way, draw a card.'],
    ['{2}, {T}: Destroy target creature. Its controller frobnicates.'],
    ['{2}, {T}, Frobnicate: Destroy target creature.'],
    ['{T}: Draw a card. Activate only if you frobnicated this turn.'],
    ['Sacrifice ~: Target creature gains "{T}: Frobnicate." until end of turn.'],
    ['When ~ enters, create a 2/2 green Bear creature token with "Whenever this creature attacks, frobnicate."'],
    ['When ~ enters, choose one —\n• Draw a card.\n• Frobnicate.'],
    ['When ~ enters, choose one. If you frobnicated, choose both instead —\n• Draw a card.\n• You gain 2 life.'],
    ['Creatures you control get +1/+1 as long as you frobnicated this turn.'],
    ['~ enters tapped unless you frobnicate.'],
    ['~ can\'t be blocked by frobnicated creatures.'],
    ['Destroy target creature. Its controller frobnicates.', { isSpell: true }],
    ['Frobnicate, then draw two cards.', { isSpell: true }],
    ['Draw two cards. If you frobnicated this turn, draw three cards instead.', { isSpell: true }],
    ['Counter target spell unless its controller frobnicates.', { isSpell: true }],
    ['Target creature gets +2/+2 until end of turn. Frobnicate it.', { isSpell: true }],
    ['Choose one —\n• Destroy target artifact.\n• Frobnicate target creature.', { isSpell: true }],
    ['Each player frobnicates, then draws a card.', { isSpell: true }],
    ['Return target permanent card from your graveyard to your hand. Frobnicate.', { isSpell: true }],
    ['You win the game if you frobnicated.', { isSpell: true }],
  ];
  const automatic = (s: StepIR): boolean => s.op !== 'manual';

  it.each(WORDINGS)('%s', (text, opts) => {
    const all = compileText(text, opts ?? {});
    expect(all.length).toBeGreaterThan(0);
    // Every one of these has a word the reader has no reading for.
    expect(all.some((a) => a.conf !== 'understood'), 'read as understood: ' + all.map(explainAbility).join(' / ')).toBe(true);
    for (const a of all) {
      expect(readWholeOrByHand(a), explainAbility(a)).toBe(true);
      if (!hasUnread(a)) continue;
      expect(isAutomatic(a)).toBe(false);
      if (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered') expect(a.effect.steps.filter(automatic), explainAbility(a)).toStrictEqual([]);
    }
  });

  it('the guard itself tells a mixed ability from a whole one', () => {
    const span = dataSpan('Draw a card, then frobnicate.');
    const mixed: AbilityIR = { kind: 'spell', conf: 'partial', span, effect: { steps: [{ op: 'draw', who: 'you', n: 1 }, { op: 'manual', text: 'frobnicate' }] } };
    const whole: AbilityIR = { kind: 'spell', conf: 'none', span, effect: { steps: [{ op: 'manual', text: span.text }] } };
    const nested: AbilityIR = { kind: 'spell', conf: 'partial', span, effect: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'draw', who: 'you', n: 1 }] }, ifYouDo: { steps: [{ op: 'manual', text: 'frobnicate' }] } }] } };
    const cond: AbilityIR = { kind: 'triggered', conf: 'partial', span, when: { ev: 'enters', filter: { nameIsSelf: true } }, optional: false, ifCond: { c: 'manual', text: 'you frobnicated' }, effect: { steps: [{ op: 'manual', text: span.text }] } };
    expect([mixed, whole, nested, cond].map(readWholeOrByHand)).toStrictEqual([false, true, false, false]);
  });
});

describe('a quoted ability is judged as the line it is, not as words of the ability that hands it out (CR 113.3)', () => {
  const ENTERS = '"When this creature enters, if you cast it, draw a card."';
  it.each([
    ['Creatures you control have ' + ENTERS, {}],
    ['Create a 1/1 white Soldier creature token with ' + ENTERS, { isSpell: true }],
    ['Target creature gains ' + ENTERS + ' until end of turn.', { isSpell: true }],
  ] as const)('"if you cast it" in the quoted trigger: %s', (text, opts) => {
    const a = one(text, opts);
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(JSON.stringify(a)).toContain('"ifCond":{"c":"youCast"}');
  });

  it('said where it is not read, in the quotes or outside them, the line is by hand', () => {
    const quoted = one('Creatures you control have "Whenever this creature attacks, if you cast it, draw a card."');
    expect([quoted.conf, isAutomatic(quoted)]).toStrictEqual(['none', false]);
    expect(one('Whenever ~ attacks, if you cast it, create a 1/1 white Soldier creature token with ' + ENTERS).conf).toBe('none');
  });
});

describe('what is said back keeps the number before "for each"', () => {
  it('"draw two cards for each ...", "put two +1/+1 counters ... for each ...", and one as "a card", "a counter"', () => {
    const back = (text: string): string => explainAbility(one(text, { isSpell: true }));
    expect(back('Draw two cards for each creature you control.')).toBe('Draw two cards for each creature you control.');
    expect(back('Draw a card for each creature you control.')).toBe('Draw a card for each creature you control.');
    expect(back('Put two +1/+1 counters on target creature for each creature you control.')).toBe('Put two +1/+1 counters on target creature for each creature you control.');
    expect(back('Put a +1/+1 counter on target creature for each creature you control.')).toBe('Put a +1/+1 counter on target creature for each creature you control.');
    expect(back('Exile the top two cards of your library. You may play them this turn. At the beginning of the next end step, draw two cards for each of those cards that are still exiled.'))
      .toContain('Draw two cards for each of those cards that are still exiled');
    expect(back('Exile the top two cards of your library. You may play them this turn. At the beginning of the next end step, put two +1/+1 counters on target creature for each of those cards that are still exiled.'))
      .toContain('Put two +1/+1 counters on target creature for each of those cards that are still exiled');
  });
});
