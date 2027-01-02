import { describe, expect, it } from 'vitest';
import { hashState } from '../clone.js';
import { getDef, printedName, printedValues } from '../library.js';
import { invariants, isSummoningSick, objectsIn, type GameState } from '../state.js';
import {
  artifact, asCommander, basic, commander, creature, enchantment, expectInvariants, find, findAll, instant, land, libraryOf,
  placed, planeswalker, scenario, sorcery, token, tokenDefOf, type CardSpec,
} from './scenario.js';

const EM = '\u{2014}';
const bear = creature('Bear', '{1}{G}', 2, 2, { keywords: ['trample'], subtypes: ['Bear'] });
const chief = commander('Chief', '{2}{G}{W}', 3, 4);

describe('card builders', () => {
  it.each<[string, CardSpec, Partial<CardSpec['card']>]>([
    ['creature', bear, { name: 'Bear', manaCost: '{1}{G}', typeLine: 'Creature ' + EM + ' Bear', pt: '2/2', text: 'trample', isToken: false }],
    ['commander', chief, { typeLine: 'Legendary Creature', pt: '3/4' }],
    ['basic land', basic('Forest'), { name: 'Forest', typeLine: 'Basic Land ' + EM + ' Forest', manaCost: '' }],
    ['basic land with its own name', basic('Island', 'Snowy Pond'), { name: 'Snowy Pond', typeLine: 'Basic Land ' + EM + ' Island' }],
    ['land', land('Twin Peaks', ['R', 'G']), { typeLine: 'Land' }],
    ['instant', instant('Zap', '{R}'), { typeLine: 'Instant', text: 'Zap does something.' }],
    ['sorcery', sorcery('Plan', '{2}{U}', { text: 'Draw two cards.' }), { typeLine: 'Sorcery', text: 'Draw two cards.' }],
    ['artifact', artifact('Sword', '{2}', { subtypes: ['Equipment'] }), { typeLine: 'Artifact ' + EM + ' Equipment' }],
    ['enchantment', enchantment('Glow', '{W}'), { typeLine: 'Enchantment' }],
    ['planeswalker', planeswalker('Quill', '{3}{U}', 4), { typeLine: 'Legendary Planeswalker', loyalty: '4' }],
    ['token', token('Sprite', 1, 1, { keywords: ['flying'] }), { typeLine: 'Creature ' + EM + ' Sprite', isToken: true, pt: '1/1' }],
  ])('%s', (_label, card, expected) => {
    expect(card.card).toMatchObject(expected);
  });

  it('give keywords and mana as data, and spells an unread text', () => {
    expect(bear.extra).toMatchObject([{ kind: 'keyword', kw: 'trample', conf: 'understood' }]);
    expect(land('Twin Peaks', ['R', 'G']).extra).toMatchObject([{ kind: 'activated', mana: true, cost: { tap: true }, effect: { steps: [{ op: 'addMana', choices: [['R'], ['G']] }] } }]);
    expect(land('Vault', ['CC']).extra).toMatchObject([{ effect: { steps: [{ choices: [['C', 'C']] }] } }]);
    expect(basic('Forest').extra).toStrictEqual([]);
    expect(instant('Zap', '{R}').extra).toMatchObject([{ kind: 'unread', conf: 'none', text: 'Zap does something.' }]);
    expect(instant('Zap', '{R}', { keywords: ['flash'] }).extra).toMatchObject([{ kind: 'keyword', kw: 'flash' }]);
  });

  it('mark commanders', () => {
    expect(chief.commander).toBe(true);
    expect(bear.commander).toBe(false);
    expect(asCommander(bear).commander).toBe(true);
    expect(bear.commander).toBe(false);
  });

  it('read back through the library with the right characteristics', () => {
    const lib = libraryOf([[bear, chief, basic('Forest'), planeswalker('Quill', '{3}{U}', 4)]]);
    expect(getDef(lib, '0/bear').faces[0]).toMatchObject({
      name: 'Bear', manaValue: 2, colors: ['G'], types: ['creature'], subtypes: ['Bear'], supertypes: [],
      power: { n: 2, star: false }, toughness: { n: 2, star: false },
    });
    expect(getDef(lib, '0/chief').faces[0]).toMatchObject({ supertypes: ['legendary'], colors: ['W', 'G'], manaValue: 4 });
    expect(getDef(lib, '0/chief').colorIdentity).toStrictEqual(['W', 'G']);
    expect(getDef(lib, '0/forest').faces[0]).toMatchObject({ supertypes: ['basic'], types: ['land'], subtypes: ['Forest'], manaCost: [], colors: [] });
    expect(getDef(lib, '0/quill').faces[0]).toMatchObject({ types: ['planeswalker'], loyalty: { n: 4, star: false } });
    expect(Object.values(lib.defs).flatMap((d) => d.warnings)).toStrictEqual([]);
  });

  it('make a token definition', () => {
    const def = tokenDefOf(token('Sprite', 1, 1, { keywords: ['flying'], colors: ['U'] }));
    expect(def).toMatchObject({ def: null, values: { name: 'Sprite', colors: ['U'], types: ['creature'], subtypes: ['Sprite'], power: { n: 1, star: false } } });
    expect(Object.isFrozen(def.values)).toBe(false);
  });
});

describe('scenario: mid-game', () => {
  it('defaults to two players in a first main phase with nothing anywhere', () => {
    const { state } = scenario();
    expect(state).toMatchObject({ seats: 2, stage: 'playing', v: 0, agenda: [], pending: null, result: null });
    expect(state.turn).toMatchObject({ number: 3, active: 0, step: 'main1', priority: 0, tbaDone: true, combat: null });
    expect(state.players.map((p) => [p.life, p.kept, p.lastTurn])).toStrictEqual([[40, true, 3], [40, true, 2]]);
    expect(Object.keys(state.objects)).toHaveLength(0);
  });

  it.each([2, 3, 4])('builds a valid table for %d players', (players) => {
    const lists = <T>(make: (seat: number) => T[]): T[][] => Array.from({ length: players }, (_, seat) => make(seat));
    const sc = scenario({
      players,
      battlefield: lists(() => [bear, basic('Forest')]),
      hands: lists(() => [instant('Zap', '{R}')]),
      libraries: lists(() => [bear, bear, bear]),
      graveyards: lists((seat) => (seat === 0 ? [sorcery('Plan', '{U}')] : [])),
      command: lists(() => [chief]),
    });
    expect(invariants(sc.state, sc.lib)).toStrictEqual([]);
    expect(sc.state.zones.battlefield).toHaveLength(players * 2);
    expect(sc.state.zones.library.map((l) => l.length)).toStrictEqual(Array(players).fill(3));
    expect(sc.all('Chief').map((o) => o.zone)).toStrictEqual(Array(players).fill('command'));
    // Bear, Forest, Zap and Chief for every seat, Plan for seat 0 only.
    expect(Object.keys(sc.lib.defs)).toHaveLength(players * 4 + 1);
  });

  it.each([0, 1, 9, 2.5])('refuses %d players', (players) => {
    expect(() => scenario({ players })).toThrow(/players must be/);
  });

  it('puts cards where they were listed, owned by that seat', () => {
    const sc = scenario({
      players: 3,
      battlefield: [[], [bear], []],
      hands: [[], [], [instant('Zap', '{R}')]],
      exile: [[artifact('Sword', '{2}')], [], []],
    });
    expect(sc.find('Bear')).toMatchObject({ zone: 'battlefield', owner: 1, controller: 1, kind: 'card' });
    expect(sc.find('Zap')).toMatchObject({ zone: 'hand', owner: 2 });
    expect(sc.find('Sword')).toMatchObject({ zone: 'exile', owner: 0 });
    expect(sc.state.zones.hand).toStrictEqual([[], [], [sc.id('Zap')]]);
    expect(sc.card('Bear')).toMatchObject({ owner: 1, def: '1/bear', commander: false, castsFromCommand: 0, obj: sc.id('Bear') });
  });

  it('lists a library top first and a graveyard bottom first', () => {
    const sc = scenario({
      libraries: [[creature('Top', '{G}', 1, 1), creature('Middle', '{G}', 1, 1), creature('Bottom', '{G}', 1, 1)]],
      graveyards: [[creature('Old', '{G}', 1, 1), creature('New', '{G}', 1, 1)]],
    });
    const names = (zone: 'library' | 'graveyard') => objectsIn(sc.state, zone, 0).map((o) => printedName(sc.state, sc.lib, o));
    expect(names('library')).toStrictEqual(['Bottom', 'Middle', 'Top']);
    expect(names('graveyard')).toStrictEqual(['Old', 'New']);
  });

  it('applies battlefield state', () => {
    const sc = scenario({
      players: 2,
      battlefield: [
        [placed(bear, { tapped: true, damage: 1, counters: { '+1/+1': 2 }, sick: true }), placed(artifact('Sword', '{2}'), { attachedTo: 'Bear' })],
        [placed(creature('Thief', '{U}', 1, 1), { controller: 0 })],
      ],
    });
    const b = sc.find('Bear');
    expect(b).toMatchObject({ status: { tapped: true }, damage: 1, counters: { '+1/+1': 2 } });
    expect(isSummoningSick(sc.state, b)).toBe(true);
    expect(isSummoningSick(sc.state, sc.find('Sword'))).toBe(false);
    expect(sc.find('Sword').attachedTo).toStrictEqual({ obj: b.id });
    expect(sc.find('Thief')).toMatchObject({ owner: 1, controller: 0 });
    expect(sc.find('Thief', { controller: 0 }).id).toBe(sc.id('Thief', { owner: 1 }));
  });

  it('refuses battlefield state on a card placed elsewhere, and tokens off the battlefield', () => {
    expect(() => scenario({ hands: [[placed(bear, { tapped: true }) as unknown as CardSpec]] })).toThrow(/battlefield state/);
    expect(() => scenario({ hands: [[token('Sprite', 1, 1)]] })).toThrow(/only be on the battlefield/);
    expect(() => scenario({ battlefield: [[placed(artifact('Sword', '{2}'), { attachedTo: 'Nobody' })]] })).toThrow(/expected one object named "Nobody"/);
    expect(() => scenario({ players: 2, hands: [[], [], [bear]] })).toThrow(/more lists than players/);
  });

  it('places tokens as tokens', () => {
    const sc = scenario({ battlefield: [[token('Sprite', 1, 1, { keywords: ['flying'] })]] });
    const sprite = sc.find('Sprite');
    expect(sprite).toMatchObject({ kind: 'token', card: null, tokenDef: { def: '0/sprite', values: { name: 'Sprite' } } });
    expect(Object.keys(sc.state.cards)).toHaveLength(0);
    expect(printedValues(sc.state, sc.lib, sprite)?.abilities).toMatchObject([{ kw: 'flying' }]);
  });

  it('sets the turn, life, pools and settings asked for', () => {
    const { state } = scenario({
      players: 4,
      turn: { number: 9, active: 2, step: 'declareBlockers', priority: null },
      life: [40, 12, 1],
      pools: ['GG', '', 'rc'],
      settings: { trustPartial: true },
    });
    expect(state.turn).toMatchObject({ number: 9, active: 2, step: 'declareBlockers', priority: null });
    expect(state.players.map((p) => p.life)).toStrictEqual([40, 12, 1, 40]);
    expect(state.players.map((p) => p.lastTurn)).toStrictEqual([7, 8, 9, 6]);
    expect(state.players.map((p) => p.pool.map((m) => m.type).join(''))).toStrictEqual(['GG', '', 'RC', '']);
    expect(state.settings).toMatchObject({ trustPartial: true, startingLife: 40, freeFirstMulligan: true });
    expect(() => scenario({ pools: ['Q'] })).toThrow(/not a type of mana/);
  });

  it('shares one definition between copies of a card, per owner', () => {
    const sc = scenario({ battlefield: [[bear, bear], [bear]] });
    expect(Object.keys(sc.lib.defs).sort()).toStrictEqual(['0/bear', '1/bear']);
    expect(Object.keys(sc.state.cards)).toHaveLength(3);
    expect(sc.all('Bear')).toHaveLength(3);
    expect(sc.all('Bear', { owner: 0 })).toHaveLength(2);
    expect(() => sc.find('Bear')).toThrow(/found 3/);
    expect(() => sc.card('Bear')).toThrow(/found 3/);
    expect(sc.card('Bear', 1).owner).toBe(1);
  });

  it('is deterministic: the same options give the same state, a new seed gives new ids', () => {
    const build = (seed?: number): GameState => scenario({ seed, players: 3, battlefield: [[bear], [bear], []], hands: [[chief]] }).state;
    expect(hashState(build())).toBe(hashState(build()));
    expect(build(7)).toStrictEqual(build(7));
    expect(Object.keys(build(7).objects)).not.toStrictEqual(Object.keys(build(8).objects));
  });

  it('gives random, unrelated ids', () => {
    const { state } = scenario({ libraries: [Array<CardSpec>(40).fill(bear)] });
    const ids = Object.keys(state.objects);
    expect(new Set(ids).size).toBe(40);
    for (const id of ids) expect(id).toMatch(/^o[0-9a-z]{10}$/);
    for (const key of Object.keys(state.cards)) expect(key).toMatch(/^k[0-9a-z]{10}$/);
  });
});

describe('scenario: start of game', () => {
  const deck = (n: number): CardSpec[] => [chief, ...Array<CardSpec>(n).fill(bear)];

  it('sets up commanders, shuffled libraries and opening hands, waiting for mulligans', () => {
    const sc = scenario({ players: 4, decks: [deck(30), deck(30), deck(30), deck(30)] });
    const s = sc.state;
    expect(s).toMatchObject({ stage: 'mulligan', pending: null });
    expect(s.turn).toMatchObject({ number: 0, priority: null });
    expect(s.agenda).toStrictEqual([{ k: 'mulligan', round: 0, phase: 'declare', stage: 0, memo: {} }]);
    expect(s.zones.hand.map((h) => h.length)).toStrictEqual([7, 7, 7, 7]);
    expect(s.zones.library.map((l) => l.length)).toStrictEqual([23, 23, 23, 23]);
    expect(sc.all('Chief').map((o) => [o.zone, o.revealedTo])).toStrictEqual(Array(4).fill(['command', 'all']));
    expect(Object.values(s.cards).filter((c) => c.commander)).toHaveLength(4);
    expect(s.players.every((p) => !p.kept && p.life === 40)).toBe(true);
    expectInvariants(s, sc.lib);
  });

  it('shuffles by seed, or keeps the listed order when asked', () => {
    const cards = Array.from({ length: 20 }, (_, i) => creature('Card ' + i, '{1}', 1, 1));
    const order = (opts: { seed?: number; shuffle?: boolean }): string[] => {
      const sc = scenario({ decks: [cards, []], draw: 0, ...opts });
      return objectsIn(sc.state, 'library', 0).map((o) => printedName(sc.state, sc.lib, o) as string).reverse();
    };
    const listed = cards.map((c) => c.card.name);
    expect(order({ shuffle: false })).toStrictEqual(listed);
    expect(order({ seed: 1 })).toStrictEqual(order({ seed: 1 }));
    expect(order({ seed: 1 })).not.toStrictEqual(order({ seed: 2 }));
    expect(order({ seed: 1 })).not.toStrictEqual(listed);
    expect([...order({ seed: 1 })].sort()).toStrictEqual([...listed].sort());
  });

  it('draws from the top, and no more than the library holds', () => {
    const cards = Array.from({ length: 5 }, (_, i) => creature('Card ' + i, '{1}', 1, 1));
    const sc = scenario({ decks: [cards, cards], shuffle: false, draw: 2 });
    expect(objectsIn(sc.state, 'hand', 0).map((o) => printedName(sc.state, sc.lib, o))).toStrictEqual(['Card 0', 'Card 1']);
    expect(scenario({ decks: [cards, []] }).state.zones.hand.map((h) => h.length)).toStrictEqual([5, 0]);
  });
});

describe('finding objects and checking states', () => {
  it('finds by name and narrows by zone, owner and controller', () => {
    const sc = scenario({ battlefield: [[bear], []], hands: [[bear], [bear]] });
    expect(findAll(sc.state, sc.lib, 'Bear')).toHaveLength(3);
    expect(find(sc.state, sc.lib, 'Bear', { zone: 'battlefield' }).zone).toBe('battlefield');
    expect(find(sc.state, sc.lib, 'Bear', { zone: 'hand', owner: 1 }).owner).toBe(1);
    expect(findAll(sc.state, sc.lib, 'Bear', { controller: 0 })).toHaveLength(2);
    expect(findAll(sc.state, sc.lib, 'Nobody')).toStrictEqual([]);
    expect(() => find(sc.state, sc.lib, 'Nobody')).toThrow(/found 0/);
  });

  it('follows sc.state when a test replaces it', () => {
    const sc = scenario({ battlefield: [[bear]] });
    const other = scenario({ seed: 2, battlefield: [[bear]] });
    const before = sc.id('Bear');
    sc.state = other.state;
    expect(sc.id('Bear')).not.toBe(before);
    expect(sc.id('Bear')).toBe(other.id('Bear'));
  });

  it('expectInvariants passes a sound state and lists what is wrong with a broken one', () => {
    const sc = scenario({ battlefield: [[bear]], hands: [[chief]] });
    expect(() => expectInvariants(sc.state, sc.lib)).not.toThrow();
    sc.state.zones.exile.push(sc.id('Bear'));
    sc.state.players[1]!.seat = 0;
    expect(() => expectInvariants(sc.state, sc.lib)).toThrow(/invariants broken:\n.*players\[1\]\.seat is 0\n.*two places/);
  });
});
