// Wordings a few cards share, each played once: cards of the opponents put from exile into graveyards (CR 118.12), counters that
// go to ~ (CR 122.8), creatures that share a colour with one (CR 105.2), one's own creature put into the library (CR 608.2d).
import { expect, it } from 'vitest';

import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string, cost = '{1}', name = 'Test Host'): CardSpec => written(name, pt ? 'Creature \u{2014} Ox' : 'Enchantment', cost, text, pt ? { pt } : {});
const elk = (name = 'Test Elk', p = 2, t = 2): CardSpec => creature(name, '{G}', p, t, { subtypes: ['Elk'] });
const table = (mine: CardSpec[], hand: CardSpec[] = [], theirs: CardSpec[] = [], more: Parameters<typeof playedWhole>[0] = {}): PlayTable => {
  for (const c of [...mine, ...hand]) expect(readings(c).every((r) => r === 'understood')).toBe(true);
  return playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
const life = (t: PlayTable, seat: number): number => t.sc.state.players[seat]?.life as number;
const there = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.tokenDef?.values.name === name).length;
const where = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
const size = (t: PlayTable, name: string): (number | null)[] => { const c = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [c.power, c.toughness]; };

it('other words for what is read already', () => {
  for (const text of [
    'At the beginning of your end step, you may return target creature card with power less than ~\'s from your graveyard to the battlefield with a finality counter on it.',
    'When ~ enters, prevent all combat damage that other creatures would deal this turn.',
    'At the beginning of combat on your turn, up to one target creature becomes a Bird with base power and toughness 1/1 and flying until end of turn.',
    "At the beginning of each player's upkeep, that player untaps ~ and gains control of it.",
    'Whenever ~ attacks, if defending player controls no Walls, it deals 2 damage to each creature without flying that player controls.',
  ]) expect([text, readings(host(text, '2/2'))]).toEqual([text, ['understood']]);
});

it('cards the opponents own, put from exile into their graveyards, as a payment', () => {
  const one = "When ~ enters, you may put a card an opponent owns from exile into that player's graveyard. If you do, you gain 3 life.";
  const two = "When ~ enters, you may put two cards your opponents own from exile into their owners' graveyards. If you do, you gain 3 life.";
  for (const [text, exiled, gained, left] of [[one, 1, 3, 0], [one, 0, 0, 0], [two, 2, 3, 0], [two, 1, 0, 1]] as const) {
    const t = table([], [host(text, '1/1')], [], { exile: [[elk('My Elk')], [elk('Elk One'), elk('Elk Two')].slice(0, exiled)] });
    const before = life(t, 0);
    t.cast(0, 'Test Host', say(true)); t.settle(say(true));
    expect([life(t, 0) - before, t.sc.find('My Elk').zone]).toEqual([gained, 'exile']);
    expect([elk('Elk One'), elk('Elk Two')].slice(0, exiled).filter((c) => t.sc.find(c.card.name).zone === 'exile')).toHaveLength(left);
  }
});

it('a counter removed from it, and what comes of it', () => {
  const t = table([], [host('~ enters with two charge counters on it.\nWhenever another creature you control enters, you may remove a counter from ~. If you do, you gain 1 life.'), elk(), elk('Elk Two'), elk('Elk Three')]);
  const before = life(t, 0);
  t.cast(0, 'Test Host'); t.settle();
  for (const n of ['Test Elk', 'Elk Two', 'Elk Three']) { t.cast(0, n, say(true)); t.settle(say(true)); }
  expect([life(t, 0) - before, countersOf(t, 'Test Host', 'charge')]).toEqual([2, 0]);
});

it('the counters of one that died go to it, all of them or those of one kind', () => {
  const t = table([host('Whenever another creature you control dies, put its counters on ~.', '1/1'), elk('Third Elk')], [host('Whenever another creature you control dies, put its +1/+1 counters on target creature you control.', '1/1', '{1}', 'Other Host'),
    elk(), written('Test Boon', 'Sorcery', '{1}', 'Put two +1/+1 counters and a stun counter on target creature.'), written('Test Bolt', 'Instant', '{1}', 'Destroy target creature.')]);
  t.cast(0, 'Other Host'); t.settle();
  t.cast(0, 'Test Elk'); t.settle();
  t.cast(0, 'Test Boon', aimAt(['Test Elk'])); t.settle();
  t.cast(0, 'Test Bolt', (p, u) => aimAt([u.sc.find('Test Elk').zone === 'battlefield' ? 'Test Elk' : 'Third Elk'])(p, u)); t.settle();
  expect([countersOf(t, 'Test Host'), countersOf(t, 'Test Host', 'stun'), countersOf(t, 'Third Elk'), countersOf(t, 'Third Elk', 'stun')]).toEqual([2, 1, 2, 0]);
});

it('all others that share a colour with the one that entered', () => {
  const blue = creature('Blue Elk', '{U}', 2, 2); const both2 = creature('Mixed Elk', '{G}{U}', 2, 2);
  const t = table([host('Whenever a creature enters, destroy all other creatures that share a color with it.'), elk('Old Elk')], [elk()], [blue, both2]);
  t.cast(0, 'Test Elk'); t.settle();
  expect(where(t, 'Test Elk', 'Old Elk', 'Blue Elk', 'Mixed Elk')).toEqual(['battlefield', 'graveyard', 'battlefield', 'graveyard']);
});

it('one not named as it is, and one not of exactly two colours', () => {
  const t = table([], [host('When ~ enters, exile target creature card not named ~ from a graveyard.', '1/1'), host("When ~ enters, destroy target creature that isn't exactly two colors.", '1/1', '{1}', 'Other Host')], [creature('Mixed Elk', '{G}{U}', 2, 2), elk('Plain Elk')], { graveyards: [[elk('Dead Elk')], []] });
  t.cast(0, 'Test Host'); t.settle();
  expect(t.sc.find('Dead Elk').zone).toBe('exile');
  t.cast(0, 'Other Host', aimAt(['Plain Elk'])); t.settle(aimAt(['Plain Elk']));
  expect(where(t, 'Mixed Elk', 'Plain Elk')).toEqual(['battlefield', 'graveyard']);
  const offered = JSON.stringify(t.asked.filter((p) => p.body.k === 'targets').map((p) => p.body));
  expect(offered.includes(t.sc.id('Mixed Elk') as unknown as string) && offered.includes('"' + t.sc.id('Mixed Elk') + '"')).toBe(false);
});

it('subtypes and card types in one list', () => {
  const t = table([], [host('When ~ enters, return target Equipment, instant, or sorcery card from your graveyard to your hand.', '1/1')], [], { graveyards: [[written('Test Blade', 'Artifact \u{2014} Equipment', '{1}', 'Equip {1}'), elk('Dead Elk')], []] });
  t.cast(0, 'Test Host'); t.settle();
  expect(where(t, 'Test Blade', 'Dead Elk')).toEqual(['hand', 'graveyard']);
});

it('up to one target player mills as many as its power', () => {
  const t = table([], [host("When ~ enters, up to one target player mills cards equal to ~'s power.", '3/3')]);
  t.cast(0, 'Test Host', aimAt([1])); t.settle(aimAt([1]));
  expect([0, 1].map((s) => t.sc.state.zones.graveyard[s]?.length)).toEqual([0, 3]);
});

it('for each graveyard with seven or more cards', () => {
  const t = table([], [host('When ~ enters, put a +1/+1 counter on it for each graveyard with seven or more cards in it.', '1/1')], [], { graveyards: [wood('G').slice(0, 7), wood('H').slice(0, 6)] });
  t.cast(0, 'Test Host'); t.settle();
  expect(size(t, 'Test Host')).toEqual([2, 2]);
});

it('this card from the graveyard on top of the library', () => {
  const t = table([], [elk()], [], { graveyards: [[host('Whenever an Elk you control enters, you may put this card from your graveyard on top of your library.', '1/1')], []] });
  t.cast(0, 'Test Elk', say(true)); t.settle(say(true));
  expect([t.sc.find('Test Host').zone, t.sc.state.zones.library[0]?.at(-1)]).toEqual(['library', t.sc.id('Test Host')]);
});

it('a creature of yours on the bottom of the library', () => {
  const t = table([elk()], [host("When ~ enters, put a creature you control on the bottom of its owner's library.", '1/1')], [elk('Their Elk')]);
  t.cast(0, 'Test Host', pick('Test Elk')); t.settle(pick('Test Elk'));
  expect([t.sc.find('Test Elk').zone, t.sc.state.zones.library[0]?.[0]]).toEqual(['library', t.sc.id('Test Elk')]);
});

it('"if you do" is not done where no card was there for it', () => {
  for (const [yard, drawn] of [[[], 0], [[written('Dead Bolt', 'Instant', '{1}', 'Destroy target creature.')], 1]] as const) {
    const t = table([], [host('When ~ enters, you may put an instant or sorcery card from your graveyard on the bottom of your library. If you do, draw a card.', '1/1')], [], { graveyards: [[...yard], []] });
    t.cast(0, 'Test Host', say(true)); t.settle(say(true));
    expect(t.sc.state.zones.hand[0]).toHaveLength(drawn);
  }
});

it('excess damage that is no combat damage, once for each creature, and how much', () => {
  const t = table([host('Whenever a creature an opponent controls is dealt excess noncombat damage, put X +1/+1 counters on ~, where X is that excess damage.', '5/5')], [written('Test Blast', 'Sorcery', '{1}', '~ deals 5 damage to each creature your opponents control.')], [elk(), elk('Test Ogre', 4, 5)]);
  t.cast(0, 'Test Blast'); t.settle();
  expect(countersOf(t, 'Test Host')).toBe(3);
  const u = table([host('Whenever a creature an opponent controls is dealt excess noncombat damage, put a +1/+1 counter on ~.', '5/5')], [], [elk()]);
  fight(u, [['Test Host', 1]], [['Test Elk', 'Test Host']]);
  expect([u.sc.find('Test Elk').zone, countersOf(u, 'Test Host')]).toEqual(['graveyard', 0]);
});

it('a Mount saddled and a Vehicle crewed', () => {
  const t = table([host('Whenever ~ saddles a Mount or crews a Vehicle during your main phase, that Mount or Vehicle gains flying until end of turn.', '3/3'), written('Test Horse', 'Creature \u{2014} Horse Mount', '{1}', 'Saddle 2', { pt: '2/2' })]);
  t.activate(0, 'Test Horse', chars(t.sc.state, t.sc.lib, t.sc.id('Test Horse')).abilities.findIndex((a) => a.ir.kind === 'activated'), pick('Test Host')); t.settle(pick('Test Host'));
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Horse')).keywords).toContain('flying');
});

it('cards that reach a library, however many, once', () => {
  const t = table([host('Whenever one or more cards are put into a library from anywhere, put a +1/+1 counter on ~.', '1/1')], [written('Test Flood', 'Sorcery', '{1}', "Return all lands to their owners' libraries."), written('Test Wash', 'Sorcery', '{1}', 'Shuffle your graveyard into your library.')].slice(1), [], { graveyards: [[elk('Dead One'), elk('Dead Two')], []] });
  t.cast(0, 'Test Wash'); t.settle();
  expect(countersOf(t, 'Test Host')).toBe(1);
});

it('discovering again, and the other card of manifest dread', () => {
  const t = table([host('Whenever you discover, discover again for the same value. This ability triggers only once each turn.')], [written('Test Dig', 'Sorcery', '{1}', 'Discover 3.')], [], { libraries: [[elk('First Elk'), elk('Second Elk'), elk('Third Elk'), ...wood('A')], wood('B')] });
  t.cast(0, 'Test Dig', say(false)); t.settle(say(false));
  expect(where(t, 'First Elk', 'Second Elk', 'Third Elk')).toEqual(['hand', 'hand', 'library']);
  const u = table([host('Whenever you manifest dread, put a card you put into your graveyard this way into your hand.')], [written('Test Dread', 'Sorcery', '{1}', 'Manifest dread.')], [], { libraries: [[elk('First Elk'), elk('Second Elk'), ...wood('A')], wood('B')] });
  u.cast(0, 'Test Dread', pick('First Elk')); u.settle();
  expect(u.sc.find('Second Elk').zone).toBe('hand');
});

it('blocked by two or more, of those that attack an opponent', () => {
  for (const [blocks, gains] of [[1, false], [2, true]] as const) {
    const t = table([host('Whenever a creature attacking one of your opponents becomes blocked by two or more creatures, that attacking creature gets +3/+0 until end of turn.'), elk('Test Bull', 1, 9)], [], [elk('Wall One', 0, 9), elk('Wall Two', 0, 9)]);
    fight(t, [['Test Bull', 1]], ([['Wall One', 'Test Bull'], ['Wall Two', 'Test Bull']] as [string, string][]).slice(0, blocks));
    expect(size(t, 'Test Bull')[0]).toBe(gains ? 4 : 1);
  }
});

it('a spell with a single target', () => {
  const t = table([host('Whenever you cast an instant or sorcery spell with a single target, you gain 1 life.'), elk(), elk('Other Elk')], [written('Test Boon', 'Sorcery', '{1}', 'Put a +1/+1 counter on target creature.'), written('Test Boons', 'Sorcery', '{1}', 'Put a +1/+1 counter on each of two target creatures.'), written('Test Rest', 'Sorcery', '{1}', 'Draw a card.')]);
  const before = life(t, 0);
  t.cast(0, 'Test Boons', aimAt(['Test Elk', 'Other Elk'])); t.settle();
  t.cast(0, 'Test Rest'); t.settle();
  expect(life(t, 0) - before).toBe(0);
  t.cast(0, 'Test Boon', aimAt(['Test Elk'])); t.settle();
  expect(life(t, 0) - before).toBe(1);
});

it('the first card of the draw step, and no other', () => {
  const t = table([host('Whenever you draw your first card during each of your draw steps, you gain 1 life.')], [written('Test Rest', 'Instant', '{1}', 'Draw two cards.')], [], { turn: { active: 1, step: 'end', priority: 0 } });
  const before = life(t, 0);
  t.cast(0, 'Test Rest'); t.settle();
  expect(life(t, 0) - before).toBe(0);
  advance(t, (g) => g.turn.active === 0 && g.turn.step === 'main1');
  expect(life(t, 0) - before).toBe(1);
});

it('damage to a creature or an opponent comes back', () => {
  const t = table([host('Whenever ~ deals damage to a creature or opponent, ~ deals that much damage to you.', '3/9')], [], [elk('Wall One', 0, 9)]);
  const before = life(t, 0);
  fight(t, [['Test Host', 1]], [['Wall One', 'Test Host']]);
  expect(before - life(t, 0)).toBe(3);
});

it('a creature exiled from the battlefield, and not one that dies', () => {
  const t = table([host('Whenever a creature other than ~ is exiled from the battlefield, you gain life equal to its power.', '1/1')], [written('Test Path', 'Instant', '{1}', 'Exile target creature.'), written('Test Bolt', 'Instant', '{1}', 'Destroy target creature.')], [elk(), elk('Test Ogre', 4, 4)]);
  const before = life(t, 0);
  t.cast(0, 'Test Bolt', aimAt(['Test Elk'])); t.settle();
  t.cast(0, 'Test Path', aimAt(['Test Ogre'])); t.settle();
  expect(life(t, 0) - before).toBe(4);
});

it('conditions after an event: how it was tapped, cast, kicked, and what it was', () => {
  const t = table([host("Whenever a creature an opponent controls becomes tapped, if it isn't being declared as an attacker, put a +1/+1 counter on ~.", '1/1')], [], [elk('Test Bull', 1, 9), elk('Calm Bull', 1, 9)], { hands: [[], [written('Test Lull', 'Instant', '{1}', 'Tap target creature.')]], turn: { active: 1, step: 'main1', priority: 1 } });
  t.cast(1, 'Test Lull', aimAt(['Calm Bull'])); t.settle();
  fight(t, [['Test Bull', 0]], []);
  expect([t.sc.find('Test Bull').status.tapped, countersOf(t, 'Test Host')]).toEqual([true, 1]);
  const u = table([elk('Test Bull', 1, 9), elk('Test Calf', 1, 1), host("When ~ dies, if it wasn't blocking, draw a card.", '1/1'), host('When ~ dies, if it was blocking, draw a card.', '1/1', '{1}', 'Other Host')], [], [elk('Big Bull', 9, 9), elk('Bigger Bull', 9, 9)], { turn: { active: 1, step: 'main1', priority: 1 } });
  fight(u, [['Big Bull', 0], ['Bigger Bull', 0]], [['Test Host', 'Big Bull'], ['Other Host', 'Bigger Bull']]);
  expect([...where(u, 'Test Host', 'Other Host'), u.sc.state.zones.hand[0]?.length]).toEqual(['graveyard', 'graveyard', 1]);
  for (const [times, drawn] of [[0, 0], [1, 0], [2, 1]] as const) {
    const v = table([], [written('Test Ward', 'Creature \u{2014} Ox', '{1}', 'Multikicker {1}\nWhen ~ enters, if it was kicked twice, draw a card.', { pt: '1/1' })]);
    v.cast(0, 'Test Ward', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: times } : undefined));
    expect([v.sc.find('Test Ward').zone, v.hand(0).length, v.asked.some((p) => p.body.k === 'confirmReading')]).toEqual(['battlefield', drawn, false]);
  }
  // Each of two kickers counts (CR 702.33c).
  for (const [kicks, drawn] of [[[0], 0], [[1], 0], [[0, 1], 1]] as const) {
    const v = table([], [written('Test Gate', 'Creature \u{2014} Ox', '{1}', 'Kicker {1} and/or {2}\nWhen ~ enters, if it was kicked twice, draw a card.', { pt: '1/1' })]);
    v.cast(0, 'Test Gate', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [...kicks] } : undefined));
    expect([v.hand(0).length, v.asked.some((p) => p.body.k === 'confirmReading')]).toEqual([drawn, false]);
  }
  const w = table([basic('Forest', 'F1'), basic('Island', 'I1'), basic('Swamp', 'S1'), basic('Plains', 'P1')], [], [host("At the beginning of each player's upkeep, if there are four or more basic land types among lands that player controls, ~ deals 3 damage to that player.")], { turn: { active: 1, step: 'end', priority: 1 } });
  const before = life(w, 0);
  advance(w, (g) => g.turn.active === 0 && g.turn.step === 'main1');
  expect(before - life(w, 0)).toBe(3);
});

it('not sacrificed, and gone without dying', () => {
  const t = table([host("Whenever an artifact you control is put into a graveyard from the battlefield, if it wasn't sacrificed, draw a card."), host("Whenever another creature you control leaves the battlefield, if it didn't die, put a +1/+1 counter on ~.", '1/1', '{1}', 'Other Host'), written('Test Cup', 'Artifact', '{1}', 'Sacrifice ~: You gain 1 life.'), written('Test Bowl', 'Artifact', '{1}', ''), elk(), elk('Other Elk')],
    [written('Test Crush', 'Instant', '{1}', 'Destroy target artifact.'), written('Test Path', 'Instant', '{1}', 'Exile target creature.'), written('Test Bolt', 'Instant', '{1}', 'Destroy target creature.')]);
  t.activate(0, 'Test Cup', 0); t.settle();
  expect(t.sc.state.zones.hand[0]).toHaveLength(3);
  t.cast(0, 'Test Crush', aimAt(['Test Bowl'])); t.settle();
  expect(t.sc.state.zones.hand[0]).toHaveLength(3);
  t.cast(0, 'Test Bolt', aimAt(['Test Elk'])); t.settle();
  expect(countersOf(t, 'Other Host')).toBe(0);
  t.cast(0, 'Test Path', aimAt(['Other Elk'])); t.settle();
  expect(countersOf(t, 'Other Host')).toBe(1);
});
