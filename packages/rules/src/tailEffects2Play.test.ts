// Wordings one to six cards print: read, and one game with an invented card for each construct.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Step } from './state.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { countersOf, fight, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const ant = creature('Test Ant', '{G}', 1, 1);
const cow = creature('Test Cow', '{G}', 3, 3);
const until = (t: PlayTable, step: Step): void => { const n = t.sc.state.turn.number; advance(t, (x) => x.turn.step === step && (step === 'end' || x.turn.number > n)); t.settle(); };
const spell = (text: string, cost = '{B}') => readCard('Test Spell', 'Sorcery', cost, text);
const host = (text: string) => readCard('Test Host', 'Artifact', '{1}', text);
const where = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const held = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).controller;

describe('read', () => {
  it.each([
    "Target player reveals their hand. You choose a green or white creature card from it. You gain life equal to that creature card's toughness, then that player discards that card.",
    'Target opponent reveals their hand. You may choose a nonland card from it. If you do, that player exiles that card. If a nonblack card is exiled this way, exile a card from your hand.',
    "Target player reveals their hand, then you choose a card other than a basic land card from it. Search that player's graveyard, hand, and library for all cards with the same name as the chosen card and exile them. Then that player shuffles.",
    "Target opponent reveals their hand. Exile all noncreature, nonland cards from that player's hand and graveyard.",
    'Target player reveals the top four cards of their library. You choose two of those cards and put them into that player\'s graveyard. Put the rest on top of their library in any order.',
    'You may choose a creature card in your graveyard. If you do, return it to the battlefield with an additional +1/+1 counter on it.',
    'Choose a creature at random that attacked this turn. Destroy that creature.',
    "Exile all creatures. Each player may put any number of creature cards from their hand onto the battlefield. Then put all cards exiled this way into their owners' hands.",
    "Put target creature card from an opponent's graveyard onto the battlefield tapped under your control, then exile that player's graveyard.",
    'If an opponent has more cards in hand than you, draw two cards. Draw three cards instead if an opponent has at least four more cards in hand than you.',
    "~ deals 1 damage to any target. That permanent's controller or that player creates a 1/1 green Squirrel creature token.",
    'Put a +1/+1 counter on target suspected creature you control. You may have it become no longer suspected.',
    'Target snow permanent isn\'t snow until end of turn.',
    "Create two 2/2 colorless Wizard creature tokens. If this spell was cast from a graveyard, put a +1/+1 counter on each of them for every three cards in your graveyard.",
    "Target creature you control gets +1/+0 until end of turn if you've cast another instant or sorcery spell this turn. Then it deals damage equal to its power to up to one target creature an opponent controls.",
  ])('%s', (text) => expect(readings(written('Test Spell', 'Sorcery', '{B}', text))).toEqual(['understood']));
  it.each([
    '{T}: Gain control of target creature for as long as you control ~. When ~ leaves the battlefield or becomes untapped, destroy that creature. It can\'t be regenerated.',
    '{2}{B}, {T}: Put target creature card from a graveyard onto the battlefield under your control. When ~ becomes untapped or you lose control of ~, exile that creature.',
    '{3}: Target creature you control gains islandwalk until end of turn. When ~ leaves the battlefield this turn, destroy that creature.',
  ])('one ability: %s', (text) => expect(readings(written('Test Host', 'Artifact', '{1}', text))).toEqual(['understood']));
});

describe('hands and libraries that are seen', () => {
  it('a player names a card and turns the top one up (CR 201.4)', () => {
    const t = playedWhole({ battlefield: [[host('{0}: Target player chooses a card name, then reveals the top card of their library. If that card has the chosen name, that player puts it into their hand. Otherwise, they put it into their graveyard and ~ deals 2 damage to them.')], []], libraries: [deck, [ant, cow, ...deck]] });
    const call = (name: string) => t.activate(0, 'Test Host', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : p.body.k === 'chooseType' ? (expect(p.seat).toBe(1), { k: 'chooseType', type: name }) : undefined));
    call('Test Ant');
    expect([t.names(t.hand(1)), t.life(1)]).toStrictEqual([['Test Ant'], 40]);
    call('Test Ant');
    expect([where(t, 'Test Cow'), t.life(1)]).toStrictEqual(['graveyard', 38]);
  });
  it('a creature card of theirs comes to you', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Target opponent reveals their hand. You may put a creature card from it onto the battlefield under your control. That creature gains haste. Sacrifice it at the beginning of the next end step.')], [ant, basic('Forest')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell', (p) => (p.seat === 0 && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Ant')] } : undefined));
    expect([where(t, 'Test Ant'), held(t, 'Test Ant')]).toStrictEqual(['battlefield', 0]);
    until(t, 'end');
    expect(where(t, 'Test Ant')).toBe('graveyard');
  });
  it('a nonland card of the hand, or any card of the graveyard', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Target opponent reveals their hand. You choose a nonland card from it or a card from their graveyard. Exile that card. You lose 1 life.')], [ant, basic('Forest')]], graveyards: [[], [basic('Swamp')]], libraries: [deck, deck] });
    let offered = 0;
    t.cast(0, 'Test Spell', (p) => { if (p.seat !== 0 || p.body.k !== 'chooseObjects') return undefined; offered = p.body.from.length; return { k: 'chooseObjects', objs: [t.sc.id('Swamp')] }; });
    expect([offered, where(t, 'Swamp'), t.hand(1).length]).toStrictEqual([2, 'exile', 2]);
  });
  it('one goes back and the rest into that graveyard', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell("Look at the top three cards of target player's library. Put one back and the rest into that player's graveyard.")], []], libraries: [deck, [ant, cow, basic('Swamp'), ...deck]] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect([t.sc.state.zones.graveyard[1]?.length, t.sc.state.zones.library[1]?.length]).toStrictEqual([2, 13]);
  });
  it('draws the difference', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Target opponent discards two cards. If fewer than two cards were discarded this way, you draw cards equal to the difference.')], [ant]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(t.hand(0)).toHaveLength(1);
  });
});

describe('what comes back', () => {
  it('a card of your graveyard, with a counter, without a target (CR 608.2d)', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('Return a creature card from your graveyard to the battlefield with a +1/+1 counter on it.')], []], graveyards: [[ant], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([where(t, 'Test Ant'), countersOf(t, 'Test Ant')]).toStrictEqual(['battlefield', 1]);
  });
  it("one at random out of an opponent's graveyard", () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell("Choose a creature card at random from target opponent's graveyard. Put that card onto the battlefield under your control.")], []], graveyards: [[cow], [ant, basic('Swamp')]], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect([where(t, 'Test Ant'), held(t, 'Test Ant'), where(t, 'Test Cow')]).toStrictEqual(['battlefield', 0, 'graveyard']);
  });
});

describe('what waits for its source (CR 603.7c)', () => {
  const thief = (ends: string) => playedWhole({ battlefield: [[host('{T}: Gain control of target creature. ' + ends + ', destroy that creature.')], [ant]], hands: [[readCard('Test Word', 'Instant', '{U}', 'Untap target artifact.'), readCard('Test Gift', 'Instant', '{U}', 'Target opponent gains control of target artifact you control.'), readCard('Test Blast', 'Instant', '{U}', 'Destroy target artifact.')], []], libraries: [deck, deck] });
  it.each([
    ['When ~ leaves the battlefield or becomes untapped', 'Test Word', 'graveyard'], ['When ~ leaves the battlefield or becomes untapped', 'Test Blast', 'graveyard'], ['When ~ leaves the battlefield or becomes untapped', 'Test Gift', 'battlefield'],
    ['When ~ becomes untapped or you lose control of ~', 'Test Gift', 'graveyard'], ['When ~ becomes untapped or you lose control of ~', 'Test Blast', 'graveyard'],
  ])('%s: %s', (ends, by, goes) => {
    const t = thief(ends);
    t.activate(0, 'Test Host', 0);
    expect(held(t, 'Test Ant')).toBe(0);
    t.cast(0, by);
    expect(where(t, 'Test Ant')).toBe(goes);
  });
  it('a creature the active player had from the start of the turn, destroyed when it stayed at home', () => {
    const text = "{0}: Choose target non-Wall creature the active player has controlled continuously since the beginning of the turn. That creature attacks this turn if able. Destroy it at the beginning of the next end step if it didn't attack this turn.";
    const t = playedWhole({ battlefield: [[host(text), cow], [ant]], libraries: [deck, deck] });
    const offered: string[] = [];
    advance(t, (s) => s.turn.step === 'main2');
    t.activate(0, 'Test Host', 0, (p) => { if (p.body.k === 'targets') offered.push(...t.names(p.body.legal[0]?.flatMap((o) => ('obj' in o ? [o.obj] : [])) ?? [])); return undefined; });
    expect(where(t, 'Test Cow')).toBe('battlefield');
    until(t, 'end');
    expect([offered.includes('Test Ant'), where(t, 'Test Cow'), where(t, 'Test Ant')]).toStrictEqual([false, 'graveyard', 'battlefield']);
  });
});

describe('conditions and amounts', () => {
  it.each([[['Forest', 'Island'], 2], [['Island'], 1], [[], 0]] as const)('otherwise, if: %s', (lands, n) => {
    const t = playedWhole({ battlefield: [lands.map((l) => basic(l)), []], hands: [[spell('If you control a Forest, draw two cards. Otherwise, if you control an Island, draw a card.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(t.hand(0)).toHaveLength(n);
  });
  it('for every three', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell('You gain 2 life for every three cards in your graveyard.')], []], graveyards: [deck.slice(0, 7), []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(t.life(0)).toBe(44);
  });
  it("another instant or sorcery spell this turn", () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[spell("If you've cast another instant or sorcery spell this turn, you gain 3 life."), readCard('Test Spell 2', 'Instant', '{U}', "If you've cast another instant or sorcery spell this turn, you gain 3 life.")], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Spell 2');
    expect(t.life(0)).toBe(43);
  });
  it('each controller pays or not, for each creature', () => {
    const t = playedWhole({ battlefield: [[], [ant, cow]], hands: [[spell('For each creature, its controller loses 2 life unless they pay {1}.')], []], libraries: [deck, deck] });
    let asked = 0;
    t.cast(0, 'Test Spell', (p) => (p.seat === 1 && p.body.k === 'yesNo' ? { k: 'yesNo', yes: asked++ === 0 } : undefined));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
  });
});

describe('descriptions', () => {
  it('whose controller controls an Island', () => {
    const t = playedWhole({ battlefield: [[host('{0}: Destroy target creature whose controller controls an Island.'), basic('Island'), cow], [ant]], libraries: [deck, deck] });
    t.activate(0, 'Test Host', 0);
    expect([where(t, 'Test Cow'), where(t, 'Test Ant')]).toStrictEqual(['graveyard', 'battlefield']);
  });
  it('with power X', () => {
    const t = playedWhole({ battlefield: [[host('{X}: Put a +1/+1 counter on target creature with power X.'), ant, cow], []], libraries: [deck, deck] });
    t.activate(0, 'Test Host', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
    expect([countersOf(t, 'Test Ant'), countersOf(t, 'Test Cow')]).toStrictEqual([0, 1]);
  });
  it('becomes snow', () => {
    const t = playedWhole({ battlefield: [[ant], []], hands: [[spell('Target nonsnow permanent becomes snow until end of turn.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test Spell');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ant')).supertypes).toContain('snow');
  });
});

describe('combat', () => {
  it('X target attacking creatures become blocked (CR 509.1h)', () => {
    const t = playedWhole({ battlefield: [[host('Whenever you attack, X target attacking creatures become blocked, where X is the number of Forests you control.'), basic('Forest'), cow], []], libraries: [deck, deck] });
    fight(t, [['Test Cow', 1]]);
    expect(t.life(1)).toBe(40);
  });
  it("can't block this combat (CR 511.3)", () => {
    const t = playedWhole({ battlefield: [[host("{0}: Target creature can't block this combat."), cow], [ant]], libraries: [deck, deck] });
    t.activate(0, 'Test Host', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ant') }]] } : undefined));
    expect(JSON.stringify(t.sc.state).includes('cantBlock"')).toBe(true);
    fight(t, [['Test Cow', 1]]);
    expect([t.life(1), JSON.stringify(t.sc.state).includes('cantBlock"')]).toStrictEqual([37, false]);
  });
});
