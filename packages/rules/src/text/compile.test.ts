import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import type { AbilityIR } from '../ir.js';
import { COMPILER_VERSION, compileCard, compileCards, compileText, confidenceOf, learnKeywords } from './compile.js';
import { EXAMPLES } from './examples.js';
import { withoutSpans } from './testing.js';

const card = (name: string, text: string, typeLine = 'Creature — Fox'): Card => ({
  name, text, typeLine, mainType: typeLine.split(' ')[0] as string, manaCost: '', cmc: 0, colors: [], colorIdentity: [],
  layout: 'normal', side: 'front', isToken: false, related: [], printings: [],
});
const span = { line: 1, from: 0, to: 1, text: 'x' };

describe('compileText reads the invented examples', () => {
  it.each(EXAMPLES.map((e) => [e.text, e] as const))('%s', (_t, e) => {
    const got = compileText(e.text, { isSpell: e.spell ?? false });
    expect(got.map((a) => [a.kind, a.conf])).toStrictEqual(e.read);
  });
});

describe('what the compiler produces', () => {
  it('reads "you may ... If you do" as an optional step with a follow-up', () => {
    expect(withoutSpans(compileText('When ~ enters, you may draw a card. If you do, discard a card.'))).toStrictEqual([{
      kind: 'triggered', when: { ev: 'enters', filter: { nameIsSelf: true } }, optional: true, conf: 'understood',
      effect: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'draw', who: 'you', n: 1 }] }, ifYouDo: { steps: [{ op: 'discard', who: 'you', n: 1 }] } }] },
    }]);
  });

  it('leaves a line with unread words to the players whole, and says which words', () => {
    const [a] = compileText('Whenever ~ attacks, draw a card and wibble a widget.');
    expect(a?.kind === 'triggered' && a.effect.steps).toStrictEqual([{ op: 'manual', text: 'Whenever ~ attacks, draw a card and wibble a widget.' }]);
    expect(a?.why).toBe('not read: wibble a widget; the whole line is left to the players');
  });

  it('never guesses a target: an unread phrase naming a target makes the ability unusable automatically', () => {
    const [a] = compileText('When ~ enters, glorp target creature.');
    expect(a?.conf).toBe('none');
    expect(a?.why).toBe('target not understood: glorp target creature; the whole line is left to the players');
  });

  it('numbers targets in reading order (CR 115.1)', () => {
    const [a] = compileText('Target creature fights another target creature.', { isSpell: true });
    const steps = a?.kind === 'spell' ? a.effect.steps : [];
    expect(steps[0]?.op === 'fight' && [steps[0].a, steps[0].b].map((r) => (r.t === 'target' ? r.i : -1))).toStrictEqual([0, 1]);
  });

  it('keeps the original line in the span and drops a flavour label', () => {
    const c = compileCard(card('Brindle Fox, Hedge Warden', 'Moonlit Feast — When Brindle Fox enters the battlefield draw a card.\n"Quick as dusk."'));
    expect(c.faces[0]?.summary).toBe('understood');
    expect(c.faces[0]?.abilities[0]?.span.text).toBe('Moonlit Feast — When Brindle Fox enters the battlefield draw a card.');
    expect(c.notes).toContain('flavour text on line 2 left out');
  });

  it('drops the reminder text of a keyword the engine knows', () => {
    const c = compileCard(card('Flier', "Flying (This creature can't be blocked except by creatures with flying or reach.)"));
    expect(c.faces[0]?.abilities.map((a) => a.kind)).toStrictEqual(['keyword']);
  });

  it('is pure and versioned', () => {
    const c = card('Lantern Moth', 'Flying\nWhen ~ enters, you gain 2 life.');
    expect(compileCard(c)).toStrictEqual(compileCard(c));
    expect(compileCard(c).compilerVersion).toBe(COMPILER_VERSION);
    expect(compileCard(c, null, { owner: 2 }).def).toBe('2/lantern moth');
  });

  it('compiles a back face when given one', () => {
    expect(compileCard(card('Front', 'Flying'), null, { back: card('Back', 'Haste') }).faces.map((f) => f.abilities[0]?.kind)).toStrictEqual(['keyword', 'keyword']);
  });
});

describe('invented keywords (docs section 3.2: reminder text is the definition)', () => {
  it('learns a keyword from its reminder text and reads it on a card that only names it', () => {
    const [a, b] = compileCards([card('Gloom Hound', 'Gloomstep (Whenever ~ attacks, you gain 1 life.)'), card('Gloom Cat', 'Gloomstep\nTrample')]);
    for (const c of [a, b]) {
      const first = c?.faces[0]?.abilities[0];
      expect(first?.kind).toBe('triggered');
      expect(first?.conf).toBe('understood');
      expect(first?.why).toBe('keyword gloomstep');
    }
    expect(b?.faces[0]?.abilities[1]?.kind).toBe('keyword');
  });

  it('learns from a "Word: definition" line too', () => {
    expect(learnKeywords([card('Leech Bat', 'Leech: Whenever ~ deals combat damage to a player, you gain 2 life.')]))
      .toStrictEqual({ leech: 'Whenever ~ deals combat damage to a player, you gain 2 life.' });
    const [, rat] = compileCards([card('Leech Bat', 'Leech: Whenever ~ deals combat damage to a player, you gain 2 life.'), card('Leech Rat', 'Leech')]);
    expect(rat?.faces[0]?.summary).toBe('understood');
  });

  it('leaves a word it has no definition for unread', () => {
    expect(compileCard(card('Odd One', 'Zorbleflip')).faces[0]?.abilities[0]?.kind).toBe('unread');
  });

  it('reads a keyword the engine does not run yet as unread, saying which', () => {
    const [a] = compileText('Cascade, storm');
    expect([a?.kind, a?.conf]).toStrictEqual(['keyword', 'understood']);
    // Storm is carried out since the copies package (copyKeywords.ts): a keyword with no executor is the example now.
    expect(compileText('Storm')[0]).toMatchObject({ kind: 'keyword', kw: 'storm', conf: 'understood' });
    const all = compileText('Poisonous 1');
    expect(all[0]?.kind).toBe('unread');
    expect(all[0]?.why).toContain('poisonous');
  });
});

describe('confidence is computed, never assumed (docs section 3.2, step 6)', () => {
  const trig = (steps: unknown[]): AbilityIR => ({ kind: 'triggered', when: { ev: 'enters', filter: { nameIsSelf: true } }, optional: false, effect: { steps }, conf: 'understood', span } as AbilityIR);
  it.each<[string, AbilityIR, string]>([
    ['all read', trig([{ op: 'draw', who: 'you', n: 1 }]), 'understood'],
    ['a step for the players', trig([{ op: 'draw', who: 'you', n: 1 }, { op: 'manual', text: 'sing a song' }]), 'partial'],
    ['an unread target', trig([{ op: 'manual', text: 'zap target creature' }]), 'none'],
    ['nested in a mode', trig([{ op: 'modal', min: 1, max: 1, modes: [{ steps: [{ op: 'manual', text: 'hum' }] }, { steps: [{ op: 'draw', who: 'you', n: 1 }] }] }]), 'partial'],
    ['unread', { kind: 'unread', text: 'zzz', conf: 'none', span }, 'none'],
    ['a quoted ability partly read', { kind: 'static', mods: [{ layer: '6', affected: { t: 'self' }, modify: { k: 'addAbilities', abilities: [trig([{ op: 'manual', text: 'hum' }])] } }], conf: 'understood', span }, 'partial'],
  ])('%s', (_n, a, conf) => expect(confidenceOf(a)).toBe(conf));
});

describe('overrides in compileCard (docs section 3.3)', () => {
  it('rewrites a line with "as", marks one by hand with "manual", drops ignored lines', () => {
    const c = compileCard(card('Over', 'Do a dance.\nDraw a card.\nFlavour words here.\nFrobnicate', 'Sorcery'),
      { version: 1, cards: { Over: { lines: { '1': { as: 'Draw a card.' }, '4': { manual: true } }, ignore: [3] } } });
    expect(c.faces[0]?.abilities.map((a) => [a.kind, a.conf, a.span.line])).toStrictEqual([['spell', 'understood', 1], ['spell', 'understood', 2], ['unread', 'none', 4]]);
  });

  it('takes IR given as JSON', () => {
    const ir = [{ kind: 'keyword', kw: 'flying', conf: 'understood', span }] as AbilityIR[];
    const c = compileCard(card('Odd', 'Wingsy'), { version: 1, cards: { Odd: { lines: { '1': { ir } } } } });
    expect(c.faces[0]?.abilities[0]?.kind === 'keyword' && c.faces[0].abilities[0].kw).toBe('flying');
  });

  it('defines group keywords and typo fixes for every card', () => {
    expect(compileCard(card('O2', 'Gobbo Rush'), { version: 1, keywords: { 'Gobbo Rush': 'Whenever ~ attacks, scry 1.' } }).faces[0]?.summary).toBe('understood');
    const c = compileCard(card('O3', 'Destroy target gobbo.', 'Sorcery'), { version: 1, typos: { gobbo: 'Goblin' } });
    const a = c.faces[0]?.abilities[0];
    expect(a?.kind === 'spell' && a.effect.steps[0]).toMatchObject({ op: 'destroy', what: { req: { filter: { subtypes: ['Goblin'] } } } });
  });

  it('reads the text with a corrected type line', () => {
    const c = compileCard(card('O4', 'Draw a card.'), { version: 1, cards: { O4: { chars: { typeLine: 'Sorcery' } } } });
    expect(c.faces[0]?.abilities[0]?.kind).toBe('spell');
  });
});
