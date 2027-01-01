// What loyalty abilities and a few spells print: many spells cast at once out of a hand, a graveyard or exile, cards put down as
// artifact creatures, permanents that stay phased out for a turn cycle, and attackers counted by a trigger of this turn. Read, and one game each.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, fight, pick, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 2, 2);
const cow = creature('Test Cow', '{2}{G}', 3, 3);
const mana = Array.from({ length: 10 }, () => basic('Mountain'));
const deck = Array.from({ length: 12 }, () => basic('Forest'));
const spell = (text: string, cost = '{R}') => readCard('Test Spell', 'Sorcery', cost, text);
const gain = (name: string, n: number, cost = '{9}{R}{R}{R}') => readCard(name, 'Sorcery', cost, 'You gain ' + n + ' life.');
const turnOf = (t: PlayTable, seat: number): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n && s.turn.active === seat && s.turn.step === 'main1'); };
/** Says yes, and takes as many as may be taken. */
const eager: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined);

const TEXTS = [
  'Cast any number of red instant and/or sorcery cards from your graveyard without paying their mana costs.',
  'You may cast up to two spells from among face-up cards your opponents own from exile without paying their mana costs.',
  'Until end of turn, you may cast spells from your hand without paying their mana costs.',
  'Put up to two creature cards from graveyards onto the battlefield under your control.',
  "Put any number of cards from your hand onto the battlefield face down. They're 5/5 artifact creatures.",
  "For each player, search that player's library for a nonland card and exile it, then that player shuffles. You may cast those cards without paying their mana costs.",
  'Search your graveyard and library for any number of red instant and/or sorcery cards, exile them, then shuffle. You may cast them this turn. Add six {R}.',
  "Each creature target opponent controls phases out. Until the end of your next turn, they can't phase in.",
  "Tap any number of untapped creatures you control. When you do, shuffle target nonland permanent an opponent controls with mana value X or less into its owner's library, where X is the number of creatures tapped this way.",
  'Whenever one or more nontoken creatures attack this turn, create that many 1/1 white Soldier creature tokens that are tapped and attacking.',
  'Destroy all creatures target opponent controls. Test Spell deals damage to that player equal to their total power.',
  'Pay any amount of mana. Look at the top that many cards of your library, then put one of those cards into your hand and the rest on the bottom of your library in a random order.',
  'Create Test Notebook, a legendary colorless Book artifact token with "Spells you cast cost {2} less to cast" and "{T}: Draw a card."',
  'Choose target artifact card in a graveyard or artifact on the battlefield. Create three tokens that are copies of it.',
  'You get an emblem with "At the end of the first combat phase on your turn, untap target creature you control. After this phase, there is an additional combat phase."',
  'You get an emblem with "Whenever you cast a red spell, this emblem deals X damage to any target, where X is the amount of mana spent to cast that spell."',
] as const;
const [YARD, EXILED, HAND, RAISE, DOWN, EACH, GATHER, PHASE, TUCK, RAID, , , , , , EMBLEM] = TEXTS;

describe('read', () => {
  it.each(TEXTS)('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{R}', text)).every((c) => c === 'understood')).toBe(true));
  it('as it becomes a creature with its counters for a size', () => expect(readings(written('Test Walker', 'Legendary Planeswalker — Gideon', '{2}{W}{W}',
    "[0]: Until end of turn, Test Walker becomes a Human Soldier creature with power and toughness each equal to the number of loyalty counters on him and gains indestructible. He's still a planeswalker. Prevent all damage that would be dealt to him this turn.", { loyalty: '4' }))).toStrictEqual(['understood']));
});

describe('many spells for nothing', () => {
  it('the red ones of the graveyard, one after the other', () => {
    const t = playedWhole({ battlefield: [mana, []], hands: [[spell(YARD)], []], graveyards: [[gain('Test Gift', 3), gain('Test Boon', 4), readCard('Test Blue', 'Sorcery', '{U}', 'You gain 20 life.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', eager);
    expect(t.life(0)).toBe(47);
  });
  it('no more than two, of what opponents own in exile', () => {
    const t = playedWhole({ battlefield: [mana, []], hands: [[spell(EXILED)], []], exile: [[gain('Test Mine', 20)], [gain('Test Gift', 3), gain('Test Boon', 3), gain('Test Hymn', 3), cow]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', eager);
    expect([t.life(0), t.sc.state.zones.exile.length]).toStrictEqual([46, 3]);
  });
  it('those of the hand this turn, and no longer', () => {
    const t = playedWhole({ battlefield: [mana, []], hands: [[spell(HAND), gain('Test Gift', 3), gain('Test Boon', 4)], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Test Gift');
    expect(t.life(0)).toBe(43);
    turnOf(t, 0);
    expect(() => t.cast(0, 'Test Boon')).toThrow();
  });
  it("one card of each player's library", () => {
    const t = playedWhole({ battlefield: [mana, []], hands: [[spell(EACH)], []], libraries: [[gain('Test Gift', 3), ...deck], [gain('Test Boon', 4), ...deck]] });
    t.cast(0, 'Test Spell', eager);
    expect(t.life(0)).toBe(47);
  });
  it('gathered out of two zones to be cast this turn', () => {
    const t = playedWhole({ battlefield: [[basic('Mountain')], []], hands: [[spell(GATHER)], []], graveyards: [[gain('Test Gift', 3, '{2}{R}')], []], libraries: [[gain('Test Boon', 4, '{2}{R}'), ...deck], deck] });
    t.cast(0, 'Test Spell', eager);
    t.cast(0, 'Test Gift');
    t.cast(0, 'Test Boon');
    expect(t.life(0)).toBe(47);
  });
});

describe('onto the battlefield', () => {
  it('creature cards of several graveyards', () => {
    const t = playedWhole({ battlefield: [mana, []], hands: [[spell(RAISE)], []], graveyards: [[ant], [bee]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', both(pick('Test Ant', 'Test Bee'), eager));
    expect(['Test Ant', 'Test Bee'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.find(n).id).controller)).toStrictEqual([0, 0]);
  });
  it('any cards, face down, as 5/5 artifact creatures', () => {
    const t = playedWhole({ battlefield: [mana, []], hands: [[spell(DOWN), ant, basic('Plains')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', eager);
    const down = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.faceDown);
    expect(down.map((d) => [d.power, d.toughness, [...d.types].sort()])).toStrictEqual([[5, 5, ['artifact', 'creature']], [5, 5, ['artifact', 'creature']]]);
  });
});

it('phased out until after your next turn', () => {
  const t = playedWhole({ battlefield: [mana, [cow, bee]], hands: [[spell(PHASE)], []], libraries: [deck, deck] });
  t.cast(0, 'Test Spell', aimAt([1]));
  expect(t.sc.state.phased?.length).toBe(2);
  turnOf(t, 1);
  expect(t.sc.state.phased?.length).toBe(2);
  turnOf(t, 0);
  expect(t.sc.state.phased?.length).toBe(2);
  turnOf(t, 1);
  expect(t.sc.state.phased ?? []).toStrictEqual([]);
});

it('creatures tapped for it bound what goes', () => {
  const t = playedWhole({ battlefield: [[...mana, ant, bee, creature('Test Dog', '{W}', 1, 1)], [cow, creature('Test Elk', '{4}{U}{U}', 2, 6)]], hands: [[spell(TUCK)], []], libraries: [deck, deck] });
  t.cast(0, 'Test Spell', both(aimAt(['Test Cow']), eager));
  expect([countNamed(t, 'Test Cow'), countNamed(t, 'Test Elk'), t.sc.find('Test Ant').status.tapped]).toStrictEqual([0, 1, true]);
});

it('as many tokens as attackers, once', () => {
  const t = playedWhole({ battlefield: [[...mana, ant, bee, cow], []], hands: [[spell(RAID)], []], libraries: [deck, deck] });
  t.cast(0, 'Test Spell');
  fight(t, [['Test Ant', 1], ['Test Bee', 1]]);
  expect([countNamed(t, 'Soldier'), t.life(1)]).toStrictEqual([2, 35]);
});

it('an emblem knows the mana of the spell', () => {
  const t = playedWhole({ battlefield: [mana, []], hands: [[spell(EMBLEM), gain('Test Gift', 1, '{2}{R}')], []], libraries: [deck, deck] });
  t.cast(0, 'Test Spell');
  t.cast(0, 'Test Gift', aimAt([1]));
  expect(t.life(1)).toBe(37);
});
