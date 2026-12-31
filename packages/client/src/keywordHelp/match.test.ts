import { describe, expect, it } from 'vitest';
import dictionary from './dictionary.json';
import { keywordHelp } from './index.js';
import { invented, KeywordFinder, type Given, type Help } from './match.js';
import { chooseText, fill, readParam, toTemplate, type HelpEntry } from './param.js';

const finder = new KeywordFinder(dictionary.entries as unknown as HelpEntry[]);
const help = (text: string, typeLine = 'Creature — Moth', given?: Given): Help[] => finder.find({ name: 'Lantern Moth', text, typeLine }, given);
const titles = (text: string, typeLine?: string): string[] => help(text, typeLine).map((h) => h.title);
const only = (text: string, typeLine?: string): string => {
  const all = help(text, typeLine);
  expect(all).toHaveLength(1);
  return all[0]!.text;
};

describe('the keywords of a card', () => {
  it('are found on a line of their own, alone or in a list', () => {
    expect(titles('Flying')).toEqual(['Flying']);
    expect(titles('Flying, haste\nReach; first strike')).toEqual(['Flying', 'Haste', 'Reach', 'First strike']);
    expect(titles('Flash\nVigilance, ward {2}, toxic 1')).toEqual(['Flash', 'Vigilance', 'Ward {2}', 'Toxic 1']);
    expect(titles('')).toEqual([]);
    expect(titles('When Lantern Moth enters, draw a card.')).toEqual([]);
  });

  it('carry the cost or the number the card gives them into the sentence', () => {
    expect(only('Ward {2}')).toMatch(/unless that player pays \{2\}\.$/);
    expect(only('Ward—Pay 3 life.')).toMatch(/unless that player pays 3 life\.$/);
    expect(only('Ward—Discard a card.')).toMatch(/unless that player discards a card\.$/);
    expect(only('Cycling {1}{U}')).toBe('{1}{U}, Discard this card: Draw a card.');
    expect(only('Kicker—Sacrifice a creature.', 'Sorcery')).toContain('You may sacrifice a creature in addition');
    expect(only('Crew 3', 'Artifact — Vehicle')).toContain('total power 3 or more');
    expect(only('Annihilator 2')).toContain('sacrifices two permanents');
    expect(only('Annihilator 1')).toContain('sacrifices a permanent');
    expect(only('Devour 3')).toContain('three times that many');
    const suspend = help('Suspend 4—{U}', 'Sorcery')[0]!;
    expect(suspend.title).toBe('Suspend 4—{U}');
    expect(suspend.text).toMatch(/pay \{U\} and exile it with four time counters/);
  });

  it('read a cost with commas to the end of the line, and an ability behind a dash', () => {
    expect(titles('Escape—{2}{U}, Exile five other cards from your graveyard.')).toEqual(['Escape']);
    expect(titles('Boast — {1}{R}: Scry 2.')).toEqual(['Boast', 'Scry 2']);
    expect(titles('Equip Knight {1}\nEquip {3}. This ability costs {1} less to activate if you control a Moth.', 'Artifact — Equipment')).toEqual(['Equip Knight {1}', 'Equip {3}']);
  });

  it('say whom a restricted equip attaches to', () => {
    expect(only('Equip Knight {1}', 'Artifact — Equipment')).toBe('{1}: Attach to target Knight you control. Equip only as a sorcery.');
    expect(only('Equip legendary creature {3}', 'Artifact — Equipment')).toContain('target legendary creature you control');
    expect(only('Equip {2}', 'Artifact — Equipment')).toBe('{2}: Attach to target creature you control. Equip only as a sorcery.');
    expect(help('Equip abilities you activate cost {1} less to activate.', 'Artifact')[0]!.title).toBe('Equip');
  });

  it('keep two costs in words apart, and two of the same together', () => {
    expect(help('Ward—Pay 3 life.\nWard—Discard a card.').map((h) => /unless.*$/.exec(h.text)![0])).toEqual(['unless that player pays 3 life.', 'unless that player discards a card.']);
    expect(help('Ward—Pay 3 life.\nOther Moths you control have "Ward—Pay 3 life."')).toHaveLength(1);
  });

  it('word a cost in words, or a 1, for the kind of card as well', () => {
    expect(only('Ward—Discard a card.', 'Enchantment')).toMatch(/^Whenever this enchantment .* unless that player discards a card\.$/);
    expect(only('Fading 1')).toMatch(/^This creature enters with one/);
    expect(only('Fading 1', 'Artifact')).toMatch(/^This artifact enters with one/);
    expect(only('Fading 2')).toMatch(/^This creature enters with two/);
  });

  it('take a number of any size', () => {
    expect(only(`Crew ${'9'.repeat(30)}`, 'Artifact — Vehicle')).toContain(`total power ${'9'.repeat(30)} or more`);
    expect(only('Firebending 2')).toContain('{R}{R}');
    expect(only('Firebending 5000').length).toBeLessThan(300);
  });

  it('name what protection and affinity are about', () => {
    expect(help('Protection from white')[0]).toMatchObject({ title: 'Protection from white', text: expect.stringMatching(/by anything white\.$/) });
    expect(only('Protection from mana value 3 or less')).toMatch(/by mana value 3 or less\.$/);
    expect(only('Affinity for artifacts', 'Artifact')).toContain('for each artifact you control');
  });

  it('are found inside sentences: actions, tokens, and what is given', () => {
    expect(titles('When this creature enters, scry 1, then create a Treasure token.')).toEqual(['Scry 1', 'Treasure']);
    expect(titles('Raid — Whenever this creature attacks, it fights target creature.')).toEqual(['Fight']);
    expect(titles('Equipped creature gets +1/+1 and has reach and ward {1}.', 'Artifact — Equipment')).toEqual(['Reach', 'Ward {1}']);
    expect(titles('Creatures you control have "Toxic 2" and trample.')).toEqual(['Toxic 2', 'Trample']);
  });

  it('are found where a card only speaks of them, with none of its own', () => {
    const says: [string, string[]][] = [
      ['Target creature gains haste until end of turn.', ['Haste']],
      ['Creatures you control have flying and lifelink.', ['Flying', 'Lifelink']],
      ['This creature can block creatures with shadow.', ['Shadow']],
      ['Create a 1/1 white Moth creature token with flying.', ['Flying']],
      ['It gains your choice of flying, first strike, or lifelink until end of turn.', ['Flying', 'First strike', 'Lifelink']],
      ['Choose flying, trample, or shadow.', ['Flying', 'Trample', 'Shadow']],
      ['Moths with a counter on them have ward {1}.', ['Ward {1}']],
      ['You may cast spells with odd costs as though they had flash.', ['Flash']],
      ['Put a deathtouch counter on it.', ['Deathtouch']],
      ['Put a reach counter on it.', ['Reach']],
      ['Put your choice of a menace counter or an exalted counter on it.', ['Menace', 'Exalted']],
      ['Create a token with "Equipped creature gets +1/+1" and equip {2}.', ['Equip {2}']],
      ['When this creature enters, you become the monarch.', ['Monarch']],
      ['When this creature enters, you take the initiative.', ['Initiative']],
      ['Whenever a Moth dies, the Ring tempts you.', ['The Ring tempts you']],
      ['Target creature you control phases out.', ['Phasing']],
      ['Whenever you cycle or discard a card, draw a card.', ['Cycling']],
      ['Whenever this creature crews a Vehicle, draw a card.', ['Crew']],
      ['If the exiled card is suspended, draw a card.', ['Suspend']],
    ];
    for (const [text, expected] of says) expect(titles(text), text).toEqual(expected);
  });

  it('include the group\'s own that the dictionary explains, in the card\'s words where it has some', () => {
    expect(only('Syphon')).toContain('put a -1/-1 counter on that creature');
    expect(only('Syphon (It drinks.)')).toBe('It drinks.');
  });

  it('come after the card\'s own and what it was given, each once', () => {
    const text = 'Other Moths you control have flying and haste.\nWhen this creature enters, scry 1.\nVigilance, flying';
    expect(titles(text)).toEqual(['Vigilance', 'Flying', 'Haste', 'Scry 1']);
    expect(help(text, undefined, { ids: ['flying', 'haste', 'reach'], texts: [], typeLine: 'creature moth' }).map((h) => h.title)).toEqual(['Vigilance', 'Flying', 'Haste', 'Reach', 'Scry 1']);
  });

  it('are not seen in ordinary words, whatever stands near them', () => {
    for (const text of ['A flash of light. Newsflash: draw.', 'Players have protection.', 'Remove a fuse counter from it.', 'Creatures with flying can\'t escape.', 'Cards that share a cycle. Draw a card.', 'Your life total can\'t reach 40.']) {
      expect(titles(text).filter((t) => t !== 'Flying'), text).toEqual([]);
    }
  });

  it('are not found inside other words, as ordinary words, in the card\'s own name or in reminder text', () => {
    expect(titles('Breach the gate. Unwarded doors flyingly open.')).toEqual([]);
    expect(titles('If you reach 40 life, players can\'t escape. Put a storm counter on it.')).toEqual([]);
    expect(finder.find({ name: 'Flying Goad', text: 'When Flying Goad enters, draw a card.', typeLine: 'Artifact' })).toEqual([]);
    expect(titles('Defender (It fights and scrys, with flying.)')).toEqual(['Defender']);
    expect(titles('Target creature gains hexproof from red until end of turn.')).toEqual(['Hexproof from red']);
  });

  it('are listed once, also where the card speaks of them again', () => {
    expect(titles('Kicker {2}\nWhen this creature enters, if it was kicked, draw a card.')).toEqual(['Kicker {2}']);
    // Two costs joined by "and/or" are both explained.
    expect(titles('Kicker {1}{R} and/or {1}{G}')).toEqual(['Kicker {1}{R}', 'Kicker {1}{G}']);
    expect(titles('Flying, kicker {1}{R} and/or {1}{G}')).toEqual(['Flying', 'Kicker {1}{R}', 'Kicker {1}{G}']);
    expect(titles('Multikicker {1}\nIt enters with a counter for each time it was kicked.')).toEqual(['Multikicker {1}']);
  });

  it('are worded for the kind of card that has them', () => {
    expect(only('Indestructible')).toContain('this creature');
    expect(only('Indestructible', 'Artifact')).toContain('this artifact');
    expect(only('Indestructible', 'Artifact — Equipment')).toContain('this Equipment');
    // What an Equipment gives, a creature has.
    expect(only('Equipped creature has indestructible.', 'Artifact — Equipment')).toContain('this creature');
  });

  it('are explained by the card itself where every card has its own explanation', () => {
    expect(only('Amplify 1 (As this enters, reveal Moths.)')).toBe('As this enters, reveal Moths.');
    expect(only('Flying (It flaps.)')).toMatch(/^This creature can't be blocked except/);
  });

  it('include what a permanent was given, with its cost where the game says it', () => {
    const given: Given = { ids: ['flying', 'firstStrike', 'ward', 'nothingKnown'], texts: ['Flying', 'Ward {2}'], typeLine: 'creature moth' };
    expect(help('Flying', undefined, given).map((h) => h.title)).toEqual(['Flying', 'First strike', 'Ward {2}']);
    // The engine says "ward" once, however many it has.
    const wards: Given = { ids: ['ward'], texts: ['Ward {2}', 'Ward {3}', 'Moths you control have ward {4}.'], typeLine: 'creature moth' };
    expect(help('', undefined, wards).map((h) => h.title)).toEqual(['Ward {2}', 'Ward {3}']);
    expect(help('Ward {2}', undefined, wards).map((h) => h.title)).toEqual(['Ward {2}', 'Ward {3}']);
  });
});

describe('invented keywords', () => {
  const card = (name: string, text: string, isCustom = true) => ({ name, text, typeLine: 'Creature — Moth', isCustom });
  const dusk = card('Dusk Moth', 'Gloomstep (When this creature dies, draw a card.)');
  const pool = new Map([dusk, card('Toll Keeper', 'Tollgate 2 (Whenever it attacks, pay {2} or lose 2 life and mill two cards.)'), card('Stock Moth', 'Flutterby (Not one of ours.)', false)].map((c) => [c.name, c]));
  const say = (c: ReturnType<typeof card>) => keywordHelp(c, pool);

  it('are explained by the card that has the reminder text', () => {
    expect(say(dusk)).toEqual([{ title: 'Gloomstep', text: 'When this creature dies, draw a card.' }]);
  });

  it('are explained on other cards by what the group\'s own cards say, with the number of the card shown', () => {
    expect(say(card('Pale Moth', 'Flying, gloomstep'))[1]).toEqual({ title: 'Gloomstep', text: 'When this creature dies, draw a card.' });
    expect(say(card('Moth Lord', 'Other Moths you control have gloomstep.')).map((h) => h.title)).toEqual(['Gloomstep']);
    expect(say(card('Big Toll', 'Tollgate 3'))[0]).toEqual({ title: 'Tollgate 3', text: 'Whenever it attacks, pay {3} or lose 3 life and mill three cards.' });
    expect(say(card('Wing', 'Flutterby'))).toEqual([]);
  });

  it('are not given the keywords that only the reminder text of their colon definition names', () => {
    const gift = card('Sky Giver', "Skygift: Target creature gains flying. (It can't be blocked except by creatures with flying or reach.)");
    expect(keywordHelp(gift, new Map([[gift.name, gift]])).map((h) => h.title)).toEqual(['Skygift', 'Flying']);
  });

  it('are explained on their own card where a colon defines them, too', () => {
    const colon = card('Pit Moth', 'Flying\nGrimstep: When this creature dies, scry 2.');
    expect(keywordHelp(colon, new Map([[colon.name, colon]])).map((h) => h.title)).toEqual(['Flying', 'Grimstep', 'Scry 2']);
  });

  it('do not pass the sentence for a 1 off as the one for a 3', () => {
    const one = card('Small Toll', 'Pondtoll 1 (Whenever it attacks, it gets +1/+1 and you lose 1 life.)');
    const two = card('Middle Toll', 'Pondtoll 2 (Whenever it attacks, it gets +1/+1 and you lose 2 life.)');
    const text = (shown: string, ...cards: (typeof one)[]): string => keywordHelp(card('Moth', shown), new Map(cards.map((c) => [c.name, c])))[0]!.text;
    expect(text('Pondtoll 1', one)).toBe('Whenever it attacks, it gets +1/+1 and you lose 1 life.');
    expect(text('Pondtoll 3', one)).toBe('Pondtoll 1: Whenever it attacks, it gets +1/+1 and you lose 1 life.');
    for (const cards of [[one, two], [two, one]]) {
      expect(text('Pondtoll 3', ...cards)).toBe('Whenever it attacks, it gets +1/+1 and you lose 3 life.');
    }
  });

  it('are neither known keywords nor plain sentences', () => {
    expect(invented([card('A', 'Flying (Up.)\nDraw a card. (Really.)\nSacrifice a Moth: Draw a card.\nTarget player (you)')], finder)).toEqual([]);
    expect(invented([card('B', 'Leech: When this creature attacks, you gain 1 life.')], finder).map((e) => [e.name, e.texts[0]!.text])).toEqual([['Leech', 'When this creature attacks, you gain 1 life.']]);
  });
});

describe('the pieces', () => {
  it('take a cost out of a sentence and put another in', () => {
    const template = toTemplate('{2}{R}, Discard this card: Draw two cards.', { cost: '{2}{R}', n: '2' });
    expect(template).toBe('<cost>, Discard this card: Draw <n:word> cards.');
    expect(fill(template, { cost: '{U}', n: '3' })).toBe('{U}, Discard this card: Draw three cards.');
    expect(fill('You may pay an additional <cost> as you cast it.', {})).toBe('You may pay an additional cost as you cast it.');
  });

  it('read number, cost and quality', () => {
    expect(readParam(' 3—{U}', ['n', 'cost'], true)).toEqual({ param: { n: '3', cost: '{U}' }, length: 6 });
    expect(readParam(' from white and from black', ['what'], false).param).toEqual({ what: 'white' });
    expect(readParam(' 3', undefined, true)).toEqual({ param: {}, length: 0 });
  });

  it('choose the closest wording, and the general one when none fits', () => {
    const texts = [{ text: 'any' }, { text: 'aura', kinds: ['aura'] }, { text: 'one', param: 'one' as const }];
    expect([chooseText(texts, 'aura', {}), chooseText(texts, 'land', {}), chooseText(texts, 'land', { n: '1' })]).toEqual(['aura', 'any', 'one']);
  });

  it('the dictionary fills every place it leaves open, and says whose text it is', () => {
    const params = [{}, { n: '1' }, { n: '3', cost: '{1}', what: 'Moths' }, { cost: 'Pay 2 life' }];
    for (const entry of dictionary.entries as unknown as HelpEntry[]) for (const t of entry.texts) for (const p of params) expect(fill(t.text, p), entry.name).not.toMatch(/<\w|undefined/);
    expect(dictionary.about).toContain('Unofficial fan content');
  });
});
