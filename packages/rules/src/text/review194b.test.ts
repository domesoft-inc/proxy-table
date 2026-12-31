// Readings a review found wrong, of the text alone.
import { describe, expect, it } from 'vitest';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';
import { replaceSelf, selfNames } from './normalize.js';

describe('F3: a run of capitals after "create" is no puzzle', () => {
  const names = selfNames('Test Odd');
  it('is looked through at once', () => {
    const start = Date.now();
    for (const run of ['A'.repeat(26), 'Aa '.repeat(1300), 'A'.repeat(3900), "A'-".repeat(1300)]) replaceSelf('Whenever Test Odd attacks, create ' + run + '.', names);
    expect(Date.now() - start).toBeLessThan(500);
  });
  it('and the name of a token made is left alone', () => {
    expect(replaceSelf('When Test Odd dies, create Ember Test Odd, a legendary 1/1 token.', names)).toBe('When ~ dies, create Ember Test Odd, a legendary 1/1 token.');
  });
});

/** What is said of the whole text, when it was understood; its confidence otherwise. */
const says = (text: string, isSpell = true): string => { const [a] = compileText(text, isSpell ? { isSpell } : {}); return a === undefined || a.conf !== 'understood' ? String(a?.conf) : explainAbility(a); };

describe('F75: what was exiled, beside a quoted ability that exiles', () => {
  it('stays a card', () => {
    expect(says('Exile target card from a graveyard. Target creature gains "When this creature dies, exile target creature." until end of turn. You gain 1 life for each card exiled this way.')).toContain('for each card exiled this way');
  });
});

describe('F76: "they put that card into their hand"', () => {
  it('is said of the player who reveals', () => {
    expect(says('Target opponent reveals cards from the top of their library until they reveal a creature card. They put that card into their hand and the rest on the bottom of their library in a random order.')).toContain('They put that card into their hand and the rest');
  });
});

describe('F77: a mana ability that takes a card from the library', () => {
  const mana = (text: string): unknown => { const [a] = compileText(text, {}); return a?.kind === 'activated' && a.mana; };
  it('is none (CR 605.1a)', () => {
    expect(mana('{T}: Add {G}. Look at the top card of your library. Put it into your hand.')).toBe(false);
    // Cards looked at with "scry" never leave the library (CR 701.22a).
    expect(mana('{T}: Add {G}. Scry 1.')).toBe(true);
  });
});

describe('F82: "exile the top three cards of your library instead"', () => {
  it('is of your library, whosever the first words were about', () => {
    const [a] = compileText("Exile the top two cards of each opponent's library. If this spell's additional cost was paid, exile the top three cards of your library instead. Until the end of your next turn, you may play those cards.", { isSpell: true });
    expect(a).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'if', otherwise: { steps: [{ n: 2, of: { p: 'eachOpponent' } }] } }] } });
    expect(JSON.stringify(a?.kind === 'spell' && a.effect.steps[0]?.op === 'if' && a.effect.steps[0].then)).not.toContain('eachOpponent');
  });
});

describe('F88: damage to the creature an Equipment is on, prevented for counters', () => {
  const words = (on: string): string => says('If equipped creature would be dealt damage, prevent that damage and put that many +1/+1 counters on ' + on + '.', false);
  it('puts them on the creature; on the Equipment is left to the players', () => {
    expect(words('it')).toContain('counters on it');
    expect(words('~')).toBe('none');
  });
});

describe('F89: "they scry 2" of a villainous choice', () => {
  it('is read (CR 701.55a)', () => {
    expect(says('Target opponent faces a villainous choice — They scry 2, or they lose 2 life.')).toContain('scries 2');
  });
});

describe('F96: a quoted trigger with "it enters with an additional counter"', () => {
  it('is judged by itself', () => {
    expect(says('Target creature gains "Whenever you cast a creature spell, it enters with an additional +1/+1 counter on it." until end of turn.')).toContain('additional +1/+1 counter');
  });
});

describe('F97: a target chosen at random by an activated ability', () => {
  it('is left to the players, whatever else the ability says', () => {
    expect(says("{T}, Sacrifice ~: Put ~'s counters on target creature.", false)).toContain('target creature');
    expect(says("{T}, Sacrifice ~: Put ~'s counters on target creature chosen at random.", false)).toBe('none');
  });
});

describe('F99: "for each Aura attached to it" after a target', () => {
  it('is not of the source', () => {
    expect(says('When ~ enters, draw a card for each Aura attached to it.', false)).toContain('attached to ~');
    expect(says('Whenever ~ deals damage, destroy target Equipment attached to it.', false)).toContain('destroy target');
    expect(says('When ~ enters, put a +1/+1 counter on target creature for each Aura attached to it.', false)).toBe('none');
  });
});

describe('F100: "that creature connives" of a creature blocked', () => {
  it('is not yours to draw and discard for (CR 701.50a)', () => {
    expect(says('Whenever ~ blocks, it connives.', false)).toContain('connives');
    expect(says('Whenever ~ blocks a creature, that creature connives.', false)).toBe('none');
  });
});

describe('F112: a card put onto the battlefield from among those set aside', () => {
  it('is named before what qualifies it', () => {
    for (const rest of ['', ' with a +1/+1 counter on it']) {
      expect(says('Look at the top four cards of your library. You may put a creature card with mana value 3 or less from among them onto the battlefield' + rest + '. Put the rest on the bottom of your library in a random order.')).toContain('a creature card with mana value 3 or less from among them');
    }
  });
});

describe('F113: "a creature with a Badge attached to it"', () => {
  it('is read like the plural (CR 301.5)', () => {
    expect(says('Draw a card for each creature you control with a Badge attached to it.')).toBe('Draw a card for each creature you control with a Badge attached to it.');
  });
});

describe('F114: the result of a die in the other branch', () => {
  it('is still that of the first roll', () => {
    expect(says('Roll a d6. If you control a Forest, roll two d6. Otherwise, draw cards equal to the result.')).toContain('Otherwise, draw cards equal to the result');
    expect(says('Roll a d6. If you control a Forest, roll two d6. Otherwise, draw a card. You gain life equal to the result.')).toBe('none');
  });
});
