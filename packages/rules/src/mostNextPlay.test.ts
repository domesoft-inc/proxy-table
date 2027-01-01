// More of what the most played cards print that few others do (text/grammar/mostNext.ts, text/sameWordsNext.ts), read from invented text and played.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './index.js';
import { aimAt, both, countersOf, fight, countNamed, pick, playedWhole, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { placed } from './testing/scenario.js';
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

/** On to the next question who attacks. */
const toAttack = (t: PlayTable): void => {
  for (let i = 0; i < 400 && t.sc.state.pending?.prompts[0]?.body.k !== 'attackers'; i++) {
    if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) t.settle(() => undefined);
    else t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  }
};

it('a counter on each of up to one land and up to one creature (CR 601.2c)', () => {
  const text = 'When ~ enters, put a charge counter on each of up to one target land and up to one target creature.';
  for (const land of [true, false]) {
    const t = playedWhole({ battlefield: [[], [thing('Field', '', 'Land'), being('Ape')]], hands: [[being('End', '2/2', text)], []] });
    t.cast(0, 'End', aimAt(land ? ['Field'] : [], ['Ape']));
    expect([countersOf(t, 'Field', 'charge'), countersOf(t, 'Ape', 'charge')]).toEqual([land ? 1 : 0, 1]);
  }
});

it('when one creature attacks, all that player controls that can do (CR 508.1d)', () => {
  const law = thing('Law', 'If a creature an opponent controls attacks, all creatures that opponent controls attack if able.', 'Enchantment');
  const table = (seat: 0 | 1) => playedWhole({ battlefield: seat === 1 ? [[being('Ape'), being('Bat'), being('Wall', '0/4', 'Defender')], [law]] : [[law, being('Ape'), being('Bat')], []] });
  expect(() => fight(table(1), [['Ape', 1]])).toThrow(/Bat attacks as well/);
  const both2 = table(1);
  fight(both2, [['Ape', 1], ['Bat', 1]]);
  expect(both2.sc.state.players[1]?.life).toBe(36);
  const none = table(1);
  fight(none, []);
  expect(none.sc.state.players[1]?.life).toBe(40);
  expect(both2.asked.find((p) => p.body.k === 'attackers')?.body).toMatchObject({ must: [], together: true });
  const own = table(0);
  fight(own, [['Ape', 1]]);
  expect(own.sc.state.players[1]?.life).toBe(38);
});

it('creatures that cannot attack one kind of planeswalker of yours, but can attack you and the others (CR 508.1c)', () => {
  const text = "Creatures target player controls can't attack Elves you control this turn.";
  const walker = (name: string, sort: string) => placed(written(name, 'Legendary Planeswalker — ' + sort, '{0}', '', { loyalty: '4' }), { counters: { loyalty: 4 } });
  const t = playedWhole({ battlefield: [[being('Ape')], [walker('Ela', 'Elf'), walker('Oda', 'Ox')]], hands: [[], [spell(text, 'Hush', '{0}', 'Instant')]] });
  t.d.act(0, { t: 'pass' });
  t.cast(1, 'Hush', aimAt([0]));
  toAttack(t);
  const b = t.sc.state.pending?.prompts[0]?.body;
  if (b?.k !== 'attackers') throw new Error('no attack');
  expect(b.options[0]?.targets).toEqual(expect.arrayContaining([{ player: 1 }, { obj: t.sc.id('Oda') }]));
  expect(JSON.stringify(b.options[0]?.targets)).not.toContain('"' + t.sc.id('Ela') + '"');
});

it('an Aura that leaves for another creature as its own is sacrificed: nothing more without one (CR 608.2c, 701.3)', () => {
  const aura = written('Rage', 'Enchantment — Aura', '{0}', 'Enchant creature you control\nWhen enchanted creature deals combat damage to a player, sacrifice it and attach ~ to a creature you control. If you do, untap all creatures you control and after this phase, there is an additional combat phase.', {});
  for (const more of [true, false]) {
    const t = playedWhole({ battlefield: [[being('Ape'), ...(more ? [being('Bat')] : [])], []], hands: [[aura], []] });
    t.cast(0, 'Rage', aimAt(['Ape']));
    let n = 0;
    for (let i = 0; i < 300 && t.sc.state.turn.step !== 'main2'; i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (p?.body.k === 'attackers') { n++; t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: n === 1 ? p.body.options.map((o) => ({ id: o.id, target: { player: 1 } })) : [] } }); } else if (p || t.sc.state.zones.stack.length > 0) t.settle(() => undefined);
      else t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
    }
    expect([n, t.sc.find('Ape').zone, t.sc.find('Rage').zone]).toEqual([more ? 2 : 1, 'graveyard', more ? 'battlefield' : 'graveyard']);
    if (more) expect(t.sc.find('Bat').status.tapped).toBeFalsy();
  }
});

it('one permanent of each opponent, and chance destroys one of them (CR 608.2d)', () => {
  const t = playedWhole({ players: 3, hands: [[being('Gun', '2/2', 'When ~ enters, for each opponent, choose a nonland permanent that player controls. Destroy one of them chosen at random.')], [], []], battlefield: [[], [being('Ape'), being('Bat')], [being('Cat')]] });
  t.cast(0, 'Gun', (p, x) => (p.body.k === 'chooseObjects' ? pick(x.names(p.body.from).includes('Ape') ? 'Ape' : 'Cat')(p, x) : undefined));
  expect(t.sc.find('Bat').zone).toBe('battlefield');
  expect(['Ape', 'Cat'].map((n) => t.sc.find(n).zone).sort()).toEqual(['battlefield', 'graveyard']);
});

it('given away, and a card for it only if they have it (CR 608.2c)', () => {
  const t = playedWhole({ battlefield: [[thing('Shop', '{T}: Target opponent gains control of another target permanent you control. If they do, you draw a card.'), being('Ape')], []], libraries: [deck(3, 'A'), deck(3, 'B')] });
  t.activate(0, 'Shop', 0, aimAt([1], ['Ape']));
  expect([of(t, 'Ape').controller, t.sc.state.zones.hand[0]?.length]).toEqual([1, 1]);
  byHand(true, 'Target opponent gains control of up to two target permanents you control. If they do, you draw a card.');
});

it('lands from the top of the library of whoever was hit, to play while they are in exile (CR 406.1, 611.2a)', () => {
  const t = playedWhole({ battlefield: [[being('Ape', '2/2', 'Whenever ~ deals combat damage to a player, that player exiles that many cards from the top of their library. You may play lands from among those cards for as long as they remain exiled.')], []], libraries: [deck(9, 'A'), [thing('Field', '', 'Land'), being('B'), ...deck(5, 'C')]] });
  fight(t, [['Ape', 1]]);
  expect(t.names(t.sc.state.zones.exile).sort()).toEqual(['B', 'Field']);
  const can = (name: string) => legalActions(t.sc.state, t.sc.lib, 0).some((h) => JSON.stringify(h.action).includes('"' + t.sc.id(name) + '"'));
  expect([can('Field'), can('B')]).toEqual([true, false]);
  until(t, (s) => s.turn.active === 0 && s.turn.number > 2 && s.turn.step === 'main1');
  expect([can('Field'), can('B')]).toEqual([true, false]);
});

it('the top card to play this turn, for nothing if it is of one kind (CR 118.9)', () => {
  const text = 'Exile the top card of your library. You may play that card this turn. You may cast Equipment spells this way without paying their mana costs.';
  for (const kind of ['Artifact — Equipment', 'Artifact']) {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell(text)], []], libraries: [[thing('Top', '', kind, '{7}'), ...deck(3, 'A')], []] });
    t.cast(0, 'Test Spell');
    const said: string[] = [];
    t.put(0, 'Top', (p) => { said.push(JSON.stringify(p.body)); return undefined; });
    expect(said.join().includes('without paying')).toBe(kind !== 'Artifact');
  }
});

it('each may put a land onto the battlefield, all together, and each opponent who did not draws (CR 101.4, 608.2e)', () => {
  const field = (n: string) => thing(n, '', 'Land');
  const t = playedWhole({ players: 4, battlefield: [[], [], [], []], hands: [[spell('Each player may put a land card from their hand onto the battlefield, then each opponent who didn\'t draws a card.'), field('L0')], [field('L1')], [field('L2')], [being('Ape')]], libraries: [deck(3, 'A'), deck(3, 'B'), deck(3, 'C'), deck(3, 'D')] });
  t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat !== 2 } : undefined));
  expect(['L0', 'L1', 'L2'].map((n) => t.sc.find(n).zone)).toEqual(['battlefield', 'battlefield', 'hand']);
  expect([0, 1, 2, 3].map((s) => t.sc.state.zones.hand[s]?.length)).toEqual([0, 0, 2, 2]);
  expect(of(t, 'L1').controller).toBe(1);
});

it('goaded for as long as the enchantment is there, whoever controls it, and no longer (CR 611.2b, 701.38)', () => {
  const t = playedWhole({ players: 3, libraries: [deck(5, 'A'), deck(5, 'B'), deck(5, 'C')], battlefield: [[], [being('Ape')], []], hands: [[thing('Hunt', 'When ~ enters, suspect target creature an opponent controls. As long as ~ remains on the battlefield, that creature is also goaded.', 'Enchantment'), spell('Destroy target enchantment.', 'Axe')], [], []] });
  t.cast(0, 'Hunt', aimAt(['Ape']));
  toAttack(t);
  expect([t.sc.state.turn.active, t.sc.state.pending?.prompts[0]?.body]).toMatchObject([1, { must: [t.sc.id('Ape')] }]);
  const later = playedWhole({ players: 3, libraries: [deck(5, 'A'), deck(5, 'B'), deck(5, 'C')], battlefield: [[], [being('Ape')], []], hands: [[thing('Hunt', 'When ~ enters, suspect target creature an opponent controls. As long as ~ remains on the battlefield, that creature is also goaded.', 'Enchantment'), spell('Destroy target enchantment.', 'Axe')], [], []] });
  later.cast(0, 'Hunt', aimAt(['Ape']));
  later.cast(0, 'Axe', aimAt(['Hunt']));
  toAttack(later);
  expect([later.sc.state.turn.active, later.sc.state.pending?.prompts[0]?.body]).toMatchObject([1, { must: [] }]);
});

it('only once two players have lost the game, all goaded or suspected creatures are taken (CR 104.3)', () => {
  const text = 'At the beginning of combat on your turn, if two or more players have lost the game, gain control of all goaded and/or suspected creatures until end of turn. Untap them. They gain haste until end of turn.';
  for (const out of [1, 2]) {
    const t = playedWhole({ players: 4, battlefield: [[thing('Hunt', text, 'Enchantment')], [being('Ape'), being('Bat')], [], []], hands: [[spell('Suspect target creature.', 'Hint')], [], [], []] });
    t.cast(0, 'Hint', aimAt(['Ape']));
    for (let s = 0; s < out; s++) t.d.act(2 + s, { t: 'concede' });
    until(t, (s) => s.turn.step === 'beginCombat' && s.zones.stack.length === 0);
    expect([of(t, 'Ape').controller, of(t, 'Bat').controller]).toEqual([out === 2 ? 0 : 1, 1]);
  }
});

it('from the hand or the graveyard, no more than your lands (CR 202.3)', () => {
  const text = 'You may put a creature card with mana value less than or equal to the number of lands you control onto the battlefield from your hand or graveyard with two +1/+1 counters on it.';
  const field = (n: string) => thing(n, '', 'Land');
  const t = playedWhole({ battlefield: [[field('L1'), field('L2')], []], hands: [[spell(text), being('Big', '5/5', '', 'Creature — Ox', '{3}')], []], graveyards: [[being('Low', '1/1', '', 'Creature — Ox', '{2}')], []] } as never);
  t.cast(0, 'Test Spell', (p, x) => { if (p.body.k === 'chooseObjects') expect(x.names(p.body.from)).toEqual(['Low']); return both(yes, pick('Low'))(p, x); });
  expect([t.sc.find('Low').zone, countersOf(t, 'Low'), t.sc.find('Big').zone]).toEqual(['battlefield', 2, 'hand']);
});

it('rad counters mill, take life and go, for their player alone, as the precombat main phase begins (CR 729.1)', () => {
  const field = (n: string) => thing(n, '', 'Land');
  const gives = spell('Each player gets two rad counters.');
  const own = spell('Each player gets three rad counters.', 'Glow');
  for (const heals of [false, true]) {
    const t = playedWhole({ battlefield: [heals ? [being('Ox', '2/2', 'You gain life rather than lose life from radiation.')] : [], [being('Ape')]], hands: [[gives, own], []],
      libraries: [[field('F1'), being('A1'), being('A2'), field('F2'), being('A3'), ...deck(9, 'Z')], deck(20, 'B')] });
    t.cast(0, 'Glow');
    expect(t.sc.state.players[0]?.counters.rad).toBe(3);
    until(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
    // Three cards, none of them a land: the other player's ability, and only theirs.
    expect([t.sc.state.players[1]?.life, t.sc.state.players[1]?.counters.rad ?? 0, t.sc.state.zones.graveyard[1]?.length]).toEqual([37, 0, 3]);
    expect([t.sc.state.players[0]?.life, t.sc.state.players[0]?.counters.rad]).toEqual([40, 3]);
    until(t, (s) => s.turn.active === 0 && s.turn.number > 2 && s.turn.step === 'main1');
    // The first card was drawn: two creatures and a land are milled.
    expect(t.names(t.sc.state.zones.graveyard[0] ?? []).filter((n) => n !== 'Glow').sort()).toEqual(['A1', 'A2', 'F2']);
    expect([t.sc.state.players[0]?.life, t.sc.state.players[0]?.counters.rad]).toEqual([heals ? 42 : 38, 1]);
  }
});

it('damage kept off by its counters, and a rad counter for each that really went (CR 615.5, 729.1)', () => {
  const text = '~ enters with three +1/+1 counters on it.\nIf damage would be dealt to ~ while it has a +1/+1 counter on it, prevent that damage, remove that many +1/+1 counters from it, then give each player a rad counter for each +1/+1 counter removed this way.';
  const t = playedWhole({ battlefield: [[], []], hands: [[being('Swarm', '0/1', text), spell('~ deals 2 damage to target creature.', 'Zap'), spell('~ deals 4 damage to target creature.', 'Bolt')], []] });
  t.cast(0, 'Swarm');
  t.cast(0, 'Zap', aimAt(['Swarm']));
  expect([countersOf(t, 'Swarm'), t.sc.state.players.map((p) => p.counters.rad)]).toEqual([1, [2, 2]]);
  t.cast(0, 'Bolt', aimAt(['Swarm']));
  expect([t.sc.find('Swarm').zone, countersOf(t, 'Swarm'), t.sc.state.players.map((p) => p.counters.rad)]).toEqual(['battlefield', 0, [3, 3]]);
});

it('as many counters as a mana ability made mana, once a turn (CR 605.3b)', () => {
  const text = 'Each creature you control has "Whenever a mana ability of this creature resolves, put a number of +1/+1 counters on it equal to the amount of mana this creature produced. This ability triggers only once each turn."';
  const t = playedWhole({ battlefield: [[thing('Song', text, 'Enchantment'), being('Elf', '1/1', '{T}: Add {G}{G}.\n{0}: Add {G}.'), thing('Rock', '{T}: Add {C}.')], []] });
  const taps = t.sc.find('Elf').id;
  const act = (id: string, k: number) => { const h = legalActions(t.sc.state, t.sc.lib, 0).filter((x) => x.action.t === 'manaAbility' && JSON.stringify(x.action).includes('"' + id + '"'))[k]; if (h) t.d.act(0, h.action); else throw new Error(JSON.stringify(legalActions(t.sc.state, t.sc.lib, 0).map((x) => x.action))); t.settle(() => undefined); };
  act(t.sc.id('Rock'), 0);
  expect(countersOf(t, 'Elf')).toBe(0);
  act(taps, 0);
  expect(countersOf(t, 'Elf')).toBe(2);
  act(taps, 0);
  expect(countersOf(t, 'Elf')).toBe(2);
});

it('exchanged for a spell, which may aim elsewhere; not when the exchange could not be made (CR 701.12, 115.7)', () => {
  const text = 'Whenever an opponent casts a spell, you may exchange control of ~ and that spell. If you do, you may choose new targets for the spell.';
  for (const gone of [false, true]) {
    const t = playedWhole({ battlefield: [[being('Ape')], [being('Beast', '3/3', text), being('Bat')]], hands: [[spell('Destroy target creature.', 'Axe')], [spell('Sacrifice a creature.', 'Feast', '{0}', 'Instant')]] });
    let fed = false;
    const choose: Chooser = (p, x) => {
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
      if (p.title.includes('target') || p.body.k === 'targets') return aimAt(['Ape'])(p, x);
      return undefined;
    };
    t.put(0, 'Axe', aimAt(['Bat']));
    if (gone && !fed) { fed = true; t.d.act(0, { t: 'pass' }); t.put(1, 'Feast'); }
    until(t, (s) => s.zones.stack.length === 0, (p, x) => (p.body.k === 'chooseObjects' && gone ? pick('Beast')(p, x) : choose(p, x)));
    if (gone) expect([t.sc.find('Bat').zone, t.sc.find('Ape').zone]).toEqual(['graveyard', 'battlefield']);
    else expect([of(t, 'Beast').controller, t.sc.find('Ape').zone, t.sc.find('Bat').zone]).toEqual([0, 'graveyard', 'battlefield']);
  }
});

it("the next spell of the player who got the mana has cascade, and no other player's (CR 611.2c)", () => {
  const text = '{T}: Target player adds two mana of any one color. The next spell they cast this turn has cascade.';
  const t = playedWhole({ battlefield: [[thing('Box', text)], []], hands: [[being('Mine', '1/1', '', 'Creature — Ox', '{2}')], [spell('You gain 1 life.', 'Nap', '{2}', 'Instant'), spell('You gain 2 life.', 'Doze', '{2}', 'Instant')]], libraries: [deck(4, 'A'), deck(4, 'B')] });
  t.activate(0, 'Box', 0, aimAt([1]));
  t.cast(0, 'Mine');
  expect(t.sc.state.zones.exile.length + t.sc.state.zones.battlefield.length).toBe(2);
  t.d.act(0, { t: 'pass' });
  t.cast(1, 'Nap', yes);
  expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.controller === 1).length).toBe(1);
});

it('split second for a spell paid with the mana of an artifact (CR 702.61, 106.4)', () => {
  const text = 'Each spell you cast has split second if mana from an artifact was spent to cast it.';
  for (const kind of ['Artifact', 'Land']) {
    const t = playedWhole({ battlefield: [[being('Lord', '2/2', text), thing('Rock', '{T}: Add {C}.', kind)], []], hands: [[spell('You gain 1 life.', 'Nap', '{1}')], [spell('You gain 2 life.', 'Doze', '{0}', 'Instant')]], pools: ['', ''] });
    const tap = legalActions(t.sc.state, t.sc.lib, 0).find((x) => x.action.t === 'manaAbility');
    if (tap) t.d.act(0, tap.action);
    t.put(0, 'Nap');
    expect([kind, chars(t.sc.state, t.sc.lib, t.sc.state.zones.stack[0] as string).keywords.includes('splitSecond')]).toEqual([kind, kind === 'Artifact']);
  }
});

it('lands of different names in exile, and chance puts one of them onto the battlefield each turn (CR 607.2a)', () => {
  const text = 'When ~ enters, search your library for up to five land cards that have different names, exile them, then shuffle.\nAt the beginning of your end step, choose a card at random exiled with ~ and put it onto the battlefield tapped.';
  const field = (n: string) => thing(n, '', 'Land');
  const t = playedWhole({ battlefield: [[], []], hands: [[thing('Way', text, 'Enchantment')], []], libraries: [[field('L1'), field('L2'), field('L2'), ...deck(5, 'A')], deck(5, 'B')] });
  t.cast(0, 'Way', (p, x) => (p.body.k === 'chooseObjects' ? pick('L1', 'L2')(p, x) : undefined));
  expect(t.names(t.sc.state.zones.exile).sort()).toEqual(['L1', 'L2']);
  until(t, (s) => s.turn.active === 1);
  expect([t.sc.state.zones.exile.length, countNamed(t, 'L1') + countNamed(t, 'L2')]).toEqual([1, 1]);
});

it('life for each card they own in exile with such a counter, and no other (CR 122.1)', () => {
  const t = playedWhole({ battlefield: [[being('Knave', '2/2', 'If a creature an opponent controls would die, instead exile it and put a hit counter on it.\nWhenever ~ attacks, defending player loses 1 life for each card they own in exile with a hit counter on it.')], [being('Ape'), being('Bat'), being('Cat')]],
    hands: [[spell('Destroy target creature.', 'Axe'), spell('Destroy target creature.', 'Saw'), spell('Exile target creature.', 'Void')], []] });
  t.cast(0, 'Axe', aimAt(['Ape']));
  t.cast(0, 'Saw', aimAt(['Bat']));
  t.cast(0, 'Void', aimAt(['Cat']));
  fight(t, [['Knave', 1]]);
  expect(t.sc.state.players[1]?.life).toBe(40 - 2 - 2);
});

it('a die that beats the damage dealt doubles the counters (CR 706.2)', () => {
  const text = 'Whenever equipped creature deals combat damage, roll a d12. If the result is greater than the damage dealt or the result is 12, double the number of +1/+1 counters on that creature.\nEquip {0}';
  for (const big of [false, true]) {
    const t = playedWhole({ battlefield: [[thing('Blade', text, 'Artifact — Equipment'), being('Ape', big ? '19/19' : '0/1')], []], hands: [[spell('Put a +1/+1 counter on target creature.', 'Hone')], []] });
    t.activate(0, 'Blade', 2, aimAt(['Ape']));
    t.cast(0, 'Hone', aimAt(['Ape']));
    const rolled = fight(t, [['Ape', 1]]).flatMap((e) => (e.e.k === 'random' || JSON.stringify(e.e).includes('roll') ? [JSON.stringify(e.e)] : []));
    const n = Number(/"(?:result|n|value)":(\d+)/.exec(rolled.join())?.[1] ?? NaN);
    expect(countersOf(t, 'Ape'), rolled.join()).toBe(big ? (n === 12 ? 2 : 1) : n > 1 ? 2 : 1);
  }
});

it('played from under there only while you control one of a kind (CR 611.2a)', () => {
  const text = 'Look at the top two cards of your library and exile them face down. For as long as they remain exiled, you may play them if you control a Wizard.';
  const t = playedWhole({ battlefield: [[], []], hands: [[spell(text), being('Mage', '1/1', '', 'Creature — Wizard'), spell('Destroy target creature.', 'Axe')], []], libraries: [deck(5, 'A'), []] });
  t.cast(0, 'Test Spell');
  const id = t.sc.state.zones.exile[0] as string;
  const can = (): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => JSON.stringify(h.action).includes('"' + id + '"'));
  expect([t.sc.state.zones.exile.length, can()]).toEqual([2, false]);
  t.cast(0, 'Mage');
  expect(can()).toBe(true);
  t.cast(0, 'Axe', aimAt(['Mage']));
  expect(can()).toBe(false);
});

it('attacks a player who controls enough lands, and brings another along against that player (CR 508.4)', () => {
  const text = 'Whenever ~ attacks a player who controls three or more lands, look at the top two cards of your library. You may put a creature card from among them onto the battlefield tapped and attacking that player. Put the rest on the bottom of your library in a random order.';
  const field = (n: string) => thing(n, '', 'Land');
  for (const whom of [1, 2]) {
    const t = playedWhole({ players: 3, battlefield: [[being('Cub', '2/2', text), field('L0'), field('L9'), field('L8')], [field('L1'), field('L2'), field('L3')], [field('L4'), field('L5')]], libraries: [[being('Ape', '5/5'), ...deck(4, 'A')], deck(4, 'B'), deck(4, 'C')] });
    fight(t, [['Cub', whom]], [], pick('Ape'));
    expect([whom, t.sc.state.players[1]?.life, t.sc.state.players[2]?.life]).toEqual(whom === 1 ? [1, 40 - 7, 40] : [2, 40, 40 - 2]);
  }
});

it('crewed for the first time each turn, by exactly two creatures (CR 702.122)', () => {
  const text = 'Trample\nWhenever ~ becomes crewed for the first time each turn, if it was crewed by exactly two creatures, it gains "Whenever ~ deals combat damage to a player, draw two cards" until end of turn.\nCrew 2';
  for (const first of [['Ape', 'Bat'], ['Big']]) {
    const t = playedWhole({ battlefield: [[readCard('Cart', 'Artifact — Vehicle', '{0}', text, '3/3'), being('Ape', '1/1'), being('Bat', '1/1'), being('Big', '3/3'), being('Cat', '1/1'), being('Dog', '1/1')], []], libraries: [deck(6, 'A'), deck(6, 'B')] });
    const crew = (names: string[]): void => {
      const hint = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && JSON.stringify(h.action).includes('"' + t.sc.id('Cart') + '"'));
      t.d.act(0, hint?.action as never);
      t.settle(pick(...names));
    };
    crew(first);
    crew(['Cat', 'Dog']);   // the second time this turn: whoever crews it
    fight(t, [['Cart', 1]]);
    expect([first.length, t.sc.state.zones.hand[0]?.length]).toEqual([first.length, first.length === 2 ? 2 : 0]);
  }
});

it('reveals a face-down permanent to everyone and turns up what is a creature card (CR 701.20a, 708.2)', () => {
  const text = '{0}: Reveal target face-down permanent. If it\'s a creature card, you may turn it face up.';
  for (const creature of [true, false]) {
    const t = playedWhole({ battlefield: [[thing('Lamp', text)], []], hands: [[spell('Manifest the top card of your library.')], []], libraries: [[creature ? being('Ape', '4/4') : thing('Cup', '')], []] });
    t.cast(0, 'Test Spell');
    const id = t.sc.state.zones.battlefield[1] as string;
    t.activate(0, 'Lamp', 0, (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    const o = findObject(t.sc.state, id);
    expect([creature, o?.status.faceDown, o?.revealedTo]).toEqual([creature, !creature, 'all']);
  }
});

it('one of them to the hand, then any number of lands out of the others (CR 608.2c)', () => {
  const text = 'Whenever one or more Birds you control attack, look at that many cards from the top of your library. You may put one of them into your hand. Then put any number of land cards from among them onto the battlefield tapped and the rest into your graveyard.';
  const field = (n: string) => thing(n, '', 'Land');
  const bird = (n: string, more = '') => being(n, '1/1', more, 'Creature — Bird');
  for (const takes of [true, false]) {
    const t = playedWhole({ battlefield: [[bird('Lark', text), bird('Wren'), bird('Crow')], []], libraries: [[being('Ape'), field('L1'), field('L2'), field('L3')], deck(3, 'B')] });
    fight(t, [['Lark', 1], ['Wren', 1], ['Crow', 1]], [], (p, x) => (p.body.k !== 'chooseObjects' ? undefined : x.names(p.body.from).includes('Ape') ? (takes ? pick('Ape')(p, x) : { k: 'chooseObjects', objs: [] }) : pick('L1')(p, x)));
    expect([takes, t.names(t.sc.state.zones.hand[0] ?? []), t.names(t.sc.state.zones.graveyard[0] ?? []).sort(), countNamed(t, 'L1'), t.names(t.sc.state.zones.library[0] ?? [])])
      .toEqual([takes, takes ? ['Ape'] : [], takes ? ['L2'] : ['Ape', 'L2'], 1, ['L3']]);
  }
});

it('a counter off each of any number of them, and that many cards to play (CR 122.1)', () => {
  const text = 'Remove a charge counter from each of any number of permanents you control. Exile that many cards from the top of your library. You may play them this turn.';
  const grown = (n: string) => thing(n, '~ enters with two charge counters on it.');
  const t = playedWhole({ battlefield: [[], []], hands: [[grown('Cup'), grown('Jar'), grown('Urn'), spell(text)], []], libraries: [deck(5, 'A'), []] });
  for (const n of ['Cup', 'Jar', 'Urn']) t.cast(0, n);
  t.cast(0, 'Test Spell', pick('Cup', 'Urn'));
  expect([countersOf(t, 'Cup', 'charge'), countersOf(t, 'Jar', 'charge'), countersOf(t, 'Urn', 'charge'), t.sc.state.zones.exile.length]).toEqual([1, 2, 1, 2]);
  const id = t.sc.state.zones.exile[1] as string;
  expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => JSON.stringify(h.action).includes('"' + id + '"'))).toBe(true);
});

it('revealed for mana of its own colours if its cost has enough coloured symbols, and into the hand either way (CR 107.4, 105.2)', () => {
  const text = "Look at the top card of your library. You may reveal that card if it has three or more colored mana symbols in its mana cost. If you do, add three mana in any combination of its colors and put it into your hand. If you don't reveal it, put it into your hand.";
  for (const [cost, shows] of [['{1}{G}{G}{W}', true], ['{1}{G}{G}{W}', false], ['{4}{G}{W}', true]] as const) {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell(text)], []], libraries: [[being('Ape', '4/4', '', 'Creature — Ape', cost)], []], pools: ['', ''] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: shows } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : undefined));
    const pool = (t.sc.state.players[0]?.pool ?? []).map((m) => m.type).sort().join('');
    expect([cost, shows, t.names(t.sc.state.zones.hand[0] ?? []), pool]).toEqual([cost, shows, ['Ape'], cost === '{4}{G}{W}' || !shows ? '' : 'GGW']);
    expect(t.asked.some((p) => p.body.k === 'yesNo')).toBe(cost !== '{4}{G}{W}');
  }
});

it('any number of lands and legendary permanents small enough, among X cards (CR 107.3)', () => {
  const t = playedWhole({ battlefield: [[], []], hands: [[spell('Look at the top X cards of your library. You may put any number of land and/or legendary permanent cards with mana value X or less from among them onto the battlefield. Put the rest into your graveyard.', 'Vow', '{X}')], []],
    libraries: [[thing('L1', '', 'Land'), being('Hero', '2/2', '', 'Legendary Creature — Bear', '{3}'), being('Giant', '9/9', '', 'Legendary Creature — Bear', '{5}'), being('Ape', '2/2', '', 'Creature — Ape', '{1}'), being('Last')], []], pools: ['CCCC', ''] });
  t.cast(0, 'Vow', (p, x) => { if (p.body.k === 'chooseObjects') expect(x.names(p.body.from).filter((n) => n === 'Giant' || n === 'Ape')).toEqual([]); return p.body.k === 'x' ? { k: 'x', x: 4 } : pick('L1', 'Hero')(p, x); });
  expect([countNamed(t, 'L1'), countNamed(t, 'Hero'), t.names(t.sc.state.zones.graveyard[0] ?? []).includes('Giant'), t.names(t.sc.state.zones.library[0] ?? [])]).toEqual([1, 1, true, ['Last']]);
});

it('a creature out of the hand of the player attacked, against them or their planeswalker, and back at the end (CR 508.4)', () => {
  const text = "Whenever ~ attacks, look at defending player's hand. You may put a creature card from it onto the battlefield under your control tapped and attacking that player or a planeswalker they control. Return that creature to its owner's hand at the beginning of the next end step.";
  const walker = placed(written('Ela', 'Legendary Planeswalker — Elf', '{0}', '', { loyalty: '9' }), { counters: { loyalty: 9 } });
  for (const at of ['player', 'walker']) {
    const t = playedWhole({ players: 3, battlefield: [[being('Lure', '1/1', text)], [walker], []], hands: [[], [being('Ape', '5/5')], []], libraries: [deck(4, 'A'), deck(4, 'B'), deck(4, 'C')] });
    const offered: string[] = [];
    fight(t, [['Lure', 1]], [], (p, x) => {
      if (p.body.k !== 'chooseObjects' || !x.names(p.body.from).includes('Ape')) return undefined;
      if (p.body.text.includes('attack')) { offered.push(p.body.text); return at === 'walker' ? pick('Ape')(p, x) : { k: 'chooseObjects', objs: [] }; }
      return pick('Ape')(p, x);
    });
    expect([at, t.sc.state.players[1]?.life, countersOf(t, 'Ela', 'loyalty'), offered.length]).toEqual(at === 'player' ? [at, 40 - 6, 9, 1] : [at, 39, 4, 1]);
    until(t, (s) => s.turn.active === 1);
    expect(t.names(t.sc.state.zones.hand[1] ?? [])).toContain('Ape');
  }
});

it('until so many cards turn up, as many as were sacrificed, or as a count says (CR 701.20a)', () => {
  const field = (n: string) => thing(n, '', 'Land');
  const dead = (n: string) => being(n, '1/1', '', 'Creature — Zombie');
  const rise = spell('Sacrifice X Zombies, then reveal cards from the top of your library until you reveal a number of Zombie creature cards equal to the number of Zombies sacrificed this way. Put those cards onto the battlefield and the rest on the bottom of your library in a random order.', 'Rise', '{X}');
  const t = playedWhole({ battlefield: [[dead('Old'), dead('Elder')], []], hands: [[rise], []], libraries: [[dead('Z1'), field('L1'), dead('Z2'), dead('Z3')], []], pools: ['CCC', ''] });
  t.cast(0, 'Rise', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));   // only two are there to sacrifice
  expect([t.names(t.sc.state.zones.battlefield).sort(), t.names(t.sc.state.zones.library[0] ?? []).sort()]).toEqual([['Z1', 'Z2'], ['L1', 'Z3']]);

  const south = spell('You gain 1 life. Then reveal cards from the top of your library until you reveal X land cards, where X is the number of creatures you control. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order.', 'South');
  const u = playedWhole({ battlefield: [[being('Ape'), being('Bat')], []], hands: [[south], []], libraries: [[field('L1'), being('Cat'), field('L2'), field('L3')], []] });
  u.cast(0, 'South');
  expect([countNamed(u, 'L1'), countNamed(u, 'L2'), countNamed(u, 'L3'), u.sc.state.players[0]?.life]).toEqual([1, 1, 0, 41]);

  const out = spell('Exile cards from the top of your library until you exile X permanent cards, where X is the number of creatures you control. Put those permanent cards onto the battlefield.', 'Out');
  const v = playedWhole({ battlefield: [[being('Ape'), being('Bat')], []], hands: [[out], []], libraries: [[field('L1'), spell('You gain 1 life.', 'Nap'), being('Cat'), field('L3')], []] });
  v.cast(0, 'Out');
  expect([countNamed(v, 'L1'), countNamed(v, 'Cat'), v.names(v.sc.state.zones.exile), v.names(v.sc.state.zones.library[0] ?? [])]).toEqual([1, 1, ['Nap'], ['L3']]);
});

it('each player may play the card of their own that was exiled, until your next end step (CR 611.2a)', () => {
  const text = 'At the beginning of your end step, each player exiles the top card of their library. Until your next end step, each player may play the card they exiled this way.';
  const t = playedWhole({ battlefield: [[being('Chef', '2/2', text)], []], libraries: [deck(6, 'A'), deck(6, 'B')] });
  const can = (seat: 0 | 1, name: string): boolean => legalActions(t.sc.state, t.sc.lib, seat).some((h) => JSON.stringify(h.action).includes('"' + t.sc.id(name) + '"'));
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
  const [mine, theirs] = ['A', 'B'].map((x) => t.names(t.sc.state.zones.exile).find((n) => n.startsWith(x)) as string) as [string, string];
  t.d.act(1, { t: 'pass' });
  expect(can(0, theirs)).toBe(false);
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main2');
  expect([can(1, theirs), can(1, mine)]).toEqual([true, false]);
  until(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
  expect([can(0, mine), can(0, theirs)]).toEqual([true, false]);
  until(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
  expect(can(1, theirs)).toBe(false);
});

it('as many cards as what was sacrificed cost (CR 608.2h)', () => {
  const text = "At the beginning of your end step, you may sacrifice a creature. If you do, look at the top X cards of your library, where X is that creature's mana value. You may put a creature card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.";
  const t = playedWhole({ battlefield: [[thing('Works', text, 'Enchantment'), being('Ape', '2/2', '', 'Creature — Ape', '{2}')], []], libraries: [[thing('Cup', ''), being('Big', '8/8'), being('Third', '9/9')], deck(4, 'B')] });
  until(t, (s) => s.turn.active === 1, (p, x) => { if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true }; if (p.body.k === 'chooseObjects' && x.names(p.body.from).includes('Big')) { expect(x.names(p.body.from)).not.toContain('Third'); return pick('Big')(p, x); } return undefined; });
  expect([countNamed(t, 'Ape'), countNamed(t, 'Big'), countNamed(t, 'Third')]).toEqual([0, 1, 0]);
});

it('each may discard their hand for cards equal to the dearest commander of their own there (CR 903.3)', () => {
  expect(auto('Each player may discard their hand and draw cards equal to the greatest mana value of a commander they own on the battlefield or in the command zone.', true)).toBe(true);
  const t = playedWhole({ battlefield: [[], []], hands: [[spell('Each player may discard their hand and draw cards equal to the greatest mana value of a commander they own on the battlefield or in the command zone.'), being('Old')], [being('Aged')]],
    libraries: [deck(6, 'A'), deck(6, 'B')], command: [[being('Lord', '4/4', '', 'Legendary Creature — Elf', '{3}')], [being('Duke', '4/4', '', 'Legendary Creature — Elf', '{5}')]] } as never);
  for (const seat of [0, 1] as const) for (const c of Object.values(t.sc.state.cards)) if (c.owner === seat && ['Lord', 'Duke'].includes(t.sc.lib.defs[c.def]?.name ?? '')) c.commander = true;
  t.cast(0, 'Test Spell', yes);
  expect([t.sc.state.zones.hand[0]?.length, t.sc.state.zones.hand[1]?.length]).toEqual([3, 5]);
});

it('a token whose quoted ability names the token: that one is sacrificed and the creature deals the damage (CR 201.5a)', () => {
  const text = "Whenever a land you control enters, create a colorless Equipment artifact token named Rock with \"Equipped creature has '{1}, {T}, Sacrifice Rock: This creature deals 2 damage to any target'\" and equip {1}.";
  const t = playedWhole({ battlefield: [[being('Ogre', '2/2', text), being('Ape', '1/1', 'Lifelink')], []], hands: [[thing('L1', '', 'Land')], []] });
  t.d.act(0, { t: 'playLand', obj: t.sc.id('L1'), face: 'front' } as never);
  until(t, (s) => s.zones.battlefield.length === 4);
  const rock = t.sc.id('Rock');
  t.d.act(0, legalActions(t.sc.state, t.sc.lib, 0).find((h) => JSON.stringify(h.action).includes('"' + rock + '"'))?.action as never);
  t.settle(aimAt(['Ape']));
  const ape = t.sc.id('Ape');
  const hint = legalActions(t.sc.state, t.sc.lib, 0).find((h) => h.action.t === 'activate' && h.action.obj === ape);
  t.d.act(0, hint?.action as never);
  t.settle(aimAt([1]));
  expect([countNamed(t, 'Rock'), countNamed(t, 'Ape'), t.sc.state.players[1]?.life, t.sc.state.players[0]?.life]).toEqual([0, 1, 38, 42]);
});

it('a copy that has counters and a keyword only if it is a creature (CR 707.9)', () => {
  const text = "Changeling\nYou may have ~ enter as a copy of a permanent you control, except it's legendary and snow in addition to its other types and, if it's a creature, it enters with two additional +1/+1 counters on it and has changeling.";
  for (const kind of ['Ape', 'Cup']) {
    const t = playedWhole({ battlefield: [[being('Ape', '3/3'), thing('Cup', '')], []], hands: [[being('Frost', '0/0', text)], []] });
    const was = new Set(t.sc.state.zones.battlefield);
    t.cast(0, 'Frost', (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : pick(kind)(p, x)));
    const d = t.sc.state.zones.battlefield.filter((id) => !was.has(id)).map((id) => chars(t.sc.state, t.sc.lib, id))[0];
    expect([d?.name, d?.supertypes.includes('legendary'), d?.power ?? null, d?.keywords.includes('changeling')]).toEqual([kind, true, kind === 'Ape' ? 5 : null, kind === 'Ape']);
  }
});

it('a permanent of a player whom three different Pirates hit this turn (CR 510.2)', () => {
  const text = 'At the beginning of your end step, gain control of target nonland permanent controlled by a player who was dealt combat damage by three or more Pirates this turn.';
  const mate = (n: string, more = '') => being(n, '1/1', more, 'Creature — Pirate');
  for (const third of [true, false]) {
    const t = playedWhole({ players: 3, battlefield: [[mate('Cap', text), mate('Ann'), third ? mate('Bob') : mate('Bob', 'Double strike')], [thing('Cup', '')], [thing('Jar', '')]], libraries: [deck(4, 'A'), deck(4, 'B'), deck(4, 'C')] });
    fight(t, third ? [['Cap', 1], ['Ann', 1], ['Bob', 1]] : [['Ann', 1], ['Bob', 1], ['Cap', 2]]);
    until(t, (s) => s.turn.active === 1);   // (the one legal target is taken without asking)
    expect([third, of(t, 'Cup').controller, of(t, 'Jar').controller]).toEqual([third, third ? 0 : 1, 2]);
  }
});

it('the controller of the creature spoken of may have it dealt damage, and what it was given sets off (CR 608.2d)', () => {
  const text = '{T}: Until end of turn, target creature gains "Whenever this creature is dealt damage, you draw that many cards and lose that much life." That creature\'s controller may have ~ deal 1 damage to it.';
  for (const says of [true, false]) {
    const t = playedWhole({ battlefield: [[thing('Stone', text)], [being('Ape', '3/3')]], libraries: [deck(3, 'A'), deck(3, 'B')] });
    const asked: number[] = [];
    t.activate(0, 'Stone', 0, (p) => { if (p.body.k === 'yesNo') { asked.push(p.seat); return { k: 'yesNo', yes: says }; } return undefined; });
    expect([says, asked, t.sc.state.zones.hand[1]?.length, t.sc.state.players[1]?.life, t.sc.state.zones.hand[0]?.length]).toEqual([says, [1], says ? 1 : 0, says ? 39 : 40, 0]);
  }
});

it('paid for and sacrificed, and basics of the name of the land chosen (CR 201.2a)', () => {
  const text = 'When ~ deals combat damage to a player, you may pay {3} and sacrifice it. If you do, choose a land you control. Then search your library for up to two basic land cards which have the same name as the chosen land, put them onto the battlefield tapped, then shuffle.';
  const field = (n: string) => thing(n, '', 'Basic Land');
  for (const pays of [true, false]) {
    const rocks = ['R1', 'R2', 'R3'].map((n) => thing(n, '{T}: Add {C}.'));
    const t = playedWhole({ battlefield: [[being('Wraith', '2/1', text), field('Oak'), field('Elm'), ...rocks], []], libraries: [[field('Oak'), field('Elm'), field('Oak'), field('Oak')], deck(3, 'B')], pools: ['', ''] });
    fight(t, [['Wraith', 1]], [], (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: pays } : p.body.k === 'chooseObjects' && p.body.from.some((id) => x.names([id])[0] === 'Oak') ? { k: 'chooseObjects', objs: p.body.from.filter((id) => x.names([id])[0] === 'Oak').slice(0, p.body.max) } : undefined));
    expect([pays, countNamed(t, 'Wraith'), countNamed(t, 'Oak'), countNamed(t, 'Elm')]).toEqual([pays, pays ? 0 : 1, pays ? 3 : 1, 1]);
  }
  expect(auto(text, false)).toBe(true);
  const t = playedWhole({ battlefield: [[field('Oak'), field('Elm')], []], hands: [[spell('Choose a land you control. Then search your library for up to two basic land cards which have the same name as the chosen land, put them onto the battlefield tapped, then shuffle.')], []], libraries: [[field('Oak'), field('Elm'), field('Oak'), field('Oak')], []] });
  t.cast(0, 'Test Spell', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => x.names([id])[0] === 'Oak').slice(0, p.body.max) } : undefined));
  expect([countNamed(t, 'Oak'), countNamed(t, 'Elm')]).toEqual([3, 1]);
});
