// The computer player, after a review: one section for each thing put right. Invented cards only.
import { describe, expect, it } from 'vitest';
import type { SeatView } from '../contracts.js';
import { apply, defaultAnswer, waitingOn } from '../engine.js';
import type { Prompt } from '../prompts.js';
import { basic, creature, scenario, sorcery, type CardSpec } from '../testing/scenario.js';
import { written } from '../testing/play.js';
import { viewFor } from '../view.js';
import { SEPARATE_TITLE } from '../promptTitles.js';
import { decide, hearing, newMemory, refused, type BotMemory } from './index.js';
import { askedOf, drawsIn, modesIn } from './words.js';

const forests = (n: number, tag = 'Wood'): CardSpec[] => Array.from({ length: n }, (_, i) => basic('Forest', tag + ' ' + i));
const fresh = (more: Partial<BotMemory> = {}): BotMemory => Object.assign(newMemory(), { stopsSet: true }, more);
/** What he knows of his own deck: the printed words of the cards given. */
const ownOf = (...cards: CardSpec[]) => (name: string) => {
  const c = cards.find((x) => x.card.name === name)?.card;
  return c ? { manaCost: c.manaCost ?? '', typeLine: c.typeLine ?? '', text: c.text ?? '' } : undefined;
};

/** Seat 0 casts the card and the computer player answers everything seat 0 is asked; the other seat takes defaults. */
function castAs(card: CardSpec, library: CardSpec[], theirs: CardSpec[] = [], my: { hand?: CardSpec[]; board?: CardSpec[]; life?: number } = {}) {
  const sc = scenario({ players: 2, hands: [[card, ...(my.hand ?? [])], []], pools: ['GGGG', ''], life: [my.life ?? 40, 40], battlefield: [my.board ?? [], theirs], libraries: [library, forests(3, 'Far Wood')] });
  let state = sc.state;
  const asked: string[] = [];
  const step = (seat: number, action: Parameters<typeof apply>[3]): void => {
    const r = apply(state, sc.lib, seat, action, state.v);
    if (!r.ok) throw new Error(r.reason);
    state = r.state;
  };
  step(0, { t: 'cast', obj: sc.id(card.card.name), face: 'front' });
  const memory = fresh({ turn: state.turn.number });
  for (let i = 0; i < 40 && state.stage === 'playing' && (state.zones.stack.length > 0 || state.pending); i++) {
    const seat = waitingOn(state)[0]!.seat;
    const view = viewFor(state, sc.lib, seat);
    if (seat === 0 && view.myPrompt?.body.k === 'yesNo') asked.push(view.myPrompt.body.text);
    const mine = seat === 0 && view.myPrompt ? decide(view, memory, { level: 'steady', own: ownOf(card), dice: () => 0.99 }) : null;
    step(seat, mine ?? defaultAnswer(state, sc.lib, seat)!);
  }
  return { state, asked, hand: state.zones.hand[0]!.length };
}

// CR 704.5b: a player who would draw from an empty library loses; "you may" is his to decline.
describe('drawing from a library that has too few cards', () => {
  const scout = () => written('Test Scout', 'Creature — Scout', '{G}', 'When Test Scout enters, you may draw a card.', { pt: '1/1' });
  it('says no to "you may draw a card" with no library, and stays in the game', () => {
    const { state, asked } = castAs(scout(), []);
    expect(asked.length).toBe(1);
    expect([state.stage, state.players[0]?.status]).toStrictEqual(['playing', 'playing']);
  });
  it('still says yes with a card to draw', () => {
    const { state, hand } = castAs(scout(), forests(2));
    expect([state.stage, hand]).toStrictEqual(['playing', 1]);
  });
  /** His move with priority in his main phase, with this card in hand and this many cards in the library. */
  const withPriority = (card: CardSpec, library: number) => {
    const sc = scenario({ players: 2, hands: [[card], []], pools: ['GGGG', ''], libraries: [forests(library), forests(3, 'Far Wood')] });
    return decide(viewFor(sc.state, sc.lib, 0), fresh(), { level: 'steady', own: ownOf(card), dice: () => 0.99 });
  };
  it('does not cast a spell that draws more than the library holds', () => {
    const study = () => written('Test Study', 'Sorcery', '{1}{G}', 'Draw three cards.');
    expect(withPriority(study(), 5)).toMatchObject({ t: 'cast' });
    expect(withPriority(study(), 3)).toMatchObject({ t: 'cast' });
    expect(withPriority(study(), 2)).toStrictEqual({ t: 'pass' });
  });
  it('casts a modal spell when he can choose modes that draw nothing, and only then', () => {
    const [life, draw] = ['You gain 12 life.', 'Draw a card.'];
    expect(withPriority(modal('Choose one', life, draw), 0)).toMatchObject({ t: 'cast' });
    expect(withPriority(modal('Choose one or both', life, draw), 0)).toMatchObject({ t: 'cast' });
    expect(withPriority(modal('Choose two', life, draw), 0)).toStrictEqual({ t: 'pass' });
    expect(withPriority(modal('Choose one', draw, 'Draw two cards.'), 0)).toStrictEqual({ t: 'pass' });
    // The other mode has nothing to destroy: he would be left with the draw.
    expect(withPriority(modal('Choose one', 'Destroy target creature.', draw), 0)).toStrictEqual({ t: 'pass' });
    expect(castAs(modal('Choose one', draw, life), []).state.players[0]).toMatchObject({ status: 'playing', life: 52 });
  });
  it('the same for the modes of an ability', () => {
    const relic = (modes: string) => written('Test Relic', 'Artifact', '{1}', '{G}: Choose one —\n' + modes);
    const move = (card: CardSpec) => {
      const sc = scenario({ players: 2, battlefield: [[card], []], pools: ['GGGG', ''], libraries: [[], forests(3, 'Far Wood')] });
      return decide(viewFor(sc.state, sc.lib, 0), fresh(), { level: 'steady', own: ownOf(card), dice: () => 0.99 });
    };
    expect(move(relic('• You gain 12 life.\n• Draw a card.'))).toMatchObject({ t: 'activate' });
    expect(move(relic('• Draw two cards.\n• Draw a card.'))).toStrictEqual({ t: 'pass' });
  });
  it('a card its controller or owner draws is not his', () => {
    expect(['Its controller draws a card.', 'Its owner draws two cards.', "That creature's controller may draw a card.", 'That player may draw a card.', 'Each opponent may draw a card.'].map((s) => drawsIn(s))).toStrictEqual([0, 0, 0, 0, 0]);
    expect(['Draw a card.', 'You may draw a card.', 'Each player draws two cards.', 'You and that player each draw a card.'].map((s) => drawsIn(s))).toStrictEqual([1, 1, 2, 1]);
    const swap = written('Test Swap', 'Sorcery', '{1}{G}', 'Exile target creature. Its controller draws a card.');
    const sc = scenario({ players: 2, hands: [[swap], []], pools: ['GGGG', ''], battlefield: [[], [creature('Vast Beast', '{5}{G}{G}', 7, 7)]], libraries: [[], forests(3, 'Far Wood')] });
    expect(decide(viewFor(sc.state, sc.lib, 0), fresh(), { level: 'steady', own: ownOf(swap), dice: () => 0.99 })).toMatchObject({ t: 'cast' });
  });
  /** A modal spell with these modes. */
  const modal = (head: string, ...modes: string[]) => written('Test Study', 'Sorcery', '{1}{G}', head + ' —\n' + modes.map((m) => '• ' + m).join('\n'));
  it('counts the draws of all the modes chosen together', () => {
    const [life, one, two] = ['You gain 12 life.', 'Draw a card.', 'Draw two cards.'];
    expect(withPriority(modal('Choose two', one, 'Draw a card. You gain 1 life.'), 1)).toStrictEqual({ t: 'pass' });
    expect(withPriority(modal('Choose two', one, two), 3)).toMatchObject({ t: 'cast' });
    for (const [head, modes, library, drawn] of [['Choose one or both', [one, two], 2, 2], ['Choose two', [two, one, 'Draw a card. You gain 1 life.'], 2, 2], ['Choose two', [life, two, one], 1, 1]] as const) {
      expect(withPriority(modal(head, ...modes), library), head).toMatchObject({ t: 'cast' });
      const { state } = castAs(modal(head, ...modes), forests(library));
      expect([state.players[0]?.status, library - state.zones.library[0]!.length], head).toStrictEqual(['playing', drawn]);
    }
  });
  it('counts what a controller draws when that will be him', () => {
    const move = (text: string, mine: CardSpec[], theirs: CardSpec[], library = 0) => {
      const card = written('Test Swap', 'Sorcery', '{1}{G}', text);
      const sc = scenario({ players: 2, hands: [[card], []], pools: ['GGGG', ''], battlefield: [mine, theirs], libraries: [forests(library), forests(3, 'Far Wood')] });
      return decide(viewFor(sc.state, sc.lib, 0), fresh(), { level: 'steady', own: ownOf(card), dice: () => 0.99 })?.t;
    };
    const beast = () => [creature('Vast Beast', '{5}{G}{G}', 7, 7)];
    const grow = 'Put a +1/+1 counter on target creature. Its controller draws a card.';
    expect([move(grow, beast(), []), move(grow, beast(), beast()), move(grow, beast(), [], 1)]).toStrictEqual(['pass', 'pass', 'cast']);
    expect(move('Destroy target creature. Its controller draws a card.', beast(), beast())).toBe('cast');
    expect(move('Exile target creature you control. Its controller draws two cards. You gain 12 life.', beast(), beast())).toBe('pass');
    expect([move('Target player draws two cards.', beast(), []), move('Target player draws two cards.', beast(), [], 2)]).toStrictEqual(['pass', 'cast']);
  });
  it('a mode can be chosen when there is something to target, whatever that is worth', () => {
    const cub = (toughness: number) => [creature('Test Cub', '{1}{G}', 2, toughness)];
    const zap = 'Test Study deals 1 damage to target creature.';
    const move = (card: CardSpec, theirs: CardSpec[]) => {
      const sc = scenario({ players: 2, hands: [[card], []], pools: ['GGGG', ''], battlefield: [[], theirs], libraries: [[], forests(3, 'Far Wood')] });
      return decide(viewFor(sc.state, sc.lib, 0), fresh(), { level: 'steady', own: ownOf(card), dice: () => 0.99 })?.t;
    };
    const drain = modal('Choose one', zap + ' You gain 12 life.', 'Draw a card.');
    expect([move(drain, cub(2)), move(drain, [])]).toStrictEqual(['cast', 'pass']);
    const { state } = castAs(drain, [], cub(2));
    expect(state.players[0]).toMatchObject({ status: 'playing', life: 52 });
    const pair = modal('Choose two', 'You gain 12 life.', zap, 'Draw a card.');
    expect([move(pair, cub(2)), move(pair, [])]).toStrictEqual(['cast', 'pass']);
    expect(castAs(pair, [], cub(2)).state.players[0]).toMatchObject({ status: 'playing', life: 52 });
    // One damage that kills nothing is not worth a card, with or without a draw he cannot take beside it.
    const poke = modal('Choose one', zap, 'Draw a card.');
    expect([move(poke, cub(2)), move(written('Test Study', 'Sorcery', '{1}{G}', zap), cub(2)), move(poke, cub(1))]).toStrictEqual(['pass', 'pass', 'cast']);
  });
  it('asked for two modes, takes the two that do not draw him out, also when he sees nothing to target', () => {
    for (const theirs of [[creature('Test Cub', '{1}{G}', 2, 2)], []]) {
      const sc = scenario({ players: 2, battlefield: [[], theirs], libraries: [[], forests(3, 'Far Wood')] });
      const texts = ['You gain 12 life.', 'Test Study deals 1 damage to target creature.', 'Draw a card.'];
      const myPrompt = { id: 'p1', seat: 0, for: null, title: 'choosing modes', body: { k: 'modes', min: 2, max: 2, texts }, default: { k: 'modes', modes: [0, 1] } } as unknown as Prompt;
      const move = decide({ ...viewFor(sc.state, sc.lib, 0), myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as SeatView, fresh(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      expect(move).toMatchObject({ answer: { k: 'modes', modes: [0, 1] } });
    }
  });
  it('trusts no safe mode to be the one picked at random', () => {
    const relic = (head: string) => written('Test Relic', 'Artifact', '{1}', '{G}: ' + head + ' —\n• You gain 12 life.\n• Draw a card.');
    const move = (card: CardSpec, library: number) => {
      const sc = scenario({ players: 2, battlefield: [[card], []], pools: ['GGGG', ''], libraries: [forests(library), forests(3, 'Far Wood')] });
      return decide(viewFor(sc.state, sc.lib, 0), fresh(), { level: 'steady', own: ownOf(card), dice: () => 0.99 })?.t;
    };
    expect([move(relic('Choose one at random'), 0), move(relic('Choose one at random'), 1), move(relic('Choose one'), 0)]).toStrictEqual(['pass', 'activate', 'activate']);
  });
  it('does not choose the mode that draws them', () => {
    const sc = scenario({ players: 2, libraries: [[], forests(3, 'Far Wood')] });
    const view = viewFor(sc.state, sc.lib, 0);
    const texts = ['You gain 1 life.', 'Draw two cards.'];
    const ask = (libraryCount: number) => {
      const myPrompt = { id: 'p1', seat: 0, for: null, title: 'choosing a mode', body: { k: 'modes', min: 1, max: 1, texts }, default: { k: 'modes', modes: [0] } } as unknown as Prompt;
      const players = view.players.map((p) => (p.seat === 0 ? { ...p, libraryCount } : p));
      return decide({ ...view, players, myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as SeatView, fresh(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
    };
    expect(ask(10)).toMatchObject({ answer: { k: 'modes', modes: [1] } });
    expect(ask(1)).toMatchObject({ answer: { k: 'modes', modes: [0] } });
  });
});

describe('what a chat line sounds like', () => {
  it.each([
    'not bad', 'my bad', 'too bad, good try', 'bad luck on that draw', 'I hate mana screw', 'that was the worst draw of my life',
    'this hand is garbage', 'I suck at this', 'holy shit nice play', 'you are not bad at this', 'well that sucks', 'you had some bad luck there',
  ])('"%s" is table talk, not an insult', (line) => {
    expect(hearing(line)).not.toBe('insult');
  });
  it.each([
    'you suck', 'u suck', 'you are so bad', "you're trash", 'you idiot', 'idiot', 'stupid bot', 'this bot sucks', 'fuck you', 'I hate you',
    'your deck is garbage', 'your deck sucks', 'ur the worst', 'YOU ARE A LOSER',
  ])('"%s" is an insult', (line) => {
    expect(hearing(line)).toBe('insult');
  });
  it.each(['J.A.R.V.I.S. sucks', 'jarvis is trash', 'J.A.R.V.I.S. is so bad', 'stupid JARVIS', 'I hate J.A.R.V.I.S.', "J.A.R.V.I.S.'s deck is garbage", "J.A.R.V.I.S.'s deck sucks", 'you fucking suck, J.A.R.V.I.S.', 'J.A.R.V.I.S. fucking sucks', 'you just totally suck', 'you suck, J.A.R.V.I.S.'])('"%s" insults the player of that name', (line) => {
    expect(hearing(line, 'J.A.R.V.I.S.')).toBe('insult');
  });
  it.each(['not bad, J.A.R.V.I.S.', 'my bad J.A.R.V.I.S.', 'bad luck JARVIS', 'J.A.R.V.I.S. bad luck', 'J.A.R.V.I.S. is not bad', "J.A.R.V.I.S.'s luck is terrible", "J.A.R.V.I.S.'s opening hand is garbage", "J.A.R.V.I.S.'s draws suck", 'your luck is terrible', 'your hand was awful, J.A.R.V.I.S.'])('"%s" does not', (line) => {
    expect(hearing(line, 'J.A.R.V.I.S.')).not.toBe('insult');
  });
  it('praise after a greeting is praise, and a greeting alone is a greeting', () => {
    expect([hearing('hey nice play'), hearing('hello there'), hearing('hi, good luck'), hearing('gg'), hearing('what does that do?'), hearing('ok')]).toStrictEqual(['praise', 'greet', 'greet', 'praise', 'question', 'other']);
  });
});

describe('an answer the engine refuses while he is casting', () => {
  /** He is in the middle of a cast and is asked to choose a card from his hand; the default is the first card. */
  const asked = () => {
    const sc = scenario({ players: 2, hands: [[basic('Forest'), sorcery('Small Rite', '{G}'), sorcery('Vast Rite', '{6}{G}')], []] });
    const view = viewFor(sc.state, sc.lib, 0);
    const from = view.hand.map((o) => o.id);
    const myPrompt = { id: 'p1', seat: 0, for: null, title: 'choosing a card to hide away', body: { k: 'chooseObjects', from, min: 1, max: 1, text: 'Choose a card to exile face down.' }, default: { k: 'chooseObjects', objs: from.slice(0, 1) } } as unknown as Prompt;
    const cancel = { action: { t: 'cancel' }, obj: null, label: 'Cancel' };
    const seen = { ...view, myPrompt, myActions: [cancel], waiting: [{ seat: 0, what: 'choosing' }] } as unknown as SeatView;
    const own = (name: string) => ({ manaCost: name === 'Vast Rite' ? '{6}{G}' : name === 'Small Rite' ? '{G}' : '', typeLine: '', text: '' });
    const memory = fresh({ turn: view.turn.number, doing: 'cast oX front' });
    return { from, memory, next: () => decide(seen, memory, { level: 'steady', own, dice: () => 0.99 }) };
  };
  it('is not sent again: the next try is the default answer, and after that he takes the spell back', () => {
    const { from, memory, next } = asked();
    const first = next();
    expect(first).toMatchObject({ t: 'answer', answer: { objs: [from[2]] } });
    refused(memory);
    const second = next();
    expect(second).toStrictEqual({ t: 'answer', prompt: 'p1', answer: { k: 'chooseObjects', objs: [from[0]] } });
    refused(memory);
    expect(next()).toStrictEqual({ t: 'cancel' });
    // The move he was in the middle of is not tried again this turn.
    expect(memory.shelved).toContain('cast oX front');
  });
  it('under a limit on the total he takes the best that fit, and never more', () => {
    const sc = scenario({ players: 2, hands: [[basic('Forest'), sorcery('Small Rite', '{G}'), sorcery('Vast Rite', '{6}{G}')], []] });
    const view = viewFor(sc.state, sc.lib, 0);
    const from = view.hand.map((o) => o.id);
    const id = (name: string) => view.hand.find((o) => o.def?.name === name)!.id;
    const own = (name: string) => ({ manaCost: name === 'Vast Rite' ? '{6}{G}' : name === 'Small Rite' ? '{G}' : '', typeLine: '', text: '' });
    const took = (n: number) => {
      const atMost = { stat: 'manaValue', n, values: { [id('Forest')]: 0, [id('Small Rite')]: 1, [id('Vast Rite')]: 7 } };
      const myPrompt = { id: 'p1', seat: 0, for: null, title: 'choosing for an effect', body: { k: 'chooseObjects', from, min: 0, max: 3, text: 'Choose up to 3 cards to put onto the battlefield.', atMost }, default: { k: 'chooseObjects', objs: [] } } as unknown as Prompt;
      const move = decide({ ...view, myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as unknown as SeatView, fresh({ turn: view.turn.number }), { level: 'steady', own, dice: () => 0.99 });
      return move?.t === 'answer' && move.answer.k === 'chooseObjects' ? move.answer.objs : null;
    };
    expect(took(8)).toContain(id('Vast Rite'));
    expect(took(6)).not.toContain(id('Vast Rite'));
    expect(took(6)).toContain(id('Small Rite'));
  });
  it('collects evidence with cards that add up, and none it could keep', () => {
    const sc = scenario({ players: 2, hands: [[basic('Forest'), sorcery('Small Rite', '{G}'), sorcery('Vast Rite', '{6}{G}')], []] });
    const view = viewFor(sc.state, sc.lib, 0);
    const from = view.hand.map((o) => o.id);
    const values = Object.fromEntries(from.map((id, i) => [id, i + 1]));
    const myPrompt = { id: 'p1', seat: 0, for: null, title: 'collecting evidence', body: { k: 'chooseObjects', from, min: 0, max: from.length, text: 'Choose cards.', atLeast: { stat: 'manaValue', n: 3, values } }, default: { k: 'chooseObjects', objs: from } } as unknown as Prompt;
    const move = decide({ ...view, myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as unknown as SeatView, fresh({ turn: view.turn.number }), { level: 'steady', own: () => undefined, dice: () => 0.99 } as never);
    const objs = move?.t === 'answer' && move.answer.k === 'chooseObjects' ? move.answer.objs : [];
    const sum = (ids: readonly string[]) => ids.reduce((s, id) => s + (values[id] ?? 0), 0);
    expect(sum(objs)).toBeGreaterThanOrEqual(3);
    for (const id of objs) expect(sum(objs.filter((x) => x !== id))).toBeLessThan(3);
  });
  it('a refused cast is still shelved as the cast', () => {
    const memory = fresh({ doing: 'cast oY front', last: { t: 'cast', obj: 'oY', face: 'front' } });
    refused(memory);
    expect(memory.shelved).toStrictEqual(['cast oY front']);
  });
});

// The question gives a token's ability in quotation marks: what that ability costs is no price of saying yes (CR 201.5, 602.1).
describe('"you may" offers that quote an ability', () => {
  const beast = () => creature('Vast Beast', '{5}{G}{G}', 7, 7);
  const offer = (text: string, my: Parameters<typeof castAs>[3] = {}, library = 5) => {
    const card = written('Test Offer', 'Sorcery', '{G}', text);
    expect(card.extra.map((a) => a.conf), text).toStrictEqual(['understood']);
    const r = castAs(card, forests(library), [], my);
    expect(r.asked.length, text).toBe(1);
    return { ...r, tokens: Object.values(r.state.objects).filter((o) => o.kind === 'token' && o.zone === 'battlefield').length };
  };
  it.each<[string, string, Parameters<typeof castAs>[3]?, number?]>([
    ['sacrifice', 'Sacrifice this creature: Add {R}.'],
    ['discard', 'Discard a card: You gain 1 life.'],
    ['discard, holding a good card', 'Discard a card: You gain 1 life.', { hand: [creature('Vast Beast', '{5}{G}{G}', 7, 7)] }],
    ['pay life, with little left', 'Pay 2 life: Draw a card.', { life: 6 }],
    ['exile', 'Exile a card from your graveyard: You gain 1 life.'],
    ['a draw, with no library', '{T}: Draw a card.', {}, 0],
  ])('takes a free token whose ability costs: %s', (_what, ability, my, library) => {
    const { asked, tokens } = offer('You may create a 1/1 red Goblin creature token with "' + ability + '"', my, library);
    expect(asked[0]).toContain('"');
    expect(tokens).toBe(1);
  });
  it('still declines a creature, a good card or his last life as the price', () => {
    const bear = creature('Oak Bear', '{1}{G}', 2, 2);
    expect(offer('You may sacrifice a creature. If you do, draw a card.', { board: [bear] }).state.zones.battlefield.length).toBe(1);
    expect(offer('You may discard a card. If you do, draw a card.', { hand: [beast()] }).state.zones.graveyard[0]!.length).toBe(1);
    expect(offer('You may pay 2 life. If you do, draw a card.', { life: 6 }).state.players[0]!.life).toBe(6);
    // The price stands outside the quotation marks, the token's own ability inside them.
    expect(offer('You may sacrifice a creature. If you do, create a 1/1 red Goblin creature token with "{T}: Add {R}."', { board: [bear] }).tokens).toBe(0);
  });
  it('still says yes to life he can spare', () => {
    expect(offer('You may pay 2 life. If you do, draw a card.').state.players[0]!.life).toBe(38);
  });
  /** His answer to a question in these words. */
  const yes = (text: string, life = 40) => {
    const sc = scenario({ players: 2, hands: [[beast()], []], libraries: [forests(5), []], life: [life, 40] });
    const myPrompt = { id: 'p1', seat: 0, for: null, title: '', body: { k: 'yesNo', text }, default: { k: 'yesNo', yes: false } } as unknown as Prompt;
    const move = decide({ ...viewFor(sc.state, sc.lib, 0), myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as SeatView, fresh(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
    return move?.t === 'answer' && move.answer.k === 'yesNo' ? move.answer.yes : null;
  };
  it('reads a price beside a quoted ability, before it and after it', () => {
    const token = 'create a 1/1 red Goblin creature token with "Sacrifice this permanent: Add {R}."';
    expect([yes('You may: ' + token), yes('You may: sacrifice a creature, then ' + token), yes('You may: ' + token + ', then discard a card'), yes('You may: ' + token + ', then lose 3 life', 9)]).toStrictEqual([true, false, false, false]);
    expect(yes('You may: ' + token + ', then ' + token + ', then discard a card')).toBe(false);
  });
  it('what was sacrificed or discarded before is no price either', () => {
    expect([yes("You may: draw cards equal to the sacrificed creature's power"), yes('You may: gain life equal to the mana value of the discarded card')]).toStrictEqual([true, true]);
    expect([yes('You may: sacrifice ~'), yes('You may: discard a card')]).toStrictEqual([false, false]);
  });
  it('an empty hand costs him nothing to discard, a good one does', () => {
    const offerOf = (hand: CardSpec[]): number => offer('You may discard your hand. If you do, draw two cards.', { hand }).state.zones.hand[0]!.length;
    expect([offerOf([]), offerOf([beast()])]).toStrictEqual([2, 1]);
  });
  it('a quoted ability that quotes another goes whole', () => {
    expect(askedOf('create a token with "When ~ dies, create a token with "Sacrifice ~: Draw a card." and discard a card.", then scry 1')).toBe('create a token with , then scry 1');
    expect(askedOf('sacrifice a creature')).toBe('sacrifice a creature');
  });
});

describe('how much he pays or takes when asked for a number', () => {
  const sc = scenario({ players: 2 });
  const view = viewFor(sc.state, sc.lib, 0);
  const item = (id: string, controller: number, targets: unknown[][]) => ({ id, controller, targets, text: '', kind: 'spell', inProgress: false });
  /** His answer to a number question, with this on the stack; the question is asked by the stack object 'toll'. */
  const number = (text: string, stack: unknown[], max = 3) => {
    const myPrompt = { id: 'p1', seat: 0, for: 'toll', title: 'deciding how much to pay', body: { k: 'chooseNumber', min: 0, max, text }, default: { k: 'chooseNumber', n: 0 } } as unknown as Prompt;
    const move = decide({ ...view, stack, myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as unknown as SeatView, fresh(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
    return move?.t === 'answer' && move.answer.k === 'chooseNumber' ? move.answer.n : null;
  };
  const shared = 'The players may pay {3} between them; 3 is still to be paid. How much of it do you pay? If it is not paid in full: counter that spell.';
  it('pays his share of a shared payment when what is at stake is his own', () => {
    expect(number(shared, [item('toll', 1, [[{ obj: 'mine' }]]), item('mine', 0, [])])).toBe(3);
    expect(number(shared, [item('toll', 1, [[{ player: 0 }]])])).toBe(3);
  });
  it('a price inside quotation marks is not one he pays', () => {
    expect([number('Create that many Goblins with "Pay 1 life: Add {R}." How many?', [], 5), number('Pay any amount of life for Goblins with "{T}: Add {R}."', [], 5)]).toStrictEqual([5, 0]);
  });
  it('offers nothing for another player\'s spell, or against what he himself cast', () => {
    expect(number(shared, [item('toll', 1, [[{ obj: 'theirs' }]]), item('theirs', 1, [])])).toBe(0);
    expect(number(shared, [item('toll', 0, [[{ obj: 'theirs' }]]), item('theirs', 1, [])])).toBe(0);
  });
  it('takes the most life he may gain, and still pays or loses the least', () => {
    expect([number('Choose how much life to gain.', [], 5), number('You gain that much life. Choose a number.', [], 5)]).toStrictEqual([5, 5]);
    expect([number('Pay any amount of life.', [], 5), number('Choose how much life you lose.', [], 5), number('Choose how much damage to you it deals.', [], 5)]).toStrictEqual([0, 0, 0]);
  });
});

describe('choosing a card with an ability quoted in the question', () => {
  it('gives his worst card when he discards, and takes the best when only the quoted ability discards', () => {
    const sc = scenario({ players: 2, hands: [[sorcery('Small Rite', '{G}'), creature('Vast Beast', '{5}{G}{G}', 7, 7)], []], battlefield: [forests(7), []] });
    const view = viewFor(sc.state, sc.lib, 0);
    const from = view.hand.map((o) => o.id);
    const own = (name: string) => ({ manaCost: name === 'Vast Beast' ? '{5}{G}{G}' : '{G}', typeLine: '', text: '' });
    const chosen = (text: string) => {
      const myPrompt = { id: 'p1', seat: 0, for: null, title: 'choosing for an effect', body: { k: 'chooseObjects', from, min: 1, max: 1, text }, default: { k: 'chooseObjects', objs: from.slice(0, 1) } } as unknown as Prompt;
      const move = decide({ ...view, myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as SeatView, fresh(), { level: 'steady', own, dice: () => 0.99 });
      return move?.t === 'answer' && move.answer.k === 'chooseObjects' ? move.answer.objs.map((id) => view.hand.find((o) => o.id === id)?.def?.name) : null;
    };
    expect(chosen('Choose one of these. It gains "Discard a card: Draw a card."')).toStrictEqual(['Vast Beast']);
    expect(chosen('Discard one of these. Another gains "{T}: Draw a card."')).toStrictEqual(['Small Rite']);
  });
});

describe('choosing a card for an opponent to lose', () => {
  it('takes their best card from a revealed hand, not their worst', () => {
    const sc = scenario({ players: 2, hands: [[], [sorcery('Small Rite', '{G}'), creature('Vast Beast', '{5}{G}{G}', 7, 7)]] });
    const view = viewFor(sc.state, sc.lib, 0);
    // Their hand as it is shown to him while the effect resolves.
    const revealed = viewFor(sc.state, sc.lib, 1).hand;
    const from = revealed.map((o) => o.id);
    const myPrompt = { id: 'p1', seat: 0, for: null, title: 'choosing for an effect', body: { k: 'chooseObjects', from, min: 1, max: 1, text: 'Choose a nonland card. That player discards that card.' }, default: { k: 'chooseObjects', objs: from.slice(0, 1) } } as unknown as Prompt;
    const move = decide({ ...view, revealed, myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as SeatView, fresh(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
    expect(move).toMatchObject({ t: 'answer', answer: { k: 'chooseObjects', objs: [revealed.find((o) => o.def?.name === 'Vast Beast')!.id] } });
  });
  it('still gives up his own worst card when the discard is his', () => {
    const sc = scenario({ players: 2, hands: [[sorcery('Small Rite', '{G}'), creature('Vast Beast', '{5}{G}{G}', 7, 7)], []], battlefield: [forests(7), []] });
    const view = viewFor(sc.state, sc.lib, 0);
    const from = view.hand.map((o) => o.id);
    const myPrompt = { id: 'p1', seat: 0, for: null, title: 'choosing for an effect', body: { k: 'chooseObjects', from, min: 1, max: 1, text: 'Discard a card.' }, default: { k: 'chooseObjects', objs: from.slice(0, 1) } } as unknown as Prompt;
    const own = (name: string) => ({ manaCost: name === 'Vast Beast' ? '{5}{G}{G}' : '{G}', typeLine: '', text: '' });
    const move = decide({ ...view, myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as SeatView, fresh(), { level: 'steady', own, dice: () => 0.99 });
    expect(move).toMatchObject({ t: 'answer', answer: { k: 'chooseObjects', objs: [view.hand.find((o) => o.def?.name === 'Small Rite')!.id] } });
  });
});

// CR 702.75a: the hidden card may be played "if you attacked with three or more creatures this turn", also after combat.
describe('the card a hideaway land hid', () => {
  const cave = () => written('Test Cave', 'Land', '', 'Test Cave enters tapped.\nHideaway 4\n{T}: Add {G}.\n{G}, {T}: You may play the exiled card without paying its mana cost if you attacked with three or more creatures this turn.');
  /** His turn from the first main phase, with this many creatures to attack with; what he does when he has priority in the second main phase. */
  const afterCombat = (creatures: number) => {
    const mine = [cave(), ...forests(2), ...Array.from({ length: creatures }, (_, i) => creature('Oak Bear ' + i, '{1}{G}', 2, 2))];
    const sc = scenario({ players: 2, battlefield: [mine, []], libraries: [forests(5, 'Deep Wood'), forests(5, 'Far Wood')], life: [40, 40] });
    let state = sc.state;
    const memory = fresh();
    for (let i = 0; i < 80; i++) {
      const seat = waitingOn(state)[0]!.seat;
      const real = viewFor(state, sc.lib, seat);
      const land = real.battlefield.find((o) => o.def?.name === 'Test Cave')!;
      const free = land.rules!.abilities.find((a) => a.text.includes('play the exiled card'))!;
      const late = real.turn.step === 'main2' && real.stack.length === 0;
      // The ability is offered to him only after combat here: what is tested is that he then remembers his attack.
      const hint = { action: { t: 'activate' as const, obj: land.id, ability: free.i }, obj: land.id, label: free.text };
      const view = { ...real, myActions: [...real.myActions.filter((h) => !(h.action.t === 'activate' && h.action.obj === land.id)), ...(late && seat === 0 ? [hint] : [])] };
      const action = seat === 0 ? decide(view, memory, { level: 'steady', own: () => undefined, dice: () => 0.99 }) : null;
      if (seat === 0 && late && real.turn.priority === 0 && !real.myPrompt) return action;
      const r = apply(state, sc.lib, seat, action ?? defaultAnswer(state, sc.lib, seat)!, state.v);
      if (!r.ok) throw new Error(r.reason);
      state = r.state;
      if (state.turn.active !== 0) break;
    }
    throw new Error('the second main phase was not reached');
  };
  it('is played in the second main phase after an attack with three creatures', () => {
    expect(afterCombat(3)).toMatchObject({ t: 'activate', ability: expect.any(Number) as number });
  });
  it('is left alone after an attack with two', () => {
    expect(afterCombat(2)).toStrictEqual({ t: 'pass' });
  });
});

// CR 700.2: how many modes he must take, as he reads it off a card.
describe('the least number of modes', () => {
  const list = '\n• Draw two cards.\n• You gain 2 life.\n• Draw a card.';
  it.each<[string, number, boolean]>([
    ['Choose up to two —', 0, false], ['Choose up to one —', 0, false], ['Choose up to three of them —', 0, false], ['Choose any number —', 0, false],
    ['Choose one —', 1, false], ['Choose one or both —', 1, false], ['Choose one or more —', 1, false], ['Choose two —', 2, false], ['Choose three —', 3, false],
    ['Choose up to two:', 0, false], ['Choose up to two.', 0, false], ['Choose up to two', 0, false], ['Choose up to two of them:', 0, false], ['Choose two:', 2, false],
    ['When Test Envoy enters, choose up to two —', 0, false], ['Choose two at random —', 2, true], ['Choose one at random —', 1, true],
  ])('%s', (header, least, random) => {
    expect(modesIn(header + list)).toMatchObject({ least, random, modes: { length: 3 } });
  });
  it.each([
    'Choose up to two target creatures. Tap them.', 'Choose up to one target creature.' + list, 'Choose up to two target creatures:' + list, 'Choose up to two creatures you control.' + list,
    // Without bullets only a dash makes the lines below it modes (text/split.ts).
    'Choose up to two:\nDraw two cards.\nYou gain 2 life.', 'Choose up to two.\nDraw two cards.\nYou gain 2 life.',
  ])('no choice of modes: %s', (text) => {
    expect(modesIn(text)).toBeNull();
  });
  it.each(['—', ':', '.'])('"up to two%s" modes with one card left: he casts it and takes what he can', (mark) => {
    const card = written('Test Menu', 'Sorcery', '{G}', 'Choose up to two' + (mark === '—' ? ' ' : '') + mark + '\n• Draw two cards.\n• Create a 3/3 green Beast creature token.\n• Draw three cards.');
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const sc = scenario({ players: 2, hands: [[card], []], pools: ['GGGG', ''], libraries: [forests(1), forests(3, 'Far Wood')] });
    expect(decide(viewFor(sc.state, sc.lib, 0), fresh(), { level: 'steady', own: ownOf(card), dice: () => 0.99 })).toMatchObject({ t: 'cast' });
    const r = castAs(card, forests(1));
    expect([r.state.zones.battlefield.length, r.hand, r.state.stage]).toStrictEqual([1, 0, 'playing']);
  });
});

// CR 701.33: whoever separates makes the two piles even, since the other player takes the better one; whoever chooses takes the bigger.
describe('two piles', () => {
  it('he makes two piles that are worth about the same', () => {
    const sc = scenario({ players: 2, libraries: [[creature('Test Whale', '{5}{G}', 7, 7), creature('Test Ox', '{3}{G}', 4, 4), creature('Test Ant', '{G}', 1, 1), creature('Test Bee', '{G}', 1, 1)], []] });
    const from = [...sc.state.zones.library[0]!];
    for (const id of from) sc.state.objects[id]!.revealedTo = 'all';
    const view = viewFor(sc.state, sc.lib, 1);
    const myPrompt = { id: 'p1', seat: 1, for: null, title: SEPARATE_TITLE, body: { k: 'chooseObjects', from, min: 0, max: 4, text: 'Separate these cards into two piles.' }, default: { k: 'chooseObjects', objs: [] } } as unknown as Prompt;
    const move = decide({ ...view, myPrompt, waiting: [{ seat: 1, what: 'choosing' }] } as unknown as SeatView, fresh({ turn: view.turn.number }), { level: 'steady', own: ownOf(), dice: () => 0.99 });
    const first = move?.t === 'answer' && move.answer.k === 'chooseObjects' ? move.answer.objs : [];
    expect(first).toContain(sc.id('Test Whale'));
    expect(first).not.toContain(sc.id('Test Ox'));
  });
});
