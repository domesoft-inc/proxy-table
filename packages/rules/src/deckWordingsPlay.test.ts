// Ten wordings of well-played cards, each carried out at the table: an ability given to an equipped creature that reaches
// others, protection with a condition for a player and their creatures, life lost paid in cards, life totals exchanged,
// cards two players reveal to each other, and what each of several opponents exiled.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playableActions } from './casting.js';
import type { ObjId } from './state.js';
import { explainAbility } from './text/explain.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, option, pick, playTable, readCard, say, written } from './testing/play.js';
import { asCommander, basic, creature, type CardSpec } from './testing/scenario.js';

const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const bear = (name = 'Test Bear', cost = '{1}{G}'): CardSpec => readCard(name, 'Creature — Bear', cost, '', '2/2');
const is = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const where = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const names = (t: PlayTable, ids: readonly ObjId[]): string[] => t.names(ids).sort();
const offered = (t: PlayTable, k = 0): string[] => {
  const body = t.asked.filter((p) => p.body.k === 'chooseObjects')[k]?.body;
  return body?.k === 'chooseObjects' ? names(t, body.from) : [];
};
const lib = (n = 6, tag = 'Filler'): CardSpec[] => Array.from({ length: n }, (_, i) => bear(tag + ' ' + i));
const says = (text: string): string[] => written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' }).extra.map((a) => (a.conf === 'understood' ? explainAbility(a) : 'by hand'));

describe('an ability given to a creature that gives other creatures a keyword (CR 613.1f, 613.8a)', () => {
  const wheel = (): CardSpec => readCard('Test Wheel', 'Artifact — Equipment', '{2}', 'Equipped creature gets +2/+2, has lifelink and "Other commanders you control get +2/+2 and have lifelink," and is a Bard in addition to its other types.\nEquip {1}');
  const equip = (t: PlayTable): number => playableActions(t.sc.state, t.sc.lib, 0).flatMap(({ action }) => (action.t === 'activate' && action.obj === t.sc.id('Test Wheel') ? [action.ability] : []))[0] ?? -1;
  const chief = (name: string): CardSpec => asCommander(creature(name, '{2}', 2, 2));
  it('reaches the other commanders of that player alone', () => {
    const t = playTable({ battlefield: [[wheel(), chief('Test Chief'), chief('Test Second'), bear()], [chief('Test Rival')]] });
    t.activate(0, 'Test Wheel', equip(t), aimAt(['Test Chief']));
    const seen = (name: string) => [is(t, name).power, is(t, name).toughness, is(t, name).keywords.includes('lifelink')];
    expect(seen('Test Chief')).toEqual([4, 4, true]);
    expect(is(t, 'Test Chief').subtypes).toContain('Bard');
    expect(seen('Test Second')).toEqual([4, 4, true]);
    expect(seen('Test Bear')).toEqual([2, 2, false]);
    expect(seen('Test Rival')).toEqual([2, 2, false]);
    expect(is(t, 'Test Second').subtypes).not.toContain('Bard');
  });
  it('the lifelink so given counts in combat', () => {
    const t = playTable({ battlefield: [[wheel(), chief('Test Chief'), chief('Test Second')], []], life: [20, 20] });
    t.activate(0, 'Test Wheel', equip(t), aimAt(['Test Chief']));
    fight(t, [['Test Second', 1]]);
    expect([t.life(0), t.life(1)]).toEqual([24, 16]);
  });
});

describe('"as long as ..., you and other ... you control have hexproof"', () => {
  const guard = (): CardSpec => readCard('Test Guard', 'Creature — Bear', '{1}', 'As long as Test Guard has a shield counter on him, you and other Bears you control have hexproof.', '2/2');
  const bolt = (): CardSpec => readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 1 damage to any target.');
  const targets = (t: PlayTable): unknown[] => {
    t.d.pass(0);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Bolt'), face: 'front' });
    const body = t.sc.state.pending?.prompts[0]?.body;
    return body?.k === 'targets' ? body.legal.flatMap((of) => of.map((x) => ('player' in x ? x.player : t.names([x.obj])[0]))) : [];
  };
  it.each([[1, false], [0, true]])('with %i shield counters', (n, open) => {
    const t = playTable({ battlefield: [[{ spec: guard(), counters: n > 0 ? { shield: n } : {} }, bear()], []], hands: [[], [bolt()]] });
    const legal = targets(t);
    expect(legal.includes(0)).toBe(open);
    expect(legal.includes('Test Bear')).toBe(open);
    expect(legal.includes('Test Guard')).toBe(true);
  });
});

describe('"for each 1 life you lost, exile a permanent you control or a card from your hand or graveyard"', () => {
  const pact = (): CardSpec => readCard('Test Pact', 'Enchantment', '{B}', 'Whenever you lose life, for each 1 life you lost, exile a permanent you control or a card from your hand or graveyard.');
  const drain = (n: number): CardSpec => readCard('Test Drain', 'Sorcery', '{B}', 'Target player loses ' + n + ' life.');
  it('asks for that many out of all three places', () => {
    let from: string[] = [];
    const t = playTable({ battlefield: [[pact(), bear('Test Ox')], [bear('Test Foe')]], hands: [[drain(3), bear('Test Held')], [bear('Test Hidden')]], graveyards: [[bear('Test Dead')], [bear('Test Gone')]] });
    t.cast(0, 'Test Drain', both(aimAt([0]), (p, x) => { if (p.body.k === 'chooseObjects') from = names(x, p.body.from); return pick('Test Held', 'Test Dead', 'Test Ox')(p, x); }));
    // (Test Drain itself lies in the graveyard by then.)
    expect(from).toEqual(['Test Dead', 'Test Drain', 'Test Held', 'Test Ox', 'Test Pact']);
    expect(['Test Held', 'Test Dead', 'Test Ox', 'Test Pact', 'Test Foe'].map((n) => where(t, n))).toEqual(['exile', 'exile', 'exile', 'battlefield', 'battlefield']);
    expect(byHand(t)).toBe(0);
  });
  it('with fewer things than life lost, all of them', () => {
    const t = playTable({ battlefield: [[pact()], []], hands: [[drain(5), bear('Test Held')], []] });
    t.cast(0, 'Test Drain', aimAt([0]));
    expect(['Test Held', 'Test Pact', 'Test Drain'].map((n) => where(t, n))).toEqual(['exile', 'exile', 'exile']);
  });
  it('takes tokens one by one out of many alike', () => {
    const t = playTable({ battlefield: [[pact()], []], hands: [[drain(2), readCard('Test Swarm', 'Sorcery', '{G}', 'Create thirty 1/1 green Frog creature tokens.')], []] });
    t.cast(0, 'Test Swarm');
    const frogs = (): number => t.sc.all('Frog').filter((o) => o.zone === 'battlefield').reduce((n, o) => n + (o.many ?? 1), 0);
    expect(frogs()).toBe(30);
    t.cast(0, 'Test Drain', both(aimAt([0]), pick('Frog', 'Frog')));
    expect([frogs(), where(t, 'Test Pact')]).toEqual([28, 'battlefield']);
  });
  it('the life of another player is nothing to it', () => {
    const t = playTable({ battlefield: [[pact()], []], hands: [[drain(3)], []] });
    t.cast(0, 'Test Drain', aimAt([1]));
    expect(offered(t)).toEqual([]);
  });
});

describe('"exchange life totals ... If you lost life this way, draw that many cards" (CR 701.12c)', () => {
  const swap = (): CardSpec => readCard('Test Swap', 'Creature — Bear', '{B}', 'When Test Swap enters, you may exchange life totals with target opponent. If you lost life this way, draw that many cards.', '1/1');
  const table = (life: number[]): PlayTable => playTable({ hands: [[swap()], []], libraries: [lib(8), lib(3, 'Other')], life });
  it('draws what was lost', () => {
    const t = table([12, 7]);
    t.cast(0, 'Test Swap', both(aimAt([1]), say(true)));
    expect([t.life(0), t.life(1), t.hand(0).length, t.hand(1).length, byHand(t)]).toEqual([7, 12, 5, 0, 0]);
  });
  it.each([['life was gained', [7, 12], true, [12, 7]], ['nothing is exchanged', [12, 7], false, [12, 7]], ['both are the same', [9, 9], true, [9, 9]]] as const)('draws nothing when %s', (_n, life, yes, then) => {
    const t = table([...life]);
    t.cast(0, 'Test Swap', both(aimAt([1]), say(yes)));
    expect([t.life(0), t.life(1), t.hand(0).length]).toEqual([...then, 0]);
  });
  it('the same of life simply lost', () => {
    const t = playTable({ hands: [[readCard('Test Toll', 'Sorcery', '{B}', 'You lose 3 life. If you lost life this way, draw that many cards.')], []], libraries: [lib(8), []], life: [20, 20] });
    t.cast(0, 'Test Toll');
    expect([t.life(0), t.hand(0).length]).toEqual([17, 3]);
  });
});

describe('"two target players each reveal the top card of their library" (CR 701.20a, 202.3)', () => {
  const duel = (): CardSpec => readCard('Test Duel', 'Sorcery', '{B}', 'Two target players each reveal the top card of their library. They each lose life equal to the mana value of the card revealed by the other player. Then they each put the card they revealed into their hand.');
  const top = (name: string, n: number): CardSpec => bear(name, '{' + n + '}');
  it('each loses for the card of the other and keeps their own', () => {
    const t = playTable({ players: 3, hands: [[duel()], [], []], libraries: [[top('Test One', 1)], [top('Test Two', 2)], [top('Test Five', 5)]], life: [20, 20, 20] });
    t.cast(0, 'Test Duel', aimAt([1, 2]));
    expect([t.life(0), t.life(1), t.life(2)]).toEqual([20, 15, 18]);
    expect([1, 2].map((s) => names(t, t.hand(s)))).toEqual([['Test Two'], ['Test Five']]);
    expect([where(t, 'Test One'), byHand(t)]).toEqual(['library', 0]);
  });
  it('an empty library reveals nothing', () => {
    const t = playTable({ hands: [[duel()], []], libraries: [[], [top('Test Five', 5)]], life: [20, 20] });
    t.cast(0, 'Test Duel', aimAt([0, 1]));
    expect([t.life(0), t.life(1), names(t, t.hand(1))]).toEqual([15, 20, ['Test Five']]);
  });
});

describe('"one or more of your opponents are dealt combat damage"', () => {
  const sprite = (): CardSpec => readCard('Test Sprite, Lost', 'Legendary Creature — Bear', '{U}', "When one or more of your opponents are dealt combat damage during your turn, draw two cards. If your library has no cards in it, you win the game. Test Sprite's owner shuffles him into their library.", '1/1');
  it('triggers once for two of them, and the card goes back', () => {
    const t = playTable({ players: 3, battlefield: [[sprite(), bear(), bear('Test Ox')], [], []], libraries: [lib(6), lib(), lib()] });
    fight(t, [['Test Bear', 1], ['Test Ox', 2]]);
    expect([t.hand(0).length, where(t, 'Test Sprite, Lost'), t.sc.state.stage, byHand(t)]).toEqual([2, 'library', 'playing', 0]);
  });
  it('wins with the library empty, also by drawing from it', () => {
    const t = playTable({ battlefield: [[sprite(), bear()], []], libraries: [lib(1), lib()] });
    // (The table is asked whether that is really so.)
    fight(t, [['Test Bear', 1]], [], say(true));
    expect(t.sc.state.result?.winners).toEqual([0]);
  });
});

describe('"activate only if an opponent has been dealt noncombat damage this turn"', () => {
  const imp = (): CardSpec => readCard('Test Imp', 'Creature — Imp', '{B}', '{B}: Return this card from your graveyard to the battlefield with a finality counter on it. Activate only if an opponent has been dealt noncombat damage this turn.', '1/1');
  const bolt = (): CardSpec => readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 1 damage to any target.');
  it.each([[1, 'battlefield'], [0, 'graveyard'], [null, 'graveyard']] as const)('damage to player %s', (to, zone) => {
    const t = playTable({ hands: [[bolt()], []], graveyards: [[imp()], []] });
    if (to !== null) t.cast(0, 'Test Bolt', aimAt([to]));
    if (zone === 'battlefield') t.activate(0, 'Test Imp', 0);
    else expect(() => t.activate(0, 'Test Imp', 0)).toThrow();
    expect(where(t, 'Test Imp')).toBe(zone);
  });
  it('combat damage is none', () => {
    const t = playTable({ battlefield: [[bear()], []], graveyards: [[imp()], []] });
    fight(t, [['Test Bear', 1]]);
    expect(t.life(1)).toBeLessThan(40);
    expect(() => t.activate(0, 'Test Imp', 0)).toThrow();
  });
});

describe('a number of two words: "twenty-five or more"', () => {
  const vault = (): CardSpec => readCard('Test Vault', 'Artifact', '{1}', '{0}: Draw a card. Activate only if there are twenty-five or more charge counters among artifacts you control.');
  it.each([[25, true], [24, false]])('%i counters', (n, ok) => {
    const t = playTable({ battlefield: [[{ spec: vault(), counters: { charge: n } }], []], libraries: [lib(), []] });
    if (ok) t.activate(0, 'Test Vault', 0); else expect(() => t.activate(0, 'Test Vault', 0)).toThrow();
    expect(t.hand(0).length).toBe(ok ? 1 : 0);
  });
});

describe('"for each opponent, choose a land card that player owns exiled this way"', () => {
  const scout = (): CardSpec => readCard('Test Scout', 'Creature — Bear', '{G}', 'When Test Scout enters, each opponent exiles the top X cards of their library, where X is the number of differently named lands you control. For each opponent, choose a land card that player owns exiled this way. You may play the chosen cards for as long as they remain exiled.', '1/1');
  it('one land of each of them can be played, and nothing else', () => {
    const t = playTable({ players: 3, hands: [[scout()], [], []], battlefield: [[basic('Forest'), basic('Plains'), basic('Plains'), basic('Swamp')], [], []],
      libraries: [lib(), [basic('Island', 'Test Cove'), basic('Island', 'Test Reef'), bear('Test Fish'), basic('Island', 'Test Deep')], [bear('Test Crab'), basic('Mountain', 'Test Peak'), bear('Test Goat'), bear('Test Ram')]] });
    t.cast(0, 'Test Scout', (p, x) => (p.body.k === 'chooseObjects' && x.names(p.body.from).includes('Test Reef') ? pick('Test Reef')(p, x) : undefined));
    expect(['Test Cove', 'Test Reef', 'Test Fish', 'Test Deep', 'Test Crab', 'Test Peak', 'Test Goat', 'Test Ram'].map((n) => where(t, n))).toEqual(['exile', 'exile', 'exile', 'library', 'exile', 'exile', 'exile', 'library']);
    expect(offered(t)).toEqual(['Test Cove', 'Test Reef']);
    expect(() => t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Cove'), face: 'front' })).toThrow();
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Reef'), face: 'front' });
    expect([t.sc.find('Test Reef').zone, t.sc.find('Test Reef').controller, byHand(t)]).toEqual(['battlefield', 0, 0]);
  });
});

describe('"remove a counter from a creature you control. If you do, draw a card"', () => {
  const beast = (): CardSpec => readCard('Test Beast', 'Creature — Bear', '{G}', 'When Test Beast enters, choose one —\n• Put a +1/+1 counter on Test Beast.\n• Remove a counter from a creature you control. If you do, draw a card.', '1/1');
  it('takes one off a creature that has some', () => {
    const t = playTable({ hands: [[beast()], []], battlefield: [[{ spec: bear(), counters: { '+1/+1': 2 } }, { spec: bear('Test Ox'), counters: { stun: 1 } }, bear('Test Bare')], [{ spec: bear('Test Foe'), counters: { '+1/+1': 1 } }]], libraries: [lib(), []] });
    t.cast(0, 'Test Beast', both(option(1), pick('Test Bear')));
    expect(offered(t)).toEqual(['Test Bear', 'Test Ox']);
    expect([countersOf(t, 'Test Bear'), countersOf(t, 'Test Ox', 'stun'), t.hand(0).length, byHand(t)]).toEqual([1, 1, 1, 0]);
  });
  it('draws nothing with no counter to take', () => {
    const t = playTable({ hands: [[beast()], []], battlefield: [[bear()], []], libraries: [lib(), []] });
    t.cast(0, 'Test Beast', option(1));
    expect(t.hand(0).length).toBe(0);
  });
});

describe('"activate only if ..." on a loyalty ability (CR 602.5b, 606.3)', () => {
  const sage = (text: string): CardSpec => readCard('Jace, Test Keeper', 'Legendary Planeswalker — Jace', '{U}', text);
  const draw = '[0]: Draw a card. Activate only if there are twenty-five or more loyalty counters among Jaces you control.';
  it.each([[25, true], [24, false]])('with %i loyalty counters', (n, ok) => {
    const t = playTable({ battlefield: [[{ spec: sage(draw), counters: { loyalty: n } }], []], libraries: [lib(), []] });
    if (ok) t.activate(0, 'Jace, Test Keeper', 0); else expect(() => t.activate(0, 'Jace, Test Keeper', 0)).toThrow();
    expect(t.hand(0).length).toBe(ok ? 1 : 0);
  });
  it('the condition is said, and a limit the game cannot keep there leaves the line by hand', () => {
    const read = (text: string): string[] => written('Test Keeper', 'Legendary Planeswalker — Jace', '{1}', text).extra.map((a) => (a.conf === 'understood' ? explainAbility(a) : 'by hand'));
    expect(read('[0]: Draw a card. Activate only if you control an artifact.')).toStrictEqual(['0: Draw a card. Activate only if you control an artifact.']);
    expect(read('[0]: Draw a card. Any player may activate this ability.')).toStrictEqual(['by hand']);
  });
  it('"empower Jace" on a Jace is the keyword action and not the card (CR 701.71a)', () => {
    const t = playTable({ battlefield: [[{ spec: sage('[+1]: Empower Jace X, where X is the number of Islands you control.'), counters: { loyalty: 3 } }, basic('Island'), basic('Island', 'Test Cove')], []] });
    t.activate(0, 'Jace, Test Keeper', 0);
    expect([countersOf(t, 'Jace, Test Keeper', 'loyalty'), t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).find((o) => o.kind === 'token')?.counters.loyalty, byHand(t)]).toEqual([4, 2, 0]);
  });
});

it('a condition on several sentences is said of all of them', () => {
  expect(says('As long as ~ has a shield counter on it, you and other Bears you control have hexproof.')).toStrictEqual(['As long as ~ has 1 or more shield counters on it, you and other Bears you control have hexproof.']);
});

describe('near misses stay by hand', () => {
  it.each([
    'When this creature enters, each opponent loses 2 life. If you lost life this way, draw that many cards.',
    'When this creature enters, two target players each reveal the top card of their library. They each lose life equal to the mana value of the card they revealed.',
    'Whenever you lose life, for each 1 life you lost, exile a permanent an opponent controls or a card from your hand or graveyard.',
  ])('%s', (text) => expect(says(text)).toStrictEqual(['by hand']));
});

