// Several target cards told together: "from a single graveyard", "from an opponent's graveyard to their hand"
// (CR 404.2, 601.2c), "one target instant card and one target sorcery card from your graveyard"; and what a
// player targeted by damage has ("the number of cards in that player's hand"), or shows ("each green card in it").
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard, written } from './testing/play.js';
import { basic, creature, sorcery } from './testing/scenario.js';

const reads = (text: string): boolean => written('Test Words', 'Instant', '{1}', text).extra?.every(isAutomatic) ?? false;
const spell = (name: string, text: string) => readCard(name, 'Sorcery', '{G}', text);
const bear = (name: string) => creature(name, '{G}', 2, 2);
/** Answers the target prompt: names for each requirement in order. */
const aim = (...lists: string[][]) => (p: Prompt, t: PlayTable): Answer | undefined =>
  (p.body.k === 'targets' ? { k: 'targets', chosen: lists.map((names) => names.map((n) => ({ obj: t.sc.id(n) }))) } : undefined);

describe('reads', () => {
  it.each([
    'Exile up to three target cards from a single graveyard.',
    'Exile two target creature cards from a single graveyard.',
    "Return two target cards from an opponent's graveyard to their hand.",
    'Return up to one target instant card and up to one target sorcery card from your graveyard to your hand.',
    "~ deals damage to target player equal to the number of cards in that player's hand.",
    'Target opponent reveals their hand. You draw a card for each Forest and green card in it.',
  ])('%s', (text) => expect(reads(text)).toBe(true));
  it.each([
    'Exile up to three target creatures from a single graveyard.',
    'Return target creature to their hand.',
    'Return target creature and target land card from your graveyard to your hand.',
    'You draw a card for each green card in it.',
    'Target player mills two cards. You draw a card for each green card in it.',
  ])('not: %s', (text) => expect(reads(text)).toBe(false));
});

describe('"from a single graveyard"', () => {
  const sweep = spell('Test Sweep', 'Exile up to three target cards from a single graveyard.');
  const pair = spell('Test Pair', 'Exile two target cards from a single graveyard.');
  it('takes cards of one player, and refuses a choice across two', () => {
    const t = playTable({ hands: [[sweep]], graveyards: [[bear('Test Mine')], [bear('Test Theirs'), bear('Test Other')]] });
    expect(() => t.cast(0, 'Test Sweep', aim(['Test Mine', 'Test Theirs']))).toThrow(/one graveyard/);
    const u = playTable({ hands: [[sweep]], graveyards: [[bear('Test Mine')], [bear('Test Theirs'), bear('Test Other')]] });
    u.cast(0, 'Test Sweep', aim(['Test Theirs', 'Test Other']));
    expect(['Test Mine', 'Test Theirs', 'Test Other'].map((n) => u.sc.find(n).zone)).toStrictEqual(['graveyard', 'exile', 'exile']);
  });
  it('is not offered where no one graveyard has enough, and the first suggestion is one that can be chosen', () => {
    const offered = (t: PlayTable): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.obj === t.sc.id('Test Pair'));
    expect(offered(playTable({ hands: [[pair]], graveyards: [[bear('Test Mine')], [bear('Test Theirs')]] }))).toBe(false);
    const t = playTable({ hands: [[pair]], graveyards: [[bear('Test Mine')], [bear('Test Theirs'), bear('Test Other')]] });
    expect(offered(t)).toBe(true);
    t.cast(0, 'Test Pair');
    expect(['Test Mine', 'Test Theirs', 'Test Other'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'exile', 'exile']);
  });
});

it('two cards of an opponent go to the hand of that opponent', () => {
  const back = spell('Test Mercy', "Return two target cards from an opponent's graveyard to their hand.");
  const t = playTable({ hands: [[back]], graveyards: [[], [bear('Test A'), bear('Test B')]] });
  t.cast(0, 'Test Mercy', aim(['Test A', 'Test B']));
  expect([t.names(t.hand(0)), t.names(t.hand(1)).sort()]).toStrictEqual([[], ['Test A', 'Test B']]);
});

it('one instant card and one sorcery card, each chosen as its own target', () => {
  const fetch = spell('Test Fetch', 'Return up to one target instant card and up to one target sorcery card from your graveyard to your hand.');
  const zap = readCard('Test Zap', 'Instant', '{R}', 'You gain 1 life.');
  const t = playTable({ hands: [[fetch]], graveyards: [[zap, sorcery('Test Rite', '{B}'), bear('Test A')]] });
  t.cast(0, 'Test Fetch', aim(['Test Zap'], ['Test Rite']));
  expect([t.names(t.hand(0)).sort(), t.sc.find('Test A').zone]).toStrictEqual([['Test Rite', 'Test Zap'], 'graveyard']);
});

it('damage by the cards in the hand of the player it is aimed at', () => {
  const storm = spell('Test Squall', "~ deals damage to target player equal to the number of cards in that player's hand.");
  const t = playTable({ hands: [[storm, bear('Test Kept')], [bear('Test A'), bear('Test B'), bear('Test C')]] });
  t.cast(0, 'Test Squall', aimAt([1]));
  expect([t.life(0), t.life(1)]).toStrictEqual([40, 37]);
});

it('"for each Forest and green card in it": each card of the hand shown that is either, once', () => {
  const gaze = spell('Test Gaze', 'Target opponent reveals their hand. You draw a card for each Forest and green card in it.');
  const t = playTable({
    hands: [[gaze], [bear('Test A'), basic('Forest', 'Test Wood'), basic('Swamp', 'Test Mire')]],
    libraries: [Array.from({ length: 5 }, (_x, i) => basic('Island', 'Spare ' + i))],
  });
  t.cast(0, 'Test Gaze', aimAt([1]));
  expect(t.hand(0)).toHaveLength(2);
});
