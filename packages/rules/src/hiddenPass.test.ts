// Hidden information, by code path: whatever a player is asked because of cards that only they may know
// (a hand, a library they look at, a card face down in exile) must look the same to every other seat and
// to a spectator whether something fits or not, and whichever card it is (CR 400.2, 401.2, 701.20e, 708.5).
//
// Each case is played twice or more, alike but for the hidden cards, and what the others are sent after
// every action (the view, the events, the public log lines) is compared byte for byte. Nothing is left out
// of the comparison: the games are seeded alike, so even the ids and the event numbers must agree. Where
// what follows has to differ (a land card is discarded, or none is) the comparison ends with the question.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { apply } from './engine.js';
import { describe as logLine } from './log.js';
import type { Seat } from './state.js';
import { aimAt, both, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { asCommander, basic, creature, type CardSpec, type ScenarioOptions } from './testing/scenario.js';
import { SPLICE_TITLE } from './promptTitles.js';
import { eventsFor, viewFor } from './view.js';

const filler = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const land = (n: number): CardSpec => basic('Forest', 'Hid Land' + n);
const beast = (n: number): CardSpec => creature('Hid Beast' + n, '{1}', 2, 2);
const dud = (n: number): CardSpec => readCard('Hid Dud' + n, 'Enchantment', '{9}{9}', '');
/** Three cards, of which k fit. */
const some = (fits: (n: number) => CardSpec, k: number): CardSpec[] => Array.from({ length: 3 }, (_x, i) => (i < k ? fits(i) : dud(i)));
const order = (text: string, cost = '{0}'): CardSpec => readCard('Test Order', 'Sorcery', cost, text);
const bear = (text: string): CardSpec => readCard('Test Bear', 'Creature — Bear', '{0}', text, '2/2');

/** Everything that every viewer but the seat with the secret is sent, action by action, while go plays. */
function told(opts: ScenarioOptions, go: (t: PlayTable) => void, secretOf: Seat = 0): { t: PlayTable; heard: string[] } {
  const t = playTable({ players: 3, libraries: [filler(), filler(), filler()], ...opts });
  const heard: string[] = [];
  const { act } = t.d;
  t.d.act = (seat, action) => {
    const r = act(seat, action);
    for (const v of [0, 1, 2, null]) {
      if (v !== secretOf) heard.push(JSON.stringify([v, viewFor(r.state, t.sc.lib, v), eventsFor(r.state, t.sc.lib, v, r.events), r.events.map((e) => logLine(r.state, t.sc.lib, e, ['A', 'B', 'C']))]));
    }
    return r;
  };
  go(t);
  return { t, heard };
}
/** No to everything that may be declined, and nothing chosen where nothing need be. */
const decline: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : p.body.k === 'chooseObjects' && p.body.min === 0 ? { k: 'chooseObjects', objs: [] } : undefined);
/** Yes, and then the fewest cards. */
const agree: Chooser = both(say(true), decline);
/** Passes, answering what is asked with choose, until that seat is asked something of this title. */
function untilAsked(t: PlayTable, seat: Seat, title: string, choose: Chooser = () => undefined): void {
  for (let i = 0; i < 60; i++) {
    const { pending, turn, zones } = t.sc.state;
    const open = pending?.prompts.find((p, n) => pending.answers[n] === null);
    if (open?.seat === seat && open.title === title) return;
    if (open) t.d.act(open.seat, { t: 'answer', prompt: open.id, answer: choose(open, t) ?? open.default as never });
    else if (zones.stack.length === 0 || turn.priority === null) return;
    else t.d.pass(turn.priority);
  }
}
const open = (t: PlayTable, title: string) => t.sc.state.pending?.prompts.find((p) => p.title === title);
/** Where two seats' worth of messages first differ, in a few words, or null when they are the same to the last byte. */
function difference(a: readonly string[], b: readonly string[]): string | null {
  const n = a.length === b.length && a.every((x, i) => x === b[i]) ? -1 : Math.max(0, a.findIndex((x, i) => x !== b[i]));
  if (n < 0) return null;
  const [x, y] = [a[n] ?? '(nothing more)', b[n] ?? '(nothing more)'];
  let at = 0;
  while (at < x.length && x[at] === y[at]) at += 1;
  return 'message ' + n + ': ' + x.slice(Math.max(0, at - 40), at + 80) + ' | ' + y.slice(Math.max(0, at - 40), at + 80);
}
/** The same is heard for each number of cards that fit, and the names of the cards are in none of it. */
function sameFor(counts: readonly number[], run: (k: number) => { t: PlayTable; heard: string[] }): PlayTable[] {
  const all = counts.map(run);
  for (const [i, one] of all.entries()) {
    expect(difference(one.heard, all[0]?.heard ?? []), counts[i] + ' that fit, against ' + counts[0]).toBeNull();
    expect(one.heard.join(), counts[i] + ' that fit').not.toContain('Hid ');
  }
  return all.map((x) => x.t);
}
const inHand = (card: CardSpec, fits: (n: number) => CardSpec, k: number, more: ScenarioOptions = {}): ScenarioOptions => ({ hands: [[card, ...some(fits, k)], [], []], ...more });
const theirHand = (card: CardSpec, fits: (n: number) => CardSpec, k: number, more: ScenarioOptions = {}): ScenarioOptions => ({ hands: [[card], some(fits, k), []], ...more });

describe('discarding a card of a kind: whoever holds other cards is asked, whatever fits (CR 400.2, 701.9a)', () => {
  const title = 'choosing what to discard';
  it('told to: how many fit is not told by the question, nor by its absence', () => {
    const [none] = sameFor([0, 1, 2, 3], (k) => told(inHand(order('Discard a land card.'), land, k), (t) => { t.put(0, 'Test Order'); untilAsked(t, 0, title); }));
    expect(open(none as PlayTable, title)?.body).toMatchObject({ from: [], min: 0, max: 0, text: 'No card in your hand can be discarded this way.' });
    sameFor([0, 1, 2], (k) => told(theirHand(order('Target opponent discards a creature card.'), beast, k), (t) => { t.put(0, 'Test Order', aimAt([1])); untilAsked(t, 1, title); }, 1));
  });
  it('each player: all with a hand choose at the same time', () => {
    const run = (k: number) => told({ hands: [[order('Each player discards a creature card.'), beast(7)], some(beast, k), [dud(8)]] }, (t) => { t.put(0, 'Test Order'); untilAsked(t, 0, title); }, 1);
    const [none, one] = [run(0), run(1)];
    expect(difference(one.heard, none.heard)).toBeNull();
    expect(none.t.sc.state.pending?.prompts.map((p) => p.seat)).toStrictEqual([0, 1, 2]);
  });
  it('having said yes: one that fits is asked about like two', () => {
    sameFor([0, 1, 2], (k) => told(inHand(order('You may discard a land card. If you do, draw a card.'), land, k), (t) => { t.put(0, 'Test Order'); untilAsked(t, 0, title, agree); }));
  });
  it('what follows is right: the card that fits goes, or none', () => {
    const run = (k: number) => told(inHand(order('Discard a land card. If you do, draw two cards.'), land, k), (t) => { t.cast(0, 'Test Order'); }).t;
    expect([0, 1, 2].map((k) => run(k).hand(0).length)).toStrictEqual([3, 4, 4]);
    expect(run(1).sc.find('Hid Land0').zone).toBe('graveyard');
  });
  it('an empty hand, or a card of no kind, still needs no question', () => {
    const quiet = (hand: CardSpec[], text: string) => told({ hands: [[order(text), ...hand], [], []] }, (t) => { t.cast(0, 'Test Order'); }).t.asked;
    expect(quiet([], 'Discard a land card.')).toStrictEqual([]);
    expect(quiet([dud(1)], 'Discard a card.')).toStrictEqual([]);
  });
});

describe('choosing a card of a kind from a hand: asked whatever fits (CR 400.2, 608.2d)', () => {
  const title = 'choosing for an effect';
  const ask = (text: string, k: number, choose?: Chooser) => told(inHand(order(text, '{X}'), land, k), (t) => { t.put(0, 'Test Order', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined)); untilAsked(t, 0, title, choose); });
  it('"put up to X land cards from your hand": none put looks the same for none, one and two', () => {
    for (const text of ['Put up to two land cards from your hand onto the battlefield tapped.', 'Put up to X land cards from your hand and/or graveyard onto the battlefield tapped.']) {
      const [none] = sameFor([0, 1, 2], (k) => told(inHand(order(text, '{X}'), land, k), (t) => { t.cast(0, 'Test Order', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), decline)); }));
      expect(none?.asked.at(-1)?.body, text).toMatchObject({ k: 'chooseObjects', from: [], max: 0, text: 'No card in your hand can be chosen to put onto the battlefield.' });
    }
  });
  it('told to, or having said yes: asked for none and one as for two', () => {
    sameFor([0, 1, 2], (k) => ask('Put a land card from your hand onto the battlefield.', k));
    sameFor([0, 1, 2], (k) => ask('Put a land card from your hand or graveyard onto the battlefield.', k));
    sameFor([0, 1, 2], (k) => ask('You may put a land card from your hand onto the battlefield.', k, agree));
  });
  it('and the one that fits is put there', () => {
    const run = (k: number) => told(inHand(order('Put a land card from your hand onto the battlefield.'), land, k), (t) => { t.cast(0, 'Test Order'); }).t;
    expect([run(1).sc.find('Hid Land0').zone, run(0).hand(0).length, run(1).hand(0).length]).toStrictEqual(['battlefield', 3, 2]);
  });
  it('a hand without a card hides nothing', () => {
    expect(told({ hands: [[order('Put a land card from your hand onto the battlefield.')], [], []] }, (t) => { t.cast(0, 'Test Order'); }).t.asked).toStrictEqual([]);
  });
});

describe('"unless you discard a land card": whether it could be paid is the payer\'s to know (CR 118.12, 400.2)', () => {
  const pays = 'deciding whether to pay';
  const which = 'choosing what to pay with';
  const cases: [string, Seat, (k: number) => ScenarioOptions, (t: PlayTable, choose: Chooser) => void][] = [
    ['sacrifice it unless you discard', 0, (k) => inHand(bear('When Test Bear enters, sacrifice it unless you discard a land card.'), land, k), (t, c) => { t.cast(0, 'Test Bear', c); }],
    ['an opponent loses life unless they discard', 1, (k) => theirHand(order('Target opponent loses 3 life unless they discard a land card.'), land, k), (t, c) => { t.cast(0, 'Test Order', both(aimAt([1]), c)); }],
    ['ward', 0, (k) => inHand(order('Destroy target creature.'), beast, k, { battlefield: [[], [readCard('Test Warded', 'Creature — Bear', '{1}', 'Ward—Discard a creature card.', '2/2')], []] }), (t, c) => { t.cast(0, 'Test Order', both(aimAt(['Test Warded']), c)); }],
  ];
  it.each(cases)('%s: a no looks the same', (_what, seat, opts, go) => {
    const [none, one] = sameFor([0, 1, 2], (k) => told(opts(k), (t) => { go(t, decline); }, seat));
    const said = (t?: PlayTable) => t?.asked.filter((p) => p.title === pays).map((p) => ({ seat: p.seat, private: p.private, k: p.body.k }));
    expect(said(none)).toStrictEqual([{ seat, private: true, k: 'chooseObjects' }]);
    expect(said(one)?.[0]).toMatchObject({ seat, k: 'yesNo' });
  });
  it('having said yes: one that fits is asked about like two, and is the one discarded', () => {
    const run = (k: number) => told(inHand(bear('When Test Bear enters, sacrifice it unless you discard a land card.'), land, k), (t) => { t.put(0, 'Test Bear'); untilAsked(t, 0, which, say(true)); });
    const [t] = sameFor([1, 2], run) as [PlayTable];
    t.settle();
    expect([t.sc.find('Hid Land0').zone, t.sc.find('Test Bear').zone]).toStrictEqual(['graveyard', 'battlefield']);
  });
  it('an empty hand is asked nothing, and what everybody can see is said as before', () => {
    const alone = (text: string) => told({ hands: [[bear(text)], [], []] }, (t) => { t.cast(0, 'Test Bear'); }).t.asked;
    expect(alone('When Test Bear enters, sacrifice it unless you discard a land card.')).toStrictEqual([]);
    expect(alone('When Test Bear enters, sacrifice it unless you sacrifice an artifact.')).toStrictEqual([]);
  });
});

describe('an optional additional cost of discarding a card of a kind: asked whatever fits (CR 601.2b, 400.2)', () => {
  const cards: [string, () => CardSpec][] = [
    ['"you may discard"', () => order('As an additional cost to cast this spell, you may discard a creature card.\nDraw a card.')],
    ['kicker', () => bear('Kicker—Discard a creature card.\nWhen this creature enters, if it was kicked, draw a card.')],
    ['replicate', () => order('Replicate—Discard a creature card.\nDraw a card.')],
  ];
  it.each(cards)('%s: not paid looks the same', (_what, card) => {
    const [none, one] = sameFor([0, 1, 2], (k) => told(inHand(card(), beast, k), (t) => { t.cast(0, card().card.name, decline); }));
    expect(none?.asked[0]).toMatchObject({ seat: 0, private: true, title: one?.asked[0]?.title, body: { k: 'chooseObjects', from: [], max: 0 } });
    expect(none?.sc.state.casting).toBeNull();
  });
  it('and it can still be paid with the only one there is', () => {
    const { t } = told(inHand(bear('Kicker—Discard a creature card.\nWhen this creature enters, if it was kicked, draw a card.'), beast, 1), (x) => { x.cast(0, 'Test Bear', say(true)); });
    expect([t.sc.find('Hid Beast0').zone, t.hand(0).length]).toStrictEqual(['graveyard', 3]);
  });
  it('an empty hand hides nothing', () => {
    expect(told({ hands: [[cards[0]?.[1]() as CardSpec], [], []] }, (t) => { t.cast(0, 'Test Order'); }).t.asked).toStrictEqual([]);
  });
});

describe('"rather than pay its mana cost", with a card of a kind from the hand (CR 118.9, 400.2)', () => {
  const title = 'choosing how to cast a spell';
  it.each([
    ['discarded', "You may discard a land card rather than pay this spell's mana cost.\nDraw a card.", land],
    ['exiled', "You may exile a blue card from your hand rather than pay this spell's mana cost.\nDraw a card.", (n: number) => creature('Hid Fish' + n, '{U}', 1, 1, { colors: ['U'] } as never)],
  ] as [string, string, (n: number) => CardSpec][])('%s: cast for its mana cost it looks the same', (_what, text, fits) => {
    const [none, one] = sameFor([0, 1, 2], (k) => told(inHand(order(text, '{2}{U}'), fits, k), (t) => { t.cast(0, 'Test Order'); }));
    expect(none?.asked[0]).toMatchObject({ title, body: { k: 'modes', min: 1, max: 1 } });
    expect([none, one].map((t) => (t?.asked[0]?.body.k === 'modes' ? t.asked[0].body.texts.length : 0))).toStrictEqual([1, 2]);
  });
  it('with an empty hand there is one way and no question', () => {
    const { t } = told({ hands: [[order("You may discard a land card rather than pay this spell's mana cost.\nDraw a card.", '{2}{U}')], [], []] }, (x) => { x.cast(0, 'Test Order'); });
    expect(t.asked.map((p) => p.title)).not.toContain(title);
  });
});

describe('a card cast face down: that it could be cast no other way is not told (CR 708.4, 702.37c)', () => {
  it('a land card with morph is asked about like a creature card with morph', () => {
    const cards = [readCard('Hid Cave', 'Land', '', '{T}: Add {C}.\nMorph {2}'), readCard('Hid Lurker', 'Creature — Beast', '{4}{G}', 'Trample\nMorph {1}{G}', '5/4')];
    const down: Chooser = (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /face down/i.test(x))] } : undefined);
    const [cave] = sameFor([0, 1], (k) => told({ hands: [[cards[k] as CardSpec], [], []] }, (t) => { t.cast(0, (cards[k] as CardSpec).card.name, down); }));
    expect(cave?.sc.find('Hid Cave')).toMatchObject({ zone: 'battlefield', status: { faceDown: true } });
  });
});

describe('"look at the top card of your library. If it\'s a land card, you may ...": the player says when to go on also when it is none (CR 701.20e)', () => {
  const title = 'deciding whether to do something optional';
  const top = (text: string, k: number, choose: Chooser = decline) => told({ hands: [[order(text)], [], []], libraries: [[...some(land, k).slice(0, 1), ...filler()], filler(), filler()] }, (t) => { t.cast(0, 'Test Order', choose); });
  it('a no, and a card that is none, look the same', () => {
    for (const text of [
      "Look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped.",
      "Look at the top card of your library. If it's a land card, you may put it onto the battlefield. If you don't put the card onto the battlefield, put it into your hand.",
    ]) {
      const [none] = sameFor([0, 1], (k) => top(text, k));
      expect(none?.asked, text).toHaveLength(1);
      expect(none?.asked[0], text).toMatchObject({ seat: 0, title, private: true, body: { k: 'chooseObjects', max: 0, text: 'You are looking at this card. Nothing can be done with it now: go on when you have seen it.' } });
    }
  });
  it("of an opponent's library: the owner is told nothing either", () => {
    const text = "Look at the top card of target opponent's library. If it's a land card, you may put it into their graveyard.";
    const run = (k: number) => told({ hands: [[order(text)], [], []], libraries: [filler(), [...some(land, k).slice(0, 1), ...filler()], filler()] }, (t) => { t.cast(0, 'Test Order', both(aimAt([1]), decline)); });
    const [none, one] = sameFor([0, 1], run);
    expect([none, one].map((t) => t?.asked.length)).toStrictEqual([2, 2]);
  });
  it('a land card can still be put onto the battlefield', () => {
    expect(top("Look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped.", 1, say(true)).t.sc.find('Hid Land0').zone).toBe('battlefield');
  });
  it('a card everyone sees needs no such question', () => {
    const { t } = top("Reveal the top card of your library. If it's a land card, you may put it onto the battlefield.", 0);
    expect(t.asked.map((p) => p.title)).not.toContain(title);
  });
});

describe('"you may cast it", "you may play the exiled card", of a card only its player knows (CR 400.2, 406.3)', () => {
  it('that the card on top can be cast is not told by the question', () => {
    const text = "Look at the top card of your library. You may cast it without paying its mana cost if it's a creature spell.";
    const run = (k: number) => told({ hands: [[order(text)], [], []], libraries: [[...some(beast, k).slice(0, 1), ...filler()], filler(), filler()] }, (t) => { t.cast(0, 'Test Order', decline); });
    const [none, one] = sameFor([0, 1], run);
    expect(none?.asked[0]).toMatchObject({ private: true, title: 'deciding whether to cast a card', body: { k: 'chooseObjects', max: 0 } });
    expect(one?.asked[0]?.body).toMatchObject({ k: 'yesNo' });
  });
  it('nor that the card hidden away is a land card that cannot be played now', () => {
    const den = readCard('Test Den', 'Artifact', '{0}', 'Hideaway 3\n{0}: You may play the exiled card without paying its mana cost.');
    const run = (k: number) => told({ hands: [[den, basic('Island')], [], []], libraries: [[...some(k === 0 ? land : beast, 1).slice(0, 1), ...filler()], filler(), filler()] }, (t) => {
      t.d.act(0, { t: 'playLand', obj: t.sc.id('Island'), face: 'front' });
      t.cast(0, 'Test Den', (p, x) => (p.body.k === 'chooseObjects' && p.title === 'choosing a card to hide away' ? { k: 'chooseObjects', objs: [x.sc.id(k === 0 ? 'Hid Land0' : 'Hid Beast0')] } : undefined));
      const use = viewFor(t.sc.state, t.sc.lib, 0).myActions.find((a) => a.action.t === 'activate');
      t.d.act(0, use?.action as never);
      t.settle(decline);
    });
    const [none, one] = sameFor([0, 1], run);
    expect(none?.asked.at(-1)).toMatchObject({ private: true, title: 'deciding whether to play a card', body: { k: 'chooseObjects', from: [], text: 'Hid Land0 cannot be played now.' } });
    expect(one?.asked.at(-1)?.body.k).toBe('yesNo');
  });
});

describe('beholding: what the hand holds is not told by the question (CR 701.4a, 400.2)', () => {
  const wyrm = (n: number): CardSpec => readCard('Hid Wyrm' + n, 'Creature — Dragon', '{1}', '', '2/2');
  const mine = readCard('Test Wyrm', 'Creature — Dragon', '{1}', '', '2/2');
  const text = 'You may behold a Dragon. If you do, draw a card.';
  it('with one on the battlefield the choice is offered whatever the hand holds', () => {
    const byBoard: Chooser = both(say(true), (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Wyrm')] } : undefined));
    sameFor([0, 1, 2], (k) => told(inHand(order(text), wyrm, k, { battlefield: [[mine], [], []] }), (t) => { t.cast(0, 'Test Order', byBoard); }));
  });
  it('with none there the question comes for none and one as for two', () => {
    sameFor([0, 1, 2], (k) => told(inHand(order(text), wyrm, k), (t) => { t.put(0, 'Test Order'); untilAsked(t, 0, 'beholding', say(true)); }));
  });
});

describe('an ability of a card in a hand, while its activation can still be taken back (CR 602.2, 734.1)', () => {
  it.each([
    ['suspend', ['Suspend 3—{1}{G}', 'Suspend 4—{G}']],
    ['a discard of the card itself', ['{2}, Discard this card: You gain 2 life.', '{1}, Discard this card: Draw a card.']],
    ['cycling', ['Cycling {2}', 'Cycling {1}']],
    ['foretell', ['You gain 3 life.\nForetell {2}{B}', 'Draw a card.\nForetell {1}{B}']],
  ] as [string, string[]][])('%s: its words are not shown, and taken back nothing was', (_what, texts) => {
    sameFor([0, 1], (k) => told({ hands: [[readCard(k === 0 ? 'Hid Ant' : 'Hid Bee', 'Sorcery', '{4}{G}', texts[k] as string)], [], []] }, (t) => {
      const mine = viewFor(t.sc.state, t.sc.lib, 0).myActions.find((a) => a.action.t === 'activate');
      t.d.act(0, mine?.action as never);
      expect(viewFor(t.sc.state, t.sc.lib, 0).stack[0]?.text).not.toBe('');
      t.d.act(0, { t: 'cancel' });
    }));
  });
  it('foretold, its name is in nothing that the others are sent', () => {
    sameFor([0, 1], (k) => told({ hands: [[readCard(k === 0 ? 'Hid Ant' : 'Hid Bee', 'Sorcery', '{4}{G}', k === 0 ? 'You gain 3 life.\nForetell {2}{B}' : 'Draw a card.\nForetell {1}{B}')], [], []] }, (t) => {
      t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((a) => a.action.t === 'activate')?.action as never);
      t.settle();
      expect(t.sc.find(k === 0 ? 'Hid Ant' : 'Hid Bee').status.faceDown).toBe(true);
    }));
  });
});

describe('a commander found in a library or drawn (CR 903.9b)', () => {
  it('the others are not told that it is the commander while its owner decides, nor when it is kept', () => {
    const lord = asCommander(readCard('Hid Lord', 'Legendary Creature — Human', '{1}', '', '3/3'));
    const { t, heard } = told({ hands: [[order('Draw a card.')], [], []], libraries: [[lord, ...filler()], filler(), filler()] }, (x) => {
      x.cast(0, 'Test Order', (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: false } : undefined));
    });
    expect(t.asked.map((p) => p.body.k)).toStrictEqual(['commanderToCommand']);
    expect(t.sc.find('Hid Lord').zone).toBe('hand');
    expect(heard.join()).not.toContain('their commander goes');
    expect(heard.join()).not.toContain('Hid Lord');
  });
});

describe('what chance decides is not seen before a spell being paid for can no longer be taken back (CR 734.1)', () => {
  it.each(['{T}: Add {R}{R}. Flip a coin. If you lose the flip, this artifact deals 1 damage to you.', '{T}: Add {G}. Discard a card at random.', '{T}: Add {G}. Roll a six-sided die. You gain life equal to the result.'])('%s', (text) => {
    const t = playTable({ hands: [[creature('Test Elk', '{3}{G}', 2, 2), dud(1), dud(2)], []], battlefield: [[readCard('Test Egg', 'Artifact', '{1}', text)], []], libraries: [filler(), filler()] });
    const use = () => viewFor(t.sc.state, t.sc.lib, 0).myActions.find((a) => a.action.t === 'manaAbility')?.action as Record<string, unknown> | undefined;
    const hint = use();
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Elk'), face: 'front' });
    const hand = t.hand(0).length;
    const r = apply(t.sc.state, t.sc.lib, 0, { ...(use() ?? hint) } as never, t.sc.state.v);
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain('to chance');
    t.d.act(0, { t: 'cancel' });
    // Before the spell it is activated like any other.
    expect(apply(t.sc.state, t.sc.lib, 0, { ...hint } as never, t.sc.state.v).ok).toBe(true);
    expect(hand).toBe(t.hand(0).length - 1);
  });
});

describe('a card is not followed from zone to zone by a key that stays the same (CR 400.7, 708.5)', () => {
  it('returned to a hand and then cast face down, it is not told to be the same card', () => {
    const newt = readCard('Hid Newt', 'Creature — Beast', '{4}{G}', 'Trample\nMorph {1}{G}', '5/4');
    const t = playTable({ hands: [[order("Return target creature to its owner's hand.")], []], battlefield: [[newt], []], libraries: [filler(), filler()] });
    const key = t.sc.find('Hid Newt').card as string;
    t.cast(0, 'Test Order', aimAt(['Hid Newt']));
    t.cast(0, 'Hid Newt', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /face down/i.test(x))] } : undefined));
    expect(t.sc.find('Hid Newt')).toMatchObject({ zone: 'battlefield', status: { faceDown: true } });
    for (const seat of [1, null]) expect(JSON.stringify([viewFor(t.sc.state, t.sc.lib, seat), eventsFor(t.sc.state, t.sc.lib, seat, t.sc.state.events)])).not.toContain(key);
  });
  it('a commander cast from the command zone keeps it: everybody counts those casts (CR 903.8)', () => {
    const t = playTable({ command: [[asCommander(creature('Test Chief', '{1}', 2, 2))], []], libraries: [filler(), filler()] });
    const key = t.sc.find('Test Chief').card;
    t.cast(0, 'Test Chief');
    expect(eventsFor(t.sc.state, t.sc.lib, 1, t.sc.state.events).some((ev) => ev.e.k === 'zone' && ev.e.from === 'command' && ev.e.card === key)).toBe(true);
  });
});

describe('searching, looking, scrying: the same is heard whichever cards there are (CR 701.20e, 701.22, 701.23, 701.25)', () => {
  const over = (text: string, fits: (n: number) => CardSpec, choose: Chooser = decline) => (k: number) =>
    told({ hands: [[order(text)], [], []], libraries: [[...some(fits, k), ...some(dud, 3).map((_c, i) => dud(i + 5))], filler(), filler()] }, (t) => { t.cast(0, 'Test Order', choose); });
  it.each([
    'Search your library for a land card, put it onto the battlefield, then shuffle.',
    'Search your library for a land card, reveal it, put it into your hand, then shuffle.',
    'Search your library for up to two land cards, reveal them, put them into your hand, then shuffle.',
    'You may search your library for a land card, put it onto the battlefield tapped, then shuffle.',
  ])('nothing found, or nothing there to find: %s', (text) => { sameFor([0, 1, 3], over(text, land, both(say(true), decline))); });
  it.each([
    'Look at the top three cards of your library. You may reveal a land card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.',
    'Look at the top three cards of your library. You may put a land card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.',
    'Look at the top three cards of your library. You may cast a spell with mana value 2 or less from among them without paying its mana cost. Put the rest on the bottom of your library in a random order.',
    "Look at the top card of your library. If it's a land card, you may put it onto the battlefield.",
    'Scry 2.', 'Surveil 0.',
  ])('declined, or nothing that fits: %s', (text) => {
    sameFor([0, 1, 2], over(text, land));
    sameFor([0, 1, 2], over(text, beast));
  });
  it('surveil: a card kept is not told, only that one was put into the graveyard is', () => {
    const run = (k: number) => told({ hands: [[order('Surveil 1.')], [], []], libraries: [[...some(land, k), ...filler()], filler(), filler()] }, (t) => { t.put(0, 'Test Order'); untilAsked(t, 0, 'nothing', () => undefined); });
    expect(difference(run(1).heard, run(0).heard)).toBeNull();
  });
});

describe('each player chooses without seeing what the others chose (CR 101.4a, 400.2)', () => {
  it.each(['Each player discards a card.', 'Each player may discard a card. Each player who does draws a card.', 'Each player puts a card from their hand on the bottom of their library.'])('%s', (text) => {
    // The last player is still to choose: what the first two chose is not in what they are sent.
    const run = (k: number) => told({ hands: [[order(text), dud(1), dud(2)], [dud(3), dud(4)], [dud(5), dud(6)]] }, (t) => {
      t.put(0, 'Test Order');
      for (let i = 0; i < 20 && !(t.sc.state.pending && t.sc.state.pending.prompts.every((p, n) => p.seat === 2 || t.sc.state.pending?.answers[n] !== null)); i++) {
        const { pending, turn } = t.sc.state;
        const mine = pending?.prompts.find((p, n) => pending.answers[n] === null && p.seat !== 2);
        if (!mine) { if (pending || turn.priority === null) break; t.d.pass(turn.priority); continue; }
        const { body } = mine;
        t.d.act(mine.seat, { t: 'answer', prompt: mine.id, answer: body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [body.from[k] as string] } : { k: 'yesNo', yes: true } });
      }
    }, 0);
    const [a, b] = [run(0), run(1)];
    const last = (x: { heard: string[] }) => x.heard.filter((h) => h.startsWith('[2,') || h.startsWith('[null,'));
    expect(difference(last(a), last(b))).toBeNull();
    expect(a.t.sc.state.pending?.prompts.some((p) => p.seat === 2)).toBe(true);
  });
});

describe('a card face down (CR 708.4, 708.5, 708.9)', () => {
  const pair = [readCard('Hid Newt', 'Creature — Beast', '{4}{G}', 'Trample\nMorph {1}{G}', '5/4'), readCard('Hid Vole', 'Creature — Rat', '{2}{G}', 'Reach\nMorph {3}{G}', '1/1')];
  const down: Chooser = (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => /face down/i.test(x))] } : undefined);
  const name = (k: number) => (pair[k] as CardSpec).card.name;
  const cast = (k: number, extra: CardSpec[] = []) => (then: (t: PlayTable) => void) => told({ hands: [[pair[k] as CardSpec, ...extra], [], []] }, (t) => { t.cast(0, name(k), down); then(t); });
  it('cast, on the battlefield and through the turns, nothing says which it is', () => { sameFor([0, 1], (k) => cast(k)((t) => { t.d.pass(t.sc.state.turn.priority as Seat); })); });
  it('it is shown as it leaves for any zone, a hand too', () => {
    for (const text of ['Destroy target creature.', "Return target creature to its owner's hand."]) {
      const { t, heard } = cast(0, [order(text)])((x) => { x.cast(0, 'Test Order', aimAt(['Hid Newt'])); });
      expect(t.sc.find('Hid Newt').zone).not.toBe('battlefield');
      expect(heard.at(-1)).toContain('Hid Newt');
    }
  });
});

describe('splice (CR 702.47): whoever plays with such cards is asked for every spell they fit, whatever is in hand (CR 400.2)', () => {
  const echo = (n: number): CardSpec => readCard('Hid Echo' + n, 'Instant — Arcane', '{G}', 'You gain 1 life.\nSplice onto Arcane {G}');
  const spell = readCard('Test Order', 'Instant — Arcane', '{0}', 'You gain 2 life.');
  const run = (k: number, card = spell) => told({ hands: [[card, ...some(echo, k)], [], []], libraries: [[...filler(), echo(9)], filler(), filler()] }, (t) => { t.cast(0, 'Test Order'); });
  it('none in hand, one and two look the same when nothing is spliced', () => {
    const [none, one] = sameFor([0, 1, 2], (k) => run(k));
    const asked = (t: PlayTable | undefined) => t?.asked.find((p) => p.title === SPLICE_TITLE)?.body;
    expect(asked(none)).toMatchObject({ from: [], min: 0, max: 0, text: 'No card in your hand can be spliced onto Test Order now.' });
    expect(asked(one)).toMatchObject({ max: 1 });
  });
  it('no question for a spell that no card of the deck fits, nor in a deck without such cards', () => {
    expect(run(1, order('You gain 2 life.')).t.asked).toStrictEqual([]);
    expect(told({ hands: [[spell, ...some(echo, 0)], [], []] }, (t) => { t.cast(0, 'Test Order'); }).t.asked).toStrictEqual([]);
  });
});

describe('the computer player and the fix tools know what their seat knows', () => {
  const setup = (k: number) => playTable({ players: 3, hands: [[beast(9), basic('Forest')], some(k === 0 ? land : beast, 2), [dud(4)]], libraries: [[...some(k === 0 ? land : beast, 1), ...filler()], [...some(beast, k), ...filler()], filler()] });
  it('the same move, whatever the others hold and whatever lies in the libraries', () => {
    const moves = [0, 1].map((k) => { const t = setup(k); const view = viewFor(t.sc.state, t.sc.lib, 0); return JSON.stringify([view, decide(view, newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.4 })]); });
    expect(moves[0]).toBe(moves[1]);
  });
  it('a card of another hand cannot be shown or looked at by a fix, and the refusal does not name it', () => {
    const t = setup(1);
    const theirs = t.sc.id('Hid Beast0', { zone: 'hand', owner: 1 });
    for (const op of [{ op: 'reveal', objs: [theirs], to: 'all' }, { op: 'reveal', objs: [theirs], to: [0] }, { op: 'move', obj: theirs, to: 'battlefield' }]) {
      const r = apply(t.sc.state, t.sc.lib, 0, { t: 'fix', op } as never, t.sc.state.v);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r)).not.toContain('Hid ');
    }
  });
});
