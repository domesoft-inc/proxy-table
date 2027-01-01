// Hidden information for every look, reveal and search of effects/looks.ts, effects/cards.ts
// search and effects/choices.ts: one invented card for each, played at a table of three with a
// spectator, and after every single action each viewer's view, the events it is sent and the
// public log are scanned for the names and the ids of the cards involved.
//
// The oracle here is the test's own statement of who may ever know each card (CR 400.2, 401.2,
// 402.3, 701.20, 701.23), not GameObject.revealedTo, which the random-game properties
// (hiddenGames.node.test.ts) trust: a look that showed cards to the wrong seat would set
// revealedTo wrongly and pass there. Each case is also run against a statement that leaves one
// rightful viewer out, and must then fail: the scan does see what the look shows.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { describe as logLine } from './log.js';
import type { GameState, Seat } from './state.js';
import { aimAt, both, pick, playTable, say, written, type Chooser, type PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature, sorcery } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

type Viewer = Seat | null;
const VIEWERS: Viewer[] = [0, 1, 2, null];
const NAMES = ['P0', 'P1', 'P2'];
/** Who may ever learn which card this is: seats, 'all' (the spectator too), or nobody. */
type Allowed = Record<string, Seat[] | 'all'>;

interface Frame { state: GameState; events: GameEvent[] }

/** Records the state and the events of every action applied from here on. */
function watch(t: PlayTable): Frame[] {
  const frames: Frame[] = [];
  const act = t.d.act;
  t.d.act = (seat, action) => {
    const r = act(seat, action);
    frames.push({ state: r.state, events: r.events });
    return r;
  };
  return frames;
}

const may = (allowed: Allowed, name: string, v: Viewer): boolean => {
  const a = allowed[name];
  return a === 'all' || (a !== undefined && v !== null && a.includes(v));
};

/** Every place a viewer was given a card it may not know, by name or by the id of the hidden object. */
function leaks(t: PlayTable, frames: readonly Frame[], allowed: Allowed): string[] {
  const out = new Set<string>();
  const { lib } = t.sc;
  for (const [n, f] of frames.entries()) {
    const nameOf = (id: string): string | undefined => {
      const key = f.state.objects[id]?.card;
      return key === null || key === undefined ? undefined : lib.defs[f.state.cards[key]?.def ?? '']?.name;
    };
    const hidden = Object.values(f.state.objects).filter((o) => o.zone === 'library' || o.zone === 'hand');
    for (const v of VIEWERS) {
      const who = v === null ? 'the spectator' : 'seat ' + v;
      const texts: [string, string][] = [
        ['view', JSON.stringify(viewFor(f.state, lib, v))],
        ['events', JSON.stringify(eventsFor(f.state, lib, v, f.events))],
        ['log', f.events.map((ev) => logLine(f.state, lib, ev, NAMES) ?? '').join('\n')],
      ];
      for (const [where, text] of texts) {
        for (const name of Object.keys(allowed)) {
          if (!may(allowed, name, v) && text.includes(name)) out.add(who + ' reads ' + name + ' in the ' + where + ' (action ' + n + ')');
        }
        for (const o of hidden) {
          const name = nameOf(o.id);
          if (name !== undefined && name in allowed && !may(allowed, name, v) && text.includes('"' + o.id + '"')) out.add(who + ' holds the id of ' + name + ' in the ' + where + ' (action ' + n + ')');
        }
      }
    }
  }
  return [...out];
}

const bear = (name: string): CardSpec => creature(name, '{1}{G}', 2, 2);
const spell = (name: string): CardSpec => sorcery(name, '{R}');

interface Case {
  what: string;
  /** Sets the table, plays the card, and returns the table with its frames. */
  play: () => { t: PlayTable; frames: Frame[] };
  /** Who may ever know each card. Every card named here is watched. */
  allowed: Allowed;
  /** The same with one rightful viewer left out: the scan must then report a leak. */
  without: Allowed;
  /** Who still sees each card once everything has resolved (the views of the last state only). */
  after: Allowed;
}

function run(setup: Parameters<typeof playTable>[0], go: (t: PlayTable) => void): () => { t: PlayTable; frames: Frame[] } {
  return () => {
    const t = playTable({ players: 3, ...setup });
    const frames = watch(t);
    go(t);
    return { t, frames };
  };
}
const cast = (name: string, choose?: Chooser) => (t: PlayTable): void => { t.cast(0, name, choose); };

const CASES: Case[] = [
  {
    what: 'look at the top cards of your own library and put them back in any order',
    play: run({
      hands: [[written('Test Survey', 'Sorcery', '{U}', 'Look at the top two cards of your library and put them back in any order.')], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee'), bear('Hid Cat')], [], []],
    }, cast('Test Survey', pick('Hid Bee', 'Hid Ant'))),
    allowed: { 'Hid Ant': [0], 'Hid Bee': [0], 'Hid Cat': [] },
    without: { 'Hid Ant': [], 'Hid Bee': [0], 'Hid Cat': [] },
    // Put back as new objects: where each went is the player's memory, not the engine's.
    after: { 'Hid Ant': [], 'Hid Bee': [], 'Hid Cat': [] },
  },
  {
    what: "look at the top cards of target opponent's library and put them back in any order",
    play: run({
      hands: [[written('Test Pry', 'Sorcery', '{U}', "Look at the top two cards of target opponent's library and put them back in any order.")], [], []],
      libraries: [[], [bear('Hid Ant'), bear('Hid Bee'), bear('Hid Cat')], []],
    }, cast('Test Pry', both(aimAt([1]), pick('Hid Bee', 'Hid Ant')))),
    // The owner of the library does not get to see them (CR 401.2).
    allowed: { 'Hid Ant': [0], 'Hid Bee': [0], 'Hid Cat': [] },
    without: { 'Hid Ant': [0], 'Hid Bee': [], 'Hid Cat': [] },
    after: { 'Hid Ant': [], 'Hid Bee': [], 'Hid Cat': [] },
  },
  {
    what: "look at the top cards of a chosen player's library (\"that player's library\")",
    play: run({
      hands: [[written('Test Envoy', 'Creature — Advisor', '{2}{U}', "When Test Envoy enters, choose another player. You may look at the top two cards of that player's library and put them back in any order.", { pt: '1/3' })], [], []],
      libraries: [[], [bear('Hid Ant')], [bear('Hid Bee'), bear('Hid Cat'), bear('Hid Dog')]],
    }, cast('Test Envoy', both((p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 2 } : undefined), say(true)))),
    allowed: { 'Hid Ant': [], 'Hid Bee': [0], 'Hid Cat': [0], 'Hid Dog': [] },
    without: { 'Hid Ant': [], 'Hid Bee': [0], 'Hid Cat': [], 'Hid Dog': [] },
    after: { 'Hid Ant': [], 'Hid Bee': [], 'Hid Cat': [], 'Hid Dog': [] },
  },
  {
    what: 'look at the top card of your library, then decide about it',
    play: run({
      hands: [[written('Test Scout', 'Creature — Scout', '{1}{G}', "When Test Scout enters, look at the top card of your library. You may put that card into your graveyard. If you don't, draw a card at the beginning of the next end step.", { pt: '1/1' })], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee')], [], []],
    }, cast('Test Scout', say(false))),
    allowed: { 'Hid Ant': [0], 'Hid Bee': [] },
    without: { 'Hid Ant': [], 'Hid Bee': [] },
    // Still their own top card, and they know it.
    after: { 'Hid Ant': [0], 'Hid Bee': [] },
  },
  {
    what: "look at target opponent's hand",
    play: run({
      hands: [[written('Test Peek', 'Sorcery', '{B}', "Look at target opponent's hand.")], [bear('Hid Ant'), bear('Hid Bee')], [bear('Hid Cat')]],
    }, cast('Test Peek', aimAt([1]))),
    allowed: { 'Hid Ant': [0, 1], 'Hid Bee': [0, 1], 'Hid Cat': [2] },
    without: { 'Hid Ant': [1], 'Hid Bee': [0, 1], 'Hid Cat': [2] },
    // CR 701.20e: the look is over when the spell has resolved.
    after: { 'Hid Ant': [1], 'Hid Bee': [1], 'Hid Cat': [2] },
  },
  {
    what: 'target opponent reveals their hand',
    play: run({
      hands: [[written('Test Expose', 'Sorcery', '{B}', 'Target opponent reveals their hand.')], [bear('Hid Ant'), bear('Hid Bee')], [bear('Hid Cat')]],
    }, cast('Test Expose', aimAt([1]))),
    allowed: { 'Hid Ant': 'all', 'Hid Bee': 'all', 'Hid Cat': [2] },
    without: { 'Hid Ant': [0, 1, 2], 'Hid Bee': 'all', 'Hid Cat': [2] },
    // Shown while it resolves; then the hand is its owner's alone again (CR 701.20a).
    after: { 'Hid Ant': [1], 'Hid Bee': [1], 'Hid Cat': [2] },
  },
  {
    what: 'reveal the top card of your library, which stays there',
    play: run({
      battlefield: [[written('Test Vault', 'Artifact', '{2}', "{1}, {T}: Reveal the top card of your library. If it's an artifact card, put it into your hand.")], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee')], [], []],
    }, (t) => { t.activate(0, 'Test Vault', 0); }),
    allowed: { 'Hid Ant': 'all', 'Hid Bee': [] },
    without: { 'Hid Ant': [0, 1], 'Hid Bee': [] },
    after: { 'Hid Ant': 'all', 'Hid Bee': [] },
  },
  {
    what: 'target player reveals the top card of their library',
    play: run({
      hands: [[written('Test Nudge', 'Instant', '{U}', 'Target player reveals the top card of their library.')], [], []],
      libraries: [[], [], [bear('Hid Ant'), bear('Hid Bee')]],
    }, cast('Test Nudge', aimAt([2]))),
    allowed: { 'Hid Ant': 'all', 'Hid Bee': [] },
    without: { 'Hid Ant': [0, 1, 2], 'Hid Bee': [] },
    after: { 'Hid Ant': 'all', 'Hid Bee': [] },
  },
  {
    what: 'reveal cards until a creature card, the rest on the bottom in a random order',
    play: run({
      hands: [[written('Test Delve', 'Sorcery', '{2}{G}', 'Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order.')], [], []],
      libraries: [[spell('Hid Ash'), spell('Hid Bolt'), bear('Hid Ant'), spell('Hid Coal')], [], []],
    }, cast('Test Delve')),
    allowed: { 'Hid Ash': 'all', 'Hid Bolt': 'all', 'Hid Ant': 'all', 'Hid Coal': [] },
    without: { 'Hid Ash': 'all', 'Hid Bolt': [0, 1, 2], 'Hid Ant': 'all', 'Hid Coal': [] },
    // In the hand it is its owner's again; on the bottom nobody can tell which is which.
    after: { 'Hid Ash': [], 'Hid Bolt': [], 'Hid Ant': [0], 'Hid Coal': [] },
  },
  {
    what: 'search your library for a card, unrevealed, into your hand',
    play: run({
      hands: [[written('Test Fetch', 'Sorcery', '{G}', 'Search your library for a card, put it into your hand, then shuffle.')], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee'), bear('Hid Cat')], [], []],
    }, cast('Test Fetch', pick('Hid Bee'))),
    // The searcher sees their whole library (CR 701.23a); nobody else learns what was taken.
    allowed: { 'Hid Ant': [0], 'Hid Bee': [0], 'Hid Cat': [0] },
    without: { 'Hid Ant': [0], 'Hid Bee': [], 'Hid Cat': [0] },
    after: { 'Hid Ant': [], 'Hid Bee': [0], 'Hid Cat': [] },
  },
  {
    what: 'search your library, "reveal and put it into your hand"',
    play: run({
      hands: [[written('Test Seek', 'Sorcery', '{G}', 'Search your library for a basic land card, reveal and put it into your hand, then shuffle.')], [], []],
      libraries: [[bear('Hid Ant'), basic('Forest', 'Hid Grove'), bear('Hid Cat')], [], []],
    }, cast('Test Seek', pick('Hid Grove'))),
    allowed: { 'Hid Ant': [0], 'Hid Grove': 'all', 'Hid Cat': [0] },
    without: { 'Hid Ant': [0], 'Hid Grove': [0, 1, 2], 'Hid Cat': [0] },
    after: { 'Hid Ant': [], 'Hid Grove': [0], 'Hid Cat': [] },
  },
  {
    what: 'search your library for two cards, one into your hand and the other onto the battlefield, unrevealed',
    play: run({
      hands: [[written('Test Split', 'Sorcery', '{1}{G}', 'Search your library for two basic land cards, put one of them into your hand and the other onto the battlefield tapped, then shuffle.')], [], []],
      libraries: [[bear('Hid Ant'), basic('Forest', 'Hid Grove'), basic('Forest', 'Hid Glade')], [], []],
    }, cast('Test Split', (p, t) => (p.body.k === 'chooseObjects' ? (p.body.max === 2 ? pick('Hid Grove', 'Hid Glade')(p, t) : pick('Hid Grove')(p, t)) : undefined))),
    // The one put onto the battlefield is public there; the one kept is not.
    allowed: { 'Hid Ant': [0], 'Hid Grove': [0], 'Hid Glade': 'all' },
    without: { 'Hid Ant': [0], 'Hid Grove': [], 'Hid Glade': 'all' },
    after: { 'Hid Ant': [], 'Hid Grove': [0], 'Hid Glade': 'all' },
  },
  {
    what: 'search your library for any number of cards with the same name, revealed',
    play: run({
      hands: [[written('Test Pack', 'Creature — Wolf', '{1}{G}', 'When Test Pack enters, you may search your library for any number of cards named Test Pack, reveal them, put them into your hand, then shuffle your library.', { pt: '2/1' })], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee')], [], []],
    }, cast('Test Pack', say(true))),
    allowed: { 'Hid Ant': [0], 'Hid Bee': [0] },
    without: { 'Hid Ant': [0], 'Hid Bee': [] },
    after: { 'Hid Ant': [], 'Hid Bee': [] },
  },
  {
    what: 'search your hand, graveyard and/or library, the library too',
    play: run({
      hands: [[written('Test Call', 'Sorcery', '{2}{G}', 'Search your hand, graveyard, and/or library for a creature card and put it onto the battlefield. If you search your library this way, shuffle.'), bear('Hid Paw')], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee')], [], []],
    }, cast('Test Call', both(say(true), pick('Hid Bee')))),
    allowed: { 'Hid Ant': [0], 'Hid Bee': 'all', 'Hid Paw': [0] },
    without: { 'Hid Ant': [], 'Hid Bee': 'all', 'Hid Paw': [0] },
    after: { 'Hid Ant': [], 'Hid Bee': 'all', 'Hid Paw': [0] },
  },
  {
    what: 'search your hand, graveyard and/or library, without the library',
    play: run({
      hands: [[written('Test Call', 'Sorcery', '{2}{G}', 'Search your hand, graveyard, and/or library for a creature card and put it onto the battlefield. If you search your library this way, shuffle.'), bear('Hid Paw')], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee')], [], []],
    }, cast('Test Call', both(say(false), pick('Hid Paw')))),
    // The library was not searched: not even its owner saw it.
    allowed: { 'Hid Ant': [], 'Hid Bee': [], 'Hid Paw': 'all' },
    without: { 'Hid Ant': [], 'Hid Bee': [], 'Hid Paw': [0, 1, 2] },
    after: { 'Hid Ant': [], 'Hid Bee': [], 'Hid Paw': 'all' },
  },
  {
    what: 'search your library, then shuffle and put that card on top, unrevealed',
    play: run({
      hands: [[written('Test Tutor', 'Sorcery', '{B}', 'Search your library for a card, then shuffle and put that card on top.')], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee'), bear('Hid Cat')], [], []],
    }, cast('Test Tutor', pick('Hid Cat'))),
    allowed: { 'Hid Ant': [0], 'Hid Bee': [0], 'Hid Cat': [0] },
    without: { 'Hid Ant': [0], 'Hid Bee': [0], 'Hid Cat': [] },
    // The searcher knows their top card; the rest was shuffled.
    after: { 'Hid Ant': [], 'Hid Bee': [], 'Hid Cat': [0] },
  },
  {
    what: 'search your library, reveal it, then shuffle and put that card on top',
    play: run({
      hands: [[written('Test Herald', 'Sorcery', '{G}', 'Search your library for a creature card, reveal it, then shuffle and put that card on top.')], [], []],
      libraries: [[bear('Hid Ant'), bear('Hid Bee'), bear('Hid Cat')], [], []],
    }, cast('Test Herald', pick('Hid Cat'))),
    allowed: { 'Hid Ant': [0], 'Hid Bee': [0], 'Hid Cat': 'all' },
    without: { 'Hid Ant': [0], 'Hid Bee': [0], 'Hid Cat': [0, 1, 2] },
    after: { 'Hid Ant': [], 'Hid Bee': [], 'Hid Cat': 'all' },
  },
  {
    what: 'a card chosen from your own hand as an effect resolves',
    play: run({
      hands: [[written('Test Purge', 'Sorcery', '{B}', 'Exile a card from your hand.'), bear('Hid Ant'), bear('Hid Bee')], [bear('Hid Cat')], []],
    }, cast('Test Purge', pick('Hid Bee'))),
    allowed: { 'Hid Ant': [0], 'Hid Bee': 'all', 'Hid Cat': [1] },
    without: { 'Hid Ant': [], 'Hid Bee': 'all', 'Hid Cat': [1] },
    after: { 'Hid Ant': [0], 'Hid Bee': 'all', 'Hid Cat': [1] },
  },
  // Cascade (CR 702.85a): each card exiled from the top is public as it is exiled (CR 406.3); the
  // card under the one found is never seen, and the cards put back are hidden again.
  {
    what: 'cascade: the cards exiled are public, the card found is cast, the rest goes to the bottom',
    play: run({
      hands: [[written('Test Tumbler', 'Creature — Ogre', '{3}{R}', 'Cascade', { pt: '3/3' })], [], []],
      libraries: [[basic('Forest', 'Hid Grove'), written('Hid Titan', 'Creature — Giant', '{5}{G}{G}', '', { pt: '7/7' }), bear('Hid Ant'), bear('Hid Bee'), bear('Hid Cat')], [bear('Hid Dog')], []],
    }, cast('Test Tumbler', say(true))),
    allowed: { 'Hid Grove': 'all', 'Hid Titan': 'all', 'Hid Ant': 'all', 'Hid Bee': [], 'Hid Cat': [], 'Hid Dog': [] },
    without: { 'Hid Grove': 'all', 'Hid Titan': [0, 1, 2], 'Hid Ant': 'all', 'Hid Bee': [], 'Hid Cat': [], 'Hid Dog': [] },
    after: { 'Hid Grove': [], 'Hid Titan': [], 'Hid Ant': 'all', 'Hid Bee': [], 'Hid Cat': [], 'Hid Dog': [] },
  },
  {
    what: 'cascade declined: the card found goes back with the others',
    play: run({
      hands: [[written('Test Tumbler', 'Creature — Ogre', '{3}{R}', 'Cascade', { pt: '3/3' })], [], []],
      libraries: [[basic('Forest', 'Hid Grove'), bear('Hid Ant'), bear('Hid Bee')], [], []],
    }, cast('Test Tumbler', say(false))),
    allowed: { 'Hid Grove': 'all', 'Hid Ant': 'all', 'Hid Bee': [] },
    without: { 'Hid Grove': [1, 2], 'Hid Ant': 'all', 'Hid Bee': [] },
    after: { 'Hid Grove': [], 'Hid Ant': [], 'Hid Bee': [] },
  },
  {
    what: 'cascade given by a permanent ("spells you cast have cascade")',
    play: run({
      hands: [[bear('Test Caller')], [], []],
      battlefield: [[written('Test Banner', 'Enchantment', '{2}{R}', 'Creature spells you cast have cascade.')], [], []],
      libraries: [[written('Hid Titan', 'Creature — Giant', '{5}{G}{G}', '', { pt: '7/7' }), written('Hid Rite', 'Sorcery', '{R}', 'You gain 1 life.'), bear('Hid Bee')], [], []],
    }, cast('Test Caller', say(true))),
    // (The card found is no creature spell: one would cascade in turn and exile the next card too.)
    allowed: { 'Hid Titan': 'all', 'Hid Rite': 'all', 'Hid Bee': [] },
    without: { 'Hid Titan': 'all', 'Hid Rite': [0], 'Hid Bee': [] },
    after: { 'Hid Titan': [], 'Hid Rite': 'all', 'Hid Bee': [] },
  },
];
const CASCADE_CASE = 18;

describe('a look, reveal or search shows a card to the seats it names and to nobody else', () => {
  for (const c of CASES) {
    describe(c.what, () => {
      it('in no view, event or log line of any action does anyone else learn a card', () => {
        const { t, frames } = c.play();
        expect(frames.length).toBeGreaterThan(2);
        expect(leaks(t, frames, c.allowed)).toStrictEqual([]);
      });

      it('the scan fails when a rightful viewer is left out of the statement: the cards do reach them', () => {
        const { t, frames } = c.play();
        expect(leaks(t, frames, c.without).length).toBeGreaterThan(0);
      });

      it('once it has resolved, the last state shows each card to exactly those who still may see it', () => {
        const { t, frames } = c.play();
        const last = frames.slice(-1).map((f) => ({ state: f.state, events: [] }));
        expect(leaks(t, last, c.after)).toStrictEqual([]);
        // And to all of those: who may see a card does see it.
        for (const [name, seats] of Object.entries(c.after)) {
          for (const v of VIEWERS) {
            if (seats !== 'all' && (v === null || !seats.includes(v))) continue;
            expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, v)).includes(name), name + ' for ' + v).toBe(true);
          }
        }
      });
    });
  }

  it('a look that showed its cards to the whole table would be caught: the same scan on a state so changed', () => {
    const c = CASES[1] as Case;
    const { t, frames } = c.play();
    const during = frames.find((f) => f.state.pending?.prompts.some((p) => p.body.k === 'chooseObjects')) as Frame;
    expect(leaks(t, [during], c.allowed)).toStrictEqual([]);
    const wrong: GameState = JSON.parse(JSON.stringify(during.state));
    for (const o of Object.values(wrong.objects)) if (o.zone === 'library' && o.owner === 1 && o.revealedTo.length > 0) o.revealedTo = 'all';
    const found = leaks(t, [{ state: wrong, events: during.events }], c.allowed);
    expect(found.some((f) => f.startsWith('seat 1 reads Hid'))).toBe(true);
    expect(found.some((f) => f.startsWith('the spectator reads Hid'))).toBe(true);
  });

  it('a private prompt about cards is not in the view of anyone but its seat', () => {
    const c = CASES[4] as Case;
    const { t, frames } = c.play();
    const during = frames.find((f) => f.state.pending?.prompts.some((p) => p.body.k === 'chooseObjects' && p.private)) as Frame;
    const ids = during.state.pending?.prompts.flatMap((p) => (p.body.k === 'chooseObjects' ? p.body.from : [])) ?? [];
    expect(ids).toHaveLength(2);
    for (const v of [2, null] as Viewer[]) {
      const view = JSON.stringify(viewFor(during.state, t.sc.lib, v));
      for (const id of ids) expect(view.includes('"' + id + '"'), String(v)).toBe(false);
    }
    expect(JSON.stringify(viewFor(during.state, t.sc.lib, 0)).includes('"' + ids[0] + '"')).toBe(true);
  });

  it('cascade: no event says where on the bottom each exiled card went, and the card under the one found was in no event at all', () => {
    const c = CASES[CASCADE_CASE] as Case;
    const { t, frames } = c.play();
    const last = frames[frames.length - 1] as Frame;
    const library = last.state.zones.library[0] ?? [];
    expect(t.names(library.slice(0, 2)).sort()).toStrictEqual(['Hid Grove', 'Hid Titan']);
    expect(t.names(library.slice(2))).toStrictEqual(['Hid Cat', 'Hid Bee']);
    const sent = JSON.stringify(frames.flatMap((f) => VIEWERS.flatMap((v) => [eventsFor(f.state, t.sc.lib, v, f.events), viewFor(f.state, t.sc.lib, v)])));
    for (const id of library) expect(sent.includes('"' + id + '"')).toBe(false);
    // While they were in exile everyone was shown them: the exile zone of a frame in between names both.
    const during = frames.find((f) => f.state.pending?.prompts.some((p) => p.body.k === 'yesNo')) as Frame;
    for (const v of VIEWERS) {
      const view = JSON.stringify(viewFor(during.state, t.sc.lib, v));
      expect(['Hid Grove', 'Hid Titan', 'Hid Ant'].every((n) => view.includes(n)), String(v)).toBe(true);
      expect(view.includes('Hid Bee')).toBe(false);
    }
  });

  it('a cascade that showed the next card of the library would be caught: the same scan on a state so changed', () => {
    const c = CASES[CASCADE_CASE] as Case;
    const { t, frames } = c.play();
    const during = frames.find((f) => f.state.pending?.prompts.some((p) => p.body.k === 'yesNo')) as Frame;
    expect(leaks(t, [during], c.allowed)).toStrictEqual([]);
    const wrong: GameState = JSON.parse(JSON.stringify(during.state));
    const top = (wrong.zones.library[0] ?? []).slice(-1)[0] as string;
    (wrong.objects[top] as GameState['objects'][string]).revealedTo = 'all';
    const found = leaks(t, [{ state: wrong, events: during.events }], c.allowed);
    expect(found.some((f) => f.includes('Hid Bee'))).toBe(true);
  });

  it('cards put on the bottom in a random order: no event says which went where', () => {
    const c = CASES[8] as Case;
    const { t, frames } = c.play();
    const last = frames[frames.length - 1] as Frame;
    const bottom = (last.state.zones.library[0] ?? []).slice(0, 2);
    expect(t.names(bottom).sort()).toStrictEqual(['Hid Ash', 'Hid Bolt']);
    const sent = JSON.stringify(frames.flatMap((f) => VIEWERS.flatMap((v) => eventsFor(f.state, t.sc.lib, v, f.events))));
    for (const id of bottom) expect(sent.includes('"' + id + '"')).toBe(false);
  });
});
