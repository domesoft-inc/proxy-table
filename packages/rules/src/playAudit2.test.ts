// Readings that played as if right and were not, found by playing what real cards print, each with
// invented cards: the second list of the audit by play.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { apply, waitingOn } from './engine.js';
import { decide, newMemory } from './bot/index.js';
import { advance } from './testing/advance.js';
import { aimAt, both, fight, pick, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, scenario, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text: string): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard(name, 'Instant', '{1}', text);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []);
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const modes = (...m: number[]): Chooser => (p) => (p.body.k === 'modes' ? { k: 'modes', modes: m } : undefined);
/** The activated ability of that permanent whose text has these words. */
const use = (t: PlayTable, seat: number, name: string, words: string, choose?: Chooser): void => {
  const at = chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.span.text.includes(words));
  t.activate(seat, name, at, choose);
};

describe('a permanent given "During your turn, this creature has first strike" (CR 613.1f, 613.8a)', () => {
  const spire = readCard('Test Spire', 'Land', '', '{T}: Add {U} or {R}.\n{U}{R}: Until end of turn, this land becomes a 2/1 blue and red Elemental creature with "During your turn, this creature has first strike." It\'s still a land.');
  const keywords = (t: PlayTable, name: string): string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
  it('has it in combat on its controller\'s turn: the blocker deals no damage', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[spire], [ox()]] });
    use(t, 0, 'Test Spire', 'becomes');
    expect(keywords(t, 'Test Spire')).toStrictEqual(['firstStrike']);
    fight(t, [['Test Spire', 1]], [['Test Ox', 'Test Spire']]);
    expect([board(t), yard(t, 1)]).toStrictEqual([['Test Spire'], ['Test Ox']]);
    advance(t, (s) => s.turn.active === 1);
    expect([keywords(t, 'Test Spire'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Spire')).types]).toStrictEqual([[], ['land']]);
  });
  it('and not on another player\'s turn', () => {
    const t = playTable({ libraries: lands(2), turn: { active: 1, priority: 0 }, battlefield: [[spire], [ox()]] });
    use(t, 0, 'Test Spire', 'becomes');
    expect([keywords(t, 'Test Spire'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Spire')).power]).toStrictEqual([[], 2]);
  });
  it('the same of what an Equipment gives; gone once it loses all abilities', () => {
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature has "During your turn, this creature has first strike."\nEquip {1}');
    const t = playTable({ libraries: lands(2), battlefield: [[ox(), blade], []], hands: [[spell('Test Hush', 'Target creature loses all abilities until end of turn.')], []] });
    use(t, 0, 'Test Blade', 'Equip', aimAt(['Test Ox']));
    expect(keywords(t, 'Test Ox')).toStrictEqual(['firstStrike']);
    t.cast(0, 'Test Hush', aimAt(['Test Ox']));
    expect(keywords(t, 'Test Ox')).toStrictEqual([]);
  });
});

describe('"exile that card from your graveyard" (CR 400.7, 608.2c)', () => {
  const heap = being('Test Heap', 'Construct', '2/1', 'Whenever you discard a card, you may exile that card from your graveyard. If you do, you may play that card this turn.');
  const loot = spell('Test Loot', 'Discard a card.');
  const shade = being('Test Shade', 'Shade', '1/1', "If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it.\n{T}, Sacrifice ~: Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost.");
  const table = (theirs: CardSpec[]): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[heap], theirs], hands: [[ox('Test Calf'), loot], []] });
    t.cast(0, 'Test Loot', both(pick('Test Calf'), say(true)));
    return t;
  };
  it('a card that was discarded into exile is not exiled from there and may not be played', () => {
    const t = table([shade]);
    expect(exiled(t)).toContain('Test Calf');
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Calf'), face: 'front' })).toContain('only from your hand');
  });
  it('one in the graveyard is, and may', () => {
    const t = table([]);
    expect(exiled(t)).toStrictEqual(['Test Calf']);
    t.cast(0, 'Test Calf');
    expect(board(t)).toStrictEqual(['Test Heap', 'Test Calf']);
  });
});

describe('a token that is a copy of a target, among several modes (CR 608.2b, 608.2h, 700.2)', () => {
  const insight = spell('Test Insight', "Choose one or more —\n• Counter target spell.\n• Return target nonland permanent to its owner's hand.\n• Create a token that's a copy of target creature you control.");
  const table = (): PlayTable => playTable({ libraries: lands(2), battlefield: [[ox()], [ox('Test Yak')]], hands: [[insight, spell('Test Kill', 'Destroy target creature.')], []] });
  it('nothing is created, and nothing is left to the players, when that creature is gone before', () => {
    const t = table();
    t.put(0, 'Test Insight', both(modes(1, 2), aimAt(['Test Yak'], ['Test Ox'])));
    t.cast(0, 'Test Kill', aimAt(['Test Ox']));
    expect([board(t), t.names(t.hand(1)), t.asked.some((p) => p.body.k === 'resolveByHand')]).toStrictEqual([[], ['Test Yak'], false]);
  });
  it('one the same spell returned to a hand first is copied as it last was, whatever modes were chosen', () => {
    const t = table();
    t.cast(0, 'Test Insight', both(modes(1, 2), aimAt(['Test Ox'], ['Test Ox'])));
    expect([board(t), t.names(t.hand(0)), t.asked.some((p) => p.body.k === 'resolveByHand')]).toStrictEqual([['Test Yak', 'Test Ox'], ['Test Kill', 'Test Ox'], false]);
  });
  it('one that is there is copied', () => {
    const t = table();
    t.cast(0, 'Test Insight', both(modes(2), aimAt(['Test Ox'])));
    expect(board(t)).toStrictEqual(['Test Ox', 'Test Yak', 'Test Ox']);
  });
});

describe('"If you cast this spell during your main phase, you may exile up to one other target ..." (CR 601.2c)', () => {
  const dust = spell('Test Dust', 'Exile target artifact or enchantment. If you cast this spell during your main phase, you may exile up to one other target artifact or enchantment.');
  const ring = (name: string): CardSpec => readCard(name, 'Artifact', '{1}', '');
  /** What was asked for, and what is left of the two rings and the one with ward. */
  const cast = (active: number, ...aimed: string[][]): { reqs: number; yesNo: number; left: string[] } => {
    const t = playTable({ libraries: lands(2), turn: { active, priority: 0 }, battlefield: [[], [ring('Ring A'), ring('Ring B')]], hands: [[dust], []] });
    t.cast(0, 'Test Dust', both(aimAt(...aimed), say(true)));
    return { reqs: t.asked.flatMap((p) => (p.body.k === 'targets' ? p.body.reqs : [])).length, yesNo: t.asked.filter((p) => p.body.k === 'yesNo').length, left: board(t) };
  };
  it('has one target when cast at any other time', () => {
    expect(cast(1, ['Ring A'])).toStrictEqual({ reqs: 1, yesNo: 0, left: ['Ring B'] });
  });
  it('has two in the main phase, and asks about the second only when one was chosen', () => {
    expect(cast(0, ['Ring A'], ['Ring B'])).toStrictEqual({ reqs: 2, yesNo: 1, left: [] });
    expect(cast(0, ['Ring A'], [])).toStrictEqual({ reqs: 2, yesNo: 0, left: ['Ring B'] });
  });
});

describe('a commander put into the hand from the command zone (CR 903.9b)', () => {
  const beacon = readCard('Test Beacon', 'Land', '', '{T}: Add {C}.\n{T}, Sacrifice this land: Put your commander into your hand from the command zone.');
  const hut = spell('Test Unsummon', "Return target creature to its owner's hand.");
  it('goes there, also for a player whose commanders always go to the command zone, and is not asked about', () => {
    for (const auto of [false, true]) {
      const t = playTable({ libraries: lands(2), battlefield: [[beacon], []], command: [[commander('Test Chief', '{1}', 2, 2)], []] });
      t.sc.state.players[0]!.stops.autoCommanderToCommand = auto;
      use(t, 0, 'Test Beacon', 'commander');
      expect([t.names(t.hand(0)), t.asked]).toStrictEqual([['Test Chief'], []]);
    }
  });
  it('one that comes from the battlefield is still asked about', () => {
    const t = playTable({ libraries: lands(2), battlefield: [[commander('Test Chief', '{1}', 2, 2)], []], hands: [[hut], []] });
    t.cast(0, 'Test Unsummon', aimAt(['Test Chief']));
    expect([t.asked.some((p) => p.body.k === 'commanderToCommand'), t.sc.find('Test Chief').zone]).toStrictEqual([true, 'command']);
  });
});

describe('the monarch dealt combat damage by one creature (CR 726.2)', () => {
  it('one ability triggers, so there is nothing to order; two creatures make two', () => {
    const steal = (raiders: string[]): unknown[] => {
      const t = playTable({ libraries: lands(2), turn: { active: 1, priority: 1 }, battlefield: [[], raiders.map((n) => ox(n))], hands: [[], []] });
      t.d.act(1, { t: 'fix', op: { op: 'monarch', seat: 0 } });
      const events = fight(t, raiders.map((n) => [n, 0]));
      return [events.filter((e) => e.e.k === 'trigger').length, t.asked.filter((p) => p.body.k === 'orderTriggers').length, t.sc.state.monarch];
    };
    expect(steal(['Test Ox'])).toStrictEqual([1, 0, 1]);
    expect(steal(['Test Ox', 'Test Yak'])).toStrictEqual([2, 1, 1]);
  });
});

describe('cards put into a library "in any order" (CR 401.4)', () => {
  const texts = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.body.text] : []));
  /** The library from its top. */
  const library = (t: PlayTable): string[] => t.names([...(t.sc.state.zones.library[0] ?? [])].reverse());
  const deck = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((n) => ox('Test ' + n));
  it('from the hand on top: the question says which one will be the top card', () => {
    const storm = spell('Test Storm', 'Draw three cards, then put two cards from your hand on top of your library in any order.');
    const t = playTable({ libraries: [deck, []], hands: [[storm], []] });
    t.cast(0, 'Test Storm', pick('Test One', 'Test Three'));
    expect(texts(t)).toStrictEqual(['Choose 2 of these to put on top of your library, one after the other: the last one you choose will be the top card.']);
    expect(library(t).slice(0, 3)).toStrictEqual(['Test Three', 'Test One', 'Test Four']);
  });
  it('is asked too with no more cards than that in the hand: their order is still to be said', () => {
    const calm = spell('Test Calm', 'Put two cards from your hand on top of your library in any order.');
    const t = playTable({ libraries: [deck, []], hands: [[calm, ox('Test Ay'), ox('Test Bee')], []] });
    t.cast(0, 'Test Calm', pick('Test Bee', 'Test Ay'));
    expect([texts(t).length, library(t).slice(0, 2)]).toStrictEqual([1, ['Test Ay', 'Test Bee']]);
  });
  const dig = (tail: string, order: Chooser): PlayTable => {
    const t = playTable({ libraries: [deck, []], hands: [[spell('Test Dig', 'Look at the top five cards of your library. Put two of them into your hand and the rest on the bottom of your library' + tail)], []] });
    t.cast(0, 'Test Dig', (p, tt) => (p.body.k !== 'chooseObjects' ? undefined : p.body.max === 2 ? pick('Test One', 'Test Five')(p, tt) : order(p, tt)));
    return t;
  };
  it('the rest of the cards looked at on the bottom: the player who looked chooses the order, in private', () => {
    const t = dig(' in any order.', pick('Test Four', 'Test Two', 'Test Three'));
    expect([t.names(t.hand(0)), library(t)]).toStrictEqual([['Test One', 'Test Five'], ['Test Six', 'Test Four', 'Test Two', 'Test Three']]);
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').every((p) => p.private && p.seat === 0)).toBe(true);
  });
  it('also when all of one kind are taken', () => {
    const t = playTable({ libraries: [[ox('Test One'), basic('Plains', 'Field A'), ox('Test Two'), ox('Test Three')], []], hands: [[spell('Test Sift', 'Reveal the top three cards of your library. Put all land cards from among them into your hand and the rest on the bottom of your library in any order.')], []] });
    t.cast(0, 'Test Sift', pick('Test Two', 'Test One'));
    expect([t.names(t.hand(0)), library(t)]).toStrictEqual([['Field A'], ['Test Three', 'Test Two', 'Test One']]);
  });
  it('those not chosen go under them as they lie; with a random order nothing is asked', () => {
    expect(library(dig(' in any order.', pick('Test Four')))).toStrictEqual(['Test Six', 'Test Four', 'Test Two', 'Test Three']);
    expect(library(dig(' in any order.', () => undefined))).toStrictEqual(['Test Six', 'Test Two', 'Test Three', 'Test Four']);
    expect(texts(dig(' in a random order.', () => undefined)).length).toBe(1);
  });
});

describe('the computer player and cards that go into a library in an order (CR 401.4)', () => {
  const plays = (text: string): { asked: number; left: string[] } => {
    const card = spell('Test Plan', text);
    const own = [card, ox('Test Elf', 1, 1), ox('Test Giant', 7, 7), ox('Test Ogre', 5, 5)];
    const sc = scenario({ players: 2, hands: [own, []], libraries: [Array.from({ length: 6 }, (_, i) => ox('Test Calf ' + i)), [basic('Plains')]], pools: ['WWWWWW', ''] });
    const all = [...own];
    let state = sc.state;
    const act = (seat: number, action: Parameters<typeof apply>[3]): void => {
      const r = apply(state, sc.lib, seat, action, state.v);
      if (!r.ok) throw new Error(r.reason);
      state = r.state;
    };
    act(0, { t: 'cast', obj: sc.id('Test Plan'), face: 'front' });
    let asked = 0;
    for (let n = 0; n < 30 && (state.zones.stack.length > 0 || state.pending !== null || state.casting !== null); n++) {
      const seat = waitingOn(state)[0]!.seat;
      const view = viewFor(state, sc.lib, seat);
      if (!view.myPrompt) { act(seat, { t: 'pass' }); continue; }
      if (view.myPrompt.body.k === 'chooseObjects') asked++;
      const card0 = (name: string) => { const c = all.find((x) => x.card.name === name)?.card; return c ? { manaCost: c.manaCost ?? '', typeLine: c.typeLine ?? '', text: c.text ?? '' } : undefined; };
      const move = decide(view, Object.assign(newMemory(), { stopsSet: true, turn: state.turn.number }), { level: 'steady', own: card0, dice: () => 0.99 });
      if (move?.t !== 'answer') throw new Error('no answer to ' + view.myPrompt.title);
      act(seat, move);
    }
    return { asked, left: (state.zones.hand[0] ?? []).map((id) => chars(state, sc.lib, id).name).sort() };
  };
  it('puts back the worst cards of its hand, not the best', () => {
    expect(plays('Put two cards from your hand on top of your library in any order.')).toStrictEqual({ asked: 1, left: ['Test Giant'] });
  });
  it('answers the question about the rest of the cards it looked at', () => {
    const r = plays('Look at the top five cards of your library. Put two of them into your hand and the rest on the bottom of your library in any order.');
    expect([r.asked, r.left.length]).toStrictEqual([2, 5]);
  });
});
