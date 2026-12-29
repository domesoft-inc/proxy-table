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
