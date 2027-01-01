// More of what the most played cards print that few others do (text/grammar/mostNext.ts, text/sameWordsNext.ts), read from invented text and played.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './index.js';
import { aimAt, countersOf, countNamed, pick, playedWhole, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { findObject, type GameState } from './state.js';
import { compileText } from './text/compile.js';
import { isAutomatic } from './effects.js';

const being = (name: string, pt = '2/2', text = '', type = 'Creature — Bear', cost = '{0}') => readCard(name, type, cost, text, pt);
const spell = (text: string, name = 'Test Spell', cost = '{0}', type = 'Sorcery') => readCard(name, type, cost, text);
const thing = (name: string, text: string, type = 'Artifact', cost = '{0}') => readCard(name, type, cost, text);
const auto = (text: string, isSpell: boolean): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood' && isAutomatic(a));
const byHand = (isSpell: boolean, ...texts: string[]): void => { for (const text of texts) expect(auto(text, isSpell), text).toBe(false); };
const until = (t: PlayTable, at: (s: GameState) => boolean, choose: Chooser = () => undefined): void => {
  for (let i = 0; i < 600 && !(at(t.sc.state) && t.sc.state.zones.stack.length === 0 && t.sc.state.pending === null); i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) { t.settle(choose); continue; }
    t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  }
};
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const named = (t: PlayTable, name: string) => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === name);
const deck = (n: number, tag: string) => Array.from({ length: n }, (_, i) => being(tag + i));

const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);

it('counters taken off several permanents as it enters, and twice as many on it (CR 614.1c, 122.1)', () => {
  const text = 'As ~ enters, remove all counters from any number of artifacts, creatures, and enchantments. ~ enters with X +1/+1 counters on it, where X is twice the number of counters removed this way.';
  const grown = (name: string, n: string, kind = '+1/+1') => being(name, '1/1', `~ enters with ${n} ${kind} counters on it.`);
  const t = playedWhole({ battlefield: [[], []], hands: [[grown('Ape', 'two'), grown('Bat', 'three', 'charge'), grown('Cat', 'four'), being('End', '5/5', text)], []] });
  for (const n of ['Ape', 'Bat', 'Cat']) t.cast(0, n);
  const events = t.cast(0, 'End', (p, x) => { if (p.body.k === 'chooseObjects') expect(x.names(p.body.from)).not.toContain('End'); return pick('Ape', 'Bat')(p, x); });
  expect([countersOf(t, 'Ape'), countersOf(t, 'Bat', 'charge'), countersOf(t, 'Cat'), countersOf(t, 'End')]).toEqual([0, 0, 4, 10]);
  expect(events.some((e) => e.e.k === 'trigger')).toBe(false);
});

it('{X} paid as it resolves for the card targeted: its mana value and nothing else (CR 107.3f)', () => {
  const text = 'When ~ dies, you may pay {X}. If you do, return another target Bear creature card with mana value X from your graveyard to the battlefield.';
  for (const pays of [true, false]) {
    const lands = Array.from({ length: 3 }, (_, i) => thing('Rock' + i, '{T}: Add {C}.'));
    const t = playedWhole({ battlefield: [[being('Ape', '2/2', text), ...lands], []], graveyards: [[being('Old', '3/3', '', 'Creature — Bear', '{3}')], []], hands: [[spell('Destroy target creature.', 'Axe')], []] } as never);
    t.cast(0, 'Axe', (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: pays } : aimAt([x.sc.state.zones.graveyard[0]?.length === 1 ? 'Ape' : 'Old'])(p, x)));
    expect(t.sc.find('Old').zone).toBe(pays ? 'battlefield' : 'graveyard');
    expect(t.asked.find((p) => p.body.k === 'yesNo')?.body).toMatchObject({ text: expect.stringContaining('Pay {3}?') as string });
  }
});

it("the next card a player would draw is exiled for them to play this turn: one draw, theirs alone (CR 614.11)", () => {
  const text = "At the beginning of each opponent's upkeep, the next time they would draw a card this turn, instead they exile the top card of their library. They may play it this turn.";
  const t = playedWhole({ players: 3, battlefield: [[being('Lord', '4/4', text)], [], []], libraries: [deck(6, 'A'), [...deck(6, 'B')], deck(6, 'C')] });
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
  const gone = t.names(t.sc.state.zones.exile);
  expect([gone.length, t.sc.state.zones.hand[1]?.length]).toEqual([1, 0]);
  expect(gone[0]).toMatch(/^B/);
  const top = t.sc.id(gone[0] as string);
  expect(legalActions(t.sc.state, t.sc.lib, 1).some((h) => JSON.stringify(h.action).includes('"' + top + '"'))).toBe(true);
  expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => JSON.stringify(h.action).includes('"' + top + '"'))).toBe(false);
  until(t, (s) => s.turn.active === 2 && s.turn.step === 'main1');
  expect([t.sc.state.zones.exile.length, t.sc.state.zones.hand[2]?.length]).toEqual([2, 0]);
});

it('an opponent makes a pile nobody else sees and one that is shown, of your cards (CR 701.33)', () => {
  const text = 'Choose an opponent. They look at the top four cards of your library and separate them into a face-down pile and a face-up pile. Put one pile into your hand and the other into your graveyard.';
  for (const down of [true, false]) {
    const t = playedWhole({ players: 3, libraries: [[being('P'), being('Q'), being('R'), being('S'), ...deck(3, 'Z')], [], []], hands: [[spell(text)], [], []], battlefield: [[], [], []] });
    const asked: [number, string][] = [];
    t.cast(0, 'Test Spell', (p, x) => {
      asked.push([p.seat, p.title]);
      if (p.body.k === 'choosePlayer') return { k: 'choosePlayer', seat: 2 };
      if (p.body.k === 'chooseObjects') return pick('P')(p, x);
      if (p.body.k !== 'modes') return undefined;
      expect(p.body.texts[0]).toMatch(/face-down pile, one card/);
      expect(p.body.texts[0]).not.toMatch(/\bP\b/);
      expect(p.body.texts[1]).toMatch(/S, R, Q|Q, R, S/);
      return { k: 'modes', modes: [down ? 0 : 1] };
    });
    expect(asked.map((a) => a[0])).toEqual([0, 2, 0]);
    expect(t.names(t.sc.state.zones.hand[0] ?? []).sort()).toEqual(down ? ['P'] : ['Q', 'R', 'S']);
  }
});

it('all but the last six cards of each library go face down where nobody may look (CR 406.3)', () => {
  const text = 'When ~ enters, if it was cast, each player exiles all but the bottom six cards of their library face down.';
  const t = playedWhole({ battlefield: [[], []], hands: [[being('Fiend', '6/6', text)], []], libraries: [deck(9, 'A'), deck(4, 'B')] });
  t.cast(0, 'Fiend');
  expect([t.sc.state.zones.library[0]?.length, t.sc.state.zones.library[1]?.length, t.sc.state.zones.exile.length]).toEqual([6, 4, 3]);
  for (const id of t.sc.state.zones.exile) expect(findObject(t.sc.state, id)?.status.faceDown).toBeTruthy();
});

it('whoever owned what was shuffled away discovers, as much as it cost (CR 701.57a, 608.2h)', () => {
  const text = 'The owner of target artifact or creature with mana value 1 or greater shuffles it into their library. Then that player discovers X, where X is its mana value.';
  const t = playedWhole({ battlefield: [[], [being('Big', '5/5', '', 'Creature — Ox', '{3}')]], hands: [[spell(text)], []], libraries: [deck(3, 'A'), Array.from({ length: 5 }, (_, i) => being('D' + i, '1/1', '', 'Creature — Ox', '{2}'))] });
  const seats: number[] = [];
  t.cast(0, 'Test Spell', (p, x) => { if (p.body.k === 'yesNo') { seats.push(p.seat); return yes(p, x); } return aimAt(['Big'])(p, x); });
  expect(seats).toEqual([1]);
  const there = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
  expect([there.length, there[0]?.controller, t.sc.state.zones.exile.length]).toEqual([1, 1, 0]);
});

it("the bottom card of each opponent's library, face down, for its finder to cast with any color (CR 406.3, 609.4b)", () => {
  const text = "At the beginning of your end step, exile the bottom card of each opponent's library face down. For as long as those cards remain exiled, you may look at them, you may cast permanent spells from among them, and you may spend mana as though it were mana of any color to cast those spells.";
  const t = playedWhole({ battlefield: [[being('Flayer', '5/5', text), thing('Rock', '{T}: Add {C}.')], []], libraries: [deck(6, 'A'), [...deck(5, 'B'), being('Low', '2/2', '', 'Creature — Ox', '{G}')]] });
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
  const [id] = t.sc.state.zones.exile;
  expect(t.names(t.sc.state.zones.exile)).toEqual(['Low']);
  expect(findObject(t.sc.state, id as string)?.status.faceDown).toBeTruthy();
  until(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
  t.cast(0, 'Low');
  expect([t.sc.find('Low').zone, of(t, 'Low').controller]).toEqual(['battlefield', 0]);
});

it('not read where the words leave something open', () => {
  byHand(false, 'The next time a player would draw a card this turn, instead they exile the top card of their library. They may play it this turn.');
  byHand(true, 'The owner of up to two target creatures shuffles it into their library. Then that player discovers X, where X is its mana value.');
});
