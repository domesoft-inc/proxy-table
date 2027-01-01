// Wordings of triggered abilities a few cards share, each played once: a target that another player chooses (CR 601.2c, 603.3d),
// what another player may do to ~ or with a target of their own, and other ways to say what the reader knows.
import { describe, expect, it } from 'vitest';

import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import { advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readings, say, written, option } from './testing/play.js';
import { compileCard, learnNames } from './text/compile.js';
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

it('once for each player attacked, about the creatures attacking that one', () => {
  const t = playedWhole({ players: 3, battlefield: [[host("Whenever one or more creatures you control attack a player, creatures attacking that player get +2/+0 until end of turn."), elk('Elk One'), elk('Elk Two')], [], []], libraries: [wood('A'), wood('B'), wood('C')], turn: { active: 0, step: 'main1', priority: 0 } });
  const before = [life(t, 1), life(t, 2)];
  fight(t, [['Elk One', 1], ['Elk Two', 2]]);
  expect([before[0]! - life(t, 1), before[1]! - life(t, 2)]).toEqual([4, 4]);
});

const VOWS = [
  'who controls more creatures than they do and is their opponent. The first player may reveal cards from the top of their library until they reveal a creature card. If the first player does, that player puts that card onto the battlefield and all other cards revealed this way into their graveyard.',
  'who controls more lands than they do and is their opponent. The first player may search their library for a basic land card, put that card onto the battlefield, then shuffle.',
  'whose graveyard has fewer creature cards in it than their graveyard does and is their opponent. The first player may return a creature card from their graveyard to their hand.',
  'who has more cards in hand than they do and is their opponent. The first player may discard their hand and draw three cards.',
  'who has more life than they do and is their opponent. The first player may have ~ deal 1 damage to the second player.',
].map((rest) => "At the beginning of each player's upkeep, that player chooses target player " + rest);

it('what one player may do beside another who has more', () => {
  for (const text of VOWS) expect([text, ...readings(host(text))]).toEqual([text, 'understood']);
  for (const text of [
    'At the beginning of your upkeep, that player chooses target player who has more life than they do and is their opponent. That player may draw a card.',
    "At the beginning of each player's upkeep, that player may have ~ deal 1 damage to the second player.",
  ]) expect([text, readings(host(text)).every((r) => r === 'understood')]).toEqual([text, false]);
});

it('the player of the upkeep chooses among those with more creatures, and nobody is asked when there is none', () => {
  const t = playedWhole({ players: 3, battlefield: [[host(VOWS[0] as string), elk('Elk A'), elk('Elk B')], [], [elk('Elk C')]], libraries: [wood('A'), [elk('Deep Elk'), ...wood('B')], wood('C')], turn: { active: 0, step: 'end', priority: 0 } });
  const offered: unknown[] = [];
  upkeepOf(t, 1, (p) => { if (p.body.k === 'targets') { offered.push(p.seat, p.body.legal); return { k: 'targets', chosen: [[{ player: 2 }]] }; } return p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined; });
  expect(offered).toEqual([1, [[{ player: 0 }, { player: 2 }]]]);
  expect([t.sc.find('Deep Elk').zone, t.sc.find('Deep Elk').controller]).toEqual(['battlefield', 1]);
  // Seat 0 has the most: no one to choose, so nothing happens in their own upkeep.
  const asked = t.asked.length;
  const u = playedWhole({ players: 2, battlefield: [[host(VOWS[0] as string), elk('Elk A')], []], libraries: [wood('A'), wood('B')], turn: { active: 1, step: 'end', priority: 1 } });
  upkeepOf(u, 0, () => undefined);
  expect([asked > 0, u.asked.filter((p) => p.body.k === 'targets').length]).toEqual([true, 0]);
});

it('damage to the one chosen, a hand for three cards, a creature card out of the graveyard', () => {
  const end = { turn: { active: 0, step: 'end', priority: 0 } } as const;
  const t = table([host(VOWS[4] as string)], [], [], { life: [20, 10], ...end });
  upkeepOf(t, 1, both(say(true), aimAt([0])));
  expect(life(t, 0)).toBe(19);
  const u = table([host(VOWS[3] as string)], [], [], { hands: [[elk('Held 1'), elk('Held 2')], [elk('Held 3')]], ...end });
  upkeepOf(u, 1, both(say(true), aimAt([0])));
  expect([u.hand(1).length, ...where(u, 'Held 3')]).toEqual([4, 'graveyard']);   // (Three, and the card of the draw step.)
  const v = table([host(VOWS[2] as string)], [], [], { graveyards: [[], [elk('Lost Elk')]], ...end });
  upkeepOf(v, 1, both(say(true), aimAt([0]), pick('Lost Elk')));
  expect([...where(v, 'Lost Elk'), v.sc.find('Lost Elk').owner]).toEqual(['hand', 1]);
});

it('until end of combat: gone by the second main phase, and a creature that cannot block meanwhile', () => {
  const t = table([host('Whenever ~ attacks, it gets +2/+0 until end of combat.', '1/1'), host("Whenever ~ attacks, target creature can't block this combat.", '1/1', '{1}', 'Other Host')], [], [elk()]);
  const before = life(t, 1);
  const seen: (number | null)[] = [];
  const blockers: string[][] = [];
  fight(t, [['Test Host', 1], ['Other Host', 1]], [], (p, x) => { if (p.body.k === 'targets') return aimAt(['Test Elk'])(p, x); return undefined; });
  blockers.push(...t.asked.flatMap((p) => (p.body.k === 'blockers' ? [p.body.options.filter((o) => o.canBlock.length > 0).map((o) => o.id)] : [])));
  seen.push(...size(t, 'Test Host'));
  expect([before - life(t, 1), seen, blockers.flat()]).toEqual([4, [1, 1], []]);
});

it('reads these as well', () => {
  for (const text of [
    'At the beginning of your upkeep, sacrifice ~ unless you pay {B} or {3}.',
    'At the beginning of your upkeep, sacrifice ~ unless you pay {R}{R} or 2 life.',
    'When ~ enters, return up to two lands you control to their owner\'s hand.',
    'Whenever ~ attacks, defending player reveals the top card of their library. If it\'s a land card, that player puts it into their hand.',
    'At the beginning of each player\'s draw step, that player exiles the top card of their library. If it\'s a land card, the player puts it onto the battlefield.',
    'At the beginning of your upkeep, if ~ is the only creature card in your graveyard, you may return ~ to the battlefield.',
    "Whenever you attack, if you've activated a loyalty ability this turn, untap target attacking creature.",
    'At the beginning of your upkeep, choose flying, first strike, or trample. ~ gains that ability until your next upkeep.',
    'At the beginning of your upkeep, count the number of permanents you control. Your life total becomes that number.',
    'At the beginning of your upkeep, ~ deals 3 damage to you and attacks this turn if able.',
    'Whenever ~ becomes tapped while it has a -1/-1 counter on it, remove a -1/-1 counter from it.',
    "Whenever a nontoken permanent is put into a player's graveyard from the battlefield, that player loses 1 life.",
    'Whenever you attack the player who has the initiative, create a Treasure token.',
    'At the beginning of your upkeep, return target card with a cycling ability from your graveyard to your hand.',
    "At the beginning of each opponent's draw step, that player draws an additional card for each growth counter on ~, then ~ deals damage to the player equal to the number of cards in their hand.",
    'Until end of combat, target creature gets +1/+1.',
  ]) { const r = readings(text.startsWith('Until') ? written('Test Charm', 'Instant', '{1}', text) : host(text, '2/2')); expect([text, ...r]).toEqual([text, ...r.map(() => 'understood')]); }
});

it('a land on top goes to the hand of the one it belongs to, and one of two costs keeps ~', () => {
  const t = table([host("Whenever ~ attacks, defending player reveals the top card of their library. If it's a land card, that player puts it into their hand.", '2/2')]);
  fight(t, [['Test Host', 1]]);
  expect([t.hand(0).length, t.hand(1).length]).toEqual([0, 1]);
  for (const yes of [true, false]) {
    const u = table([host('At the beginning of your upkeep, sacrifice ~ unless you pay {R}{R} or 2 life.')], [], [], { turn: { active: 1, step: 'end', priority: 1 } });
    upkeepOf(u, 0, say(yes));
    expect(where(u, 'Test Host')).toEqual([yes ? 'battlefield' : 'graveyard']);
  }
});

it('an enchantment that becomes an Aura on what it brings back, and takes it along', () => {
  const text = `When ~ enters, if it's on the battlefield, it becomes an Aura with "enchant creature put onto the battlefield with Test Host." Put target creature card from a graveyard onto the battlefield under your control and attach ~ to it. When ~ leaves the battlefield, that creature's controller sacrifices it.`;
  const t = table([], [host(text, undefined, '{2}'), written('Test Cut', 'Instant', '{1}', 'Destroy target enchantment.')], [], { graveyards: [[], [elk('Lost Elk', 3, 3)]] });
  t.cast(0, 'Test Host', aimAt(['Lost Elk']));
  const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Host'));
  expect([t.sc.find('Lost Elk').zone, t.sc.find('Lost Elk').controller, d.subtypes.includes('Aura'), t.sc.find('Test Host').attachedTo]).toEqual(['battlefield', 0, true, { obj: t.sc.id('Lost Elk') }]);
  t.cast(0, 'Test Cut', aimAt(['Test Host']));
  expect(where(t, 'Lost Elk', 'Test Host')).toEqual(['graveyard', 'graveyard']);
  // With no creature card to choose it stays what it is.
  const u = table([], [host(text, undefined, '{2}')]);
  u.cast(0, 'Test Host');
  expect([u.sc.find('Test Host').zone, chars(u.sc.state, u.sc.lib, u.sc.id('Test Host')).subtypes]).toEqual(['battlefield', []]);
});

it('an Aura that brings its creature back tapped, and wakes it for a price', () => {
  const dance = written('Test Jig', 'Enchantment \u{2014} Aura', '{1}', `Enchant creature card in a graveyard
When this Aura enters, if it's on the battlefield, it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with this Aura." Put enchanted creature card onto the battlefield tapped under your control and attach this Aura to it. When this Aura leaves the battlefield, that creature's controller sacrifices it.
Enchanted creature gets +1/+1 and doesn't untap during its controller's untap step.
At the beginning of the upkeep of enchanted creature's controller, that player may pay {1}{B}. If the player does, untap that creature.`);
  for (const yes of [true, false]) {
    const t = table([basic('Swamp', 'B1'), basic('Swamp', 'B2')], [dance], [], { graveyards: [[elk('Lost Elk')], []] });
    t.cast(0, 'Test Jig', aimAt(['Lost Elk']));
    expect([...where(t, 'Lost Elk'), t.sc.find('Lost Elk').status.tapped, size(t, 'Lost Elk')]).toEqual(['battlefield', true, [3, 3]]);
    advance(t, (g) => g.turn.active === 1 && g.turn.step === 'main1');
    upkeepOf(t, 0, say(yes));
    expect(t.sc.find('Lost Elk').status.tapped).toBe(!yes);
  }
});

it('where the card lies in the graveyard, and since when a creature is yours', () => {
  const back = 'At the beginning of your upkeep, if this card is in your graveyard with three or more creature cards above it, you may put this card onto the battlefield.';
  const next = 'At the beginning of the end step, if this card is in your graveyard with a creature card directly above it, you may return this card to your hand.';
  const ghoul = '{B}: Return this card from your graveyard to the battlefield. Activate only during your upkeep and only if three or more creature cards are above this card.';
  for (const text of [back, next, ghoul]) expect(readings(host(text, '3/1'))).toEqual(['understood']);
  const five = ['E1', 'E2', 'E3'].map((n) => elk(n));
  // The last of the list is the top card.
  for (const [pile, zone] of [[[host(back, '3/1'), ...five], 'battlefield'], [[five[0], host(back, '3/1'), five[1], five[2]], 'graveyard']] as [CardSpec[], string][]) {
    const t = table([], [], [], { graveyards: [pile, []], turn: { active: 1, step: 'end', priority: 1 } });
    upkeepOf(t, 0, say(true));
    expect(where(t, 'Test Host')).toEqual([zone]);
  }
  for (const [pile, zone] of [[[host(next, '3/1'), five[0]], 'hand'], [[host(next, '3/1'), basic('Swamp', 'Bog'), five[0]], 'graveyard']] as [CardSpec[], string][]) {
    const t = table([], [], [], { graveyards: [pile, []] });
    advance(t, (g) => g.turn.active === 1, say(true));
    expect(where(t, 'Test Host')).toEqual([zone]);
  }
});

it('only while it is there', () => {
  const t = table([], [host("When ~ enters, if it's on the battlefield, it deals damage equal to its power to target creature an opponent controls and that creature deals damage equal to its power to ~.", '3/3', '{1}')], [elk('Test Ogre', 2, 4)]);
  t.cast(0, 'Test Host', aimAt(['Test Ogre']));
  expect([t.sc.find('Test Ogre').damage, t.sc.find('Test Host').damage]).toEqual([3, 2]);
  expect(readings(host("Whenever a creature dies, if it's on the battlefield, draw a card."))).not.toEqual(['understood']);
});

it('a creature that must attack, but not in the turn it came', () => {
  const raider = host("At the beginning of your end step, if ~ didn't attack this turn, it deals 2 damage to you unless it came under your control this turn.", '2/3');
  const t = table([raider], [{ ...raider, card: { ...raider.card, name: 'New Host' } }]);
  const before = life(t, 0);
  t.cast(0, 'New Host');
  advance(t, (g) => g.turn.active === 1);
  expect(before - life(t, 0)).toBe(2);
});

it('what an opponent sacrifices or discards is yours, but only out of a graveyard', () => {
  const text = 'Whenever an opponent sacrifices a nontoken permanent or discards a permanent card, you may put that card from a graveyard onto the battlefield under your control.';
  const edict = (): CardSpec => written('Test Edict', 'Sorcery', '{1}', 'Target player sacrifices a creature.');
  const claw = (): CardSpec => written('Test Claw', 'Sorcery', '{1}', 'Target player discards a card.');
  const t = table([host(text)], [edict(), claw()], [elk('Their Elk')], { hands: [[edict(), claw()], [elk('Held Elk')]] });
  t.cast(0, 'Test Edict', both(aimAt([1]), say(true)));
  t.cast(0, 'Test Claw', both(aimAt([1]), say(true)));
  expect(['Their Elk', 'Held Elk'].map((n) => [t.sc.find(n).zone, t.sc.find(n).controller])).toEqual([['battlefield', 0], ['battlefield', 0]]);
  const u = table([host(text), host('If a card or token would be put into a graveyard from anywhere, exile it instead.', undefined, '{1}', 'Test Void')], [edict()], [elk('Their Elk')]);
  u.cast(0, 'Test Edict', both(aimAt([1]), say(true)));
  expect(where(u, 'Their Elk')).toEqual(['exile']);
});

it('the damage of several creatures together, one copy of each token, and two or nothing', () => {
  const herd = (n: string): CardSpec => written(n, 'Creature \u{2014} Ox', '{1}', 'Trample', { pt: '2/2' });
  const t = table([host('Whenever one or more creatures you control with trample deal combat damage to a player, create an X/X green Dinosaur Beast creature token with trample, where X is the amount of damage those creatures dealt to that player.'), herd('Ox A'), herd('Ox B'), elk()]);
  fight(t, [['Ox A', 1], ['Ox B', 1], ['Test Elk', 1]]);
  const made = t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.tokenDef).map((id) => chars(t.sc.state, t.sc.lib, id).power);
  expect(made).toEqual([4]);
  const u = table([host("Whenever one or more tokens your opponents control enter, for each of them, create a tapped token that's a copy of it. This ability triggers only once each turn.")], [], [], { hands: [[], [written('Test Den', 'Sorcery', '{1}', 'Create two 1/1 red Goblin creature tokens.')]], turn: { active: 1, step: 'main1', priority: 1 } });
  u.cast(1, 'Test Den');
  const mine = u.sc.state.zones.battlefield.map((id) => u.sc.state.objects[id]).filter((o) => o?.tokenDef && o.controller === 0);
  expect(mine.map((o) => [o && chars(u.sc.state, u.sc.lib, o.id).power, o?.status.tapped])).toEqual([[1, true], [1, true]]);
  const v = table([host("Whenever ~ deals combat damage to a player, that player gets two rad counters if they don't have any rad counters. Otherwise, draw a card.", '1/1')]);
  fight(v, [['Test Host', 1]]);
  expect([v.sc.state.players[1]?.counters?.rad, v.hand(0).length]).toEqual([2, 0]);
});

it('reads these too', () => {
  for (const text of [
    'When ~ enters, you may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn, exile it instead.',
    'Whenever an opponent casts their first noncreature spell each turn, you recruit.',
    'Whenever ~ attacks, you may have it become a copy of another target Dinosaur you control, except it has this ability.',
  ]) expect([text, ...readings(host(text, '2/2'))]).toEqual([text, 'understood']);
});

it('all the cards that were put into a graveyard at one time are moved on, and no other', () => {
  const wood = (n: string): CardSpec => written(n, 'Basic Land \u{2014} Forest', '', '');
  const t = playedWhole({
    battlefield: [[host('Whenever one or more land cards are put into your graveyard from your library, put them onto the battlefield tapped.')], []],
    hands: [[written('Test Flood', 'Sorcery', '{1}', 'Mill three cards.')], []],
    libraries: [[wood('Wood A'), elk('Mid Elk'), wood('Wood B'), wood('Wood C')], []],
    graveyards: [[wood('Old Wood')], []],
    turn: { active: 0, step: 'main1', priority: 0 },
  });
  t.cast(0, 'Test Flood');
  expect(['Wood A', 'Wood B', 'Mid Elk', 'Wood C', 'Old Wood'].map((n) => t.sc.find(n).zone)).toEqual(['battlefield', 'battlefield', 'graveyard', 'library', 'graveyard']);
  expect([t.sc.find('Wood A').status.tapped, t.sc.find('Wood B').status.tapped]).toEqual([true, true]);
});

it('a card that may be played only on turns of such an attack (CR 508.1)', () => {
  const pit = (): CardSpec => written('Test Pit', 'Creature \u{2014} Ox', '{1}', 'When ~ enters, exile the top card of your library. During any turn you attacked with two or more Elks, you may play that card.', { pt: '1/1' });
  const t = playedWhole({
    battlefield: [[elk('Elk A'), elk('Elk B'), elk('Elk C'), host('Whenever two or more creatures you control attack, draw a card.', undefined, '{1}', 'Test Drum')], []],
    hands: [[pit()], []], libraries: [[basic('Forest', 'top'), ...wood('A')], wood('B')], turn: { active: 0, step: 'main1', priority: 0 },
  });
  t.cast(0, 'Test Pit');
  const may = (): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'playLand' && t.sc.state.objects[h.action.obj]?.zone === 'exile');
  expect([t.sc.state.zones.exile.length, may()]).toEqual([1, false]);
  fight(t, [['Elk A', 1]]);
  advance(t, (s) => s.turn.step === 'main2');
  expect(may()).toBe(false);
  advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1' && s.turn.number > 1);
  fight(t, [['Elk B', 1], ['Elk C', 1]]);
  advance(t, (s) => s.turn.step === 'main2');
  expect(may()).toBe(true);
  advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
  expect(may()).toBe(false);
  for (const text of [
    'Whenever one or more tokens you control attack a player, exile the top card of your library. During any turn you attacked with a token, you may play that card.',
    'When this creature enters, exile the top card of your library. During any turn you attacked with this creature, you may play that card.',
    'Whenever this creature attacks, if defending player has more cards in hand than you, exile the top card of their library. During any turn you attacked with a Rogue, you may cast that card and you may spend mana as though it were mana of any color to cast that spell.',
  ]) expect([text, ...readings(host(text, '2/2'))]).toEqual([text, 'understood']);
});

describe('doors unlocked and locked by an effect (CR 709.5)', () => {
  const hall = (): CardSpec => written('Attic // Cellar', 'Enchantment \u{2014} Room', '{1} // {4}', 'Creatures you control get +1/+1.\n\n---\n\nWhen you unlock this door, you gain 3 life.');
  const door = (label: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: p.body.options.find((o) => o === label) ?? 'none' } : undefined);
  it('the locked one is unlocked, and what triggers on that does', () => {
    const t = table([host('Whenever you gain life, draw a card.', undefined, '{1}', 'Test Well')], [hall(), written('Test Key', 'Sorcery', '{1}', 'Unlock a locked door of a Room you control.'), written('Test Latch', 'Sorcery', '{1}', 'Lock or unlock a door of target Room you control.')]);
    t.cast(0, 'Attic // Cellar', say(true));
    t.cast(0, 'Test Key');
    expect([life(t, 0), t.sc.state.objects[t.sc.state.zones.battlefield.at(-1) as string]?.unlocked]).toEqual([43, [0, 1]]);
    t.cast(0, 'Test Latch', both(aimAt(['Attic // Cellar']), door('lock Attic')));
    expect([life(t, 0), t.sc.state.objects[t.sc.state.zones.battlefield.at(-1) as string]?.unlocked]).toEqual([43, [1]]);
  });
  it('with no locked door nothing happens, and the card is taken or the door unlocked', () => {
    const text = 'When ~ enters, return an enchantment card from your graveyard to your hand or unlock a locked door of a Room you control.';
    const t = table([], [host(text, '2/2')], [], { graveyards: [[written('Old Rite', 'Enchantment', '{1}', '')], []] });
    t.cast(0, 'Test Host', option(0));
    expect(where(t, 'Old Rite')).toEqual(['hand']);
  });
});

it('all colors, equipped, how often the Ring tempted', () => {
  const t = table([host('Whenever you cast a multicolored spell, scry 1. If that spell was all colors, you gain 4 life.')], [written('Test Rainbow', 'Sorcery', '{W}{U}{B}{R}{G}', 'You gain 1 life.'), written('Test Pair', 'Sorcery', '{W}{U}', 'You gain 1 life.')]);
  t.cast(0, 'Test Pair');
  t.cast(0, 'Test Rainbow');
  expect(life(t, 0)).toBe(46);
  const u = table([host('Whenever ~ attacks, the Ring tempts you. Then if ~ is your Ring-bearer and the Ring has tempted you two or more times this game, draw a card.', '2/2')]);
  fight(u, [['Test Host', 1]]);
  expect(u.hand(0).length).toBe(0);
  advance(u, (s) => s.turn.active === 0 && s.turn.step === 'main1' && s.turn.number > 1);
  const before = u.hand(0).length;
  fight(u, [['Test Host', 1]]);
  expect(u.hand(0).length - before).toBe(1);
  const v = table([elk('Armed Elk'), elk('Bare Elk'), written('Test Blade', 'Artifact \u{2014} Equipment', '{1}', 'Equipped creature gets +1/+0.\nEquip {1}')], [written('Test Lesson', 'Instant', '{1}', "Target creature gains haste until end of turn. If that creature is equipped, it gains flying until end of turn."), written('Test Primer', 'Instant', '{1}', "Target creature gains haste until end of turn. If that creature is equipped, it gains flying until end of turn.")]);
  const equip = legalActions(v.sc.state, v.sc.lib, 0).find((h) => h.action.t === 'activate' && h.action.obj === v.sc.id('Test Blade'))?.action as { ability: number };
  v.activate(0, 'Test Blade', equip.ability, aimAt(['Armed Elk']));
  v.cast(0, 'Test Lesson', aimAt(['Armed Elk']));
  v.cast(0, 'Test Primer', aimAt(['Bare Elk']));
  expect(['Armed Elk', 'Bare Elk'].map((n) => chars(v.sc.state, v.sc.lib, v.sc.id(n)).keywords.includes('flying'))).toEqual([true, false]);
});

it('what the other player allows, or is given, and what follows only then', () => {
  const heavy = 'Whenever ~ attacks, defending player may have you draw a card. If they do, untap ~ and remove it from combat.';
  const yes = table([host(heavy, '5/5')]);
  fight(yes, [['Test Host', 1]], [], say(true));
  expect([yes.hand(0).length, life(yes, 1)]).toEqual([1, 40]);
  const no = table([host(heavy, '5/5')]);
  fight(no, [['Test Host', 1]], [], say(false));
  expect([no.hand(0).length, life(no, 1)]).toEqual([0, 35]);
  const t = table([host('Whenever ~ deals combat damage to a player, that player gains control of ~. If they do, you draw that many cards.', '2/2')]);
  fight(t, [['Test Host', 1]]);
  expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Host')).controller, t.hand(0).length]).toEqual([1, 2]);
  const u = table([], [written('Test Scorch', 'Instant', '{1}', "~ deals 2 damage to any target. If a player is dealt damage this way, they can't gain life for the rest of the game."), written('Test Balm', 'Sorcery', '{1}', 'Each player gains 5 life.')]);
  u.cast(0, 'Test Scorch', aimAt([1]));
  u.cast(0, 'Test Balm');
  expect([life(u, 0), life(u, 1)]).toEqual([45, 38]);
});

it('reads these as well', () => {
  for (const text of [
    'Whenever a card is put into an opponent\'s graveyard from anywhere, if ~ has three or more quest counters on it, you may have that player lose 2 life. If you do, you gain 2 life.',
    "When ~ enters, if they're not a token, create two tokens that are copies of them, except the tokens aren't legendary.",
    "Whenever ~ attacks, destroy target nonbasic land defending player controls, and creatures that player controls without flying can't block this turn.",
    'Whenever a permanent card is put into your graveyard from your library, exile it with a croak counter on it.',
    'When ~ enters, put a +1/+1 counter on each of any number of target creatures and a charge counter on each of any number of target artifacts.',
    "Whenever you sacrifice ~ or another artifact, you may pay {2}. If you do, at the beginning of the next end step, create a token that's a copy of that artifact.",
    "At the beginning of your end step, if you gained life this turn, create a 1/1 white Cat creature token. Then if you have the city's blessing, for each token you control that entered this turn, create a token that's a copy of it.",
    'Whenever you attack, double the number of each kind of counter on each Spider and legendary creature you control.',
    'At the beginning of combat on your turn, target creature gains your choice of first strike or vigilance until end of turn. If that creature is equipped, it gains first strike and vigilance until end of turn instead.',
  ]) expect([text, ...readings(host(text, '2/2'))]).toEqual([text, 'understood']);
});

it('mana at the next main phase of this turn, and never in another turn (CR 603.7b)', () => {
  const t = table([host('Whenever ~ attacks, add {C}{C} at the beginning of your next main phase this turn.', '2/2')]);
  fight(t, [['Test Host', 1]]);
  expect([t.sc.state.turn.step, t.sc.state.players[0]?.pool.length, t.sc.state.delayed.length]).toEqual(['main2', 2, 0]);
});

it('turned face up, or a counter', () => {
  const text = 'Whenever a creature you control deals combat damage to a player, turn that creature face up or put a +1/+1 counter on it.';
  const t = table([host(text), elk()], [written('Test Veil', 'Sorcery', '{1}', 'Manifest the top card of your library.')], [], { libraries: [[elk('Hidden Elk', 4, 4), ...wood('A')], wood('B')] });
  t.cast(0, 'Test Veil');
  fight(t, [['Test Elk', 1]], [], option(1));
  expect(countersOf(t, 'Test Elk')).toBe(1);
  advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1' && s.turn.number > 1);
  expect(t.sc.find('Hidden Elk').status.faceDown).toBe(true);
  fight(t, [['Hidden Elk', 1]], [], option(0));
  expect([t.sc.find('Hidden Elk').status.faceDown, countersOf(t, 'Hidden Elk')]).toEqual([false, 0]);
});

it('a payment together with exiling what died, and a card discarded before another is drawn', () => {
  const text = "Whenever another nontoken creature you control dies, you may pay 2 life and exile it. If you do, create a token that's a copy of that creature, except it's 1/1 and has toxic 1.";
  const t = table([host(text), elk('Lost Elk', 3, 3)], [bolt()]);
  t.cast(0, 'Test Bolt', both(aimAt(['Lost Elk']), say(true)));
  const lost = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === 'Lost Elk');
  expect([life(t, 0), t.sc.state.zones.exile.length, lost.map((d) => d.power)]).toEqual([38, 1, [1]]);
  const claw = "When ~ enters, look at target player's hand. You may choose a card from it. If you do, that player discards that card, then draws a card.";
  for (const taken of [true, false]) {
    const u = table([], [host(claw, '2/2')], [], { hands: [[host(claw, '2/2')], [elk('Held Elk')]] });
    u.cast(0, 'Test Host', both(aimAt([1]), taken ? pick('Held Elk') : pick()));
    expect([where(u, 'Held Elk')[0], u.hand(1).length]).toEqual(taken ? ['graveyard', 1] : ['hand', 1]);
  }
});

it('a token the card itself names is known by that name', () => {
  const dog = host("Whenever ~ attacks, if you don't control a creature named Old Darkstar, create Old Darkstar, a legendary 2/2 white and black Dog creature token.", '3/3');
  expect(learnNames([dog.card as never])).toContain('Old Darkstar');
  expect(compileCard(dog.card as never, null, { names: learnNames([dog.card as never]) }).faces.flatMap((f) => f.abilities).map((a) => a.conf)).toEqual(['understood']);
});

it('and these', () => {
  for (const text of [
    'When ~ enters, exile cards from the top of your library until you exile a nonland permanent card. Put that card onto the battlefield or into your hand.',
    'Whenever you attack, if a Pirate and a Vehicle attacked this combat, draw three cards, then discard two cards.',
    "Whenever you cast a spell, if it's the second creature spell you cast this turn, you may return ~ from your graveyard to the battlefield.",
    'Whenever you cast a spell with mana value 4 or greater, you may exile the top card of your library. If you do, you may play that card until you exile another card with ~.',
    'When ~ enters, discard your hand. Each opponent sacrifices a creature of their choice for each card discarded this way.',
    "Whenever ~ attacks, if he's equipped, each opponent loses X life and you gain X life, where X is the number of Equipment attached to him.",
    "When you cast this spell, if you've cast another spell this turn, copy this spell.",
    "Whenever a creature dies, if another creature is on the battlefield, return the first card to the battlefield under its owner's control at the beginning of the next end step.",
    'Whenever a creature dies, tap all untapped creatures that share a creature type with it or untap all tapped creatures that share a creature type with it.',
    "Whenever a creature you control with menace becomes blocked, defending player sacrifices a creature of their choice that's blocking it.",
    'When ~ enters, search your library for a basic Plains card and reveal it. If an opponent controls more lands than you, put it onto the battlefield tapped. Otherwise, put it into your hand. Then shuffle.',
    'When ~ enters, you may search your library for a basic land card, reveal it, then shuffle and put that card on top. If you control a Dragon, put that card onto the battlefield tapped instead.',
    'When ~ enters, you may search your library for an artifact card, reveal it, then shuffle. Put that card into your hand if you control an Assassin. Otherwise, put that card on top of your library.',
  ]) expect([text, ...readings(host(text, '2/2'))]).toEqual([text, 'understood']);
});

it('another card put into your graveyard, but not the permanent itself', () => {
  const t = table([host('Whenever another card is put into your graveyard from anywhere, you gain 1 life.', '2/2'), elk()], [bolt(), written('Second Bolt', 'Instant', '{R}', 'Destroy target creature.')]);
  t.cast(0, 'Test Bolt', aimAt(['Test Elk']));
  expect(life(t, 0)).toBe(42);
  t.cast(0, 'Second Bolt', aimAt(['Test Host']));
  expect(life(t, 0)).toBe(42);
});

it('and these too', () => {
  for (const text of [
    'Whenever one or more +1/+1 counters are put on one or more Humans you control, draw a card. This ability triggers only once each turn.',
    'When ~ enters, exile up to one target creature card from a graveyard. If a card is put into exile this way, look at the top three cards of your library, then put one of those cards into your hand and the rest into your graveyard.',
    "Whenever ~ attacks alone, return her to her owner's hand. If you do, each opponent loses 2 life and you gain 2 life.",
    "When ~ dies, return him to the battlefield under his owner's control with a +1/+1 counter on him. He loses all abilities and gains haste.",
    "Whenever you cast a Spirit or Arcane spell, destroy all permanents with that spell's mana value.",
    "Whenever you cast a Spirit or Arcane spell, you may gain control of target creature with that spell's mana value until end of turn.",
    "Whenever a permanent is returned to a player's hand, that player discards a card.",
    'Whenever ~ becomes blocked by a creature, the blocking creature gets -1/-1 until end of turn.',
    "Whenever you attack a player, target creature that's attacking that player gains first strike until end of turn.",
  ]) expect([text, ...readings(host(text, '2/2'))]).toEqual([text, 'understood']);
});

it('"this spell" is not said in other words when its own name is', () => {
  const text = 'Bargain\n~ deals 2 damage to target creature or planeswalker. If this spell was bargained, instead it deals 3 damage to that permanent and you scry 1.\nIf a permanent dealt damage by ~ would die this turn, exile it instead.';
  expect(new Set(readings(written('Test Tower', 'Instant', '{R}', text)))).toEqual(new Set(['understood']));
});
