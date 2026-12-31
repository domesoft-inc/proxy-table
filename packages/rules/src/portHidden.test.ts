// The same rule as in hiddenPass.test.ts, for the mechanics that came with Rooms, warp, tempting offers and
// their like: whatever a player is asked because of cards that only they may know (a hand, a library they
// search or look at, a card face down in exile) looks the same to every other seat and to a spectator
// whether something fits or not, and whichever card it is (CR 400.2, 401.2, 406.3, 701.20e, 701.23b).
//
// Each case is played more than once, alike but for the hidden cards, and what the others are sent after
// every action (the view, the events, the public log lines) is compared byte for byte.
import { describe, expect, it } from 'vitest';
import { describe as logLine } from './log.js';
import type { Seat } from './state.js';
import { aimAt, both, fight, playTable, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec, type ScenarioOptions } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

const filler = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const land = (n: number): CardSpec => basic('Forest', 'Hid Land' + n);
const beast = (n: number): CardSpec => creature('Hid Beast' + n, '{1}', 2, 2);
const spell = (n: number): CardSpec => readCard('Hid Spell' + n, 'Instant', '{1}', 'You gain 1 life.');
const rock = (n: number): CardSpec => readCard('Hid Rock' + n, 'Artifact', '{1}', '');
const aura = (n: number): CardSpec => readCard('Hid Aura' + n, 'Enchantment — Aura', '{1}', 'Enchant creature');
const sword = (n: number): CardSpec => readCard('Hid Sword' + n, 'Artifact — Equipment', '{1}', 'Equip {1}');
/** Fits nothing that is asked for here. */
const dud = (n: number): CardSpec => readCard('Hid Dud' + n, 'Battle', '{9}{9}', '');
/** So many cards, of which k fit. */
const some = (fits: (n: number) => CardSpec, k: number, of = 3): CardSpec[] => Array.from({ length: of }, (_x, i) => (i < k ? fits(i) : dud(i)));

/** Everything that every viewer who is not in on the secret is sent, action by action, while go plays. */
function told(opts: ScenarioOptions, go: (t: PlayTable) => void, knows: readonly Seat[]): { t: PlayTable; heard: string[] } {
  const t = playTable({ players: 3, libraries: [filler(), filler(), filler()], ...opts });
  const heard: string[] = [];
  const { act } = t.d;
  t.d.act = (seat, action) => {
    const r = act(seat, action);
    for (const v of [0, 1, 2, null]) {
      if (v === null || !knows.includes(v)) heard.push(JSON.stringify([v, viewFor(r.state, t.sc.lib, v), eventsFor(r.state, t.sc.lib, v, r.events), r.events.map((e) => logLine(r.state, t.sc.lib, e, ['A', 'B', 'C']))]));
    }
    return r;
  };
  go(t);
  return { t, heard };
}
const nothing: Chooser = (p) => (p.body.k === 'chooseObjects' && p.body.min === 0 ? { k: 'chooseObjects', objs: [] } : undefined);
/** No to everything that may be declined, and nothing chosen where nothing need be. */
const decline: Chooser = both(say(false), nothing);
/** Yes, and then the fewest cards. */
const agree: Chooser = both(say(true), nothing);

/** Where two lists of messages first differ, in a few words, or null when they are the same to the last byte. */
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
    expect(one.heard.length).toBeGreaterThan(0);
    expect(difference(one.heard, all[0]?.heard ?? []), counts[i] + ' that fit, against ' + counts[0]).toBeNull();
    expect(one.heard.join(), counts[i] + ' that fit').not.toContain('Hid ');
  }
  return all.map((x) => x.t);
}
/** Passes, answering what is asked with choose, until that seat is asked something of this title. */
function untilAsked(t: PlayTable, seat: Seat, title: string, choose: Chooser): void {
  for (let i = 0; i < 60; i++) {
    const { pending, turn, zones } = t.sc.state;
    const open = pending?.prompts.find((p, n) => pending.answers[n] === null);
    if (open?.seat === seat && open.title === title) return;
    if (open) t.d.act(open.seat, { t: 'answer', prompt: open.id, answer: choose(open, t) ?? open.default as never });
    else if (zones.stack.length === 0 || turn.priority === null) break;
    else t.d.pass(turn.priority);
  }
  expect.fail('never asked: ' + title);
}
/** How often a seat was asked to choose among cards. */
const choices = (t: PlayTable, seat: Seat): number => t.asked.filter((p) => p.seat === seat && p.body.k === 'chooseObjects').length;

describe('a card chosen from a hand as something enters (CR 400.2, 608.2d)', () => {
  const cases: [string, CardSpec, (n: number) => CardSpec][] = [
    ['exile an instant', readCard('Test Rod', 'Artifact', '{0}', 'When this artifact enters, you may exile an instant card from your hand.\n{2}, {T}: You may copy the exiled card. If you do, you may cast the copy without paying its mana cost.'), spell],
    ['exile an artifact', readCard('Test Portal', 'Artifact', '{0}', "When this artifact enters, you may exile an artifact card from your hand.\n{X}, {T}: Create a token that's a copy of the exiled card. X is the mana value of that card."), rock],
    ['exile a nonland card', readCard('Test Anvil', 'Artifact', '{0}', 'When this artifact enters, you may exile a nonland card from your hand.\nSpells you cast that share a card type with the exiled card cost {2} less to cast.'), beast],
  ];
  it.each(cases)('%s', (what, card, fits) => {
    const hand = (k: number): CardSpec[] => (what === 'exile a nonland card' ? Array.from({ length: 3 }, (_x, i) => (i < k ? fits(i) : land(i))) : some(fits, k));
    sameFor([0, 1, 2], (k) => told({ hands: [[card, ...hand(k)], [], []] }, (t) => { t.cast(0, card.card.name, decline); }, [0]));
    // Having said yes: which one is asked whatever fits.
    sameFor([0, 1, 2], (k) => told({ hands: [[card, ...hand(k)], [], []] }, (t) => { t.put(0, card.card.name); untilAsked(t, 0, 'choosing for an effect', agree); }, [0]));
  });
  it('put a permanent card of no greater mana value onto the battlefield', () => {
    const tree = readCard('Test Tree', 'Creature — Spirit', '{0}', "Whenever another permanent you control enters, if it wasn't put onto the battlefield with this ability, you may put a permanent card with equal or lesser mana value from your hand onto the battlefield.", '2/2');
    const newcomer = creature('Test Newcomer', '{2}', 2, 2);
    const opts = (k: number): ScenarioOptions => ({ hands: [[newcomer, ...some(beast, k)], [], []], battlefield: [[tree], [], []] });
    sameFor([0, 1, 2], (k) => told(opts(k), (t) => { t.cast(0, 'Test Newcomer', decline); }, [0]));
    sameFor([0, 1, 2], (k) => told(opts(k), (t) => { t.put(0, 'Test Newcomer'); untilAsked(t, 0, 'choosing for an effect', agree); }, [0]));
  });
});

describe('a library searched: that nothing in it fits is the searcher\'s to know (CR 701.23a-b)', () => {
  const library = (fits: (n: number) => CardSpec, k: number): CardSpec[] => some(fits, k, 6);
  it('for lands, of which an opponent picks two', () => {
    const teach = readCard('Test Teach', 'Sorcery', '{0}', 'Search your library for up to four land cards with different names and reveal them. An opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest onto the battlefield tapped, then shuffle.');
    const all = sameFor([0, 1, 4], (k) => told({ hands: [[teach], [], []], libraries: [library(land, k), filler(), filler()] }, (t) => { t.cast(0, 'Test Teach', decline); }, [0]));
    expect(all.map((t) => choices(t, 0))).toStrictEqual([1, 1, 1]);
  });
  it('a tempting offer: neither who offers nor who takes it up', () => {
    const offer = readCard('Test Offer', 'Sorcery', '{0}', 'Tempting offer — Search your library for a land card and put it onto the battlefield. Each opponent may search their library for a land card and put it onto the battlefield. For each opponent who searches a library this way, search your library for a land card and put it onto the battlefield. Then each player who searched a library this way shuffles.');
    const mine = sameFor([0, 1, 2], (k) => told({ hands: [[offer], [], []], libraries: [library(land, k), filler(), filler()] }, (t) => { t.cast(0, 'Test Offer', agree); }, [0]));
    expect(mine.map((t) => choices(t, 0))).toStrictEqual([2, 2, 2]);
    const theirs = sameFor([0, 1, 2], (k) => told({ hands: [[offer], [], []], libraries: [filler(), library(land, k), filler()] }, (t) => { t.cast(0, 'Test Offer', agree); }, [1]));
    expect(theirs.map((t) => choices(t, 1))).toStrictEqual([1, 1, 1]);
  });
  it('for a card of at most the X the spell was cast for', () => {
    const caller = readCard('Test Caller', 'Creature — Elf', '{X}', 'When this creature enters, if you cast it, you may search your library for a creature card with mana value X or less, put it onto the battlefield, then shuffle.', '3/3');
    sameFor([0, 1, 2], (k) => told({ hands: [[caller], [], []], libraries: [library(beast, k), filler(), filler()] }, (t) => { t.cast(0, 'Test Caller', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), agree)); }, [0]));
  });
  it('for an Aura to go with the one just cast', () => {
    const fox = readCard('Test Fox', 'Creature — Fox', '{0}', 'Whenever an Aura you control enters, if you cast it, you may search your library for an Aura card with mana value less than or equal to that Aura and with a different name than each Aura you control, put that card onto the battlefield attached to this creature, then shuffle.', '2/2');
    const ribbon = readCard('Test Ribbon', 'Enchantment — Aura', '{2}', 'Enchant creature');
    sameFor([0, 1, 2], (k) => told({ hands: [[ribbon], [], []], battlefield: [[fox], [], []], libraries: [library(aura, k), filler(), filler()] }, (t) => { t.cast(0, 'Test Ribbon', both(aimAt(['Test Fox']), agree)); }, [0]));
  });
  it('for something cheaper than what was given up', () => {
    const anchor = readCard('Test Anchor', 'Sorcery', '{0}', "As an additional cost to cast this spell, sacrifice an artifact or creature.\nSearch your library for an Equipment card, put that card onto the battlefield, then shuffle. If it has mana value less than the sacrificed permanent's mana value, scry 2.");
    sameFor([0, 1, 2], (k) => told({ hands: [[anchor], [], []], battlefield: [[creature('Test Ox', '{4}', 2, 2)], [], []], libraries: [library(sword, k), filler(), filler()] }, (t) => { t.cast(0, 'Test Anchor', decline); }, [0]));
  });
});

describe('cards looked at (CR 401.2, 701.20e)', () => {
  /** The top card, which fits or not; the same card is nowhere else. */
  const top = (fits: (n: number) => CardSpec, k: number): CardSpec[] => [k === 0 ? dud(0) : fits(0), ...filler(8)];
  it("an opponent's hand, a card of which may be taken: only the two of them know what is there", () => {
    const peeper = readCard('Test Peeper', 'Creature — Vampire', '{0}', "When this creature enters, look at target opponent's hand. You may choose a nonland card from it. If you do, that player exiles that card, then draws a card.", '2/2');
    const hand = (k: number): CardSpec[] => Array.from({ length: 3 }, (_x, i) => (i < k ? beast(i) : land(i)));
    sameFor([0, 1, 2], (k) => told({ hands: [[peeper], hand(k), []] }, (t) => { t.cast(0, 'Test Peeper', both(aimAt([1]), decline)); }, [0, 1]));
  });
  it('the top card after a scry, which might be cast', () => {
    const orrery = readCard('Test Orrery', 'Artifact', '{3}', 'Whenever you scry or surveil, look at the top card of your library. You may cast that card without paying its mana cost. Do this only once each turn.');
    const peek = readCard('Test Peek', 'Sorcery', '{0}', 'Scry 1.');
    sameFor([0, 1], (k) => told({ hands: [[peek], [], []], battlefield: [[orrery], [], []], libraries: [top((n) => (k === 0 ? land(n) : spell(n)), 1), filler(), filler()] }, (t) => { t.cast(0, 'Test Peek', decline); }, [0]));
  });
  it('the top five, with life paid for the next five', () => {
    const store = readCard('Test Store', 'Instant', '{0}', 'Look at the top five cards of your library. As many times as you choose, you may pay 1 life, put those cards on the bottom of your library in any order, then look at the top five cards of your library. Then shuffle and put the last cards you looked at this way on top in any order.');
    const further = (): Chooser => { let asked = 0; return (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.min === 0 && asked++ > 0 ? [] : p.body.from } : undefined); };
    sameFor([0, 1, 5], (k) => told({ hands: [[store], [], []], libraries: [some(beast, k, 12), filler(), filler()] }, (t) => { t.cast(0, 'Test Store', further()); }, [0]));
  });
});

describe('a card exiled face down (CR 406.3)', () => {
  it('is seen by whoever took it, and by nobody else, its owner among them', () => {
    const taker = readCard('Test Taker', 'Creature — Rogue', '{B}', "Whenever a creature deals combat damage to one of your opponents, its controller looks at the top card of that opponent's library and exiles it face down. They may play that card for as long as it remains exiled. Mana of any type can be spent to cast a spell this way.", '2/2');
    const [one] = sameFor([0, 1, 2], (k) => told({ battlefield: [[taker], [], []], libraries: [filler(), [k === 0 ? dud(0) : k === 1 ? land(0) : spell(0), ...filler(8)], filler()] }, (t) => { fight(t, [['Test Taker', 1]], [], () => undefined); }, [0]));
    expect(one?.sc.state.zones.exile.length).toBe(1);
  });
});

describe('a hand held (CR 402.3, 400.2)', () => {
  it('a Room, a card with warp and an adventurer in it are told to nobody, nor that one of them could be cast', () => {
    const held = [
      dud(1),
      written('Hid Attic // Cellar', 'Enchantment — Room', '{1} // {4}', 'You gain 2 life.\n\n---\n\nWhen you unlock this door, you gain 2 life.', { layout: 'split' }),
      readCard('Hid Singer', 'Creature — Bard', '{3}', 'Warp {1}', '3/4'),
      written('Hid Badger // Frolic', 'Creature — Badger // Instant — Adventure', '{2} // {0}', 'Trample\n\n---\n\nYou gain 3 life.', { layout: 'adventure' }),
    ];
    sameFor([0, 1, 2, 3], (k) => told({ hands: [[held[k] as CardSpec], [], []] }, (t) => { for (let i = 0; i < 6 && t.sc.state.turn.priority !== null; i++) t.d.pass(t.sc.state.turn.priority); }, [0]));
  });
  it('a toll for blight counters: the cards of the hand that may be discarded instead', () => {
    const blighted = readCard('Test Blight', 'Artifact', '{1}', 'At the beginning of your end step, put a blight counter on it. Then for each blight counter on it, each opponent loses 4 life unless that player sacrifices a nonland permanent of their choice or discards a card.');
    const [none] = sameFor([0, 1, 3], (k) => told({ hands: [[], some(beast, k), []], battlefield: [[blighted], [], []] }, (t) => { t.d.run((s) => s.turn.active === 1, 200); }, [1]));
    expect(none?.life(1)).toBe(36);
  });
});
