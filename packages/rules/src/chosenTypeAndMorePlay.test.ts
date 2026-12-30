// More wordings of the preconstructed decks, from invented card text: a creature type chosen as a
// spell resolves (CR 608.2d), what a player chosen as a target controls (CR 115.1), a static ability
// that works from the graveyard (CR 113.6b), lands that become creatures with an ability of their
// own (CR 205.1b, 613.1f), what was exiled or discarded (CR 608.2h), mana of one chosen colour (CR
// 106.1b), and hands and graveyards shuffled away (CR 701.24).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { GameState } from './state.js';
import { advance } from './testing/advance.js';
import { countersOf, countNamed, playTable, readCard, type Chooser, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';

const deck = (n = 12): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const beast = (name: string, type: string, pt = '2/2', text = ''): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const relic = (text: string, name = 'Test Relic'): CardSpec => readCard(name, 'Artifact', '{2}', text);
const sorcery = (text: string, name = 'Test Edict'): CardSpec => readCard(name, 'Sorcery', '{1}', text);
const type = (t: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: t } : undefined);
const read = (text: string, isSpell = false): boolean => compileText(text, { isSpell }).every((a) => a.conf === 'understood');
const zone = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
const derived = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));

describe('reading', () => {
  it.each([
    'Choose a creature type. Destroy all creatures that aren\'t of the chosen type.',
    'Choose a creature type. Draw a card for each permanent you control of that type.',
    'Put a +1/+1 counter on each creature target player controls.',
    'Discard up to two cards, then draw that many cards.',
    'Return one or two target permanent cards from your graveyard to your hand.',
    '~ deals 1 damage to each of one or two targets.',
    'Each player sacrifices all permanents they control that are one or more colors.',
    'Each player shuffles their hand and graveyard into their library, then draws seven cards.',
  ])('spell: %s', (text) => {
    expect(read(text, true)).toBe(true);
    // Said again, it is read the same way.
    expect(read(explainAbility(compileText(text, { isSpell: true })[0]!), true)).toBe(true);
  });
  it.each([
    'As long as ~ is in your graveyard and you control a Mountain, creatures you control have haste.',
    '~ can\'t be blocked if you control a Spacecraft.',
    '{2}, Exile ~: Shuffle any number of target cards from your graveyard into your library.',
    '{T}: Put a +1/+1 counter on target creature. Activate only as a sorcery and only if you\'ve cast an instant or sorcery spell this turn.',
    'At the beginning of your end step, you may gain life equal to the power of target creature you control.',
    '{T}, Sacrifice ~: Put your commander into your hand from the command zone.',
  ])('%s', (text) => expect(read(text)).toBe(true));
  it.each([
    // The type is remembered by a spell only; a permanent would keep it from then on.
    '{T}: Choose a creature type. Destroy all creatures that aren\'t of the chosen type.',
    // Nobody chose a type.
    'Creatures you control of that type get +1/+1.',
    '{2}, Exile ~: Shuffle any number of target cards from an opponent\'s graveyard into your library.',
    'As long as ~ is in your graveyard, ~ has haste.',
  ])('left by hand: %s', (text) => expect(read(text)).toBe(false));
});

describe('a creature type chosen as a spell resolves (CR 608.2d)', () => {
  it('spares the creatures of that type', () => {
    const t = playTable({ battlefield: [[beast('Elf A', 'Elf'), beast('Cat A', 'Cat')], [beast('Elf B', 'Elf Warrior'), beast('Dog B', 'Dog')]], hands: [[sorcery('Choose a creature type. Destroy all creatures that aren\'t of the chosen type.')], []] });
    t.cast(0, 'Test Edict', type('elf'));
    expect(zone(t, 'Elf A', 'Cat A', 'Elf B', 'Dog B')).toStrictEqual(['battlefield', 'graveyard', 'battlefield', 'graveyard']);
  });
  it('counts the permanents of that type', () => {
    const t = playTable({ battlefield: [[beast('Elf A', 'Elf'), beast('Elf C', 'Elf'), beast('Cat A', 'Cat')], [beast('Elf B', 'Elf')]], hands: [[sorcery('Choose a creature type. Draw a card for each permanent you control of that type.')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Edict', type('Elf'));
    expect(t.hand(0).length).toBe(2);
  });
});

it('counters go on what the target player controls, whoever owns it', () => {
  const t = playTable({ battlefield: [[beast('Elf A', 'Elf')], [beast('Cat A', 'Cat'), beast('Cat B', 'Cat')]], hands: [[sorcery('Put a +1/+1 counter on each creature target opponent controls.')], []] });
  t.cast(0, 'Test Edict');
  expect([countersOf(t, 'Elf A'), countersOf(t, 'Cat A'), countersOf(t, 'Cat B')]).toStrictEqual([0, 1, 1]);
});

describe('a static ability in the graveyard (CR 113.6b)', () => {
  const fury = () => beast('Test Fury', 'Incarnation', '2/2', 'Haste\nAs long as this card is in your graveyard and you control a Mountain, creatures you control have haste.');
  const hasty = (t: PlayTable): boolean => derived(t, 'Elf A').keywords.includes('haste');
  it('works from there, with the land, and not from the battlefield', () => {
    expect(hasty(playTable({ battlefield: [[beast('Elf A', 'Elf'), basic('Mountain', 'Test Mountain')], []], graveyards: [[fury()], []] }))).toBe(true);
    expect(hasty(playTable({ battlefield: [[beast('Elf A', 'Elf')], []], graveyards: [[fury()], []] }))).toBe(false);
    expect(hasty(playTable({ battlefield: [[beast('Elf A', 'Elf'), basic('Mountain', 'Test Mountain'), fury()], []] }))).toBe(false);
    expect(hasty(playTable({ battlefield: [[beast('Elf A', 'Elf'), basic('Mountain', 'Test Mountain')], []], graveyards: [[], [fury()]] }))).toBe(false);
  });
});

it('a land becomes a creature with the ability it is given, and is still a land', () => {
  const t = playTable({ battlefield: [[readCard('Test Ravine', 'Land', '', '{T}: Add {R}.\n{1}: Until end of turn, this land becomes a 3/3 red and green Elemental creature with "Whenever this creature attacks, put a +1/+1 counter on it." It\'s still a land.')], []] });
  t.activate(0, 'Test Ravine', 1);
  const d = derived(t, 'Test Ravine');
  expect([d.types.includes('land'), d.types.includes('creature'), d.power, d.colors.length, d.abilities.some((a) => a.ir.kind === 'triggered')]).toStrictEqual([true, true, 3, 2, true]);
  const turn = t.sc.state.turn.number;
  advance(t, (s: GameState) => s.turn.number > turn && !s.pending);
  expect([derived(t, 'Test Ravine').types, derived(t, 'Test Ravine').abilities.some((a) => a.ir.kind === 'triggered')]).toStrictEqual([['land'], false]);
});

describe('what was exiled or discarded (CR 608.2h)', () => {
  it.each([[beast('Elf A', 'Elf'), 1], [relic('', 'Plain Relic'), 0]] as const)('a creature card makes a token, another does not', (card, n) => {
    const t = playTable({ battlefield: [[relic('{T}: Exile target card from a graveyard. If it was a creature card, create a 1/1 white Soldier creature token.')], []], graveyards: [[], [card]] });
    t.activate(0, 'Test Relic', 0);
    expect([countNamed(t, 'Soldier'), t.sc.state.zones.graveyard[1]!.length]).toStrictEqual([n, 0]);
  });
  it.each([[beast('Elf A', 'Elf'), 43], [relic('', 'Plain Relic'), 40]] as const)('discarded as the cost', (card, life) => {
    const t = playTable({ battlefield: [[relic('{T}, Discard a card: Draw a card. If the discarded card was a creature card, you gain 3 life.')], []], hands: [[card], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Relic', 0);
    expect(t.life(0)).toBe(life);
  });
});

it('all the mana is of the one colour chosen (CR 106.1b)', () => {
  const t = playTable({ battlefield: [[relic('Test Relic enters with three charge counters on it.\n{T}: Choose a color. Add one mana of that color for each charge counter on ~.')], []], pools: ['', ''] });
  t.sc.find('Test Relic').counters.charge = 3;
  t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Relic'), ability: 1, choice: 0 });
  const pool = t.sc.state.players[0]!.pool;
  expect([pool.length, new Set(pool.map((m) => JSON.stringify(m)).map((m) => /"[WUBRG]"/.exec(m)?.[0])).size]).toStrictEqual([3, 1]);
});

describe('cards drawn, discarded and shuffled away', () => {
  it('as many are drawn as were discarded', () => {
    const t = playTable({ hands: [[sorcery('Discard up to two cards, then draw that many cards.'), beast('Elf A', 'Elf'), beast('Cat A', 'Cat'), beast('Dog A', 'Dog')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Edict', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => x.names([id])[0] === 'Cat A') } : undefined));
    expect([t.hand(0).length, ...zone(t, 'Elf A', 'Cat A', 'Dog A')]).toStrictEqual([3, 'hand', 'graveyard', 'hand']);
  });
  it('a hand and a graveyard go into the library, and seven are drawn', () => {
    const t = playTable({ hands: [[sorcery('Each player shuffles their hand and graveyard into their library, then draws seven cards.'), beast('Elf A', 'Elf')], [beast('Cat A', 'Cat')]], graveyards: [[beast('Dog A', 'Dog')], [beast('Dog B', 'Dog')]], libraries: [deck(10), deck(10)] });
    t.cast(0, 'Test Edict');
    const z = t.sc.state.zones;
    // The spell itself is still on the stack as this happens, and goes to the graveyard after it (CR 608.2n).
    expect([t.hand(0).length, z.library[0]!.length, z.graveyard[0]!.length, t.hand(1).length, z.library[1]!.length, z.graveyard[1]!.length]).toStrictEqual([7, 5, 1, 7, 5, 0]);
  });
  it('an instant or sorcery cast this turn is counted, a creature spell is not', () => {
    const line = '{T}: You gain 1 life. Activate only as a sorcery and only if you\'ve cast an instant or sorcery spell this turn.';
    const t = playTable({ battlefield: [[relic(line)], []], hands: [[sorcery('You gain 2 life.'), beast('Elf A', 'Elf')], []] });
    const offered = (): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((a) => a.obj === t.sc.id('Test Relic'));
    t.cast(0, 'Elf A');
    expect(offered()).toBe(false);
    t.cast(0, 'Test Edict');
    expect(offered()).toBe(true);
  });
});
