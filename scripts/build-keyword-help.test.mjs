// The dictionary script on a few invented cards: which wording it takes, and what it takes out of it.
import { describe, expect, it } from 'vitest';
import * as lib from '../packages/client/src/keywordHelp/param.js';
import { buildDictionary, coverage, OURS } from './build-keyword-help.mjs';

const card = (name, type_line, oracle_text, more = {}) => ({ name, type_line, oracle_text, games: ['paper'], keywords: [], ...more });
const CREATURE = 'Creature — Moth';
const FLYING = "This creature can't be blocked except by creatures with flying or reach.";
const ward = (n, what = 'creature') => `Ward {${n}} (Whenever this ${what} becomes the target of a spell or ability an opponent controls, counter it unless that player pays {${n}}.)`;

const cards = [
  card('Lantern Moth', CREATURE, `Flying (${FLYING})\n${ward(2)}`),
  card('Ember Moth', CREATURE, `Flying (${FLYING})\n${ward(1)}`),
  card('Oddly Worded Moth', CREATURE, 'Flying (It is up in the air.)'),
  card('Joke Moth', CREATURE, 'Flying (Flap your arms.)\nVigilance (Stay awake.)', { set_type: 'funny' }),
  card('Glass Tower', 'Enchantment', ward(2, 'enchantment')),
  card('Glass Wall', 'Enchantment', ward(3, 'enchantment')),
  card('Toll Moth', CREATURE, 'Ward—Discard a card. (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player discards a card.)'),
  card('Clockwork Cart', 'Artifact — Vehicle', 'Crew 3 (Tap any number of creatures you control with total power 3 or more: This Vehicle becomes an artifact creature until end of turn.)'),
  card('Clockwork Barge', 'Artifact — Vehicle', 'Crew 1 (Tap any number of creatures you control with total power 1 or more: This Vehicle becomes an artifact creature until end of turn.)'),
  card('Hungry Moth', CREATURE, 'Annihilator 2 (Whenever this creature attacks, defending player sacrifices two permanents of their choice.)'),
  card('Peckish Moth', CREATURE, 'Annihilator 1 (Whenever this creature attacks, defending player sacrifices a permanent of their choice.)'),
  card('Seer', CREATURE, 'When this creature enters, scry 2. (Look at the top two cards of your library, then put any number of them on the bottom and the rest on top in any order.)', { keywords: ['Scry'] }),
  card('Fading Wall', 'Enchantment', 'Fading 1 (This enchantment enters with one fade counter on it.)'),
  card('Fading Hall', 'Enchantment', 'Fading 3 (This enchantment enters with three fade counters on it.)'),
  card('Fading Yard', 'Enchantment', 'Fading 2 (This enchantment enters with two fade counters on it.)'),
  ...[2, 3, 4].map((n) => card(`Fading Moth ${n}`, CREATURE, `Fading ${n} (This creature enters with ${['two', 'three', 'four'][n - 2]} fade counters on it.)`)),
  card('Two Faces', 'Creature // Land', undefined, { card_faces: [{ type_line: CREATURE, oracle_text: 'Reach (This creature can block creatures with flying.)' }, { type_line: 'Land', oracle_text: '{T}: Add {G}.' }] }),
  card('Meadow', 'Land', 'Landfall — Whenever a land you control enters, scry 1. (Look at the top card of your library. You may put that card on the bottom.)', { keywords: ['Landfall', 'Scry', 'Fight'] }),
];
const { dictionary, missing } = buildDictionary(cards, lib);
const entry = (name) => dictionary.entries.find((e) => e.name === name);

describe('the keyword dictionary script', () => {
  it('takes the most common wording and leaves the odd ones and the joke cards out', () => {
    expect(entry('Flying')).toMatchObject({ kind: 'ability', cr: '702.9', source: 'card', texts: [{ text: FLYING }] });
    expect(missing).toContain('Vigilance');
  });

  it('keeps a keyword with a cost once, with a place for the cost, and a wording for each kind of card', () => {
    const texts = entry('Ward').texts;
    expect(entry('Ward').takes).toEqual(['cost']);
    expect(texts[0].text).toBe('Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays <cost>.');
    expect(texts.find((t) => t.kinds)).toEqual({ kinds: ['enchantment'], text: texts[0].text.replace('this creature', 'this enchantment') });
    expect(texts.find((t) => t.param === 'words').text).toContain('unless that player <cost:does>.');
  });

  it('takes numbers out, in digits and in words, and keeps what cards print for one', () => {
    expect(entry('Crew').texts).toEqual([{ text: 'Tap any number of creatures you control with total power <n> or more: This Vehicle becomes an artifact creature until end of turn.' }]);
    expect(entry('Annihilator').texts).toEqual([
      { text: 'Whenever this creature attacks, defending player sacrifices <n:word> permanents of their choice.' },
      { text: 'Whenever this creature attacks, defending player sacrifices a permanent of their choice.', param: 'one' },
    ]);
  });

  it('gives each kind of card its own sentence for a cost in words and for a 1', () => {
    const say = (name, kind, param) => lib.fill(lib.chooseText(entry(name).texts, kind, param), param);
    for (const kind of ['creature', 'enchantment']) {
      expect(say('Ward', kind, { cost: 'Discard a card' })).toBe(`Whenever this ${kind} becomes the target of a spell or ability an opponent controls, counter it unless that player discards a card.`);
      expect(say('Fading', kind, { n: '1' })).toBe(`This ${kind} enters with one fade counter on it.`);
    }
  });

  it('reads an action inside a sentence, and each face of a card', () => {
    expect(entry('Scry')).toMatchObject({ kind: 'action', cr: '701.22', takes: ['n'] });
    expect(entry('Scry').texts[0].text).toContain('the top <n:word> cards');
    expect(entry('Reach').texts[0].text).toBe('This creature can block creatures with flying.');
  });

  it('has no entry for an ability word, and marks the lines that are ours', () => {
    expect(entry('Landfall')).toBeUndefined();
    expect(entry('Transform')).toMatchObject({ source: 'ours', cr: '701.27', texts: [{ text: OURS.Transform }] });
    expect(dictionary.about).toContain('not approved or endorsed by Wizards of the Coast');
  });

  it('counts what it covers', () => {
    expect(coverage(cards, dictionary, { actions: ['Scry', 'Fight'] }).actions).toEqual({ covered: 1, of: 2, usesCovered: 2, uses: 3, without: ['Fight'] });
  });
});
