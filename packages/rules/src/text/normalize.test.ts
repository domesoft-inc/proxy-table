import { describe, expect, it } from 'vitest';
import { applyTypos, normalizeLine, plainCharacters, replaceSelf, selfNames, stripLabel, takeReminders } from './normalize.js';
import { splitAbilities, splitKeywordList } from './split.js';
import { normalizeText } from './normalize.js';
import { TYPOS } from './typos.js';

const norm = (text: string, name = 'Brindle Fox, Hedge Warden'): string => normalizeLine(text, { name }).text;

describe('normalizeLine: self-references become ~ (CR 201.5)', () => {
  it.each<[string, string, string]>([
    ['Brindle Fox, Hedge Warden', 'When Brindle Fox, Hedge Warden enters, draw a card.', 'When ~ enters, draw a card.'],
    ['Brindle Fox, Hedge Warden', 'Brindle Fox gets +1/+1.', '~ gets +1/+1.'],
    ['Copperwing_ Sky Courier', 'When Copperwing enters, scry 1.', 'When ~ enters, scry 1.'],
    ['Copperwing_ Sky Courier', 'Copperwing: Sky Courier has flying.', '~ has flying.'],
    ['Old Mossback 2', 'Old Mossback attacks each combat if able.', '~ attacks each combat if able.'],
    ['Tessaly Quickhand Marauder', 'Whenever Tessaly attacks, draw a card.', 'Whenever ~ attacks, draw a card.'],
    ['Tessaly Quickhand Marauder', 'Whenever Tessaly Quickhand attacks, draw a card.', 'Whenever ~ attacks, draw a card.'],
    ['Lantern Moth', 'When this creature enters, you gain 2 life.', 'When ~ enters, you gain 2 life.'],
    ['Lantern Moth', 'Sacrifice this artifact: Draw a card.', 'Sacrifice ~: Draw a card.'],
    ['Lantern Moth', 'Return him to his owner\'s hand.', "Return ~ to ~'s owner's hand."],
    ['Lantern Moth', 'Draw a card this turn.', 'Draw a card this turn.'],
  ])('%s: %s', (name, text, expected) => {
    expect(norm(text, name)).toBe(expected);
  });

  it('a word of the name that is also a kind of thing stays that kind after a word that counts or picks', () => {
    expect(norm('Create a 1/1 red Whelp creature token for each Whelp you control.', 'Whelp Tender')).toBe('Create a 1/1 red Whelp creature token for each Whelp you control.');
    expect(norm('Whenever Whelp attacks, each Whelp gets +1/+0 until end of turn.', 'Whelp Tender')).toBe('Whenever ~ attacks, each Whelp gets +1/+0 until end of turn.');
    expect(norm('Sacrifice Whelp: Draw a card.', 'Whelp Tender')).toBe('Sacrifice ~: Draw a card.');
  });

  it('knows a first name with an accent as the card itself, also a short one (CR 201.5)', () => {
    expect(replaceSelf('Whenever Áld attacks, Áld gets +1/+0.', selfNames('Áld the Old'))).toBe('Whenever ~ attacks, ~ gets +1/+0.');
    expect(replaceSelf('Whenever Dérin or another Dwarf you control enters, draw a card.', selfNames('Dérin the Pathfinder'))).toBe('Whenever ~ or another Dwarf you control enters, draw a card.');
    expect(replaceSelf('Bear attacks if able, Elm.', selfNames('Elm the Old'))).toBe('Bear attacks if able, Elm.');
  });
  it('the word before a short name is found without reading the whole text again each time', () => {
    // As long as a card's text may be; before, each of the 300 names cost a pass over the 2000 letters, many times over.
    const text = 'x'.repeat(2000) + ':Whelp'.repeat(300);
    const began = Date.now();
    const out = replaceSelf(text, selfNames('Whelp Tender'));
    expect(Date.now() - began).toBeLessThan(250);
    expect(out).toBe('x'.repeat(2000) + ':~'.repeat(300));
  });

  it('lists exact names, short forms and the name words', () => {
    expect(replaceSelf('Tap Ensign Vale.', selfNames('Ensign Mira Vale, Pilot'))).toBe('Tap ~.');
    const n = selfNames('Brindle Fox, Hedge Warden');
    expect(n.exact).toContain('Brindle Fox');
    expect(n.exact).toContain('Brindle Fox, Hedge Warden');
    expect(n.words).toContain('hedge');
  });
});

describe('normalizeLine: wording, typos and punctuation', () => {
  it.each<[string, string]>([
    ['When ~ enters the battlefield, draw a card.', 'When ~ enters, draw a card.'],
    ['~ is indestructable.', '~ is indestructible.'],
    ['Meance', 'menace'],
    ['{T} Add {G}.', '{T}: Add {G}.'],
    ['{T}Add {W}', '{T}: Add {W}'],
    ['{T}: Add {R} to your mana pool.', '{T}: Add {R}.'],
    // (A trigger's missing comma is not put in: compile.ts reads on from the event, and keeps the line only when every word reads.)
    ['When ~ enters draw a card.', 'When ~ enters draw a card.'],
    ['Destroy target creature with converted mana cost 2 or less.', 'Destroy target creature with mana value 2 or less.'],
    ['It gets +1/+1 until the end of turn.', 'It gets +1/+1 until end of turn.'],
    ['Target creature gets +2 +2 until end of turn.', 'Target creature gets +2/+2 until end of turn.'],
    ['Creatures you control cannot block.', "Creatures you control can't block."],
    ['Destroy target non-creature permanent.', 'Destroy target noncreature permanent.'],
  ])('%s', (text, expected) => {
    expect(norm(text, 'Lantern Moth')).toBe(expected);
  });

  it('notes the spelling fixes it made', () => {
    expect(normalizeLine('Indestructable', { name: 'X' }).notes).toStrictEqual(['read "indestructable" as "indestructible"']);
  });

  it('applies typo rules added by an override file', () => {
    expect(applyTypos('Destroy target gobbo.', [...TYPOS, { kind: 'word', find: 'gobbo', replace: 'Goblin', why: 'override' }]).text).toBe('Destroy target Goblin.');
  });

  it('turns curly quotes, long dashes and the minus sign into plain ones', () => {
    expect(plainCharacters('\u{201C}Hi\u{201D} \u{2013} it\u{2019}s \u{2212}2')).toBe('"Hi" — it\'s -2');
  });
});

describe('reminder text is set aside, not dropped (CR 207.2a)', () => {
  it.each<[string, string, string[]]>([
    ['Flying (This creature can\'t be blocked except by creatures with flying or reach.)', 'Flying ', ["This creature can't be blocked except by creatures with flying or reach."]],
    ['Gloomtide (When ~ dies, create a Food token. (It\'s an artifact.))', 'Gloomtide ', ["When ~ dies, create a Food token.  "]],
    ['Wardance (unclosed reminder', 'Wardance ', ['unclosed reminder']],
  ])('%s', (text, rest, reminders) => {
    const r = takeReminders(text);
    expect(r.text.trim()).toBe(rest.trim());
    expect(r.reminders.map((x) => x.replace(/\s+/g, ' ').trim())).toStrictEqual(reminders.map((x) => x.replace(/\s+/g, ' ').trim()));
  });
});

describe('flavour names and ability words before a dash are dropped (CR 207.2c)', () => {
  it.each<[string, string, string | undefined]>([
    ['Moonlit Feast — When ~ enters, you gain 3 life.', 'When ~ enters, you gain 3 life.', 'Moonlit Feast'],
    ['Big Swing - Whenever ~ attacks, scry 1.', 'Whenever ~ attacks, scry 1.', 'Big Swing'],
    ['Fast Break Whenever ~ attacks, scry 1.', 'Whenever ~ attacks, scry 1.', 'Fast Break'],
    ['Choose one —', 'Choose one —', undefined],
    ['Ward—Pay 3 life.', 'Ward—Pay 3 life.', undefined],
  ])('%s', (text, expected, label) => {
    const r = stripLabel(text);
    expect(r.text).toBe(expected);
    expect(r.label).toBe(label);
  });

  it('drops a label after a loyalty cost too', () => {
    expect(norm('+1: Quick Study — Draw a card.', 'X')).toBe('+1: Draw a card.');
  });
});

describe('splitAbilities', () => {
  const split = (text: string): string[] => splitAbilities(normalizeText(text, { name: 'Lantern Moth' })).pieces.map((p) => p.text + (p.modes.length ? ' | ' + p.modes.join(' | ') : ''));

  it.each<[string, string[]]>([
    ['Flying\nWhen ~ enters, draw a card.', ['Flying', 'When ~ enters, draw a card.']],
    ['Choose one —\n• Draw a card.\n• You gain 3 life.', ['Choose one — | Draw a card. | You gain 3 life.']],
    ['When ~ enters, create a 1/1 white Soldier creature\ntoken.', ['When ~ enters, create a 1/1 white Soldier creature token.']],
    ['Lifelink. When ~ dies, draw a card.', ['Lifelink.', 'When ~ dies, draw a card.']],
    ['~ gets +1/+1. Whenever ~ attacks, scry 1.', ['~ gets +1/+1.', 'Whenever ~ attacks, scry 1.']],
    ['"We march at dawn." — A Captain\nVigilance', ['Vigilance']],
    ['', []],
  ])('%j', (text, expected) => {
    expect(split(text)).toStrictEqual(expected);
  });

  it('notes flavour lines it left out', () => {
    expect(splitAbilities(normalizeText('"So it begins."\nHaste', { name: 'X' })).flavour).toStrictEqual([1]);
  });
});

describe('splitKeywordList', () => {
  const isKw = (s: string): boolean => /^(?:flying|haste|vigilance|ward \{\d\}|first strike)$/i.test(s);
  it.each<[string, string[] | null]>([
    ['Flying, haste', ['Flying', 'haste']],
    ['Flying, vigilance, and haste.', ['Flying', 'vigilance', 'haste']],
    ['Menace and haste', null],
    ['First strike and haste', ['First strike', 'haste']],
    ['Vigilance, ward {2}', ['Vigilance', 'ward {2}']],
    ['Flying, draw a card', null],
  ])('%s', (text, expected) => {
    expect(splitKeywordList(text, isKw)).toStrictEqual(expected);
  });
});
