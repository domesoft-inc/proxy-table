// Hidden information over whole random games: decks of uniquely named cards, random play with
// fixes mixed in, and after every action an oracle that reads the internal state with its own
// statement of who may know what (testing/games.ts oracleSees; never view.ts). A seat's view,
// the events addressed to it and the public log may name a card only if that seat was ever
// entitled to know it, and may not hold the id of a card hidden from it.
//
// Proven able to fail: with view.ts changed to show every hand, this test names the seed, the
// action and the card (docs/RULES-ENGINE.md, testing). RULES_PROPERTY_RUNS=300 for a long run.
import { describe, expect, it } from 'vitest';
import { MAX_SEATS } from './state.js';
import { play } from './testing/games.js';
import { written } from './testing/play.js';
import { MEDDLING } from './testing/player.js';
import type { CardSpec } from './testing/scenario.js';
import { secretDeck } from './testing/table.js';

const RUNS = Math.max(1, Number(process.env.RULES_PROPERTY_RUNS ?? '') || 2);
const ACTIONS = 160;

describe('no seat is ever shown a card hidden from it', () => {
  it('holds over ' + RUNS + ' random games of up to ' + ACTIONS + ' actions with fixes mixed in', () => {
    const failures: string[] = [];
    let fixes = 0;
    let steps = 0;
    for (let i = 0; i < RUNS; i++) {
      const g = play({ seed: 2000 + i, actions: ACTIONS, player: MEDDLING, secret: true });
      failures.push(...g.broken.hidden);
      fixes += (g.kinds.fix ?? 0) - (g.kinds.fixRefused ?? 0);
      steps += g.steps.length;
    }
    expect(failures).toStrictEqual([]);
    // The games went somewhere (a fix can end one early): there was something to hide and to show.
    expect(steps).toBeGreaterThan(RUNS * ACTIONS * 0.6);
    expect(fixes).toBeGreaterThan(RUNS);
  }, 120_000 + RUNS * 15_000);

  it('holds at the biggest table too, where no other property breaks either', () => {
    const g = play({ seed: 2100, players: MAX_SEATS, actions: ACTIONS, player: MEDDLING, secret: true });
    expect(Object.values(g.broken).flat()).toStrictEqual([]);
    expect(g.steps.length).toBeGreaterThan(ACTIONS * 0.6);
  }, 120_000);

  // The same scan over the raw events of apply does fail: a public event can hold the id of a
  // card that is hidden by the time it is sent (returned to a hand, named by a fix). So the scan
  // can fail, and view.eventsFor is what makes it pass above.
  it('the raw events of apply would give hidden ids away; eventsFor is what a seat is sent', () => {
    const failures: string[] = [];
    for (let i = 0; i < RUNS; i++) failures.push(...play({ seed: 2000 + i, actions: ACTIONS, player: MEDDLING, secret: true, rawEvents: true }).broken.hidden);
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.every((f) => f.includes('is sent an event holding the id of a hidden card'))).toBe(true);
  }, 120_000 + RUNS * 15_000);

  // The looks, reveals and searches of effects/looks.ts and effects/cards.ts, cast again and again
  // by the random player: two copies of each wording in every deck, each card with a secret name of
  // its own. What each look should show to whom is stated card by card in hiddenLooks.test.ts; here
  // the views, events and log lines of whole games must agree with what the state says was shown.
  const LOOKS = [
    'Look at the top three cards of your library and put them back in any order.',
    "Look at the top two cards of target opponent's library and put them back in any order.",
    "Look at target opponent's hand.",
    'Target opponent reveals their hand.',
    "Reveal the top card of your library. If it's a creature card, put it into your hand.",
    'Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order.',
    'Search your library for a card, then shuffle and put that card on top.',
    'Search your library for two basic land cards, reveal and put one of them into your hand and other onto the battlefield, then shuffle.',
    'Search your hand, graveyard, and/or library for a creature card and put it onto the battlefield. If you search your library this way, shuffle.',
    'Exile up to two cards from a graveyard.',
    'Look at the top card of your library. You may put that card into your graveyard.',
  ];
  /** A small deck that is half looks: the secret deck's commander, some of its lands and plain creatures, and the cards above twice. */
  const lookDeck = (seat: number): CardSpec[] => {
    const stock = secretDeck(seat);
    const lands = stock.filter((c) => c.card.typeLine.startsWith('Basic Land')).slice(0, 14);
    const plain = stock.filter((c) => !c.commander && c.card.typeLine.startsWith('Creature') && c.card.text === '').slice(0, 8);
    return [...stock.filter((c) => c.commander), ...lands, ...plain, ...looks(seat)];
  };
  const looks = (seat: number): CardSpec[] => [
    ...[...LOOKS, ...LOOKS].map((text, i) => {
      const card = written('S' + seat + '-C9' + String(i).padStart(2, '0'), 'Sorcery', '{1}', text);
      if (card.extra.some((a) => a.conf !== 'understood')) throw new Error('not read: ' + text);
      return card;
    }),
  ];

  it('holds with the looks, reveals and searches cast over and over', () => {
    const failures: string[] = [];
    let reveals = 0;
    let shuffles = 0;
    let asked = 0;
    const runs = RUNS;
    for (let i = 0; i < runs; i++) {
      const players = 2 + (i % 3);
      const g = play({ seed: 4000 + i, actions: ACTIONS * 2, player: MEDDLING, secret: true, decks: Array.from({ length: players }, (_, seat) => lookDeck(seat)) });
      failures.push(...g.broken.hidden, ...g.broken.invariants, ...g.broken.defaults, ...g.broken.control, ...g.broken.offered);
      reveals += g.events.filter((e) => e.e.k === 'reveal').length;
      shuffles += g.events.filter((e) => e.e.k === 'shuffle').length;
      asked += g.kinds.answer ?? 0;
    }
    expect(failures).toStrictEqual([]);
    // The looks did happen, to the table and in private.
    console.log('hidden-information games with looks:', JSON.stringify({ runs, reveals, shuffles, asked }));
    expect(reveals).toBeGreaterThan(runs * 3);
    expect(shuffles).toBeGreaterThan(runs);
  }, 240_000 + RUNS * 30_000);
});
