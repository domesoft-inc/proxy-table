// "For each player, choose friend or foe. Each friend ... Each foe ..." (CR 608.2d, 101.4), and what those
// spells have each player do with what is theirs.
import { describe, expect, it } from 'vitest';
import { FRIEND_TITLE } from './promptTitles.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { both, countersOf, countNamed, pick, playedWhole, readCard } from './testing/play.js';
import { placed } from './testing/scenario.js';

const spell = (text: string) => readCard('Test Verdict', 'Sorcery', '{0}', text);
const being = (name: string) => readCard('Test ' + name, 'Creature — Ox', '{1}', '', '2/2');
const relic = readCard('Test Relic', 'Artifact', '{1}', '');
const meadow = readCard('Test Meadow', 'Land', '', '');
const friends = (...seats: number[]): Chooser => (p) => (p.title === FRIEND_TITLE ? { k: 'modes', modes: seats } : undefined);
const FRIEND = 'For each player, choose friend or foe. ';
const said = (text: string): string[] => compileText(text, { isSpell: true }).map(explainAbility);
const conf = (text: string): string[] => compileText(text, { isSpell: true }).map((a) => a.conf);
const hand = (t: PlayTable, seat: 0 | 1 | 2): string[] => t.names([...(t.sc.state.zones.hand[seat] ?? [])]);
const mine = (t: PlayTable, seat: number, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat && t.names([id])[0] === name).length;

describe('reading', () => {
  it('says each half of the friends and of the foes', () => {
    expect(said(FRIEND + 'Each friend draws a card. Each foe loses 2 life. You gain 1 life.')).toEqual(['For each player, choose friend or foe. Each friend draws a card. Each foe loses 2 life. You gain 1 life.']);
  });
  it('leaves a half it cannot read, one that is missing, and one with a target, to the players', () => {
    for (const text of ['Each friend draws a card. Each foe ponders deeply.', 'Each friend draws a card.', 'Each foe loses 2 life. Each friend draws a card.', 'Each friend destroys target creature. Each foe loses 2 life.', 'Each friend draws a card. Each foe gives a friend 2 life.']) {
      expect(conf(FRIEND + text), text).not.toContain('understood');
    }
  });
});

describe('friend or foe', () => {
  it('is said by the controller, of every player; "each player" afterwards is everybody again', () => {
    const t = playedWhole({ players: 3, hands: [[spell(FRIEND + 'Each friend draws two cards. Each foe loses 2 life. Each player gains 1 life.')], [], []], libraries: [[], [meadow, meadow, meadow], []] });
    t.cast(0, 'Test Verdict', friends(1));
    expect(t.asked.filter((p) => p.title === FRIEND_TITLE).map((p) => p.seat)).toEqual([0]);
    expect([0, 1, 2].map((s) => t.life(s as 0))).toEqual([39, 41, 39]);
    expect([0, 1, 2].map((s) => hand(t, s as 0).length)).toEqual([0, 2, 0]);
  });
  it('all friends, or all foes', () => {
    for (const [who, life] of [[[0, 1, 2], [43, 43, 43]], [[], [38, 38, 38]]] as const) {
      const t = playedWhole({ players: 3, hands: [[spell(FRIEND + 'Each friend gains 3 life. Each foe loses 2 life.')], [], []] });
      t.cast(0, 'Test Verdict', friends(...who));
      expect([0, 1, 2].map((s) => t.life(s as 0))).toEqual(life);
    }
  });
  it('a land for each friend, a sacrifice for each foe', () => {
    const t = playedWhole({
      players: 3, hands: [[spell(FRIEND + 'Each friend searches their library for a land card, puts it onto the battlefield tapped, then shuffles. Each foe sacrifices an artifact or enchantment of their choice.')], [], []],
      battlefield: [[relic], [relic], [relic]], libraries: [[meadow], [meadow], [meadow]],
    });
    t.cast(0, 'Test Verdict', both(friends(0, 2), pick('Test Meadow')));
    expect([0, 1, 2].map((s) => mine(t, s, 'Test Meadow'))).toEqual([1, 0, 1]);
    expect([0, 1, 2].map((s) => mine(t, s, 'Test Relic'))).toEqual([1, 0, 1]);
    expect(t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Test Meadow').every((id) => t.sc.state.objects[id]?.status.tapped)).toBe(true);
  });
  it('a creature card back for each friend, a creature lost for each foe', () => {
    const t = playedWhole({
      players: 3, hands: [[spell(FRIEND + 'Each friend returns a creature card from their graveyard to their hand. Each foe sacrifices a creature of their choice.')], [], []],
      battlefield: [[being('Bear')], [being('Bull')], [being('Crab')]], graveyards: [[being('Ghost')], [being('Shade')], []],
    });
    t.cast(0, 'Test Verdict', friends(0));
    expect(hand(t, 0)).toEqual(['Test Ghost']);
    expect(hand(t, 1)).toEqual([]);
    expect(['Test Bear', 'Test Bull', 'Test Crab'].map((n) => countNamed(t, n))).toEqual([1, 0, 0]);
  });
});

describe('what each of them does with what is theirs', () => {
  it('a copy of their own creature, and nothing for a player without one', () => {
    const t = playedWhole({
      players: 3, hands: [[spell(FRIEND + "Each friend creates a token that's a copy of a creature they control. Each foe returns a creature they control to its owner's hand.")], [], []],
      battlefield: [[being('Bear'), being('Boar')], [being('Bull')], []],
    });
    t.cast(0, 'Test Verdict', both(friends(0, 2), pick('Test Boar')));
    expect([mine(t, 0, 'Test Boar'), mine(t, 0, 'Test Bear'), mine(t, 2, 'Test Boar'), t.sc.state.zones.battlefield.length]).toEqual([2, 1, 0, 3]);
    expect(hand(t, 1)).toEqual(['Test Bull']);
  });
  it('counters on all of theirs; all but one of theirs tapped', () => {
    const t = playedWhole({
      players: 3, hands: [[spell(FRIEND + 'Each friend puts a +1/+1 counter on each creature they control. Each foe chooses one untapped creature they control, then taps the rest.')], [], []],
      battlefield: [[being('Bear'), being('Boar')], [being('Bull'), being('Crab'), placed(being('Newt'), { tapped: true })], [placed(being('Mole'), { tapped: true })]],
    });
    t.cast(0, 'Test Verdict', both(friends(0), pick('Test Crab')));
    expect(['Bear', 'Boar', 'Bull', 'Crab', 'Mole'].map((n) => countersOf(t, 'Test ' + n))).toEqual([1, 1, 0, 0, 0]);
    expect(['Bear', 'Boar', 'Bull', 'Crab', 'Newt', 'Mole'].map((n) => t.sc.find('Test ' + n).status.tapped)).toEqual([false, false, true, false, true, true]);
  });
  it('a new hand and one card more, also for an empty hand; damage by the cards in hand', () => {
    const library = Array.from({ length: 5 }, () => meadow);
    const t = playedWhole({
      players: 3, hands: [[spell(FRIEND + 'Each friend discards all cards from their hand, then draws that many cards plus one. ~ deals damage to each foe equal to the number of cards in their hand.'), relic, relic], [], [relic, relic, relic]],
      libraries: [library, library, library],
    });
    t.cast(0, 'Test Verdict', friends(0, 1));
    expect([0, 1, 2].map((s) => hand(t, s as 0).length)).toEqual([3, 1, 3]);
    expect([0, 1, 2].map((s) => t.life(s as 0))).toEqual([40, 40, 37]);
  });
  it('the same of each player, without friends and foes', () => {
    expect(said("Each player creates a token that's a copy of a creature they control.")).toEqual(['For each player, that player chooses a creature they control, then that player creates a token that\'s a copy of it.']);
    expect(conf('Each player puts a +1/+1 counter on each creature an opponent controls.')).not.toContain('understood');
  });
});
