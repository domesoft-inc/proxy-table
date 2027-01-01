// Cards from outside the game (CR 400.11, 400.11b, 701.48, 903.11): the question, what may be brought in,
// where it goes and who learns of it. The stub "bring" stands for the host, which gives the engine the
// definition of the card the player picked from their own card files.
import { describe, expect, it } from 'vitest';
import { eventsFor, viewFor } from './view.js';
import { describe as line } from './log.js';
import type { GameEvent } from './events.js';
import { outsideFits } from './outside.js';
import { makeDef } from './library.js';
import { basic } from './testing/scenario.js';
import { both, bring, pick, playedWhole, read, readCard, readings, say, supply, written, type Chooser, type PlayTable } from './testing/play.js';

const WISH = 'You may reveal a sorcery card you own from outside the game and put it into your hand. Exile ~.';
const wish = (text = WISH) => readCard('Test Wish', 'Sorcery', '{1}', text);
const ritual = readCard('Test Ritual', 'Sorcery', '{1}', 'You gain 3 life.');
const bear = readCard('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const lesson = readCard('Test Lesson', 'Sorcery — Lesson', '{1}', 'You gain 2 life.');
const LIBS = [[basic('Forest', 'Test Forest'), basic('Island', 'Test Island')], [basic('Forest', 'Their Forest')]];
const table = (text?: string, more: Parameters<typeof playedWhole>[0] = {}): PlayTable => playedWhole({ hands: [[wish(text)], []], libraries: LIBS, ...more });
const hand = (t: PlayTable, seat = 0) => t.names(t.hand(seat));
const zone = (t: PlayTable, z: 'graveyard' | 'library') => t.names(t.sc.state.zones[z][0] ?? []);
const exiled = (t: PlayTable) => t.names(t.sc.state.zones.exile);
const lines = (t: PlayTable, ev: GameEvent[]) => ev.map((e) => line(t.sc.state, t.sc.lib, e, ['Ann', 'Ben'])).filter((x) => x !== null).join('\n');
const question = (t: PlayTable) => t.asked.find((p) => p.body.k === 'outside');

describe('a wish', () => {
  it('brings the card into the hand, shown to everyone, and it can be played', () => {
    const t = table();
    const ev = t.cast(0, 'Test Wish', bring(ritual));
    expect([hand(t), exiled(t)]).toStrictEqual([['Test Ritual'], ['Test Wish']]);
    expect(lines(t, ev)).toContain('Revealed to everyone: Test Ritual.');
    const obj = t.sc.find('Test Ritual');
    expect([obj.owner, obj.kind]).toStrictEqual([0, 'card']);
    t.cast(0, 'Test Ritual');
    expect([t.life(0), zone(t, 'graveyard')]).toStrictEqual([43, ['Test Ritual']]);
  });

  it('may be declined, and that is the ready answer', () => {
    const t = table();
    t.cast(0, 'Test Wish');
    expect([hand(t), exiled(t)]).toStrictEqual([[], ['Test Wish']]);
    expect(question(t)).toMatchObject({ private: true, default: { k: 'outside', defs: [], objs: [] }, body: { filter: { types: ['sorcery'] }, max: 1 } });
  });

  /** Casts the wish, and gives its question this answer, which must be refused: the reason, with nothing changed. */
  const refused = (t: PlayTable, answer: Chooser, seat = 0): string => {
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Wish'), face: 'front' });
    for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.body.k !== 'outside'; i++) {
      if (t.sc.state.pending) t.d.answerDefault(t.sc.state.pending.prompts[0]!.seat);
      else t.d.pass(t.sc.state.turn.priority!);
    }
    const prompt = t.sc.state.pending!.prompts[0]!;
    const before = JSON.stringify(t.sc.state);
    const why = t.d.refuse(seat, { t: 'answer', prompt: prompt.id, answer: answer(prompt, t)! });
    expect(JSON.stringify(t.sc.state)).toBe(before);
    return why;
  };

  it('refuses a card that is not what it asks for, a second card, a token, another player\'s card and an unknown one', () => {
    expect(refused(table(), bring(bear))).toContain('not a card this effect can bring in');
    expect(refused(table(), bring(ritual, lesson))).toContain('at most 1');
    expect(refused(table(), bring({ ...ritual, card: { ...ritual.card, isToken: true } }))).toContain('not a card of yours');
    expect(refused(table(), (_p, t) => ({ k: 'outside', defs: supply(t, 1, ritual), objs: [] }))).toContain('not a card of yours');
    expect(refused(table(), () => ({ k: 'outside', defs: ['0/nothing of the kind'], objs: [] }))).toContain('not a card of yours');
    expect(refused(table(), bring(ritual), 1)).not.toBe('');
  });

  it('takes a card with the name of one in the deck or brought in before, as a new card (CR 400.11b; the house rule of issue #213, wider than CR 903.11a)', () => {
    const t = table(undefined, { hands: [[wish(), readCard('Test Wish Too', 'Sorcery', '{1}', 'You may put a card you own from outside the game into your hand.')], []], libraries: [[ritual, ...LIBS[0]!], []] });
    const before = Object.keys(t.sc.state.cards).length;
    t.cast(0, 'Test Wish', bring(ritual));
    t.cast(0, 'Test Wish Too', bring(ritual));
    expect(hand(t)).toStrictEqual(['Test Ritual', 'Test Ritual']);
    // The one in the library stayed there: nothing that is in the game was moved.
    expect([zone(t, 'library').includes('Test Ritual'), Object.keys(t.sc.state.cards).length]).toStrictEqual([true, before + 2]);
  });
  it('takes a basic land of which the deck has others', () => {
    const t = table('You may reveal a land card you own from outside the game and put it into your hand.');
    t.cast(0, 'Test Wish', bring(basic('Forest', 'Test Forest')));
    expect([hand(t), zone(t, 'library').includes('Test Forest')]).toStrictEqual([['Test Forest'], true]);
  });
});

describe('who learns of it (CR 400.2)', () => {
  const secret = (t: PlayTable, ev: GameEvent[]) => JSON.stringify([eventsFor(t.sc.state, t.sc.lib, 1, ev), eventsFor(t.sc.state, t.sc.lib, null, ev), viewFor(t.sc.state, t.sc.lib, 1), viewFor(t.sc.state, t.sc.lib, null)]);

  it('"put a card into your hand" without a reveal: the others learn that a card came, not which', () => {
    const t = table('You may put a card you own from outside the game into your hand.');
    const ev = t.cast(0, 'Test Wish', bring(ritual));
    expect(hand(t)).toStrictEqual(['Test Ritual']);
    expect(lines(t, ev)).toContain('Ann puts a card from outside the game into their hand.');
    expect(secret(t, ev) + lines(t, ev)).not.toContain('Ritual');
  });

  it('on top of the library: its owner knows it, nobody else', () => {
    const t = table('You may put a card you own from outside the game on top of your library.');
    const ev = t.cast(0, 'Test Wish', bring(ritual));
    expect(zone(t, 'library').at(-1)).toBe('Test Ritual');
    expect(secret(t, ev)).not.toContain('Ritual');
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 0).revealed)).toContain('Test Ritual');
  });

  it('the question and its filter are for the player alone', () => {
    const t = table();
    t.put(0, 'Test Wish');
    while (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority!);
    expect(viewFor(t.sc.state, t.sc.lib, 0).myPrompt?.body.k).toBe('outside');
    for (const seat of [1, null]) {
      const view = viewFor(t.sc.state, t.sc.lib, seat);
      expect([view.myPrompt, view.waiting.map((w) => w.what)]).toStrictEqual([null, ['choosing a card from outside the game']]);
      expect(JSON.stringify(view)).not.toContain('"filter"');
    }
  });
});

describe('the other wordings', () => {
  it('"shuffle up to four cards into your library": some, or none', () => {
    const text = 'Shuffle up to four cards you own from outside the game into your library.';
    const t = table(text);
    t.cast(0, 'Test Wish', bring(ritual, bear));
    expect(zone(t, 'library').sort()).toStrictEqual(['Test Bear', 'Test Forest', 'Test Island', 'Test Ritual']);
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 0).revealed)).not.toContain('Ritual');
    const none = table(text);
    none.cast(0, 'Test Wish');
    expect(zone(none, 'library').length).toBe(2);
  });

  it('"or choose a face-up creature card you own in exile": either half, and never both', () => {
    const text = 'You may reveal a creature card you own from outside the game or choose a face-up creature card you own in exile. Put that card into your hand.';
    const cub = readCard('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
    const open = () => table(text, { exile: [[bear, ritual], []] });
    const own: Chooser = (p) => (p.body.k === 'outside' ? { k: 'outside', defs: [], objs: p.body.exile ?? [] } : undefined);
    const back = open();
    back.cast(0, 'Test Wish', own);
    expect([hand(back), exiled(back)]).toStrictEqual([['Test Bear'], ['Test Ritual']]);
    const out = open();
    out.cast(0, 'Test Wish', bring(cub));
    expect([hand(out), exiled(out).sort()]).toStrictEqual([['Test Cub'], ['Test Bear', 'Test Ritual']]);
  });

  it('"the next time you would draw a card this turn, instead": once, in the place of the draw', () => {
    const ring = readCard('Test Ring', 'Artifact', '{1}', '{1}: The next time you would draw a card this turn, instead put a card you own from outside the game into your hand.');
    const think = readCard('Test Thought', 'Sorcery', '{U}', 'Draw two cards.');
    const t = playedWhole({ hands: [[think], []], battlefield: [[ring], []], libraries: LIBS });
    t.activate(0, 'Test Ring', 0);
    t.cast(0, 'Test Thought', bring(ritual));
    expect(hand(t).sort()).toStrictEqual(['Test Forest', 'Test Ritual']);
  });

  it('a card of its own name: another copy comes, and a card of another name does not (issue #213)', () => {
    const angel = readCard('Test Angel', 'Creature — Angel', '{1}', 'When ~ enters, you may reveal a card you own named Test Angel from outside the game and put it into your hand.', '4/3');
    const t = playedWhole({ hands: [[angel], []], libraries: LIBS });
    t.cast(0, 'Test Angel', bring(angel));
    expect([hand(t), t.names(t.sc.state.zones.battlefield)]).toStrictEqual([['Test Angel'], ['Test Angel']]);
    expect(question(t)).toMatchObject({ body: { filter: { name: 'Test Angel' } } });
    const other = playedWhole({ hands: [[angel], []], libraries: LIBS });
    expect(() => other.cast(0, 'Test Angel', bring(bear))).toThrow('not a card this effect can bring in');
  });
});

describe('from other kinds of cards', () => {
  it('a loyalty ability, with cards in exile to choose from as well', () => {
    const walker = read(written('Test Walker', 'Legendary Planeswalker — Test', '{4}', '[−2]: You may reveal an artifact card you own from outside the game or choose a face-up artifact card you own in exile. Put that card into your hand.', { loyalty: '5' }));
    const stone = readCard('Test Stone', 'Artifact', '{1}', '{T}: Add {C}.');
    const t = playedWhole({ battlefield: [[walker], []], exile: [[stone, bear], []], libraries: LIBS });
    t.sc.find('Test Walker').counters.loyalty = 5;
    t.activate(0, 'Test Walker', 0, (p) => (p.body.k === 'outside' ? { k: 'outside', defs: [], objs: p.body.exile ?? [] } : undefined));
    expect([hand(t), exiled(t), t.sc.find('Test Walker').counters.loyalty]).toStrictEqual([['Test Stone'], ['Test Bear'], 3]);
  });
  it('the Adventure of a creature, which then waits in exile', () => {
    const fae = read(written('Test Fae // Test Boon', 'Creature — Faerie // Sorcery — Adventure', '{U} // {3}{U}', 'Flying\n\n---\n\nYou may reveal a noncreature card you own from outside the game and put it into your hand. (Then exile this card. You may cast the creature later from exile.)', { pt: '1/4', layout: 'adventure' }));
    const t = playedWhole({ hands: [[fae], []], libraries: LIBS });
    t.cast(0, 'Test Fae', bring(ritual), 'back');
    expect([hand(t), exiled(t)]).toStrictEqual([['Test Ritual'], ['Test Fae']]);
  });
});

describe('learn (CR 701.48a)', () => {
  const learner = (text = 'You gain 1 life.\nLearn. (You may reveal a Lesson card you own from outside the game and put it into your hand, or discard a card to draw a card.)') => readCard('Test Class', 'Sorcery', '{1}', text);
  const open = (rest = [bear]) => playedWhole({ hands: [[learner(), ...rest], []], libraries: LIBS });

  it('discards to draw, and then no Lesson is offered', () => {
    const t = open();
    t.cast(0, 'Test Class', both(say(true), pick('Test Bear'), bring(lesson)));
    expect([hand(t), question(t)]).toStrictEqual([['Test Forest'], undefined]);
  });
  it('without the discard, a Lesson may be brought in', () => {
    const t = open();
    t.cast(0, 'Test Class', both(say(false), bring(lesson)));
    expect(hand(t).sort()).toStrictEqual(['Test Bear', 'Test Lesson']);
  });
  it('with no card to discard, the Lesson is offered all the same', () => {
    for (const yes of [true, false]) {
      const t = open([]);
      t.cast(0, 'Test Class', both(say(yes), bring(lesson)));
      expect(hand(t)).toStrictEqual(['Test Lesson']);
    }
  });
  it('or nothing is done', () => {
    const t = open();
    t.cast(0, 'Test Class', say(false));
    expect(hand(t)).toStrictEqual(['Test Bear']);
  });
});

describe('what is read', () => {
  it.each([
    'You may reveal a tapped creature card you own from outside the game and put it into your hand.',
    'You may reveal a creature card with power greater than ~\'s power you own from outside the game and put it into your hand.',
    'You may reveal a sorcery card from outside the game and put it into your hand.',
    'You may reveal a sorcery card you own from outside the game and put it onto the battlefield.',
    'You may reveal an artifact card you own from outside the game or choose a face-up creature card you own in exile. Put that card into your hand.',
    'Shuffle four cards you own from outside the game into your library.',
    WISH.replace('Exile ~.', 'If you do, draw a card.'),
    'You may play a card you own from outside the game this turn.',
  ])('by hand: %s', (text) => {
    expect(readings(written('Test Wish', 'Sorcery', '{1}', text))).not.toContain('understood');
  });
});

describe('outsideFits', () => {
  const def = (typeLine: string, manaCost: string, text = '', pt?: string) => makeDef({ owner: 0, card: written('Test Card', typeLine, manaCost, text, pt ? { pt } : {}).card });
  it('reads what is printed on the card', () => {
    expect(outsideFits({ colorCount: ['>=', 2] }, def('Instant', '{R}{W}'))).toBe(true);
    expect(outsideFits({ colorCount: ['>=', 2] }, def('Instant', '{R}'))).toBe(false);
    expect(outsideFits({ not: { types: ['creature'] } }, def('Artifact Creature — Golem', '{2}', '', '1/1'))).toBe(false);
    expect(outsideFits({ anyOf: [{ types: ['land'] }, { supertypes: ['legendary'] }] }, def('Legendary Artifact', '{2}'))).toBe(true);
    expect(outsideFits({ manaValue: ['<=', 3] }, def('Instant', '{3}{R}'))).toBe(false);
  });
  it('counts changeling and devoid, which work outside the game too (CR 604.3, 702.73a, 702.114a)', () => {
    expect(outsideFits({ subtypes: ['Eldrazi'] }, def('Creature — Shapeshifter', '{2}', 'Changeling (This card is every creature type.)', '1/1'))).toBe(true);
    expect(outsideFits({ subtypes: ['Lesson'] }, def('Creature — Shapeshifter', '{2}', 'Changeling', '1/1'))).toBe(false);
    expect(outsideFits({ colorless: true }, def('Instant', '{R}', 'Devoid (This card has no color.)'))).toBe(true);
  });
});
