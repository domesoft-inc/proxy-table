// Permissions to cast and what a spell may cost instead (castWays.ts; CR 601.2a-b, 601.3, 118.8,
// 118.9, 305.1, 608.2g, 702.137, 702.138), from invented card text to the table: each wording is
// written as rules text, compiled, and played through engine.apply in both directions: the play
// is offered and works while the permission holds, and is refused once it has ended.
import type { CostSymbol } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import type { GameState, Seat } from './state.js';
import { aimAt, both, pick, playTable, say, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { asCommander, basic, type CardSpec } from './testing/scenario.js';
import { eventsFor, viewFor } from './view.js';

/** A written card every ability of which the engine carries out by itself. */
const vanilla = (name: string, cost = '{1}{G}', pt = '2/2'): CardSpec => written(name, 'Creature — Beast', cost, '', { pt });
const jab = (name = 'Test Jab'): CardSpec => readCard(name, 'Instant', '{R}', '~ deals 1 damage to any target.'.replace('~', name));
const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const words = (mana: readonly CostSymbol[] | undefined): string =>
  (mana ?? []).map((s) => (s.kind === 'generic' ? '{' + s.n + '}' : s.kind === 'color' ? '{' + s.c + '}' : '{?}')).sort().join('');
const deck = (n = 12, tag = ''): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + tag + i));
const until = (t: PlayTable, done: (s: GameState) => boolean): GameEvent[] => {
  const events = t.d.run(done, 4000);
  expect(done(t.sc.state), 'the game did not get there').toBe(true);
  return events;
};
const mainOf = (seat: Seat, after: number) => (s: GameState): boolean =>
  s.turn.active === seat && s.turn.number > after && s.turn.step === 'main1' && s.turn.priority === seat && !s.pending && s.zones.stack.length === 0;
const offered = (t: PlayTable, seat: Seat, kind: 'cast' | 'playLand', name: string): boolean =>
  legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === kind && h.obj === t.sc.id(name));
/** The last payment asked: its mana and what the prompt says changed it. */
const payment = (t: PlayTable) => {
  const p = [...t.asked].reverse().find((x) => x.body.k === 'pay');
  if (!p || p.body.k !== 'pay') throw new Error('nothing was paid');
  return { cost: words(p.body.cost.mana), changes: p.body.changes ?? [] };
};
const wayQuestion = (p: Prompt): boolean => p.title === 'choosing how to cast a spell';
/** Chooses the way whose text matches. */
const way = (re: RegExp): Chooser => (p) => {
  if (!wayQuestion(p) || p.body.k !== 'modes') return undefined;
  const i = p.body.texts.findIndex((x) => re.test(x));
  if (i < 0) throw new Error('no such way: ' + p.body.texts.join(' | '));
  return { k: 'modes', modes: [i] };
};
const ways = (t: PlayTable): string[] => {
  const p = t.asked.find(wayQuestion);
  return p && p.body.k === 'modes' ? p.body.texts : [];
};
const NOT_FROM_THERE = /only from your hand/;
/** Whether what a seat is sent (its view, and these events as it gets them) names the card. */
const told = (t: PlayTable, seat: Seat | null, name: string, events: readonly GameEvent[] = []): boolean =>
  JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat)).includes(name) || JSON.stringify(eventsFor(t.sc.state, t.sc.lib, seat, events)).includes(name);

describe('"Exile the top card of your library. Until end of turn, you may play that card without paying its mana cost." (CR 118.9)', () => {
  const windfall = readCard('Test Windfall', 'Sorcery', '{R}', 'Exile the top card of your library. Until end of turn, you may play that card without paying its mana cost.');
  const giant = vanilla('Test Giant', '{5}{G}{G}', '7/7');

  it('the card is cast from exile for nothing, and the pay prompt says why; only its owner is offered it', () => {
    const t = playTable({ hands: [[windfall], []], libraries: [[giant, ...deck()], deck(12, 'b')] });
    t.cast(0, 'Test Windfall');
    expect(t.sc.find('Test Giant').zone).toBe('exile');
    expect(offered(t, 0, 'cast', 'Test Giant')).toBe(true);
    expect(offered(t, 1, 'cast', 'Test Giant')).toBe(false);
    const pays = t.asked.filter((p) => p.body.k === 'pay').length;
    const id = t.put(0, 'Test Giant');
    // Nothing to pay: no way is asked for and no payment either; the spell knows how it was cast.
    expect(ways(t)).toStrictEqual([]);
    expect(t.asked.filter((p) => p.body.k === 'pay')).toHaveLength(pays);
    expect(t.sc.state.objects[id]?.stack?.way).toMatchObject({ cost: 'free', label: 'without paying its mana cost' });
    t.settle();
    expect(t.sc.find('Test Giant').zone).toBe('battlefield');
  });

  it('not once the turn has ended: the card stays in exile and the cast is refused', () => {
    const t = playTable({ hands: [[windfall], []], libraries: [[giant, ...deck()], deck(12, 'b')] });
    t.cast(0, 'Test Windfall');
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(t.sc.find('Test Giant').zone).toBe('exile');
    expect(offered(t, 0, 'cast', 'Test Giant')).toBe(false);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Giant'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });

  it('a land is played from exile, as the land for the turn (CR 305.1)', () => {
    const t = playTable({ hands: [[windfall], []], libraries: [[basic('Island', 'Test Island'), ...deck()], deck(12, 'b')] });
    t.cast(0, 'Test Windfall');
    expect(offered(t, 0, 'playLand', 'Test Island')).toBe(true);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Island'), face: 'front' });
    expect(t.sc.find('Test Island').zone).toBe('battlefield');
    expect(t.sc.state.players[0]?.landsPlayed).toBe(1);
  });

  it('X is 0 for a spell cast without paying its mana cost, and nobody is asked (CR 107.3b)', () => {
    const blast = readCard('Test Blast', 'Sorcery', '{X}{R}', 'Test Blast deals X damage to any target.');
    const t = playTable({ hands: [[windfall], []], libraries: [[blast, ...deck()], deck(12, 'b')] });
    t.cast(0, 'Test Windfall');
    const life = t.life(1);
    const pays = t.asked.filter((p) => p.body.k === 'pay').length;
    t.cast(0, 'Test Blast', aimAt([1]));
    expect(t.asked.some((p) => p.body.k === 'x')).toBe(false);
    expect(t.asked.filter((p) => p.body.k === 'pay')).toHaveLength(pays);
    expect(t.life(1)).toBe(life);
    expect(t.sc.find('Test Blast').zone).toBe('graveyard');
    // From hand the same card asks for X.
    const paid = playTable({ hands: [[blast], []] });
    paid.cast(0, 'Test Blast', aimAt([1]));
    expect(paid.asked.some((p) => p.body.k === 'x')).toBe(true);
  });

  it('a card with no mana cost can be cast this way, though never by paying (CR 118.6, 118.9)', () => {
    const relic = written('Test Costless Relic', 'Artifact', '', '');
    const t = playTable({ hands: [[windfall, { ...relic, card: { ...relic.card, name: 'Test Held Relic' } }], []], libraries: [[relic, ...deck()], deck(12, 'b')] });
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Held Relic'), face: 'front' })).toMatch(/no mana cost/);
    t.cast(0, 'Test Windfall');
    t.cast(0, 'Test Costless Relic');
    expect(t.sc.find('Test Costless Relic').zone).toBe('battlefield');
  });
});

describe('"You may play them this turn, and spells you cast this way cost {2} less to cast."', () => {
  const engine = readCard('Test Trajectory Engine', 'Artifact', '{3}', '{2}{R}{W}: Exile the top three cards of your library. You may play them this turn, and spells you cast this way cost {2} less to cast. Activate only twice each turn.');
  const ogre = vanilla('Test Ogre', '{3}{R}', '4/4');
  const table = () => playTable({ hands: [[vanilla('Test Hand Ogre', '{3}{R}', '4/4')], []], battlefield: [[engine], []], libraries: [[ogre, basic('Island', 'Test Island'), vanilla('Test Cub', '{G}', '1/1'), ...deck()], deck(12, 'b')] });

  it('a spell cast from among them costs {2} less; the same card from hand costs what it says', () => {
    const t = table();
    t.activate(0, 'Test Trajectory Engine', 0);
    expect(t.sc.find('Test Ogre').zone).toBe('exile');
    t.cast(0, 'Test Ogre');
    expect(payment(t)).toStrictEqual({ cost: '{1}{R}', changes: ['cast this way: {2} less'] });
    t.cast(0, 'Test Hand Ogre');
    expect(payment(t)).toStrictEqual({ cost: '{3}{R}', changes: [] });
    // {G} has no generic mana to take {2} from.
    t.cast(0, 'Test Cub');
    expect(payment(t).cost).toBe('{G}');
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Island'), face: 'front' });
    expect(t.sc.find('Test Island').zone).toBe('battlefield');
  });

  it('not after the turn: the cards stay in exile', () => {
    const t = table();
    t.activate(0, 'Test Trajectory Engine', 0);
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Ogre'), face: 'front' })).toMatch(NOT_FROM_THERE);
    expect(t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Test Island'), face: 'front' })).toMatch(/only from your hand/);
  });
});

describe('"Whenever you cast a spell from exile this way, ~ deals 3 damage to any target."', () => {
  const heaver = readCard('Test Heaver', 'Artifact', '{3}', '{2}{U}{R}, {T}: Exile the top three cards of your library. You may play them until the end of your next turn. Whenever you cast a spell from exile this way, Test Heaver deals 3 damage to any target.');
  const windfall = readCard('Test Windfall', 'Sorcery', '{R}', 'Exile the top card of your library. Until end of turn, you may play that card without paying its mana cost.');

  it('a spell cast by its permission triggers it; a spell cast from exile by another permission does not', () => {
    const t = playTable({
      hands: [[windfall], []], battlefield: [[heaver], []],
      libraries: [[vanilla('Test Cub', '{G}', '1/1'), vanilla('Test Pup', '{G}', '1/1'), vanilla('Test Kit', '{G}', '1/1'), vanilla('Test Stray', '{G}', '1/1'), ...deck()], deck(12, 'b')],
    });
    t.activate(0, 'Test Heaver', 0);
    const life = t.life(1);
    const events = t.cast(0, 'Test Cub', aimAt([1]));
    expect(kinds(events, 'trigger')).toHaveLength(1);
    expect(t.life(1)).toBe(life - 3);
    t.cast(0, 'Test Windfall');
    expect(t.sc.find('Test Stray').zone).toBe('exile');
    expect(kinds(t.cast(0, 'Test Stray', aimAt([1])), 'trigger')).toHaveLength(0);
    expect(t.life(1)).toBe(life - 3);
  });

  it('the permission lasts through the end of your next turn, and no longer', () => {
    const t = playTable({ battlefield: [[heaver], []], libraries: [[vanilla('Test Cub', '{G}', '1/1'), vanilla('Test Pup', '{G}', '1/1'), vanilla('Test Kit', '{G}', '1/1'), ...deck()], deck(12, 'b')] });
    t.activate(0, 'Test Heaver', 0);
    const turn = t.sc.state.turn.number;
    until(t, mainOf(0, turn));
    // Your next turn: still allowed (the cast begins, and is taken back here).
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Pup'), face: 'front' });
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.find('Test Pup').zone).toBe('exile');
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Pup'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });
});

describe('"Choose target artifact card in your graveyard. You may cast that card this turn." (CR 601.2a)', () => {
  const salvage = readCard('Test Salvage', 'Sorcery', '{U}', 'Choose target artifact card in your graveyard. You may cast that card this turn.');
  const relic = written('Test Relic', 'Artifact', '{2}', '');
  const table = () => playTable({ hands: [[salvage], []], graveyards: [[relic, written('Test Other Relic', 'Artifact', '{2}', '')], []], libraries: [deck(), deck(12, 'b')] });

  it('that card is cast from the graveyard for its mana cost; the other card there is not', () => {
    const t = table();
    expect(offered(t, 0, 'cast', 'Test Relic')).toBe(false);
    t.cast(0, 'Test Salvage', aimAt(['Test Relic']));
    expect(offered(t, 0, 'cast', 'Test Relic')).toBe(true);
    expect(offered(t, 0, 'cast', 'Test Other Relic')).toBe(false);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Other Relic'), face: 'front' })).toMatch(NOT_FROM_THERE);
    t.cast(0, 'Test Relic');
    expect(payment(t)).toStrictEqual({ cost: '{2}', changes: [] });
    expect(t.sc.find('Test Relic').zone).toBe('battlefield');
  });

  it('not on a later turn', () => {
    const t = table();
    t.cast(0, 'Test Salvage', aimAt(['Test Relic']));
    until(t, mainOf(0, t.sc.state.turn.number));
    expect(t.sc.find('Test Relic').zone).toBe('graveyard');
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Relic'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });
});

describe('"You may cast it without paying its mana cost": cast while the effect resolves (CR 608.2g)', () => {
  const echo = readCard('Test Echo', 'Sorcery', '{1}{U}', 'Exile target instant card from your graveyard. You may cast it without paying its mana cost.');
  const table = () => playTable({ hands: [[echo], []], graveyards: [[jab()], []], libraries: [deck(), deck(12, 'b')] });
  const castQuestion = (p: Prompt): boolean => p.title === 'deciding whether to cast a card';

  it('yes: the card is cast now, at sorcery time though an instant or not, with its targets, for nothing', () => {
    const t = table();
    const life = t.life(1);
    const events = t.cast(0, 'Test Echo', both((p) => (p.body.k === 'targets' && p.body.reqs[0]?.text === 'any target' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined), aimAt(['Test Jab']), say(true)));
    expect(t.asked.filter(castQuestion)).toHaveLength(1);
    expect(kinds(events, 'cast')).toHaveLength(2);
    // One payment only, the first spell's: the second cost nothing.
    expect(t.asked.filter((p) => p.body.k === 'pay')).toHaveLength(1);
    expect(t.life(1)).toBe(life - 1);
    // CR 608.2n: the first spell finished resolving and went to the graveyard; so did the one it cast.
    expect(t.sc.find('Test Echo').zone).toBe('graveyard');
    expect(t.sc.find('Test Jab').zone).toBe('graveyard');
  });

  it('no (the default): the card stays in exile and nothing is cast', () => {
    const t = table();
    const events = t.cast(0, 'Test Echo', aimAt(['Test Jab']));
    expect(kinds(events, 'cast')).toHaveLength(1);
    expect(t.sc.find('Test Jab').zone).toBe('exile');
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Jab'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });

  it('taking the cast back while choosing its targets is saying no: the effect goes on (CR 734.1)', () => {
    const t = table();
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Echo'), face: 'front' });
    for (let i = 0; i < 40 && !(t.sc.state.pending && t.sc.state.casting?.nested); i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (!p) { t.d.pass(t.sc.state.turn.priority as Seat); continue; }
      const answer = p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: t.sc.id('Test Jab') }]] } : p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : p.default;
      t.d.act(p.seat, { t: 'answer', prompt: p.id, answer });
    }
    expect(t.sc.state.casting?.nested).toBe(true);
    expect(t.sc.find('Test Jab').zone).toBe('stack');
    t.d.act(0, { t: 'cancel' });
    t.settle();
    expect(t.sc.state.casting).toBe(null);
    expect(t.sc.find('Test Jab').zone).toBe('exile');
    expect(t.sc.find('Test Echo').zone).toBe('graveyard');
    expect(t.sc.state.agenda).toStrictEqual([]);
  });

  it('what happened earlier in the same resolution still triggers when the cast is taken back (CR 603.2)', () => {
    const watcher = readCard('Test Grave Watcher', 'Enchantment', '{1}{B}', 'Whenever a card leaves your graveyard, you gain 1 life.');
    const run = (cancel: boolean): number => {
      const t = playTable({ hands: [[echo], []], battlefield: [[watcher], []], graveyards: [[jab()], []], libraries: [deck(), deck(12, 'b')] });
      const life = t.life(0);
      t.d.act(0, { t: 'cast', obj: t.sc.id('Test Echo'), face: 'front' });
      for (let i = 0; i < 40 && !(t.sc.state.pending && t.sc.state.casting?.nested); i++) {
        const p = t.sc.state.pending?.prompts[0];
        if (!p) { t.d.pass(t.sc.state.turn.priority as Seat); continue; }
        const answer = p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: t.sc.id('Test Jab') }]] } : p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : p.default;
        t.d.act(p.seat, { t: 'answer', prompt: p.id, answer });
      }
      if (cancel) t.d.act(0, { t: 'cancel' });
      t.settle((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
      return t.life(0) - life;
    };
    // Exiled from the graveyard once either way; cast from exile, the card leaves exile, not the graveyard.
    expect(run(false)).toBe(1);
    expect(run(true)).toBe(1);
  });

  it('"reveal the top card of your library. You may cast that card without paying its mana cost": a land is never offered', () => {
    const seer = readCard('Test Seer', 'Enchantment', '{2}{U}', 'At the beginning of your end step, reveal the top card of your library. You may cast that card without paying its mana cost.');
    const t = playTable({ battlefield: [[seer], []], libraries: [[vanilla('Test Giant', '{5}{G}{G}', '7/7'), ...deck()], deck(12, 'b')] });
    const turn = t.sc.state.turn.number;
    until(t, (s) => s.pending !== null && s.pending.prompts.some(castQuestion));
    t.settle(say(true));
    expect(t.sc.find('Test Giant').zone).toBe('battlefield');
    expect(t.sc.state.turn.number).toBe(turn);
    const land = playTable({ battlefield: [[seer], []], libraries: [deck(), deck(12, 'b')] });
    until(land, (s) => s.turn.active === 1);
    expect(land.asked.filter(castQuestion)).toHaveLength(0);
    expect(land.sc.state.zones.battlefield).toHaveLength(1);
  });
});

describe('the top of the library (CR 401.5, 601.2a, 305.1)', () => {
  const oracle = readCard('Test Oracle', 'Enchantment', '{1}{G}', 'You may look at the top card of your library any time.\nYou may cast creature spells from the top of your library.');
  const caster = readCard('Test Blind Caster', 'Enchantment', '{1}{G}', 'You may cast creature spells from the top of your library.');
  const crow = vanilla('Test Crow', '{1}{G}');

  it('a creature card on top is cast from there; the next card is on top then; a sorcery on top is not', () => {
    const t = playTable({ battlefield: [[oracle], []], libraries: [[crow, readCard('Test Lesson', 'Sorcery', '{U}', 'Draw a card.'), ...deck()], deck(12, 'b')] });
    expect(offered(t, 0, 'cast', 'Test Crow')).toBe(true);
    expect(offered(t, 1, 'cast', 'Test Crow')).toBe(false);
    t.cast(0, 'Test Crow');
    expect(payment(t).cost).toBe('{1}{G}');
    expect(t.sc.find('Test Crow').zone).toBe('battlefield');
    expect(offered(t, 0, 'cast', 'Test Lesson')).toBe(false);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Lesson'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });

  it('only the top card, and not once the permanent has gone', () => {
    const t = playTable({ hands: [[readCard('Test Purge', 'Instant', '{W}', 'Destroy target enchantment.')], []], battlefield: [[oracle], []], libraries: [[basic('Forest', 'Top Forest'), crow, ...deck()], deck(12, 'b')] });
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Crow'), face: 'front' })).toMatch(NOT_FROM_THERE);
    // "Cast" is not "play": the land on top stays there (CR 305.1).
    expect(t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Top Forest'), face: 'front' })).toMatch(/only from your hand/);
    const one = playTable({ hands: [[readCard('Test Purge', 'Instant', '{W}', 'Destroy target enchantment.')], []], battlefield: [[oracle], []], libraries: [[crow, ...deck()], deck(12, 'b')] });
    expect(offered(one, 0, 'cast', 'Test Crow')).toBe(true);
    one.cast(0, 'Test Purge', aimAt(['Test Oracle']));
    expect(offered(one, 0, 'cast', 'Test Crow')).toBe(false);
    expect(one.d.refuse(0, { t: 'cast', obj: one.sc.id('Test Crow'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });

  it('"You may play cards from the top of your library": lands too', () => {
    const atlas = readCard('Test Atlas', 'Enchantment', '{1}{G}', 'You may look at the top card of your library any time.\nYou may play cards from the top of your library.');
    const t = playTable({ battlefield: [[atlas], []], libraries: [[basic('Forest', 'Top Forest'), readCard('Test Lesson', 'Sorcery', '{U}', 'Draw a card.'), ...deck()], deck(12, 'b')] });
    expect(offered(t, 0, 'playLand', 'Top Forest')).toBe(true);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Top Forest'), face: 'front' });
    expect(t.sc.find('Top Forest').zone).toBe('battlefield');
    expect(offered(t, 0, 'cast', 'Test Lesson')).toBe(true);
  });

  it('hidden information: "look at the top card any time" shows it to that player alone, and a card nobody may see is offered to nobody', () => {
    const t = playTable({ battlefield: [[oracle], []], libraries: [[crow, ...deck()], [vanilla('Their Top Card'), ...deck(12, 'b')]] });
    expect(told(t, 0, 'Test Crow')).toBe(true);
    expect(told(t, 1, 'Test Crow')).toBe(false);
    expect(told(t, null, 'Test Crow')).toBe(false);
    // Their own top card stays theirs: the ability says "your library".
    expect(told(t, 0, 'Their Top Card')).toBe(false);
    expect(told(t, 1, 'Their Top Card')).toBe(false);
    // The check can fail: a state that shows the card to everybody is caught.
    const leaked = playTable({ battlefield: [[oracle], []], libraries: [[crow, ...deck()], deck(12, 'b')] });
    leaked.sc.find('Test Crow').revealedTo = 'all';
    expect(told(leaked, 1, 'Test Crow')).toBe(true);

    // Without the look, the permission alone tells nobody what is on top, and offers nothing (CR 401.2).
    const blind = playTable({ battlefield: [[caster], []], libraries: [[crow, ...deck()], deck(12, 'b')] });
    expect(told(blind, 0, 'Test Crow')).toBe(false);
    expect(offered(blind, 0, 'cast', 'Test Crow')).toBe(false);
    expect(JSON.stringify(legalActions(blind.sc.state, blind.sc.lib, 0)).includes(blind.sc.id('Test Crow'))).toBe(false);
    expect(blind.d.refuse(0, { t: 'cast', obj: blind.sc.id('Test Crow'), face: 'front' })).toMatch(NOT_FROM_THERE);
    // Once it is revealed, it is.
    blind.sc.find('Test Crow').revealedTo = 'all';
    expect(offered(blind, 0, 'cast', 'Test Crow')).toBe(true);
    expect(offered(blind, 1, 'cast', 'Test Crow')).toBe(false);
  });

  it('hidden information: the cast from the top tells everybody the card only as it is cast, and the new top card only its owner', () => {
    const t = playTable({ battlefield: [[oracle], []], libraries: [[crow, vanilla('Test Second Crow'), ...deck()], deck(12, 'b')] });
    const events = t.cast(0, 'Test Crow');
    expect(told(t, 1, 'Test Crow', events)).toBe(true);
    expect(told(t, 0, 'Test Second Crow', events)).toBe(true);
    expect(told(t, 1, 'Test Second Crow', events)).toBe(false);
  });
});

describe('"You may play lands from your graveyard." (CR 305.1)', () => {
  const loam = readCard('Test Loam Keeper', 'Enchantment', '{1}{G}', 'You may play lands from your graveyard.');

  it('a land is played from the graveyard as the land for the turn; a creature card there is not cast', () => {
    const t = playTable({ battlefield: [[loam], []], graveyards: [[basic('Forest', 'Buried Forest'), basic('Forest', 'Second Buried Forest'), vanilla('Test Crow')], []] });
    expect(offered(t, 0, 'playLand', 'Buried Forest')).toBe(true);
    expect(offered(t, 1, 'playLand', 'Buried Forest')).toBe(false);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Buried Forest'), face: 'front' });
    expect(t.sc.find('Buried Forest').zone).toBe('battlefield');
    // CR 305.2: one land a turn, wherever from.
    expect(t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Second Buried Forest'), face: 'front' })).toMatch(/land/);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Crow'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });

  it('not without the permanent', () => {
    const t = playTable({ graveyards: [[basic('Forest', 'Buried Forest')], []] });
    expect(t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Buried Forest'), face: 'front' })).toMatch(/only from your hand/);
  });
});

describe('"You may cast creature spells as though they had flash." (CR 601.3b)', () => {
  const lantern = readCard('Test Lantern', 'Enchantment', '{1}{U}', 'You may cast creature spells as though they had flash.');
  const hands = (): CardSpec[][] => [[], [vanilla('Test Crow'), readCard('Test Lesson', 'Sorcery', '{U}', 'Draw a card.')]];

  it('on another player\'s turn a creature spell is cast; a sorcery is not; nor the creature without the permanent', () => {
    const t = playTable({ turn: { active: 0, priority: 1 }, hands: hands(), battlefield: [[], [lantern]] });
    expect(offered(t, 1, 'cast', 'Test Crow')).toBe(true);
    expect(t.d.refuse(1, { t: 'cast', obj: t.sc.id('Test Lesson'), face: 'front' })).toMatch(/turn|main phase|stack/);
    t.cast(1, 'Test Crow');
    expect(t.sc.find('Test Crow').zone).toBe('battlefield');
    const without = playTable({ turn: { active: 0, priority: 1 }, hands: hands() });
    expect(offered(without, 1, 'cast', 'Test Crow')).toBe(false);
    expect(without.d.refuse(1, { t: 'cast', obj: without.sc.id('Test Crow'), face: 'front' })).toMatch(/turn|main phase|stack/);
  });

  it('the permission is its controller\'s, not an opponent\'s', () => {
    const t = playTable({ turn: { active: 0, priority: 1 }, hands: hands(), battlefield: [[lantern], []] });
    expect(offered(t, 1, 'cast', 'Test Crow')).toBe(false);
  });
});

describe('an alternative cost on a condition: "You may cast ~ from your hand for {W}{U} if an opponent controls more creatures than you or has more cards in hand than you." (CR 118.9)', () => {
  const steal = readCard('Test Late Pick', 'Creature — Human', '{4}{W}{U}', 'You may cast Test Late Pick from your hand for {W}{U} if an opponent controls more creatures than you or has more cards in hand than you.', '3/3');

  it('with the condition the caster is asked which cost, as the spell is cast, and the pay prompt names it', () => {
    const t = playTable({ hands: [[steal], []], battlefield: [[], [vanilla('Their Bear')]] });
    t.cast(0, 'Test Late Pick', way(/alternative/));
    expect(ways(t)).toStrictEqual(['Pay its mana cost {4}{W}{U}', 'Pay its alternative cost {W}{U} rather than its mana cost']);
    expect(payment(t)).toStrictEqual({ cost: '{U}{W}', changes: ['for its alternative cost, {W}{U}, rather than its mana cost'] });
    expect(t.sc.find('Test Late Pick').zone).toBe('battlefield');
  });

  it('the default is the mana cost; the second half of the condition counts cards in hand', () => {
    const t = playTable({ hands: [[steal], [vanilla('Their Card A'), vanilla('Their Card B')]] });
    t.cast(0, 'Test Late Pick');
    expect(ways(t)).toHaveLength(2);
    expect(payment(t)).toStrictEqual({ cost: '{4}{U}{W}', changes: [] });
  });

  it('without the condition nothing is asked and the mana cost is paid', () => {
    const t = playTable({ hands: [[steal], []], battlefield: [[vanilla('My Bear')], [vanilla('Their Bear')]] });
    t.cast(0, 'Test Late Pick');
    expect(ways(t)).toStrictEqual([]);
    expect(payment(t).cost).toBe('{4}{U}{W}');
  });

  it('it is offered when only the alternative cost can be paid, and cancelling the question puts the card back', () => {
    const t = playTable({ pools: ['WU', ''], hands: [[steal], []], battlefield: [[], [vanilla('Their Bear')]] });
    expect(offered(t, 0, 'cast', 'Test Late Pick')).toBe(true);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Late Pick'), face: 'front' });
    expect(wayQuestion(t.sc.state.pending!.prompts[0]!)).toBe(true);
    t.d.act(0, { t: 'cancel' });
    expect(t.sc.find('Test Late Pick').zone).toBe('hand');
    expect(t.sc.state.agenda).toStrictEqual([]);
    const poor = playTable({ pools: ['WU', ''], hands: [[steal], []] });
    expect(offered(poor, 0, 'cast', 'Test Late Pick')).toBe(false);
  });

  it('"from your hand": not for the commander in the command zone', () => {
    const t = playTable({ command: [[asCommander(steal)], []], battlefield: [[], [vanilla('Their Bear')]] });
    t.cast(0, 'Test Late Pick');
    expect(ways(t)).toStrictEqual([]);
    expect(payment(t).cost).toBe('{4}{U}{W}');
  });
});

describe('spectacle (CR 702.137)', () => {
  const dance = readCard('Test Dance', 'Sorcery', '{3}{B}', 'Spectacle {B}\nDraw two cards.');

  it('after an opponent lost life this turn the spectacle cost may be paid', () => {
    const t = playTable({ hands: [[dance, jab()], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Jab', aimAt([1]));
    const hand = t.hand(0).length;
    t.cast(0, 'Test Dance', way(/spectacle/));
    expect(payment(t)).toStrictEqual({ cost: '{B}', changes: ['for its spectacle cost, {B}, rather than its mana cost'] });
    expect(t.hand(0).length).toBe(hand - 1 + 2);
  });

  it('not when nobody lost life, nor when only you did', () => {
    const t = playTable({ hands: [[dance, jab()], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Jab', aimAt([0]));
    t.cast(0, 'Test Dance');
    expect(ways(t)).toStrictEqual([]);
    expect(payment(t)).toStrictEqual({ cost: '{3}{B}', changes: [] });
  });

  it('the commander tax is added to the spectacle cost (CR 903.8, 118.9d)', () => {
    const lord = readCard('Test Showman', 'Legendary Creature — Human', '{3}{B}', 'Spectacle {B}', '3/3');
    const t = playTable({ hands: [[jab()], []], command: [[asCommander(lord)], []] });
    t.sc.card('Test Showman', 0).castsFromCommand = 1;
    t.cast(0, 'Test Jab', aimAt([1]));
    t.cast(0, 'Test Showman', way(/spectacle/));
    expect(payment(t).cost).toBe('{2}{B}');
    expect(payment(t).changes).toContain('for its spectacle cost, {B}, rather than its mana cost');
  });

  it('only one alternative cost: a card with flashback cast from the graveyard has no spectacle (CR 118.9a)', () => {
    const encore = readCard('Test Encore', 'Sorcery', '{3}{B}', 'Spectacle {B}\nFlashback {4}{B}\nDraw a card.');
    const t = playTable({ hands: [[jab()], []], graveyards: [[encore], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Jab', aimAt([1]));
    t.cast(0, 'Test Encore');
    expect(ways(t)).toStrictEqual([]);
    expect(payment(t).cost).toBe('{4}{B}');
    // CR 702.34a: exiled as it leaves the stack.
    expect(t.sc.find('Test Encore').zone).toBe('exile');
  });
});

describe('escape (CR 702.138)', () => {
  const titan = readCard('Test Titan', 'Creature — Giant', '{2}{G}{G}', 'When Test Titan enters, sacrifice it unless it escaped.\nEscape—{1}{G}, Exile two other cards from your graveyard.', '6/6');
  const yard = (n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => vanilla('Buried Card ' + i));

  it('cast from the graveyard for its escape cost, exiling the other cards: it escaped, and stays', () => {
    const t = playTable({ graveyards: [[...yard(3), titan], []] });
    expect(offered(t, 0, 'cast', 'Test Titan')).toBe(true);
    expect(offered(t, 1, 'cast', 'Test Titan')).toBe(false);
    t.cast(0, 'Test Titan', pick('Buried Card 0', 'Buried Card 2'));
    expect(payment(t).cost).toBe('{1}{G}');
    expect(payment(t).changes[0]).toMatch(/^for its escape cost/);
    expect(t.sc.find('Test Titan').zone).toBe('battlefield');
    expect(t.sc.find('Test Titan').designations).toContain('escaped');
    expect(t.sc.find('Buried Card 0').zone).toBe('exile');
    expect(t.sc.find('Buried Card 1').zone).toBe('graveyard');
    expect(t.sc.find('Buried Card 2').zone).toBe('exile');
  });

  it('cast from hand it did not escape: it is sacrificed as it enters', () => {
    const t = playTable({ hands: [[titan], []], graveyards: [yard(3), []] });
    t.cast(0, 'Test Titan');
    expect(payment(t).cost).toBe('{2}{G}{G}');
    expect(t.sc.find('Test Titan').zone).toBe('graveyard');
  });

  it('not with too few other cards to exile; nor from the graveyard for its mana cost', () => {
    const t = playTable({ graveyards: [[...yard(1), titan], []] });
    expect(offered(t, 0, 'cast', 'Test Titan')).toBe(false);
    const plain = playTable({ graveyards: [[...yard(3), vanilla('Test Crow')], []] });
    expect(plain.d.refuse(0, { t: 'cast', obj: plain.sc.id('Test Crow'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });
});

describe('"As an additional cost to cast this spell, you may sacrifice a creature." (CR 118.8, 601.2b)', () => {
  const farewell = readCard('Test Farewell', 'Sorcery', '{1}{B}', 'As an additional cost to cast this spell, you may sacrifice a creature.\nDraw a card.');
  const extraQuestion = (p: Prompt): boolean => p.title === 'deciding whether to pay an additional cost';

  it('yes: the creature is sacrificed as the spell is paid for, and the pay prompt says so', () => {
    const t = playTable({ hands: [[farewell], []], battlefield: [[vanilla('Test Crow')], []], libraries: [deck(), deck(12, 'b')] });
    t.cast(0, 'Test Farewell', (p) => (extraQuestion(p) ? { k: 'yesNo', yes: true } : undefined));
    expect(t.asked.filter(extraQuestion)).toHaveLength(1);
    expect(payment(t).changes).toStrictEqual(['additional cost: Sacrifice a creature']);
    expect(t.sc.find('Test Crow').zone).toBe('graveyard');
    expect(t.sc.find('Test Farewell').zone).toBe('graveyard');
  });

  it('no (the default): nothing is sacrificed and the spell is cast all the same', () => {
    const t = playTable({ hands: [[farewell], []], battlefield: [[vanilla('Test Crow')], []], libraries: [deck(), deck(12, 'b')] });
    const hand = t.hand(0).length;
    t.cast(0, 'Test Farewell');
    expect(t.asked.filter(extraQuestion)).toHaveLength(1);
    expect(payment(t).changes).toStrictEqual([]);
    expect(t.sc.find('Test Crow').zone).toBe('battlefield');
    expect(t.hand(0).length).toBe(hand);
  });

  it('with nothing to sacrifice nobody is asked, and the spell is still offered', () => {
    const t = playTable({ hands: [[farewell], []], libraries: [deck(), deck(12, 'b')] });
    expect(offered(t, 0, 'cast', 'Test Farewell')).toBe(true);
    t.cast(0, 'Test Farewell');
    expect(t.asked.filter(extraQuestion)).toHaveLength(0);
    expect(t.sc.find('Test Farewell').zone).toBe('graveyard');
  });
});

describe('cards in exile a player may play: what the others are sent', () => {
  it('the card is face up in exile for all to see, and only the player with the permission is offered it; the check can fail', () => {
    const windfall = readCard('Test Windfall', 'Sorcery', '{R}', 'Exile the top card of your library. Until end of turn, you may play that card without paying its mana cost.');
    const t = playTable({ hands: [[windfall], []], libraries: [[vanilla('Test Giant', '{5}{G}{G}', '7/7'), vanilla('Test Next Card'), ...deck()], deck(12, 'b')] });
    expect(told(t, 1, 'Test Giant')).toBe(false);
    const events = t.cast(0, 'Test Windfall');
    // CR 406.3: exiled face up.
    expect(told(t, 1, 'Test Giant', events)).toBe(true);
    expect(told(t, 1, 'Test Next Card', events)).toBe(false);
    expect(told(t, 0, 'Test Next Card', events)).toBe(false);
    const hints = (seat: Seat) => JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat).myActions);
    expect(hints(0).includes(t.sc.id('Test Giant'))).toBe(true);
    expect(hints(1).includes(t.sc.id('Test Giant'))).toBe(false);
    // The same check on a permission wrongly given to the other seat fails, so it can.
    for (const e of t.sc.state.ruleEffects) if (e.rule === 'mayPlay') e.controller = 1;
    expect(hints(0).includes(t.sc.id('Test Giant'))).toBe(false);
  });
});

describe('two permissions for one card: the caster says which (CR 601.2b, 118.9a)', () => {
  const recall = readCard('Test Recall', 'Sorcery', '{U}', 'Choose target sorcery card in your graveyard. You may cast that card this turn.');
  const hymn = readCard('Test Hymn', 'Sorcery', '{1}{W}', 'You gain 2 life.\nFlashback {3}{W}');
  const table = () => playTable({ hands: [[recall], []], graveyards: [[hymn], []] });

  it('for its mana cost by the effect: it goes to the graveyard afterwards, flashback or not', () => {
    const t = table();
    t.cast(0, 'Test Recall', aimAt(['Test Hymn']));
    t.cast(0, 'Test Hymn', way(/mana cost \{1\}\{W\}/));
    expect(ways(t)).toStrictEqual(['Pay its flashback cost {3}{W} rather than its mana cost', 'Pay its mana cost {1}{W}']);
    expect(payment(t).cost).toBe('{1}{W}');
    expect(t.sc.find('Test Hymn').zone).toBe('graveyard');
  });

  it('for its flashback cost: it is exiled (CR 702.34a)', () => {
    const t = table();
    t.cast(0, 'Test Recall', aimAt(['Test Hymn']));
    t.cast(0, 'Test Hymn', way(/flashback/));
    expect(payment(t)).toStrictEqual({ cost: '{3}{W}', changes: ['for its flashback cost, {3}{W}, rather than its mana cost'] });
    expect(t.sc.find('Test Hymn').zone).toBe('exile');
  });

  it('a blind attempt at a library card says the same whatever the card is (CR 401.2)', () => {
    const caster = readCard('Test Blind Caster', 'Enchantment', '{1}{G}', 'You may play cards from the top of your library.');
    const t = playTable({ battlefield: [[caster], []], libraries: [[basic('Forest', 'Top Forest'), vanilla('Test Crow')], []] });
    const said = [
      t.d.refuse(0, { t: 'cast', obj: t.sc.id('Top Forest'), face: 'front' }), t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Crow'), face: 'front' }),
    ];
    expect(new Set(said).size).toBe(1);
    const land = [
      t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Top Forest'), face: 'front' }), t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Test Crow'), face: 'front' }),
    ];
    expect(new Set(land).size).toBe(1);
  });
});

describe('"You may play that card this turn" of a card an instruction just moved', () => {
  it('"Mill a card. You may play that card this turn.": the milled card, land or spell, from the graveyard; not next turn', () => {
    const ark = readCard('Test Hungry Ark', 'Artifact', '{2}', '{T}: Mill a card. You may play that card this turn.');
    const table = (top: CardSpec) => playTable({ battlefield: [[ark], []], graveyards: [[vanilla('Old Bones')], []], libraries: [[top, ...deck()], deck(12, 'b')] });
    const t = table(vanilla('Test Crow'));
    t.activate(0, 'Test Hungry Ark', 0);
    expect(t.sc.find('Test Crow').zone).toBe('graveyard');
    expect(offered(t, 0, 'cast', 'Test Crow')).toBe(true);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Old Bones'), face: 'front' })).toMatch(NOT_FROM_THERE);
    t.cast(0, 'Test Crow');
    expect(t.sc.find('Test Crow').zone).toBe('battlefield');
    const land = table(basic('Island', 'Test Island'));
    land.activate(0, 'Test Hungry Ark', 0);
    land.d.act(0, { t: 'playLand', obj: land.sc.id('Test Island'), face: 'front' });
    expect(land.sc.find('Test Island').zone).toBe('battlefield');
    const late = table(vanilla('Test Crow'));
    late.activate(0, 'Test Hungry Ark', 0);
    until(late, mainOf(0, late.sc.state.turn.number));
    expect(late.d.refuse(0, { t: 'cast', obj: late.sc.id('Test Crow'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });

  it('"Exile target card from your graveyard. You may cast it this turn.": cast, not played: a land stays', () => {
    const dig = readCard('Test Unearthing', 'Sorcery', '{B}', 'Exile target card from your graveyard. You may cast it this turn.');
    const t = playTable({ hands: [[dig], []], graveyards: [[vanilla('Test Crow')], []] });
    t.cast(0, 'Test Unearthing', aimAt(['Test Crow']));
    expect(t.sc.find('Test Crow').zone).toBe('exile');
    t.cast(0, 'Test Crow');
    expect(t.sc.find('Test Crow').zone).toBe('battlefield');
    const land = playTable({ hands: [[dig], []], graveyards: [[basic('Island', 'Test Island')], []] });
    land.cast(0, 'Test Unearthing', aimAt(['Test Island']));
    expect(land.sc.find('Test Island').zone).toBe('exile');
    expect(land.d.refuse(0, { t: 'playLand', obj: land.sc.id('Test Island'), face: 'front' })).toMatch(/only from your hand/);
  });

  it('escape given to cards in a graveyard by an effect works there, for the turn', () => {
    const locker = readCard('Test Locker', 'Artifact', '{3}', '{T}: Until end of turn, each creature card in your graveyard gains "Escape—{3}{B}, Exile two other cards from your graveyard."');
    const table = () => playTable({ battlefield: [[locker], []], graveyards: [[vanilla('Buried A'), vanilla('Buried B'), vanilla('Test Crow')], []], libraries: [deck(), deck(12, 'b')] });
    const t = table();
    expect(offered(t, 0, 'cast', 'Test Crow')).toBe(false);
    t.activate(0, 'Test Locker', 0);
    expect(offered(t, 0, 'cast', 'Test Crow')).toBe(true);
    t.cast(0, 'Test Crow', pick('Buried A', 'Buried B'));
    expect(payment(t).cost).toBe('{3}{B}');
    expect(t.sc.find('Test Crow').zone).toBe('battlefield');
    expect(t.sc.find('Test Crow').designations).toContain('escaped');
    const late = table();
    late.activate(0, 'Test Locker', 0);
    until(late, mainOf(0, late.sc.state.turn.number));
    expect(late.d.refuse(0, { t: 'cast', obj: late.sc.id('Test Crow'), face: 'front' })).toMatch(NOT_FROM_THERE);
  });

  it('flashback given to a card in a graveyard: cast for that cost and exiled afterwards', () => {
    const tutor = readCard('Test Second Lesson', 'Instant', '{U}', 'Until end of turn, each sorcery card in your graveyard gains "Flashback {2}{U}".'.replace('".', '."'));
    const t = playTable({ hands: [[tutor], []], graveyards: [[readCard('Test Lesson', 'Sorcery', '{U}', 'Draw a card.')], []], libraries: [deck(), deck(12, 'b')] });
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Lesson'), face: 'front' })).toMatch(NOT_FROM_THERE);
    t.cast(0, 'Test Second Lesson');
    t.cast(0, 'Test Lesson');
    expect(payment(t).cost).toBe('{2}{U}');
    expect(t.sc.find('Test Lesson').zone).toBe('exile');
  });
});

describe('what a card in a graveyard with a permission of its own does', () => {
  it('"You may cast ~ from your graveyard": for its mana cost, and it is not exiled afterwards', () => {
    const revenant = readCard('Test Revenant', 'Creature — Spirit', '{1}{B}', 'You may cast Test Revenant from your graveyard.', '2/1');
    const t = playTable({ graveyards: [[revenant], []] });
    expect(offered(t, 0, 'cast', 'Test Revenant')).toBe(true);
    t.cast(0, 'Test Revenant');
    expect(payment(t).cost).toBe('{1}{B}');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Revenant')).zone).toBe('battlefield');
  });
});
