// Labels, joined sentences, continuation lines and modes without bullets (invented cards only):
// what the reader makes of the shape of a card's text before any grammar reads the words.
import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { compileCard, compileText } from './compile.js';
import { normalizeLine, normalizeText, stripLabel } from './normalize.js';
import { splitAbilities } from './split.js';
import { withoutSpans } from './testing.js';

const card = (name: string, text: string, typeLine = 'Creature — Fox'): Card => ({
  name, text, typeLine, mainType: typeLine.split(' ')[0] as string, manaCost: '', cmc: 0, colors: [], colorIdentity: [],
  layout: 'normal', side: 'front', isToken: false, related: [], printings: [],
});
const read = (name: string, text: string, typeLine?: string) => compileCard(card(name, text, typeLine)).faces[0]?.abilities ?? [];
const pieces = (text: string, spell: boolean) => splitAbilities(normalizeText(text, { name: 'Lantern Moth' }), { spell }).pieces;

describe('labels in front of an ability (CR 207.2c)', () => {
  it.each<[string, string, string]>([
    ['3. WEAKENED — Creatures get -4/-4.', '3. WEAKENED', 'Creatures get -4/-4.'],
    ['12. Short Circuit — Whenever you draw a card, scry 1.', '12. Short Circuit', 'Whenever you draw a card, scry 1.'],
    ['No. 4 to No. 11 — {2}{R}: Draw a card.', 'No. 4 to No. 11', '{2}{R}: Draw a card.'],
    ['Sam "Lefty" Marsh\'s Trick — When ~ enters, draw a card.', 'Sam "Lefty" Marsh\'s Trick', 'When ~ enters, draw a card.'],
    ['"Never Again" — {1}{W}, {T}: You gain 2 life.', '"Never Again"', '{1}{W}, {T}: You gain 2 life.'],
    ['Second Wind {1}{G}: Untap target creature.', 'Second Wind', '{1}{G}: Untap target creature.'],
    ['Deep Breath 2 {T}: Draw a card.', 'Deep Breath 2', '{T}: Draw a card.'],
    ['Cold/Snap ~ gets -2/-2 as long as you control no Forests.', 'Cold/Snap', '~ gets -2/-2 as long as you control no Forests.'],
  ])('%s', (line, label, text) => {
    expect(stripLabel(line)).toStrictEqual({ text, label });
  });

  it.each([
    // A sentence that ends before a keyword and its dash is no label.
    'Flying. Ward — Pay 2 life.',
    // A quotation and who said it is flavour, not a label and an ability.
    '"We never lose." — When asked, the captain',
    '"We never lose." — Captain Orrin',
    // Keywords with a cost, and rules words in front of the card's name, are not labels.
    'Equip {2}', 'Cycling {1}{U}', 'Toll {2}', 'Kicker {1}{R}: nothing',
    'Enchanted ~ gets +1/+1.', 'Whenever ~ attacks, draw a card.', 'Then ~ deals 2 damage to any target.', 'Another ~ has flying.', 'Dragon ~ gets +1/+1.',
  ])('leaves alone: %s', (line) => {
    expect(stripLabel(line)).toStrictEqual({ text: line });
  });

  it('a numbered label on a card: the ability under it is read', () => {
    const abs = read('Overseer Prime', '1. JAMMED — Creatures enter tapped.\n2. PINNED — Creatures can\'t attack.');
    expect(abs.map((a) => [a.kind, a.conf])).toStrictEqual([['replacement', 'understood'], ['static', 'understood']]);
  });

  it('a label with no dash before the card\'s own name, over a wrapped line', () => {
    const abs = read('Marrow Gaunt', 'Wasting Chill Marrow Gaunt gets -4/-4 as long\nas it doesn\'t have a ward counter on it.');
    expect(withoutSpans(abs)).toStrictEqual([{
      kind: 'static', conf: 'understood', mods: [{ layer: '7c', affected: { t: 'self' }, modify: { k: 'addPT', power: -4, toughness: -4 } }],
      cond: { c: 'not', cond: { c: 'compare', a: { countersOn: { t: 'self' }, kind: 'ward' }, cmp: '>=', b: 1 } },
    }]);
    expect(normalizeLine('Wasting Chill Marrow Gaunt gets -4/-4.', { name: 'Marrow Gaunt' }).label).toBe('Wasting Chill');
  });
});

describe('modes without bullets (CR 700.2)', () => {
  const text = 'Choose one —\nTarget creature gets +2/+2 until end of turn. (It stays big.)\nDestroy target artifact.';

  it('on an instant or sorcery the lines under "Choose one —" are its modes', () => {
    expect(pieces(text, true).map((p) => [p.text, p.modes])).toStrictEqual([['Choose one —', ['Target creature gets +2/+2 until end of turn.', 'Destroy target artifact.']]]);
  });

  it('on a permanent each line stays its own ability', () => {
    expect(pieces(text, false)).toHaveLength(3);
  });

  it('compiles to one modal step, never to instructions that are all carried out', () => {
    const abs = read('Split Decision', text, 'Instant');
    expect(abs).toHaveLength(1);
    const steps = abs[0]?.kind === 'spell' ? abs[0].effect.steps : [];
    expect(steps.map((s) => s.op)).toStrictEqual(['modal']);
    const modal = steps[0];
    expect(modal?.op === 'modal' && [modal.min, modal.max, modal.modes.map((m) => m.steps.map((s) => s.op))]).toStrictEqual([1, 1, [['pump'], ['destroy']]]);
    // The prompt shows each mode as the card writes it, reminder text and all.
    expect(modal?.op === 'modal' && modal.texts).toStrictEqual(['Target creature gets +2/+2 until end of turn. (It stays big.)', 'Destroy target artifact.']);
    expect(abs[0]?.conf).toBe('understood');
  });

  it('a mode wrapped over two lines is one mode', () => {
    expect(pieces('Choose one —\nDraw two cards, then\ndiscard a card.\nYou gain 3 life.', true)[0]?.modes).toStrictEqual(['Draw two cards, then discard a card.', 'You gain 3 life.']);
  });

  it('"Then ..." under modes without bullets is neither a mode nor guessed at', () => {
    const abs = read('Split Lesson', 'Choose one —\nDraw a card.\nYou gain 2 life.\nThen scry 1.', 'Sorcery');
    const steps = abs[0]?.kind === 'spell' ? abs[0].effect.steps : [];
    expect(steps.map((s) => (s.op === 'modal' ? s.modes.length : s.op))).toStrictEqual(['manual']);
    expect(abs.map((a) => a.conf)).toStrictEqual(['none']);
  });

  it('bullets still work, and a header the reader does not know keeps its modes to itself', () => {
    expect(pieces('Choose two —\n• Draw a card.\n• You gain 2 life.\n• Scry 2.', true)[0]?.modes).toHaveLength(3);
    const odd = read('Odd Choice', 'Choose one that hasn\'t been chosen —\nDraw a card.\nYou gain 2 life.', 'Sorcery');
    expect(odd.map((a) => [a.kind, a.conf])).toStrictEqual([['unread', 'none']]);
  });

  it('an override cannot leave the header out: the modes would all be carried out', () => {
    const c = compileCard(card('Split Decision', text, 'Instant'), { version: 1, cards: { 'Split Decision': { ignore: [1] } } } as never);
    expect(c.faces[0]?.abilities).toHaveLength(1);
    expect(c.faces[0]?.abilities[0]?.kind === 'spell' && c.faces[0].abilities[0].effect.steps.map((s) => s.op)).toStrictEqual(['modal']);
    expect(c.notes).toContain('line 1 asks for a choice of modes and cannot be left out');
  });
});

describe('lines that go on from the line above (CR 608.2c)', () => {
  it('on a sorcery, "Then ..." joins the line before it', () => {
    const ps = pieces('Each opponent loses 2 life.\nThen you gain 2 life.', true);
    expect(ps.map((p) => p.text)).toStrictEqual(['Each opponent loses 2 life. Then you gain 2 life.']);
    const abs = read('Slow Drain', 'Each opponent loses 2 life.\nThen you gain 2 life.', 'Sorcery');
    expect(abs.map((a) => a.kind === 'spell' && a.effect.steps.map((s) => s.op))).toStrictEqual([['loseLife', 'gainLife']]);
  });

  it('on a sorcery, a line about "that creature" joins the line that says which', () => {
    const abs = read('Hard Lesson', 'Lantern Lesson deals 2 damage to target creature.\nBonus — Destroy that creature if you attacked this turn.', 'Sorcery');
    expect(abs).toHaveLength(1);
    const steps = abs[0]?.kind === 'spell' ? abs[0].effect.steps : [];
    expect(steps.map((s) => s.op)).toStrictEqual(['damage', 'if']);
    expect(steps[1]?.op === 'if' && [steps[1].cond, steps[1].then.steps]).toStrictEqual([{ c: 'happened', what: 'attack', who: 'you' }, [{ op: 'destroy', what: { t: 'it' } }]]);
  });

  it('a line that says which creature itself stays a line of its own, and so does anything after an additional cost', () => {
    expect(pieces('Draw a card.\nDestroy target creature. That creature\'s controller gains 2 life.', true)).toHaveLength(2);
    expect(pieces('Each player draws a card.\nEach opponent loses 1 life. That player discards a card.', true)).toHaveLength(2);
    expect(pieces('As an additional cost to cast this spell, sacrifice a creature.\nThen draw two cards.', true)).toHaveLength(2);
  });

  it('on a permanent the split leaves every line alone', () => {
    expect(pieces('When ~ enters, draw a card.\nThen discard a card.', false)).toHaveLength(2);
  });

  it('on a permanent, a line that is no ability by itself goes on from the triggered ability above it', () => {
    const abs = read('Border Post', 'At the beginning of your end step, Border Post deals 1 damage to target creature.\nAmbush — Destroy that creature if you attacked this turn.', 'Enchantment');
    expect(abs).toHaveLength(1);
    expect(abs[0]?.kind === 'triggered' && abs[0].effect.steps.map((s) => s.op)).toStrictEqual(['damage', 'if']);
    expect(abs[0]?.conf).toBe('understood');
    expect(abs[0]?.span.text.split('\n')).toHaveLength(2);
  });

  it('on a permanent, a line that is an ability by itself is never joined', () => {
    const abs = read('Border Guard', 'When Border Guard enters, tap target creature.\nWhenever that creature wibbles, draw a card.\nThen there was one.');
    expect(abs.map((a) => [a.kind, a.conf])).toStrictEqual([['triggered', 'understood'], ['unread', 'none'], ['unread', 'none']]);
  });
});

describe('two abilities written as one sentence (CR 113.3)', () => {
  it('"enters tapped and doesn\'t untap during your untap step": a replacement and a static ability', () => {
    expect(withoutSpans(compileText("~ enters tapped and doesn't untap during your untap step."))).toStrictEqual([
      { kind: 'replacement', conf: 'understood', rep: { event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' } } },
      { kind: 'static', conf: 'understood', mods: [{ rule: { k: 'doesntUntap', affected: { t: 'self' } } }] },
    ]);
  });

  it('two statics about different permanents', () => {
    const abs = compileText('Creatures you control get +1/+1 and creatures your opponents control get -1/-1.');
    expect(abs.map((a) => [a.kind, a.conf])).toStrictEqual([['static', 'understood'], ['static', 'understood']]);
  });

  it('a static ability and a trigger joined by ", and whenever"', () => {
    const abs = compileText("~ can't be blocked by Walls, and whenever ~ attacks, you gain 1 life.");
    expect(abs.map((a) => [a.kind, a.conf])).toStrictEqual([['static', 'understood'], ['triggered', 'understood']]);
    // The static half is kept when the trigger is not read, and the trigger stays unread.
    const half = compileText("~ can't block, and whenever ~ wibbles, draw a card.");
    expect(half.map((a) => [a.kind, a.conf])).toStrictEqual([['static', 'understood'], ['unread', 'none']]);
  });

  it('a half that does not read whole leaves the whole line unread', () => {
    expect(compileText('~ enters tapped and wibbles a widget.').map((a) => a.kind)).toStrictEqual(['unread']);
    expect(compileText('Whenever ~ attacks and whenever ~ blocks, draw a card.').every((a) => a.kind !== 'static')).toBe(true);
  });
});

describe('a fused split card and the override file (CR 702.102, docs section 3.3)', () => {
  const fuse = 'Fuse (You may cast one or both halves of this card from your hand.)';
  const text = ['You gain 2 life.', fuse, '', '---', '', 'You lose 3 life.', fuse].join('\n');
  const face = (over: object | null, words = text) => {
    const split: Card = { ...card('Test Hop', words, 'Instant'), manaCost: '{1}{U} // {1}{R}', layout: 'split' };
    const c = compileCard(split, over === null ? null : { version: 1, cards: { 'Test Hop': over } } as never);
    const a = c.faces[0]?.abilities ?? [];
    const step = a.length === 1 && a[0]?.kind === 'spell' ? a[0].effect.steps[0] : undefined;
    return { summary: c.faces[0]?.summary, notes: c.notes, halves: step?.op === 'modal' && step.halves ? step.modes.map((m) => m.steps) : null };
  };
  const gain = (n: number) => [{ op: 'gainLife', who: 'you', n }];
  const lose = (n: number) => [{ op: 'loseLife', who: 'you', n }];

  it('without overrides, or with one for another line, both halves are read as printed', () => {
    for (const over of [null, {}, { lines: { '3': { as: 'You gain 9 life.' } } }, { ignore: [2] }]) expect(face(over)).toStrictEqual({ summary: 'understood', notes: [], halves: [gain(2), lose(3)] });
  });
  it('a rewritten line changes the half it is printed in, and no other', () => {
    expect(face({ lines: { '1': { as: 'You gain 5 life.' } } }).halves).toStrictEqual([gain(5), lose(3)]);
    expect(face({ lines: { '6': { as: 'You lose 1 life.' } } }).halves).toStrictEqual([gain(2), lose(1)]);
    // The same with the line ends of another system.
    expect(face({ lines: { '6': { as: 'You lose 1 life.' } } }, text.replace(/\n/g, '\r\n')).halves).toStrictEqual([gain(2), lose(1)]);
  });
  it('a line marked by hand in either half leaves the card to the players', () => {
    for (const n of ['1', '6']) expect(face({ lines: { [n]: { manual: true } } })).toMatchObject({ summary: 'none', halves: null });
  });
  it('a line left out is left out of its own half, and a note gives its printed number', () => {
    const more = text.replace('You lose 3 life.', 'You lose 3 life.\nDraw a card.');
    expect(face({ ignore: [7] }, more).halves).toStrictEqual([gain(2), lose(3)]);
    expect(face(null, text.replace('You lose 3 life.', 'You lose 3 life.\n"Hop on."'))).toStrictEqual({ summary: 'understood', notes: ['flavour text on line 7 left out'], halves: [gain(2), lose(3)] });
  });
});
