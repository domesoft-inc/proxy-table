// Payments by several players, each-player actions, mana spent and tokens made by name, read from
// invented card text and played through engine.apply (CR 101.4, 106, 111.4, 118.12, 601.2h).
import type { Card } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import type { Seat } from './state.js';
import { compileCard } from './text/compile.js';
import { aimAt, both, pick, playTable, readings, say, written, type Chooser } from './testing/play.js';
import { basic, defInput, type CardSpec } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { extendLibrary, makeDef } from './library.js';

const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const read = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(readings(card), name + ': ' + text).toStrictEqual(readings(card).map(() => 'understood'));
  expect(card.extra.length, name).toBeGreaterThan(0);
  return card;
};
/** The same, read knowing the other card names of the pool. */
const readWith = (names: readonly string[], name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  const extra = compileCard({ ...card.card, cmc: 0, printings: [] } as unknown as Card, null, { names: [...names, name] }).faces[0]?.abilities ?? [];
  expect(extra.map((a) => a.conf), name + ': ' + text).toStrictEqual(extra.map(() => 'understood'));
  return { ...card, extra };
};
const plain = (name: string, pt: string, type = 'Creature — Soldier') => written(name, type, '{1}', '', { pt });
const tokenCard = (c: CardSpec): CardSpec => ({ ...c, card: { ...c.card, isToken: true } });
const pool = (t: ReturnType<typeof playTable>, seat: Seat): number => (t.sc.state.players[seat]?.pool ?? []).length;
const handSize = (t: ReturnType<typeof playTable>, seat: Seat): number => t.hand(seat).length;
const bySeat = (answers: Partial<Record<Seat, boolean>>): Chooser => (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes: answers[prompt.seat] === true } : undefined);
const payPlan: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
const now = (t: ReturnType<typeof playTable>, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
/** Puts a token card into seat 0's card pool, as their deck's token entries are. */
const know = (t: ReturnType<typeof playTable>, card: CardSpec): void => { t.sc.lib = extendLibrary(t.sc.lib, [makeDef(defInput(0, card))]); };
const cards = (n: number, tag: string) => Array.from({ length: n }, (_, i) => basic('Forest', tag + ' ' + (i + 1)));

describe('each of several players decides about a payment (CR 118.12, 101.4)', () => {
  const toll = () => read('Test Tollkeeper', 'Sorcery', '{1}', "Each opponent may pay {2}. For each opponent who doesn't, you draw a card.");

  it('everybody answers in turn order before anybody pays, and each answer has its own outcome', () => {
    const t = playTable({ players: 3, hands: [[toll()], [], []], libraries: [cards(5, 'Top'), [], []] });
    const before = [pool(t, 1), pool(t, 2)];
    let poolAtSecondQuestion = -1;
    t.cast(0, 'Test Tollkeeper', both((prompt, tt) => {
      if (prompt.body.k === 'yesNo' && prompt.seat === 2) poolAtSecondQuestion = pool(tt, 1);
      return undefined;
    }, bySeat({ 1: true, 2: false }), payPlan));
    const asked = t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat);
    expect(asked).toStrictEqual([1, 2]);
    // Seat 1 had said yes, and had not paid yet, when seat 2 was asked.
    expect(poolAtSecondQuestion).toBe(before[0]);
    expect(pool(t, 1)).toBe((before[0] as number) - 2);
    expect(pool(t, 2)).toBe(before[1]);
    expect(handSize(t, 0)).toBe(1);
  });

  it('when everybody pays nothing follows; when nobody does it follows once for each', () => {
    const all = playTable({ players: 3, hands: [[toll()], [], []], libraries: [cards(5, 'Top'), [], []] });
    all.cast(0, 'Test Tollkeeper', both(say(true), payPlan));
    expect(handSize(all, 0)).toBe(0);
    const none = playTable({ players: 3, hands: [[toll()], [], []], libraries: [cards(5, 'Top'), [], []] });
    none.cast(0, 'Test Tollkeeper', say(false));
    expect(handSize(none, 0)).toBe(2);
  });

  it('a player who cannot pay is not asked and counts as not paying', () => {
    const t = playTable({ players: 3, pools: ['WWWUUUBBBRRRGGG', '', 'GG'], hands: [[toll()], [], []], libraries: [cards(5, 'Top'), [], []] });
    t.cast(0, 'Test Tollkeeper', both(say(true), payPlan));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([2]);
    expect(handSize(t, 0)).toBe(1);
  });

  it('"may have you draw a card. For each opponent who doesn\'t, ...": a choice with nothing to pay, "that player" the one who refused', () => {
    const judge = read('Test Arbiter', 'Sorcery', '{1}', "Each opponent may have you draw a card. For each opponent who doesn't, Test Arbiter deals 3 damage to that player and you create a tapped Treasure token.");
    const t = playTable({ players: 3, hands: [[judge], [], []], libraries: [cards(5, 'Top'), [], []] });
    t.cast(0, 'Test Arbiter', bySeat({ 1: false, 2: true }));
    expect([t.life(1), t.life(2)]).toStrictEqual([37, 40]);
    expect(handSize(t, 0)).toBe(1);
    expect(t.sc.all('Treasure').length).toBe(1);
    expect(t.sc.all('Treasure')[0]?.status.tapped).toBe(true);
  });

  it('the slip of a quote mark for the full stop reads the same', () => {
    read('Test Arbiter Two', 'Creature — Advisor', '{1}', "Whenever Test Arbiter Two deals combat damage to a player, each opponent may have you draw a card' For each opponent who doesn't, Test Arbiter Two deals 3 damage to that player and you create a tapped Treasure token.", '2/2');
  });

  it('"If no one does" stays one payment that decides it for all', () => {
    const gate = read('Test Gate', 'Sorcery', '{1}', 'Each opponent may pay {2}. If no one does, draw two cards.');
    const t = playTable({ players: 3, hands: [[gate], [], []], libraries: [cards(5, 'Top'), [], []] });
    t.cast(0, 'Test Gate', both(bySeat({ 1: false, 2: true }), payPlan));
    expect(handSize(t, 0)).toBe(0);
  });
});

describe('one cost shared between all players (CR 118.12a, 118.3)', () => {
  const levy = () => read('Test Levy', 'Sorcery', '{1}', 'Create a 4/4 Beast creature token unless all players pay a combined cost of {5}.');
  const offer = (amounts: Partial<Record<Seat, number>>): Chooser => (prompt) => (prompt.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: amounts[prompt.seat] ?? 0 } : undefined);

  it('paid in full between them: everybody pays their part and nothing is made', () => {
    const t = playTable({ players: 3, hands: [[levy()], [], []] });
    const before = [pool(t, 0), pool(t, 1), pool(t, 2)];
    t.cast(0, 'Test Levy', both(offer({ 0: 1, 1: 3, 2: 1 }), payPlan));
    expect(t.asked.filter((p) => p.body.k === 'chooseNumber').map((p) => p.seat)).toStrictEqual([0, 1, 2]);
    // (Seat 0 also paid {1} for the spell.)
    expect([pool(t, 0), pool(t, 1), pool(t, 2)]).toStrictEqual([(before[0] as number) - 2, (before[1] as number) - 3, (before[2] as number) - 1]);
    expect(t.sc.all('Beast').length).toBe(0);
  });

  it('not paid in full: nobody pays anything and the token is made', () => {
    const t = playTable({ players: 3, hands: [[levy()], [], []] });
    const before = [pool(t, 1), pool(t, 2)];
    t.cast(0, 'Test Levy', both(offer({ 0: 0, 1: 3, 2: 1 }), payPlan));
    expect([pool(t, 1), pool(t, 2)]).toStrictEqual(before);
    expect(t.sc.all('Beast').length).toBe(1);
  });

  it('once the cost is covered the players after are not asked', () => {
    const t = playTable({ players: 3, hands: [[levy()], [], []] });
    t.cast(0, 'Test Levy', both(offer({ 0: 5 }), payPlan));
    expect(t.asked.filter((p) => p.body.k === 'chooseNumber').map((p) => p.seat)).toStrictEqual([0]);
    expect(t.sc.all('Beast').length).toBe(0);
  });

  it('written with its moment last, it is the upkeep trigger', () => {
    const card = read('Test Warlord', 'Creature — Giant', '{4}', 'Create a 5/5 Dragon token at the beginning of your upkeep unless all players pay a combined cost of {5}', '5/5');
    const a = card.extra[0];
    expect(a?.kind === 'triggered' && a.when).toMatchObject({ ev: 'step', step: 'upkeep', whose: 'your' });
  });
});

describe('"pay {X}, where X is ..." (CR 107.3c)', () => {
  it('the same X is paid and used by what follows', () => {
    const drummer = read('Test Drummer', 'Sorcery', '{1}', 'You may pay {X}, where X is the number of creatures you control. If you do, create X 1/1 white Soldier creature tokens.');
    const t = playTable({ hands: [[drummer], []], battlefield: [[plain('Guard One', '1/1'), plain('Guard Two', '1/1')], []] });
    const before = pool(t, 0);
    t.cast(0, 'Test Drummer', both(say(true), payPlan));
    expect(pool(t, 0)).toBe(before - 1 - 2);
    expect(t.sc.all('Soldier').length).toBe(2);
  });
});

describe('each player does something with a permanent of their own choice (CR 101.4)', () => {
  it('"each player returns a creature they control to its owner\'s hand, then draws a card"', () => {
    const tide = read('Test Tide', 'Sorcery', '{1}', "Each player returns a creature they control to its owner's hand, then draws a card.");
    const t = playTable({
      players: 3, hands: [[tide], [], []], libraries: [cards(2, 'A'), cards(2, 'B'), cards(2, 'C')],
      battlefield: [[plain('Mine One', '1/1'), plain('Mine Two', '2/2')], [plain('Theirs One', '1/1'), plain('Theirs Two', '2/2')], [plain('Lone One', '1/1')]],
    });
    t.cast(0, 'Test Tide', (prompt, tt) => (prompt.body.k !== 'chooseObjects' ? undefined : pick(prompt.seat === 0 ? 'Mine Two' : 'Theirs One')(prompt, tt)));
    // In turn order; the player with one creature has nothing to choose.
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => p.seat)).toStrictEqual([0, 1]);
    expect(t.sc.find('Mine Two').zone).toBe('hand');
    expect(t.sc.find('Theirs One').zone).toBe('hand');
    expect(t.sc.find('Lone One').zone).toBe('hand');
    expect(t.sc.find('Mine One').zone).toBe('battlefield');
    expect([handSize(t, 0), handSize(t, 1), handSize(t, 2)]).toStrictEqual([2, 2, 2]);
  });

  it('"puts two +1/+1 counters on up to one creature they control": none may be chosen', () => {
    const feast = read('Test Feast', 'Sorcery', '{1}', 'Each player sacrifices a Food or artifact token, then puts two +1/+1 counters on up to one creature they control.');
    const t = playTable({ hands: [[feast], []], battlefield: [[plain('Mine One', '1/1'), plain('Mine Two', '2/2')], [plain('Theirs One', '1/1')]] });
    t.cast(0, 'Test Feast', (prompt, tt) => {
      if (prompt.body.k !== 'chooseObjects') return undefined;
      return prompt.seat === 0 ? pick('Mine Two')(prompt, tt) : { k: 'chooseObjects', objs: [] };
    });
    expect(t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => [p.seat, p.body.k === 'chooseObjects' ? p.body.min : -1])).toStrictEqual([[0, 0], [1, 0]]);
    expect(t.sc.find('Mine Two').counters['+1/+1']).toBe(2);
    expect(t.sc.find('Mine One').counters['+1/+1'] ?? 0).toBe(0);
    expect(t.sc.find('Theirs One').counters['+1/+1'] ?? 0).toBe(0);
  });

  it('"a Food or artifact token": a token of either kind, never a card', () => {
    const feast = read('Test Feast', 'Sorcery', '{1}', 'Each player sacrifices a Food or artifact token.');
    const relic = written('Real Relic', 'Artifact', '{1}', '');
    const maker = read('Test Baker', 'Sorcery', '{1}', 'Create a Food token.');
    const t = playTable({ hands: [[maker, feast], []], battlefield: [[relic], []] });
    t.cast(0, 'Test Baker');
    expect(t.sc.all('Food').length).toBe(1);
    t.cast(0, 'Test Feast');
    expect(t.sc.all('Food', { zone: 'battlefield' }).length).toBe(0);
    expect(t.sc.find('Real Relic').zone).toBe('battlefield');
  });
});

describe('mana spent on a spell or ability (CR 106.3, 601.2h)', () => {
  it('"where X is the amount of mana spent to cast it": counted when the permanent\'s ability resolves', () => {
    const scholar = read('Test Scholar', 'Creature — Wizard', '{2}{U}', 'When Test Scholar enters, draw X cards, where X is the amount of mana spent to cast it.', '1/1');
    const t = playTable({ hands: [[scholar], []], libraries: [cards(6, 'Top'), []] });
    t.cast(0, 'Test Scholar', payPlan);
    expect(handSize(t, 0)).toBe(3);
  });

  it('put onto the battlefield without being cast, no mana was spent', () => {
    const scholar = read('Test Scholar', 'Creature — Wizard', '{2}{U}', 'When Test Scholar enters, draw X cards, where X is the amount of mana spent to cast it.', '1/1');
    const lift = read('Test Lift', 'Sorcery', '{1}', 'Return target creature card from your graveyard to the battlefield.');
    const t = playTable({ hands: [[lift], []], graveyards: [[scholar], []], libraries: [cards(6, 'Top'), []] });
    t.cast(0, 'Test Lift', aimAt(['Test Scholar']));
    expect(t.sc.find('Test Scholar').zone).toBe('battlefield');
    expect(handSize(t, 0)).toBe(0);
  });

  it('"for each {B} spent to cast it": only mana of that colour counts', () => {
    const cutter = read('Test Cutter', 'Creature — Rogue', '{3}', 'When Test Cutter enters, target creature gets -1/-1 until end of turn for each {B} spent to cast it.', '1/1');
    const t = playTable({ pools: ['BBG', ''], hands: [[cutter], []], battlefield: [[], [plain('Big Guard', '4/4')]] });
    t.cast(0, 'Test Cutter', both(payPlan, aimAt(['Big Guard'])));
    expect(now(t, 'Big Guard')).toMatchObject({ power: 2, toughness: 2 });
  });

  it('"if you spent mana from a Treasure to activate this ability": the source of the mana is remembered', () => {
    const text = '{2}: Test Brute gets +1/+0 until end of turn. If you spent mana from a Treasure to activate this ability, Test Brute also gains trample until end of turn.';
    const coin = read('Test Mint', 'Sorcery', '{1}', 'Create two Treasure tokens.');
    const withTreasure = playTable({ pools: ['G', ''], hands: [[coin], []], battlefield: [[read('Test Brute', 'Creature — Ogre', '{2}', text, '2/2')], []] });
    withTreasure.cast(0, 'Test Mint', payPlan);
    expect(pool(withTreasure, 0)).toBe(0);
    // Nothing floats: the two Treasures pay.
    withTreasure.activate(0, 'Test Brute', 0, payPlan);
    expect(withTreasure.sc.all('Treasure', { zone: 'battlefield' }).length).toBe(0);
    expect(now(withTreasure, 'Test Brute').keywords).toContain('trample');

    const without = playTable({ battlefield: [[read('Test Brute', 'Creature — Ogre', '{2}', text, '2/2')], []] });
    without.activate(0, 'Test Brute', 0, payPlan);
    expect(now(without, 'Test Brute').power).toBe(3);
    expect(now(without, 'Test Brute').keywords).not.toContain('trample');
  });
});

describe('tokens made by name, and what is done with them (CR 111.4)', () => {
  const lantern = () => tokenCard(written('Brass Lantern', 'Artifact', '', '{T}: Add {C}.'));
  const POOL = ['Brass Lantern', 'Hexed Ball'];

  it('"Exile target creature card from an opponent\'s graveyard. If you do, create Brass Lantern. Put X soul counters on it, where X is ..."', () => {
    const keeper = readWith(POOL, 'Test Keeper', 'Creature — Cleric', '{1}', "{1}, {T}: Exile target creature card from an opponent's graveyard. If you do, create Brass Lantern. Put X soul counters on it, where X is equal to the mana value of the exiled creature.", '1/1');
    const dead = written('Fallen Giant', 'Creature — Giant', '{3}{G}', '', { pt: '5/5' });
    const t = playTable({ battlefield: [[keeper], []], graveyards: [[], [dead]] });
    know(t, lantern());
    t.activate(0, 'Test Keeper', 0, both(payPlan, aimAt(['Fallen Giant'])));
    expect(t.sc.find('Fallen Giant').zone).toBe('exile');
    const made = t.sc.all('Brass Lantern', { zone: 'battlefield' });
    expect(made.length).toBe(1);
    expect(made[0]?.counters.soul).toBe(4);
  });

  it('the card left the graveyard first: nothing was exiled, so nothing is made', () => {
    const keeper = readWith(POOL, 'Test Keeper', 'Creature — Cleric', '{1}', "{1}, {T}: Exile target creature card from an opponent's graveyard. If you do, create Brass Lantern. Put X soul counters on it, where X is equal to the mana value of the exiled creature.", '1/1');
    const dead = written('Fallen Giant', 'Creature — Giant', '{3}{G}', '', { pt: '5/5' });
    const t = playTable({ battlefield: [[keeper], []], graveyards: [[], [dead]] });
    know(t, lantern());
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Keeper'), ability: 0 });
    while (t.sc.state.pending) {
      const p = t.sc.state.pending.prompts[0];
      if (!p) break;
      const a = both(payPlan, aimAt(['Fallen Giant']))(p, t);
      if (a === undefined) break;
      t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: a });
    }
    // The players put it back in its owner's hand with the fix tool while the ability waits.
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Fallen Giant'), to: 'hand', pos: 'top', controller: null, tapped: false } });
    t.settle();
    expect(t.sc.all('Brass Lantern', { zone: 'battlefield' }).length).toBe(0);
  });

  it('"a Hexed Ball token attached to target Soldier": it enters attached', () => {
    const ball = tokenCard(written('Hexed Ball', 'Artifact — Equipment', '', 'Equipped creature gets +3/+0.\nEquip {2}'));
    const pass = readWith(POOL, 'Test Pass', 'Sorcery', '{1}', 'Create a Hexed Ball token attached to target Soldier.');
    const t = playTable({ hands: [[pass], []], battlefield: [[plain('Mine One', '1/1')], []] });
    know(t, ball);
    t.cast(0, 'Test Pass', both(payPlan, aimAt(['Mine One'])));
    const made = t.sc.all('Hexed Ball', { zone: 'battlefield' });
    expect(made.length).toBe(1);
    expect(made[0]?.attachedTo).toStrictEqual({ obj: t.sc.id('Mine One') });
    expect(now(t, 'Mine One').power).toBe(4);
  });

  it('"tapped and attacking defending player": the player, also when the source attacks elsewhere', () => {
    const captain = read('Test Captain', 'Creature — Soldier', '{2}', 'Whenever Test Captain attacks, create two 1/1 white Soldier creature tokens that are tapped and attacking defending player.', '2/2');
    expect(JSON.stringify(captain.extra[0])).toContain('"attackingPlayer":true');
  });
});


describe('"they" after an instruction about several objects (CR 608.2c)', () => {
  it('"Untap all creatures you control. They gain vigilance until end of turn.": every one of them', () => {
    const rally = read('Test Rally', 'Instant', '{1}', 'Untap all creatures you control. They gain vigilance until end of turn.');
    const t = playTable({ hands: [[rally], []], battlefield: [[plain('Mine One', '1/1'), plain('Mine Two', '2/2')], [plain('Theirs One', '1/1')]] });
    t.cast(0, 'Test Rally', payPlan);
    expect(now(t, 'Mine One').keywords).toContain('vigilance');
    expect(now(t, 'Mine Two').keywords).toContain('vigilance');
    expect(now(t, 'Theirs One').keywords).not.toContain('vigilance');
  });

  it('"they" of players is not taken for objects', () => {
    const card = written('Test Gift', 'Sorcery', '{1}', 'Target player draws two cards. They gain 2 life.');
    expect(readings(card)).toStrictEqual(['none']);
  });
});

describe('readings left alone where "it" or "they" may be something else', () => {
  it('"if {G} was spent to cast it" in the permanent\'s own enters ability is played', () => {
    const hooligan = read('Test Hooligan', 'Creature — Goblin', '{2}', 'When Test Hooligan enters, if {G} was spent to cast it, destroy target artifact.', '2/1');
    const green = playTable({ pools: ['GR', ''], hands: [[hooligan], []], battlefield: [[], [written('Their Relic', 'Artifact', '{1}', '')]] });
    green.cast(0, 'Test Hooligan', both(payPlan, aimAt(['Their Relic'])));
    expect(green.sc.find('Their Relic').zone).toBe('graveyard');
    const red = playTable({ pools: ['RR', ''], hands: [[read('Test Hooligan', 'Creature — Goblin', '{2}', 'When Test Hooligan enters, if {G} was spent to cast it, destroy target artifact.', '2/1')], []], battlefield: [[], [written('Their Relic', 'Artifact', '{1}', '')]] });
    red.cast(0, 'Test Hooligan', both(payPlan, aimAt(['Their Relic'])));
    expect(red.sc.find('Their Relic').zone).toBe('battlefield');
  });

  it('"spent to cast it" of another spell is not read as this card\'s own cost', () => {
    const card = written('Test Hoarder', 'Creature — Dragon', '{2}', 'Whenever you cast a spell, if mana from a Treasure was spent to cast it, you draw a card.', { pt: '2/2' });
    expect(readings(card)).toStrictEqual(['none']);
  });

  it('"they" after a group event are the things of the event, which the engine does not all know', () => {
    const card = written('Test Herald', 'Creature — Angel', '{2}', 'Whenever one or more creatures you control attack, they gain indestructible until end of turn.', { pt: '2/2' });
    expect(readings(card)).toStrictEqual(['none']);
  });
});

it('"from an opponent\'s graveyard": cards in your own graveyard are no targets', () => {
  const digger = read('Test Digger', 'Sorcery', '{1}', "Exile target creature card from an opponent's graveyard.");
  const t = playTable({ players: 3, hands: [[digger], [], []], graveyards: [[plain('Own Dead', '1/1')], [plain('Their Dead', '1/1')], [plain('Other Dead', '1/1')]] });
  let legal: (string | undefined)[] = [];
  t.cast(0, 'Test Digger', both((prompt, tt) => {
    if (prompt.body.k === 'targets') legal = (prompt.body.legal[0] ?? []).map((x) => ('obj' in x ? tt.names([x.obj])[0] : ''));
    return undefined;
  }, payPlan, aimAt(['Other Dead'])));
  expect([...legal].sort()).toStrictEqual(['Other Dead', 'Their Dead']);
  expect(t.sc.find('Other Dead').zone).toBe('exile');
});

it('"Tap target creature you control. If you do, ...": only when it really became tapped (CR 608.2c)', () => {
  const text = 'Tap target creature you control. If you do, you gain 3 life.';
  const t = playTable({ hands: [[read('Test Nap', 'Instant', '{1}', text), read('Test Nap Two', 'Instant', '{1}', text.replace('3', '5'))], []], battlefield: [[plain('Mine One', '1/1')], []] });
  t.cast(0, 'Test Nap', both(payPlan, aimAt(['Mine One'])));
  expect(t.life(0)).toBe(43);
  // Already tapped: nothing was tapped this way.
  t.cast(0, 'Test Nap Two', both(payPlan, aimAt(['Mine One'])));
  expect(t.life(0)).toBe(43);
});

it('one player\'s "up to one creature they control" is that player\'s own choice, and may be none', () => {
  const text = 'Target player puts two +1/+1 counters on up to one creature they control.';
  const t = playTable({ hands: [[read('Test Blessing', 'Sorcery', '{1}', text), read('Test Blessing Two', 'Sorcery', '{1}', text)], []], battlefield: [[plain('Mine One', '1/1')], [plain('Theirs One', '1/1'), plain('Theirs Two', '2/2')]] });
  t.cast(0, 'Test Blessing', both(payPlan, aimAt([1]), pick('Theirs Two')));
  const asked = t.asked.filter((p) => p.body.k === 'chooseObjects');
  expect(asked.map((p) => [p.seat, p.body.k === 'chooseObjects' ? p.body.min : -1])).toStrictEqual([[1, 0]]);
  expect(t.sc.find('Theirs Two').counters['+1/+1']).toBe(2);
  t.cast(0, 'Test Blessing Two', both(payPlan, aimAt([1]), (prompt) => (prompt.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [] } : undefined)));
  expect(t.sc.find('Theirs Two').counters['+1/+1']).toBe(2);
  expect(t.sc.find('Theirs One').counters['+1/+1'] ?? 0).toBe(0);
});
