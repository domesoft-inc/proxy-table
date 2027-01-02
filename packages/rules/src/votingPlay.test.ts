// Votes (CR 701.38), read from invented card text and played at a table of three: one vote each in
// turn order from the player whose effect it is, what each vote and each result does, ties, votes
// for permanents, and a secret vote nobody sees before the last of them is in. And cards exiled
// from the top of libraries to be played for a while (CR 601.3), as such cards also do.
import { describe, expect, it } from 'vitest';
import { legalActions } from './index.js';
import { waitingOn } from './engine.js';
import type { Seat } from './state.js';
import { countNamed, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const spell = (name: string, text: string, cost = '{1}', type = 'Sorcery'): CardSpec => readCard(name, type, cost, text);
const read = (text: string): string[] => readings(written('Test Vote', 'Sorcery', '{1}', text));
const lands = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
/** Each seat votes for its own word, or for the permanent of that name. */
const ballot = (...votes: (string | null)[]): Chooser => (p, t) => {
  const v = votes[p.seat] ?? null;
  if (p.body.k === 'chooseType') return { k: 'chooseType', type: v ?? '' };
  return p.title === 'voting' && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((x) => t.names([x])[0] === v) } : undefined;
};
const voters = (t: PlayTable): Seat[] => t.asked.filter((p) => p.title === 'voting').map((p) => p.seat);

describe('a vote for one of the words', () => {
  const council = spell('Test Council', "Council's dilemma — Starting with you, each player votes for tide or ember. Draw a card for each tide vote. Test Council deals 2 damage to each opponent for each ember vote.");
  it('is taken in turn order from the player whose spell it is, and every vote counts', () => {
    const t = playTable({ players: 3, turn: { active: 1, priority: 1 }, hands: [[], [council], []], libraries: [[], lands(6), []] });
    const start = [0, 1, 2].map((s) => t.life(s));
    t.cast(1, 'Test Council', ballot('ember', 'tide', 'ember'));
    expect(voters(t)).toStrictEqual([1, 2, 0]);
    expect([t.hand(1).length, ...[0, 1, 2].map((s) => (start[s] as number) - t.life(s))]).toStrictEqual([1, 4, 0, 4]);
  });
  it('is said to everybody as it is cast', () => {
    const t = playTable({ players: 3, hands: [[council], [], []], libraries: [lands(6), [], []] });
    const events = t.cast(0, 'Test Council', ballot('ember', 'tide', 'tide'));
    expect(events.flatMap(({ e }) => (e.k === 'choice' ? [[e.seat, e.text]] : []))).toStrictEqual([[0, 'to vote for ember'], [1, 'to vote for tide'], [2, 'to vote for tide']]);
  });
  const will = spell('Test Will', 'Will of the council — Starting with you, each player votes for mercy or ruin. If mercy gets more votes, you gain 5 life. If ruin gets more votes or the vote is tied, draw two cards.');
  it('does what got more votes, or what a tie does', () => {
    for (const [votes, life, cards] of [[['mercy', 'mercy', 'ruin', 'ruin'], 0, 2], [['mercy', 'mercy', 'ruin', 'mercy'], 5, 0], [['mercy', 'ruin', 'ruin', 'ruin'], 0, 2]] as const) {
      const t = playTable({ players: 4, hands: [[will], [], [], []], libraries: [lands(6), [], [], []] });
      const before = t.life(0);
      t.cast(0, 'Test Will', ballot(...votes));
      expect([t.life(0) - before, t.hand(0).length]).toStrictEqual([life, cards]);
    }
  });
  it('counts cards milled, and exiles as many to play as votes say', () => {
    const t = playTable({
      players: 3, hands: [[spell('Test Storm', "Starting with you, each player votes for old or new. You mill a card for each old vote, then Test Storm deals damage to each opponent equal to the total mana value of cards milled this way. Exile the top card of your library for each new vote. Until the end of your next turn, you may play the exiled cards.")], [], []],
      libraries: [[creature('Test Whale', '{4}{U}', 5, 5), creature('Test Crab', '{1}{U}', 1, 3), basic('Island'), basic('Plains')], [], []],
    });
    const start = t.life(1);
    t.cast(0, 'Test Storm', ballot('old', 'old', 'new'));
    expect(['Test Whale', 'Test Crab', 'Island', 'Plains'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'exile', 'library']);
    expect([start - t.life(1), start - t.life(2)]).toStrictEqual([7, 7]);
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === t.sc.id('Island'))).toBe(true);
  });
  it('reveals until as many creature cards as votes, and puts in as many from the hand', () => {
    const t = playTable({
      players: 3, hands: [[spell('Test Rush', 'Starting with you, each player votes for feral or loose. Reveal cards from the top of your library until you reveal a creature card for each feral vote. Put those creature cards onto the battlefield, then shuffle the rest into your library. You may put a permanent card from your hand onto the battlefield for each loose vote.'), creature('Test Hound', '{1}', 2, 2), creature('Test Cat', '{1}', 1, 1)], [], []],
      libraries: [[basic('Island'), creature('Test Elk', '{1}', 3, 3), creature('Test Ox', '{1}', 2, 4), creature('Test Emu', '{1}', 1, 1)], [], []],
    });
    t.cast(0, 'Test Rush', (p, tt) => ballot('feral', 'feral', 'loose')(p, tt) ?? say(true)(p, tt) ?? (p.body.k === 'chooseObjects' && p.body.max === 1 ? pick('Test Hound')(p, tt) : undefined));
    expect(['Test Elk', 'Test Ox', 'Test Emu', 'Test Hound', 'Test Cat', 'Island'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'battlefield', 'library', 'battlefield', 'hand', 'library']);
  });
});

describe('a vote for permanents', () => {
  const field = (): CardSpec[][] => [[creature('Test Ram', '{1}', 2, 2)], [creature('Test Yak', '{1}', 2, 2)], [creature('Test Asp', '{1}', 1, 1)]];
  const secret = spell('Test Ballot', 'Each player secretly votes for up to one creature, then those votes are revealed. If no creature got votes, each player draws a card. Otherwise, destroy each creature with the most votes or tied for most votes.');
  it('destroys those with the most votes, all of them on a tie, and none got votes is told apart', () => {
    for (const [votes, left, cards] of [[['Test Yak', 'Test Yak', 'Test Asp'], ['Test Ram', 'Test Asp'], 0], [['Test Yak', null, 'Test Asp'], ['Test Ram'], 0], [[null, null, null], ['Test Ram', 'Test Yak', 'Test Asp'], 1]] as const) {
      const t = playTable({ players: 3, hands: [[secret], [], []], battlefield: field(), libraries: [lands(3), lands(3), lands(3)] });
      t.cast(0, 'Test Ballot', ballot(...votes));
      expect([['Test Ram', 'Test Yak', 'Test Asp'].filter((n) => countNamed(t, n) === 1), t.hand(1).length]).toStrictEqual([left, cards]);
    }
  });
  it('in secret: all are asked at once, and nobody is told a vote before the last is in', () => {
    // The same game twice, with another vote by seat 1: until all votes are in, everyone else sees the same.
    const seen = ['Test Yak', 'Test Asp'].map((vote) => {
      const t = playTable({ players: 3, hands: [[secret], [], []], battlefield: field() });
      t.put(0, 'Test Ballot');
      while (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority as Seat);
      expect(waitingOn(t.sc.state).map((w) => w.seat).sort()).toStrictEqual([0, 1, 2]);
      const mine = t.sc.state.pending?.prompts.find((p) => p.seat === 1);
      const { events } = t.d.act(1, { t: 'answer', prompt: mine?.id as string, answer: { k: 'chooseObjects', objs: [t.sc.id(vote)] } });
      expect(events.filter(({ e }) => e.k === 'choice')).toStrictEqual([]);
      const others = [0, 2, null].map((s) => JSON.stringify(viewFor(t.sc.state, t.sc.lib, s as Seat | null)));
      const rest = t.settle(ballot(null, null, null));
      expect(rest.filter(({ e }) => e.k === 'choice')).toHaveLength(3);
      expect(countNamed(t, vote)).toBe(0);
      return others;
    });
    expect(seen[0]).toStrictEqual(seen[1]);
  });
});

describe('words about votes that are not read', () => {
  it('without a vote before them, for an option the vote did not have, or in no stated order', () => {
    for (const text of [
      'Draw a card for each tide vote.',
      'Starting with you, each player votes for tide or ember. Draw a card for each moon vote.',
      'Destroy each creature with the most votes or tied for most votes.',
      'Each player votes for tide or ember. Draw a card for each tide vote.',
      'Starting with you, each player votes for tide or ember, then votes again. Draw a card for each tide vote.',
      'Each player secretly votes for tide or ember. Draw a card for each tide vote.',
    ]) expect(read(text), text).not.toContain('understood');
  });
});

describe('exiled from the top to play for a while', () => {
  it('of each player\'s library, and only those cards', () => {
    const t = playTable({
      players: 3, hands: [[spell('Test Gaze', "Exile the top card of each player's library. Until the end of your next turn, you may play those cards, and mana of any type can be spent to cast those spells.")], [], []],
      libraries: [[basic('Plains')], [creature('Test Yak', '{G}', 2, 2), basic('Island')], [basic('Swamp')]],
    });
    t.cast(0, 'Test Gaze');
    expect(['Plains', 'Test Yak', 'Swamp', 'Island'].map((n) => t.sc.find(n).zone)).toStrictEqual(['exile', 'exile', 'exile', 'library']);
    expect(legalActions(t.sc.state, t.sc.lib, 1).some((h) => h.action.t === 'cast')).toBe(false);
    t.cast(0, 'Test Yak');
    expect([t.sc.find('Test Yak').zone, t.sc.find('Test Yak').controller]).toStrictEqual(['battlefield', 0]);
  });
  it('spells only, of each opponent\'s library', () => {
    const t = playTable({
      players: 3, hands: [[spell('Test Theft', "Exile the top card of each opponent's library. Until end of turn, you may cast spells from among those exiled cards, and you may spend mana as though it were mana of any color to cast those spells.")], [], []],
      libraries: [[basic('Plains')], [creature('Test Yak', '{G}', 2, 2)], [basic('Swamp')]],
    });
    t.cast(0, 'Test Theft');
    const acts = legalActions(t.sc.state, t.sc.lib, 0);
    const offers = (n: string): boolean => acts.some((h) => h.obj === t.sc.id(n));
    expect([offers('Test Yak'), offers('Swamp'), t.sc.find('Plains').zone]).toStrictEqual([true, false, 'library']);
  });
});
