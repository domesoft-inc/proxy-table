// Wordings of triggered abilities a few cards share, each played once: a target that another player chooses (CR 601.2c, 603.3d),
// what another player may do to ~ or with a target of their own, and other ways to say what the reader knows.
import { expect, it } from 'vitest';

import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string, cost = '{1}', name = 'Test Host'): CardSpec => written(name, pt ? 'Creature \u{2014} Ox' : 'Enchantment', cost, text, pt ? { pt } : {});
const elk = (name = 'Test Elk', p = 2, t = 2): CardSpec => creature(name, '{G}', p, t, { subtypes: ['Elk'] });
const bolt = (): CardSpec => written('Test Bolt', 'Instant', '{1}', 'Destroy target creature.');
const table = (mine: CardSpec[], hand: CardSpec[] = [], theirs: CardSpec[] = [], more: Parameters<typeof playedWhole>[0] = {}): PlayTable => {
  for (const c of [...mine, ...hand]) expect(readings(c).every((r) => r === 'understood')).toBe(true);
  return playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
const life = (t: PlayTable, seat: number): number => t.sc.state.players[seat]?.life as number;
const where = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
const size = (t: PlayTable, name: string): (number | null)[] => { const c = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [c.power, c.toughness]; };
/** The seat that was asked to choose targets. */
const choosers = (t: PlayTable): number[] => t.asked.filter((p) => p.body.k === 'targets').map((p) => p.seat);
const upkeepOf = (t: PlayTable, seat: number, choose: Chooser): void => { advance(t, (g) => g.turn.active === seat && g.turn.step === 'draw', choose); };

it('reads these', () => {
  for (const text of [
    "At the beginning of each player's upkeep, destroy target nonartifact creature that player controls of their choice. It can't be regenerated.",
    'Whenever ~ attacks, destroy target creature of defending player\'s choice.',
    "At the beginning of each player's upkeep, that player may put a soot counter on ~.",
    'Whenever a creature enters, its controller may have it deal damage equal to its power to any target of their choice.',
    'Whenever a creature dies, its controller may create a 1/1 colorless Sliver creature token.',
    "At the beginning of each player's upkeep, that player may sacrifice an artifact. If they do, they draw a card.",
    'When ~ dies, return it to the battlefield under its owner\'s control at the beginning of the next end step and you skip your next draw step.',
    'At the beginning of your upkeep, sacrifice ~ unless you return a land card from your graveyard to your hand.',
    'When ~ enters, choose target creature an opponent controls and tap it.',
    "At the beginning of each player's upkeep, tap all lands that player controls and ~ deals X damage to the player, where X is the number of lands tapped this way.",
    "At the beginning of each player's upkeep, that player may pay {3}. If the player does, they gain control of ~.",
    'At the beginning of your upkeep, copy the next spell you cast this turn when you cast it. You may choose new targets for the copy.',
    'Whenever ~ deals combat damage to a player, that player may put a land card onto the battlefield from their hand.',
    "Whenever you gain life, put target card from an opponent's graveyard on the bottom of their library.",
    'When ~ enters, prevent all combat damage non-Goblin creatures would deal this turn.',
    "When ~ enters, draw cards equal to the number of spells you've cast this turn other than the first.",
    'Whenever ~ attacks, you may have the base power and toughness of another target creature you control become X/X until end of turn, where X is its power.',
    "Whenever ~ attacks while saddled, choose a nonlegendary creature that saddled it this turn and create a tapped and attacking token that's a copy of it.",
    "At the beginning of combat on your turn, choose target creature you control. Until end of turn, that creature gets +1/+1, gains menace if it's red, and gains lifelink if it's white.",
    'Whenever ~ attacks, until your next turn, it gains flying if you control a Bat and trample if you control a Rat.',
    "Whenever ~ deals combat damage to a player, that player mills a card. Then they create X 1/1 green Saproling creature tokens, where X is the milled card's mana value.",
    'Whenever ~ attacks, you may reveal the top card of your library. If you reveal a creature card this way, ~ gets +2/+0 until end of turn.',
    "At the beginning of combat on your turn, look at the top card of your library. You may reveal it if it's a land card. Create a 1/1 blue Fish creature token if you revealed it this way. Then draw a card.",
    "At the beginning of your upkeep, you may look at the top card of your library. If it's a creature card, you may reveal it and put it into your hand.",
    'At the beginning of your upkeep, ~ deals 5 damage to you unless you sacrifice a creature other than ~. If ~ deals damage to you this way, tap it.',
    'When ~ enters, target player adds one mana of any one color they choose.',
    'Whenever ~ attacks, goad each creature defending player controls. Draw X cards, where X is the total power of creatures goaded this way.',
    "Whenever you attack a player, choose target nontoken creature that's attacking that player. Create a token that's a copy of that creature and that's tapped and attacking.",
    'When ~ enters, create two 1/1 red Goblin creature tokens. Those tokens have "When this token dies, draw a card."',
    "At the beginning of each player's upkeep, destroy target artifact of that player's choice that one of your opponents controls.",
  ]) expect([text, ...readings(host(text, '2/2'))]).toEqual([text, ...readings(host(text, '2/2')).map(() => 'understood')]);
});

it('leaves these to the players', () => {
  for (const text of [
    // Nobody but the caster is named.
    'When you cast this spell, destroy target creature of their choice.',
    'When ~ enters, destroy target creature of their choice.',
    'When ~ enters, destroy target creature of defending player\'s choice.',
    // Two targets of which one is another player's to choose.
    "At the beginning of each player's upkeep, destroy target creature that player controls of their choice and target artifact.",
  ]) expect([text, readings(host(text, '2/2')).every((r) => r === 'understood')]).toEqual([text, false]);
});

it('a target that the player of that upkeep chooses', () => {
  const t = table([host("At the beginning of each player's upkeep, destroy target nonartifact creature that player controls of their choice. It can't be regenerated.")], [], [elk('Good Elk'), elk('Bad Elk')], { turn: { active: 0, step: 'end', priority: 0 } });
  upkeepOf(t, 1, aimAt(['Bad Elk']));
  expect([...where(t, 'Good Elk', 'Bad Elk'), ...choosers(t)]).toEqual(['battlefield', 'graveyard', 1]);
});

it('a target of defending player\'s choice', () => {
  const t = table([host("Whenever ~ attacks, destroy target creature of defending player's choice.", '2/2'), elk('My Elk')], [], [elk('Their Elk')]);
  fight(t, [['Test Host', 1]], [], aimAt(['My Elk']));
  expect([...where(t, 'My Elk', 'Their Elk'), ...choosers(t)]).toEqual(['graveyard', 'battlefield', 1]);
});

it('the controller of what entered deals its damage where they choose', () => {
  const t = table([host('Whenever a creature enters, its controller may have it deal damage equal to its power to any target of their choice.')], [], [], { hands: [[], [elk('Big Elk', 4, 4)]], turn: { active: 1, step: 'main1', priority: 1 } });
  const before = life(t, 0);
  t.cast(1, 'Big Elk', both(say(true), aimAt([0])));
  expect([before - life(t, 0), choosers(t)]).toEqual([4, [1]]);
});

it('the player of that upkeep may put a counter on it, and may draw for what they gave up', () => {
  const t = table([host("At the beginning of each player's upkeep, that player may put a soot counter on ~.")], [], [], { turn: { active: 0, step: 'end', priority: 0 } });
  upkeepOf(t, 1, say(true));
  expect(countersOf(t, 'Test Host', 'soot')).toBe(1);
  const u = table([host("At the beginning of each player's upkeep, that player may sacrifice an artifact. If they do, they draw a card.")], [], [written('Test Cog', 'Artifact', '{1}', '')], { turn: { active: 0, step: 'end', priority: 0 } });
  upkeepOf(u, 1, say(true));
  expect([...where(u, 'Test Cog'), u.sc.state.zones.hand[0]?.length, u.sc.state.zones.hand[1]?.length]).toEqual(['graveyard', 0, 2]);   // (One of the two is the card of the draw step.)
});

it('creature tokens for the controller of what died', () => {
  const t = table([host('Whenever a creature dies, its controller may create a 1/1 colorless Sliver creature token.')], [bolt()], [elk()]);
  t.cast(0, 'Test Bolt', both(say(true), aimAt(['Test Elk'])));
  const made = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).filter((o) => o?.tokenDef);
  expect(made.map((o) => o?.controller)).toEqual([1]);
});

it('~ stays for a card of the graveyard, or goes', () => {
  const text = 'At the beginning of your upkeep, sacrifice ~ unless you return a land card from your graveyard to your hand.';
  for (const [yard, zone] of [[[basic('Swamp', 'Lost Bog')], 'battlefield'], [[], 'graveyard']] as const) {
    const t = table([host(text)], [], [], { graveyards: [[...yard], []], turn: { active: 1, step: 'end', priority: 1 } });
    upkeepOf(t, 0, both(say(true), yard.length ? pick('Lost Bog') : () => undefined));
    expect(where(t, 'Test Host')).toEqual([zone]);
  }
});

it('a creature chosen and tapped, and a base power and toughness for as long as the turn', () => {
  const t = table([], [host('When ~ enters, choose target creature an opponent controls and tap it.', '2/2')], [elk()]);
  t.cast(0, 'Test Host', aimAt(['Test Elk']));
  expect(t.sc.find('Test Elk').status.tapped).toBe(true);
  expect(size(t, 'Test Elk')).toEqual([2, 2]);
});

it('every land tapped, and the damage counts them', () => {
  const t = table([host("At the beginning of each player's upkeep, tap all lands that player controls and ~ deals X damage to the player, where X is the number of lands tapped this way.")], [], [basic('Swamp', 'S1'), basic('Swamp', 'S2')], { turn: { active: 0, step: 'end', priority: 0 } });
  const before = life(t, 1);
  upkeepOf(t, 1, () => undefined);
  expect([before - life(t, 1), t.sc.find('S1').status.tapped]).toEqual([2, true]);
});

it('a creature gains what its colours say', () => {
  const t = table([host('At the beginning of combat on your turn, choose target creature you control. Until end of turn, that creature gets +1/+1, gains menace if it\'s red, and gains lifelink if it\'s white.'), written('Test Cub', 'Creature \u{2014} Cat', '{W}', '', { pt: '2/2' })]);
  const before = life(t, 0);
  fight(t, [['Test Cub', 1]], [], aimAt(['Test Cub']));
  expect([life(t, 0) - before, size(t, 'Test Cub')]).toEqual([3, [3, 3]]);
});

it('a land on top is shown or not, and a card is drawn either way', () => {
  for (const yes of [true, false]) {
    const t = table([host("At the beginning of combat on your turn, look at the top card of your library. You may reveal it if it's a land card. Create a 1/1 blue Fish creature token if you revealed it this way. Then draw a card.")]);
    fight(t, [], [], (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: yes ? p.body.from.slice(0, 1) : [] } : undefined));
    expect([t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.tokenDef).length, t.hand(0).length]).toEqual([yes ? 1 : 0, 1]);
  }
});

it('damage unless a creature goes, and it is tapped only by the damage', () => {
  for (const yes of [true, false]) {
    const t = table([host('At the beginning of your upkeep, ~ deals 5 damage to you unless you sacrifice a creature other than ~. If ~ deals damage to you this way, tap it.', '2/2'), elk()], [], [], { turn: { active: 1, step: 'end', priority: 1 } });
    const before = life(t, 0);
    upkeepOf(t, 0, both(say(yes), yes ? pick('Test Elk') : () => undefined));
    expect([before - life(t, 0), t.sc.find('Test Host').status.tapped, ...where(t, 'Test Elk')]).toEqual(yes ? [0, false, 'graveyard'] : [5, true, 'battlefield']);
  }
});

it('a copy that attacks the player attacked', () => {
  const t = table([host("Whenever you attack a player, choose target nontoken creature that's attacking that player. Create a token that's a copy of that creature and that's tapped and attacking."), elk()]);
  const before = life(t, 1);
  fight(t, [['Test Elk', 1]], [], aimAt(['Test Elk']));
  expect(before - life(t, 1)).toBe(4);
});
