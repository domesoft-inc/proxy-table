// Looks, reveals, the wider searches and choices without targets, each wording on an invented
// card written as text, compiled, and played through engine.apply (CR 701.20, 701.23, 401.4,
// 402.3, 608.2d). Who gets to see what is hiddenLooks.test.ts.
import { describe, expect, it } from 'vitest';
import type { Prompt } from './prompts.js';
import type { Seat } from './state.js';
import { aimAt, both, pick, playTable, readings, say, spellOf, written, type Chooser, type PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { artifact, basic, creature, placed, sorcery } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { withoutSpans } from './text/testing.js';

const asked = (t: PlayTable, k: Prompt['body']['k']): Prompt[] => t.asked.filter((p) => p.body.k === k);
/** A library from its top card down. */
const library = (t: PlayTable, seat: Seat): string[] => t.names([...(t.sc.state.zones.library[seat] ?? [])].reverse());
const zone = (t: PlayTable, name: 'graveyard' | 'hand', seat: Seat): string[] => t.names(t.sc.state.zones[name][seat] ?? []);
const field = (t: PlayTable, seat: Seat): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat));
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const bear = (name: string): CardSpec => creature(name, '{1}{G}', 2, 2);
const trinket = (name: string): CardSpec => artifact(name, '{1}');
const spell = (name: string): CardSpec => sorcery(name, '{R}');
const choosePlayer = (seat: Seat): Chooser => (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat } : undefined);
const understood = (card: CardSpec): CardSpec => {
  expect(readings(card)).toStrictEqual(card.extra.map(() => 'understood'));
  return card;
};

describe('looking at the top cards of a library', () => {
  it('"look at the top three cards of your library and put them back in any order": the first chosen is the new top card', () => {
    const survey = understood(written('Test Survey', 'Sorcery', '{U}', 'Look at the top three cards of your library and put them back in any order.'));
    const t = playTable({ hands: [[survey], []], libraries: [[bear('Test Ant'), bear('Test Bee'), bear('Test Cat'), bear('Test Dog')], []] });
    t.cast(0, 'Test Survey', pick('Test Cat', 'Test Ant', 'Test Bee'));
    const [p] = asked(t, 'chooseObjects');
    expect(p).toMatchObject({ seat: 0, private: true, body: { min: 3, max: 3 } });
    expect(library(t, 0)).toStrictEqual(['Test Cat', 'Test Ant', 'Test Bee', 'Test Dog']);
  });

  it('with no answer of their own the cards stay as they were', () => {
    const survey = written('Test Survey', 'Sorcery', '{U}', 'Look at the top three cards of your library and put them back in any order.');
    const t = playTable({ hands: [[survey], []], libraries: [[bear('Test Ant'), bear('Test Bee'), bear('Test Cat'), bear('Test Dog')], []] });
    t.cast(0, 'Test Survey');
    expect(library(t, 0)).toStrictEqual(['Test Ant', 'Test Bee', 'Test Cat', 'Test Dog']);
  });

  it('"look at the top two cards of target opponent\'s library and put them back in any order": you order their cards', () => {
    const pry = understood(written('Test Pry', 'Sorcery', '{U}', "Look at the top two cards of target opponent's library and put them back in any order."));
    const t = playTable({ players: 3, hands: [[pry], [], []], libraries: [[], [bear('Test Ant')], [bear('Test Bee'), bear('Test Cat'), bear('Test Dog')]] });
    t.cast(0, 'Test Pry', both(aimAt([2]), pick('Test Cat', 'Test Bee')));
    expect(asked(t, 'chooseObjects')[0]).toMatchObject({ seat: 0, private: true });
    expect(library(t, 2)).toStrictEqual(['Test Cat', 'Test Bee', 'Test Dog']);
    expect(library(t, 1)).toStrictEqual(['Test Ant']);
  });

  it('"choose another player. You may look at the top two cards of that player\'s library and put them back in any order"', () => {
    const envoy = understood(written('Test Envoy', 'Creature — Advisor', '{2}{U}', "When Test Envoy enters, choose another player. You may look at the top two cards of that players library and put them back in any order.", { pt: '1/3' }));
    const t = playTable({ players: 3, hands: [[envoy], [], []], libraries: [[], [bear('Test Ant'), bear('Test Bee')], [bear('Test Cat'), bear('Test Dog')]] });
    t.cast(0, 'Test Envoy', both(choosePlayer(1), say(true), pick('Test Bee', 'Test Ant')));
    expect(library(t, 1)).toStrictEqual(['Test Bee', 'Test Ant']);
    expect(library(t, 2)).toStrictEqual(['Test Cat', 'Test Dog']);
  });

  it('"look at the top card of your library. You may put that card into your graveyard. If you don\'t, draw a card at the beginning of the next end step"', () => {
    const text = "When Test Scout enters, look at the top card of your library. You may put that card into your graveyard. If you don't, draw a card at the beginning of the next end step.";
    const scout = (): CardSpec => understood(written('Test Scout', 'Creature — Scout', '{1}{G}', text, { pt: '1/1' }));
    const yes = playTable({ hands: [[scout()], []], libraries: [[bear('Test Ant'), bear('Test Bee')], [bear('Test Cat')]] });
    yes.cast(0, 'Test Scout', say(true));
    expect(zone(yes, 'graveyard', 0)).toStrictEqual(['Test Ant']);
    expect(library(yes, 0)).toStrictEqual(['Test Bee']);
    // The card looked at is the player's own top card: nobody was asked to confirm having seen it.
    expect(asked(yes, 'chooseObjects')).toStrictEqual([]);

    const no = playTable({ hands: [[scout()], []], libraries: [[bear('Test Ant'), bear('Test Bee')], [bear('Test Cat')]] });
    no.cast(0, 'Test Scout', say(false));
    expect(zone(no, 'graveyard', 0)).toStrictEqual([]);
    expect(zone(no, 'hand', 0)).toStrictEqual([]);
    // CR 603.7: the draw waits for the end step of this turn.
    no.d.run((s) => s.turn.step === 'end' && s.zones.stack.length > 0);
    no.settle();
    expect(zone(no, 'hand', 0)).toStrictEqual(['Test Ant']);
  });
});

describe('revealing the top card of a library', () => {
  const vault = (): CardSpec => understood(written('Test Vault', 'Artifact', '{2}', "{1}, {T}: Reveal the top card of your library. If it's an artifact card, put it into your hand."));
  it('"reveal the top card of your library. If it\'s an artifact card, put it into your hand": taken when it is one', () => {
    const t = playTable({ battlefield: [[vault()], []], libraries: [[trinket('Test Cog'), bear('Test Ant')], []] });
    const events = t.activate(0, 'Test Vault', 0);
    expect(zone(t, 'hand', 0)).toStrictEqual(['Test Cog']);
    expect(events.some((e) => e.e.k === 'reveal' && e.e.to === 'all' && e.vis === 'public')).toBe(true);
  });

  it('left on top, and known to everyone, when it is not', () => {
    const t = playTable({ battlefield: [[vault()], []], libraries: [[bear('Test Ant'), trinket('Test Cog')], []] });
    t.activate(0, 'Test Vault', 0);
    expect(zone(t, 'hand', 0)).toStrictEqual([]);
    expect(library(t, 0)).toStrictEqual(['Test Ant', 'Test Cog']);
    expect(t.sc.find('Test Ant').revealedTo).toBe('all');
    expect(t.sc.find('Test Cog').revealedTo).toStrictEqual([]);
  });

  it('"If its a land card put it onto the battlefield, otherwise put it into your hand": one or the other', () => {
    const text = 'When Test Wyrm enters, reveal the top card of your library. If its a land card put it onto the battlefield, otherwise put it into your hand.';
    const wyrm = (): CardSpec => understood(written('Test Wyrm', 'Creature — Wyrm', '{3}{G}', text, { pt: '3/3' }));
    const land = playTable({ hands: [[wyrm()], []], libraries: [[basic('Forest'), bear('Test Ant')], []] });
    land.cast(0, 'Test Wyrm');
    expect(field(land, 0).sort()).toStrictEqual(['Forest', 'Test Wyrm']);
    expect(zone(land, 'hand', 0)).toStrictEqual([]);
    const other = playTable({ hands: [[wyrm()], []], libraries: [[bear('Test Ant'), basic('Forest')], []] });
    other.cast(0, 'Test Wyrm');
    expect(field(other, 0)).toStrictEqual(['Test Wyrm']);
    expect(zone(other, 'hand', 0)).toStrictEqual(['Test Ant']);
  });

  it('"target player reveals the top card of their library"', () => {
    const nudge = understood(written('Test Nudge', 'Instant', '{U}', 'Target player reveals the top card of their library.'));
    const t = playTable({ players: 3, hands: [[nudge], [], []], libraries: [[], [], [bear('Test Ant'), bear('Test Bee')]] });
    t.cast(0, 'Test Nudge', aimAt([2]));
    expect(t.sc.find('Test Ant').revealedTo).toBe('all');
    expect(t.sc.find('Test Bee').revealedTo).toStrictEqual([]);
  });
});

describe('hands', () => {
  it('"target opponent reveals their hand": every card of it, to everyone', () => {
    const expose = understood(written('Test Expose', 'Sorcery', '{B}', 'Target opponent reveals their hand.'));
    const t = playTable({ players: 3, hands: [[expose], [bear('Test Ant'), bear('Test Bee')], [bear('Test Cat')]] });
    const [ant, bee] = [t.sc.id('Test Ant'), t.sc.id('Test Bee')];
    const open: string[] = [];
    const events = t.cast(0, 'Test Expose', both(aimAt([1]), (p) => { if (p.title === 'revealing cards') open.push(String(t.sc.find('Test Ant').revealedTo), String(t.sc.find('Test Bee').revealedTo)); return undefined; }));
    expect(events.flatMap((e) => (e.e.k === 'reveal' ? [[e.e.to, e.e.objs]] : []))).toStrictEqual([['all', [ant, bee]]]);
    // While it resolves, and no longer (CR 701.20a).
    expect(open).toStrictEqual(['all', 'all']);
    expect([t.sc.find('Test Ant').revealedTo, t.sc.find('Test Bee').revealedTo]).toStrictEqual([[], []]);
    expect(t.sc.find('Test Cat').revealedTo).toStrictEqual([]);
  });

  it('"look at target opponent\'s hand": you alone, while it resolves, and the game waits for you to have looked', () => {
    const peek = understood(written('Test Peek', 'Sorcery', '{B}', "Look at target opponent's hand."));
    const t = playTable({ players: 3, hands: [[peek], [bear('Test Ant'), bear('Test Bee')], [bear('Test Cat')]] });
    let during: unknown = null;
    t.cast(0, 'Test Peek', both(aimAt([1]), (p, tt) => {
      if (p.body.k === 'chooseObjects') during = tt.sc.find('Test Ant').revealedTo;
      return undefined;
    }));
    const [p] = asked(t, 'chooseObjects');
    expect(p).toMatchObject({ seat: 0, private: true, body: { min: 0, max: 0 } });
    expect(p && p.body.k === 'chooseObjects' ? t.names(p.body.from).sort() : []).toStrictEqual(['Test Ant', 'Test Bee']);
    expect(during).toStrictEqual([0]);
    // CR 701.20e: the look is over with the spell.
    expect(t.sc.find('Test Ant').revealedTo).toStrictEqual([]);
    expect(t.sc.find('Test Bee').revealedTo).toStrictEqual([]);
  });
});

describe('revealing cards until one of a kind turns up', () => {
  const stack = (): CardSpec[] => [spell('Test Ash'), spell('Test Bolt'), bear('Test Ant'), spell('Test Coal'), bear('Test Bee')];
  it('"until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order"', () => {
    const delve = understood(written('Test Delve', 'Sorcery', '{2}{G}', 'Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order.'));
    const t = playTable({ hands: [[delve], []], libraries: [stack(), []] });
    let shown: string[] = [];
    t.cast(0, 'Test Delve', (p, tt) => {
      if (p.body.k === 'chooseObjects') shown = tt.names(p.body.from);
      return undefined;
    });
    // Everyone saw the three cards before they moved, in the order they came off the top.
    expect(shown).toStrictEqual(['Test Ash', 'Test Bolt', 'Test Ant']);
    expect(asked(t, 'chooseObjects')[0]).toMatchObject({ seat: 0, private: false });
    expect(zone(t, 'hand', 0)).toStrictEqual(['Test Ant']);
    expect(library(t, 0).slice(0, 2)).toStrictEqual(['Test Coal', 'Test Bee']);
    expect(library(t, 0).slice(2).sort()).toStrictEqual(['Test Ash', 'Test Bolt']);
  });

  it('the order on the bottom follows the seed, not the order revealed', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const delve = written('Test Delve', 'Sorcery', '{2}{G}', 'Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order.');
      const t = playTable({ seed, hands: [[delve], []], libraries: [[spell('Test Ash'), spell('Test Bolt'), spell('Test Coal'), bear('Test Ant')], []] });
      t.cast(0, 'Test Delve');
      orders.add(library(t, 0).join(','));
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('"Put that card onto the battlefield and the rest into your graveyard"; with no such card, the whole library', () => {
    const text = 'Reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and the rest into your graveyard.';
    const t = playTable({ hands: [[understood(written('Test Unearth', 'Sorcery', '{2}{G}', text))], []], libraries: [stack(), []] });
    t.cast(0, 'Test Unearth');
    expect(field(t, 0)).toStrictEqual(['Test Ant']);
    expect(zone(t, 'graveyard', 0).sort()).toStrictEqual(['Test Ash', 'Test Bolt', 'Test Unearth']);
    expect(library(t, 0)).toStrictEqual(['Test Coal', 'Test Bee']);
    const none = playTable({ hands: [[written('Test Unearth', 'Sorcery', '{2}{G}', text)], []], libraries: [[spell('Test Ash'), spell('Test Bolt')], []] });
    none.cast(0, 'Test Unearth');
    expect(field(none, 0)).toStrictEqual([]);
    expect(library(none, 0)).toStrictEqual([]);
    expect(zone(none, 'graveyard', 0).sort()).toStrictEqual(['Test Ash', 'Test Bolt', 'Test Unearth']);
  });
});

describe('dig with the rest "in a random order" (set in the IR; the reader does not set it yet)', () => {
  it('the rest goes to the bottom in an order that follows the seed', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const sift = sorcery('Test Sift', '{U}', { abilities: [spellOf('Look at the top four cards of your library. Put one of them into your hand and the rest on the bottom of your library in a random order.', [{ op: 'dig', who: 'you', n: 4, take: 1, to: 'hand', rest: 'bottom', random: true }])] });
      const t = playTable({ seed, hands: [[sift], []], libraries: [[bear('Test Ant'), spell('Test Ash'), spell('Test Bolt'), spell('Test Coal'), bear('Test Bee')], []] });
      t.cast(0, 'Test Sift', pick('Test Ant'));
      expect(zone(t, 'hand', 0)).toStrictEqual(['Test Ant']);
      expect(library(t, 0)[0]).toBe('Test Bee');
      orders.add(library(t, 0).slice(1).join(','));
    }
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe('searches', () => {
  const twinText = 'When Test Twin enters, you may search your hand, graveyard, and/or library for a card named Test Twin and put it onto the battlefield. If you search your library this way, shuffle.';
  const twin = (): CardSpec => written('Test Twin', 'Creature — Shade', '{2}{B}', twinText, { pt: '2/2' });
  /** Casts the Test Twin in hand listed first, and carries its trigger out; the twins that follow enter with the default answers. */
  const castTwin = (t: PlayTable, choose: Chooser): ReturnType<PlayTable['settle']> => {
    const first = t.hand(0).find((id) => t.names([id])[0] === 'Test Twin') as string;
    t.d.act(0, { t: 'cast', obj: first, face: 'front' });
    return t.settle(choose);
  };
  /** Yes to the first questions as listed, no to every later one (the twin that enters asks again). */
  const answers = (yesNo: boolean[], found: (p: Prompt, t: PlayTable) => void = () => undefined): Chooser => {
    let n = 0;
    let picked = false;
    return (p, t) => {
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: yesNo[n++] ?? false };
      if (p.body.k !== 'chooseObjects' || picked) return undefined;
      picked = true;
      found(p, t);
      return { k: 'chooseObjects', objs: p.body.from.slice(0, 1) };
    };
  };

  it('"search your hand, graveyard, and/or library for a card named ~": the library only if the player says so, shuffled only then', () => {
    expect(readings(twin())).toStrictEqual(['understood']);
    const lib = (): CardSpec[] => [bear('Test Ant'), twin(), bear('Test Bee'), bear('Test Cat')];
    const t = playTable({ hands: [[twin()], []], libraries: [lib(), []], graveyards: [[bear('Test Dog')], []] });
    let offered: string[] = [];
    // Yes to the "you may", yes to the library.
    const events = castTwin(t, answers([true, true], (p, tt) => { offered = p.body.k === 'chooseObjects' ? tt.names(p.body.from) : []; }));
    // Only cards of that name are offered, wherever they are.
    expect(offered).toStrictEqual(['Test Twin']);
    expect(field(t, 0)).toStrictEqual(['Test Twin', 'Test Twin']);
    expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(1);
    expect(library(t, 0).sort()).toStrictEqual(['Test Ant', 'Test Bee', 'Test Cat']);
  });

  it('without the library: found in the graveyard, and the library keeps its order', () => {
    const t = playTable({ hands: [[twin()], []], libraries: [[bear('Test Ant'), twin(), bear('Test Bee')], []], graveyards: [[twin()], []] });
    // Yes to the "you may", no to the library.
    const events = castTwin(t, answers([true, false]));
    expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(0);
    expect(library(t, 0)).toStrictEqual(['Test Ant', 'Test Twin', 'Test Bee']);
    expect(zone(t, 'graveyard', 0)).toStrictEqual([]);
    expect(field(t, 0)).toStrictEqual(['Test Twin', 'Test Twin']);
  });

  it('"search your library for any number of cards named ~, reveal them, put them into your hand, then shuffle your library"', () => {
    const text = 'When Test Pack enters, you may search your library for any number of cards named Test Pack, reveal them, put them into your hand, then shuffle your library.';
    const pack = (): CardSpec => written('Test Pack', 'Creature — Wolf', '{1}{G}', text, { pt: '2/1' });
    expect(readings(pack())).toStrictEqual(['understood']);
    const t = playTable({ hands: [[pack()], []], libraries: [[pack(), bear('Test Ant'), pack(), bear('Test Bee'), pack()], []] });
    const first = t.hand(0)[0] as string;
    t.d.act(0, { t: 'cast', obj: first, face: 'front' });
    const events = t.settle((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined));
    expect(asked(t, 'chooseObjects')[0]).toMatchObject({ private: true, body: { min: 0, max: 3 } });
    expect(zone(t, 'hand', 0)).toStrictEqual(['Test Pack', 'Test Pack', 'Test Pack']);
    expect(events.flatMap((e) => (e.e.k === 'reveal' && e.e.to === 'all' ? e.e.objs : []))).toStrictEqual(expect.arrayContaining(t.hand(0)));
    for (const id of t.hand(0)) expect(t.sc.state.objects[id]?.revealedTo).toStrictEqual([]);
    expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(1);
    expect(library(t, 0).sort()).toStrictEqual(['Test Ant', 'Test Bee']);
  });

  it('"reveal and put it into your hand, then shuffle": the reveal with its object left out', () => {
    const seek = understood(written('Test Seek', 'Sorcery', '{G}', 'Search your library for a basic land card, reveal and put it into your hand, then shuffle.'));
    const t = playTable({ hands: [[seek], []], libraries: [[bear('Test Ant'), basic('Forest'), bear('Test Bee')], []] });
    const events = t.cast(0, 'Test Seek', pick('Forest'));
    expect(zone(t, 'hand', 0)).toStrictEqual(['Forest']);
    expect(events.flatMap((e) => (e.e.k === 'reveal' && e.e.to === 'all' ? e.e.objs : []))).toStrictEqual([t.sc.id('Forest')]);
    expect(t.sc.find('Forest').revealedTo).toStrictEqual([]);
    expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(1);
  });

  it('"search your library for two basic land cards, reveal and put one of them into your hand and other onto the battlefield, then shuffle": the searcher says which', () => {
    const text = 'Search your library for two basic land cards, reveal and put one of them into your hand and other onto the battlefield, then shuffle.';
    const split = understood(written('Test Split', 'Sorcery', '{1}{G}', text));
    const t = playTable({ hands: [[split], []], libraries: [[bear('Test Ant'), basic('Forest'), bear('Test Bee'), basic('Island')], []] });
    let step = 0;
    const events = t.cast(0, 'Test Split', (p, tt) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      step += 1;
      // First what is found, then which of the two goes to the hand.
      return step === 1 ? pick('Forest', 'Island')(p, tt) : pick('Island')(p, tt);
    });
    expect(step).toBe(2);
    expect(zone(t, 'hand', 0)).toStrictEqual(['Island']);
    expect(field(t, 0)).toStrictEqual(['Forest']);
    expect(t.sc.find('Forest').status.tapped).toBe(false);
    expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(1);
    expect(library(t, 0).sort()).toStrictEqual(['Test Ant', 'Test Bee']);
  });

  it('with one card found there is nothing to divide: it goes to the first place named', () => {
    const split = written('Test Split', 'Sorcery', '{1}{G}', 'Search your library for two basic land cards, reveal and put one of them into your hand and other onto the battlefield, then shuffle.');
    const t = playTable({ hands: [[split], []], libraries: [[bear('Test Ant'), basic('Forest')], []] });
    t.cast(0, 'Test Split', pick('Forest'));
    expect(zone(t, 'hand', 0)).toStrictEqual(['Forest']);
    expect(field(t, 0)).toStrictEqual([]);
  });

  it('"search your library for a creature card, reveal it, then shuffle and put that card on top" (CR 701.23, 701.24)', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const tutor = understood(written('Test Tutor', 'Sorcery', '{G}', 'Search your library for a creature card, reveal it, then shuffle and put that card on top.'));
      const cards = [spell('Test Ash'), spell('Test Bolt'), bear('Test Ant'), spell('Test Coal'), spell('Test Dust'), spell('Test Ember'), spell('Test Flint')];
      const t = playTable({ seed, hands: [[tutor], []], libraries: [cards, []] });
      const events = t.cast(0, 'Test Tutor', pick('Test Ant'));
      expect(library(t, 0)[0], 'seed ' + seed).toBe('Test Ant');
      expect(library(t, 0)).toHaveLength(7);
      expect(events.filter((e) => e.e.k === 'shuffle')).toHaveLength(1);
      expect(t.sc.find('Test Ant').revealedTo).toBe('all');
    }
  });
});

describe('objects chosen as an effect resolves, without a target', () => {
  it('"exile up to two cards from a graveyard": one graveyard, named first, and fewer or none if the player likes', () => {
    const priest = (): CardSpec => understood(written('Test Priest', 'Creature — Cleric', '{1}{W}', 'When Test Priest enters, exile up to two cards from a graveyard.', { pt: '1/1' }));
    const yards = (): CardSpec[][] => [[bear('Test Ant')], [bear('Test Bee'), bear('Test Cat'), bear('Test Dog')], []];
    const t = playTable({ players: 3, hands: [[priest()], [], []], graveyards: yards() });
    t.cast(0, 'Test Priest', both(choosePlayer(1), pick('Test Bee', 'Test Dog')));
    expect(asked(t, 'choosePlayer')[0]?.body).toMatchObject({ options: [0, 1] });
    expect(asked(t, 'chooseObjects')[0]).toMatchObject({ seat: 0, body: { min: 0, max: 2 } });
    expect(asked(t, 'targets')).toStrictEqual([]);
    expect(exiled(t).sort()).toStrictEqual(['Test Bee', 'Test Dog']);
    expect(zone(t, 'graveyard', 1)).toStrictEqual(['Test Cat']);
    expect(zone(t, 'graveyard', 0)).toStrictEqual(['Test Ant']);

    const none = playTable({ players: 3, hands: [[priest()], [], []], graveyards: yards() });
    none.cast(0, 'Test Priest', choosePlayer(1));
    expect(exiled(none)).toStrictEqual([]);
  });

  it('"tap up to two creatures": anybody\'s, hexproof or not (CR 115.1)', () => {
    const drake = understood(written('Test Drake', 'Creature — Drake', '{3}{U}', 'When Test Drake enters the battlefield tap up to two creatures.', { pt: '2/2' }));
    const warded = written('Test Warded', 'Creature — Spirit', '{1}{G}', 'Hexproof', { pt: '2/2' });
    const t = playTable({ players: 3, hands: [[drake], [], []], battlefield: [[], [warded], [bear('Test Ant'), bear('Test Bee')]] });
    t.cast(0, 'Test Drake', pick('Test Warded', 'Test Bee'));
    expect(asked(t, 'targets')).toStrictEqual([]);
    expect(t.sc.find('Test Warded').status.tapped).toBe(true);
    expect(t.sc.find('Test Bee').status.tapped).toBe(true);
    expect(t.sc.find('Test Ant').status.tapped).toBe(false);
    expect(t.sc.find('Test Drake').status.tapped).toBe(false);
  });

  it('"untap up to X lands, where X is the greatest toughness among creatures you control"', () => {
    const rally = understood(written('Test Rally', 'Instant', '{G}', 'Untap up to X lands, where X is the greatest toughness among creatures you control.'));
    const lands = [placed(basic('Forest', 'Test Grove'), { tapped: true }), placed(basic('Forest', 'Test Glade'), { tapped: true }), placed(basic('Forest', 'Test Copse'), { tapped: true })];
    const t = playTable({ hands: [[rally], []], battlefield: [[creature('Test Wall', '{1}{G}', 0, 2), ...lands], []] });
    t.cast(0, 'Test Rally', pick('Test Grove', 'Test Copse'));
    expect(asked(t, 'chooseObjects')[0]?.body).toMatchObject({ min: 0, max: 2 });
    expect(t.sc.find('Test Grove').status.tapped).toBe(false);
    expect(t.sc.find('Test Copse').status.tapped).toBe(false);
    expect(t.sc.find('Test Glade').status.tapped).toBe(true);
  });

  it('"choose a creature an opponent controls. Destroy it.": not your own, and no target', () => {
    const reaper = understood(written('Test Reaper', 'Creature — Horror', '{3}{B}', 'When Test Reaper enters, choose a creature an opponent controls. Destroy it.', { pt: '3/3' }));
    const t = playTable({ players: 3, hands: [[reaper], [], []], battlefield: [[bear('Test Own')], [bear('Test Ant')], [bear('Test Bee')]] });
    let offered: string[] = [];
    t.cast(0, 'Test Reaper', (p, tt) => {
      if (p.body.k === 'chooseObjects') offered = tt.names(p.body.from).sort();
      return pick('Test Bee')(p, tt);
    });
    expect(offered).toStrictEqual(['Test Ant', 'Test Bee']);
    expect(asked(t, 'targets')).toStrictEqual([]);
    expect(zone(t, 'graveyard', 2)).toStrictEqual(['Test Bee']);
    expect(field(t, 1)).toStrictEqual(['Test Ant']);
  });

  it('a choice the ability ends on is left to the players, unless another ability of the card speaks of the chosen creature (linkedPlay.test.ts)', () => {
    const lone = written('Test Mark', 'Enchantment', '{B}', 'When Test Mark enters, choose a creature an opponent controls.');
    expect(readings(lone)).not.toContain('understood');
    const mark = written('Test Mark', 'Enchantment', '{B}', 'When Test Mark enters, choose a creature an opponent controls.\nWhen the chosen creature dies, draw a card.');
    expect(readings(mark)).toStrictEqual(['understood', 'understood']);
  });

  it('"return a creature card from your graveyard to your hand"', () => {
    const recall = understood(written('Test Recall', 'Sorcery', '{B}', 'Return a creature card from your graveyard to your hand.'));
    const t = playTable({ hands: [[recall], []], graveyards: [[bear('Test Ant'), spell('Test Ash'), bear('Test Bee')], [bear('Test Cat')]] });
    let offered: string[] = [];
    t.cast(0, 'Test Recall', (p, tt) => {
      if (p.body.k === 'chooseObjects') offered = tt.names(p.body.from).sort();
      return pick('Test Bee')(p, tt);
    });
    expect(offered).toStrictEqual(['Test Ant', 'Test Bee']);
    expect(zone(t, 'hand', 0)).toStrictEqual(['Test Bee']);
  });
});

describe('the reader and the explainer agree', () => {
  const LINES: [text: string, spell: boolean][] = [
    ['Look at the top three cards of your library and put them back in any order.', true],
    ["Look at the top two cards of target opponent's library and put them back in any order.", true],
    ["Look at target opponent's hand.", true],
    ['Target opponent reveals their hand.', true],
    ['Target player reveals the top card of their library.', true],
    ["{1}, {T}: Reveal the top card of your library. If it's an artifact card, put it into your hand.", false],
    ['When ~ enters, reveal the top card of your library. If its a land card put it onto the battlefield, otherwise put it into your hand.', false],
    ["When ~ enters, look at the top card of your library. You may put that card into your graveyard. If you don't, draw a card at the beginning of the next end step.", false],
    ['Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order.', true],
    ['Reveal cards from the top of your library until you reveal a land card. Put that card onto the battlefield tapped and the rest into your graveyard.', true],
    ['When ~ enters, you may search your hand, graveyard, and/or library for a card named ~ and put it onto the battlefield. If you search your library this way, shuffle.', false],
    ['When ~ enters, you may search your library for any number of cards named ~, reveal them, put them into your hand, then shuffle your library.', false],
    ['Search your library for two basic land cards, reveal and put one of them into your hand and other onto the battlefield, then shuffle.', true],
    ['Search your library for a creature card, reveal it, then shuffle and put that card on top.', true],
    ['When ~ enters, exile up to two cards from a graveyard.', false],
    ['When ~ enters the battlefield tap up to two creatures.', false],
    ['Untap up to X lands, where X is the greatest toughness among creatures you control.', true],
    ['When ~ enters, choose a creature an opponent controls. Destroy it.', false],
    ['Return a creature card from your graveyard to your hand.', true],
  ];
  it.each(LINES)('%s', (text, isSpell) => {
    const irs = compileText(text, { isSpell });
    expect(irs.map((a) => a.conf)).toStrictEqual(['understood']);
    const english = explainAbility(irs[0] as never);
    expect(withoutSpans(compileText(english, { isSpell })), english).toStrictEqual(withoutSpans(irs));
  });

  it('a search of several zones for another card of the pool by its name; a name no card of the pool has stays unread', () => {
    const text = "When ~ enters, you may search your hand, graveyard, and/or library for a card named Brass Warden and put it onto the battlefield. If you search your library this way, shuffle.";
    const [read] = compileText(text, { names: ['Brass Warden'] });
    expect(read).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'may', body: { steps: [{ op: 'search', filter: { name: 'Brass Warden' }, zones: ['hand', 'graveyard', 'library'], to: 'battlefield' }] } }] } });
    expect(compileText(text, { names: ['Tin Sentry'] })[0]?.conf).not.toBe('understood');
  });

  it('"exile X cards from your graveyard" with an X the reader could not follow: the whole line is by hand, never zero', () => {
    const key = written('Test Key', 'Artifact', '{2}', "Whenever you cast a spell, exile X cards from your graveyard. where X is its mana cost. If you can't, you lose 4 life.");
    expect(readings(key)).toStrictEqual(['none']);
    const t = playTable({ hands: [[sorcery('Test Ash', '{R}')], []], battlefield: [[key], []], graveyards: [[bear('Test Ant'), bear('Test Bee')], []] });
    t.cast(0, 'Test Ash');
    expect(JSON.stringify(t.asked.filter((p) => p.body.k === 'resolveByHand'))).toContain('exile X cards from your graveyard');
    expect(exiled(t)).toStrictEqual([]);
    expect(zone(t, 'graveyard', 0).sort()).toStrictEqual(['Test Ant', 'Test Ash', 'Test Bee']);
  });

  it('what is not read whole stays unread', () => {
    const unread = [
      // Which opponent, at a table of four? Not a target, not a choice the text makes.
      "Look at the top five cards of your opponent's library and put them back in any order.",
      // A kind of card the reader does not know.
      'Reveal cards from the top of your library until you reveal a card that shares a card type with the exiled card. Put that card into your hand and the rest on the bottom of your library in a random order.',
      // One of two looks, and nothing asks which: neither is carried out.
      "Look at the top five cards of your library and put them back in any order; or look at the top five cards of target opponent's library and put them back in any order.",
      // Three cards cannot go "one and the other".
      'Search your library for three basic land cards, put one of them into your hand and the other onto the battlefield, then shuffle.',
      // Somebody else's search of several zones.
      'Target opponent searches their hand, graveyard, and/or library for a creature card and puts it onto the battlefield.',
      // X that nothing defines in the same sentence.
      "Whenever you cast a spell, exile X cards from your graveyard. where X is its mana cost. If you can't, you lose 4 life.",
    ];
    for (const text of unread) expect(compileText(text, { isSpell: !text.startsWith('Whenever') }).every((a) => a.conf !== 'understood'), text).toBe(true);
  });
});
