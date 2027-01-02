// Work that must not grow with the size of the card library or faster than the table: counted,
// never timed, so that a busy machine cannot fail these.
import { allChars } from './characteristics.js';
import { firstOfEachName } from './effects/choices.js';
import type { CardLibrary } from './library.js';
import { manaSources } from './mana.js';
import type { GameState } from './state.js';
import { playableActions } from './casting.js';
import { ruleBoard, withOneBoard } from './rules.js';
import { bindingsRead } from './triggers.js';
import { eventsFor, viewFor } from './view.js';
import type { EffectIR } from './ir.js';
import type { Action } from './actions.js';
import { beforeAction } from './loops.js';
import { activateForbidden } from './playerRules.js';
import { apart } from './costs.js';
import { exiledInstead } from './enterInstead.js';
import { entersAsCopy } from './enterCopy.js';
import { learnedHidden } from './learned.js';
import { makeMoveRequest } from './state.js';
import { effectsOn, replaceLeaving } from './replace.js';
import { performSBAs } from './sba.js';
import { clone } from './clone.js';
import { playTable, written } from './testing/play.js';
import { token, tokenDefOf } from './testing/scenario.js';
import { describe, expect, it } from 'vitest';

/** The library, counting how often all of its definitions are listed (Object.values and the like). */
function countingScans(lib: CardLibrary): { lib: CardLibrary; scans: () => number } {
  let n = 0;
  const defs = new Proxy(lib.defs, { ownKeys: (t) => { n++; return Reflect.ownKeys(t); } });
  return { lib: { defs }, scans: () => n };
}

/** The state, counting how often an object of the game is looked up: what a pass over the battlefield costs. */
function countingLookups(state: GameState): { state: GameState; lookups: () => number } {
  let n = 0;
  const objects = new Proxy(state.objects, { get: (t, k, r) => { n++; return Reflect.get(t, k, r) as unknown; } });
  return { state: { ...state, objects }, lookups: () => n };
}

const forest = (n: string) => written(n, 'Basic Land — Forest', '', '({T}: Add {G}.)');
const forests = (n: number) => Array.from({ length: n }, (_, i) => forest('Test Grove ' + i));
const wake = () => written('Test Wake', 'Enchantment', '{1}', 'Whenever you tap a land for mana, add one mana of any type that land produced.');

describe('reading the mana abilities of lands', () => {
  it('does not list the whole card library for each land', () => {
    const t = playTable({ battlefield: [forests(12), []] });
    const counted = countingScans(t.sc.lib);
    expect(manaSources(t.sc.state, counted.lib, 0)).toHaveLength(12);
    // Whether any card of the game adds mana to a tapped land is a fact about the library: found once.
    expect(counted.scans()).toBeLessThanOrEqual(1);
    manaSources(t.sc.state, counted.lib, 0);
    expect(counted.scans()).toBeLessThanOrEqual(1);
  });
  it('a card that adds mana to tapped lands does not cost another reading of the battlefield for each land', () => {
    const idle = () => written('Test Idle', 'Enchantment', '{1}', '');
    const lookups = (extra: ReturnType<typeof written>, mana: string[]): number => {
      const t = playTable({ battlefield: [[...forests(16), extra], []] });
      const counted = countingLookups(t.sc.state);
      const found = manaSources(counted.state, t.sc.lib, 0);
      expect(found.map((s) => s.produces)).toStrictEqual(Array.from({ length: 16 }, () => [mana]));
      return counted.lookups();
    };
    const [plain, added] = [lookups(idle(), ['G']), lookups(wake(), ['G', 'G'])];
    // Before the battlefield was read once for all lands this was nearly twice the work (1784 lookups against 948).
    expect(added).toBeLessThan(plain * 1.25);
  });
});

// CR 604.3: what a card's own text says of it in every zone is read for each card off the battlefield.
describe('the characteristics of cards off the battlefield', () => {
  const permanents = () => Array.from({ length: 40 }, (_, i) => written('Test Guard ' + i, 'Creature — Soldier', '{1}', '', { pt: '2/2' }));
  const cards = (typeLine: string, text: string, pt?: string) => Array.from({ length: 60 }, (_, i) => written('Test Card ' + i, typeLine, '{2}', text.replaceAll('~', 'Test Card ' + i), pt ? { pt } : {}));
  const lookups = (graveyard: ReturnType<typeof written>[]): number => {
    const t = playTable({ battlefield: [permanents(), []], graveyards: [graveyard, []] });
    const counted = countingLookups(t.sc.state);
    expect(allChars(counted.state, t.sc.lib, 'graveyard')).toHaveLength(60);
    return counted.lookups();
  };
  it('creature cards cost about what other cards do: the battlefield is not read again for each', () => {
    const [artifacts, creatures] = [lookups(cards('Artifact', '')), lookups(cards('Creature — Beast', '', '3/3'))];
    // Before: 2580 lookups against 180 (each creature card read every permanent). Now 220 against 180.
    expect(creatures).toBeLessThan(artifacts * 1.5);
  });
  it('cards whose text defines their size share one reading of the battlefield', () => {
    const sized = cards('Creature — Beast', "~'s power and toughness are each equal to the number of creatures you control.", '*/*');
    expect(sized[0]?.extra.map((a) => a.conf)).toStrictEqual(['understood']);
    const t = playTable({ battlefield: [permanents(), []], graveyards: [sized, []] });
    expect(allChars(t.sc.state, t.sc.lib, 'graveyard').map((d) => d.power)).toStrictEqual(Array.from({ length: 60 }, () => 40));
    const [plain, defined] = [lookups(cards('Creature — Beast', '', '3/3')), lookups(sized)];
    // Before: 7380 lookups against 2580 (two readings of the battlefield for each card). Now 260 against 220.
    expect(defined).toBeLessThan(plain * 1.5);
  });
});

describe('a tap for mana', () => {
  it('does not work the whole battlefield out for rules that no card of the game has', () => {
    const ban = () => written('Test Ban', 'Enchantment', '{1}', "Players can't activate abilities.");
    const idle = () => written('Test Idle', 'Enchantment', '{1}', '');
    const guards = (n: number) => Array.from({ length: n }, (_, i) => written('Test Guard ' + i, 'Creature — Soldier', '{1}', '', { pt: '2/2' }));
    const ask = (extra: ReturnType<typeof written>) => {
      const t = playTable({ battlefield: [[forest('Test Grove'), extra, ...guards(40)], []] });
      const counted = countingLookups(t.sc.state);
      const source = allChars(t.sc.state, t.sc.lib).find((d) => d.name === 'Test Grove')!;
      return { why: activateForbidden(counted.state, t.sc.lib, 0, source, true), lookups: counted.lookups() };
    };
    const [free, banned] = [ask(idle()), ask(ban())];
    expect(free.why).toBeNull();
    expect(banned.why).toContain('Test Ban');
    // Each permanent is looked at once to see whether a fix wrote abilities on it, and never derived.
    expect(free.lookups).toBeLessThan(banned.lookups);
  });
  it('sees a rule that a fix wrote on a token', () => {
    const t = playTable({ battlefield: [[forest('Test Grove')], []] });
    const ban = written('Test Ban', 'Enchantment', '{1}', "Players can't activate abilities.");
    const def = tokenDefOf(token('Test Imp', 1, 1));
    const source = () => allChars(t.sc.state, t.sc.lib).find((d) => d.name === 'Test Grove')!;
    expect(activateForbidden(t.sc.state, t.sc.lib, 0, source(), true)).toBeNull();
    t.d.act(0, { t: 'fix', op: { op: 'token', def: { ...def, values: { ...def.values, abilities: [...ban.extra] } }, controller: 1, n: 1, tapped: false } });
    expect(activateForbidden(t.sc.state, t.sc.lib, 0, source(), true)).toContain('Test Imp');
  });
});

describe('choosing cards with different names', () => {
  it('asks for each card\'s name once, however many cards there are', () => {
    const ids = Array.from({ length: 30 }, (_, i) => 'o' + i);
    let asked = 0;
    const kept = firstOfEachName(ids, (id) => { asked++; return 'Test Name ' + (Number(id.slice(1)) % 7); });
    expect([kept, asked]).toStrictEqual([['o0', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6'], 30]);
  });
});

describe('the bindings a trigger takes from its event', () => {
  it('are found by reading the effect once for the card, not once for each binding and each trigger', () => {
    let read = 0;
    const effect: EffectIR = Object.freeze({ get steps() { read++; return [{ op: 'gainLife' as const, who: 'you' as const, n: { bound: 'castNth' } }, { op: 'draw' as const, who: 'you' as const, n: { times: 2, of: { bound: 'timesPaid' } } }]; } });
    for (let i = 0; i < 5; i++) expect([...bindingsRead(effect)].sort()).toStrictEqual(['castNth', 'timesPaid']);
    expect(read).toBe(1);
  });
  it('an effect held in the state of a game is read each time: nothing of a game is remembered', () => {
    const effect: EffectIR = { steps: [{ op: 'gainLife', who: 'you', n: { bound: 'castNth' } }] };
    expect([...bindingsRead(effect)]).toStrictEqual(['castNth']);
    effect.steps = [{ op: 'gainLife', who: 'you', n: { bound: 'castBefore' } }];
    expect([...bindingsRead(effect)]).toStrictEqual(['castBefore']);
  });
});

describe('what a player is offered', () => {
  const guard = (n: string) => written(n, 'Creature — Soldier', '{1}', '', { pt: '2/2' });
  const zap = (n: string) => written('Test Zap ' + n, 'Sorcery', '{1}', 'Destroy target creature.');
  /** A table with that many creatures across from two spells with a target each, and a rule that forbids one of them. */
  const big = (creatures: number) => playTable({
    hands: [[zap('A'), zap('B')], []], pools: ['CC', ''],
    battlefield: [[...forests(4), written('Test Rod', 'Artifact', '{1}', '{1}, {T}: Tap target creature.')], [written('Test Ward', 'Enchantment', '{1}', 'Players can\'t gain life.'), ...Array.from({ length: creatures }, (_, i) => guard('Test Guard ' + i))]],
  });
  it('the board is read once, not once for each creature that could be a target', () => {
    const lookups = (creatures: number): number => {
      const t = big(creatures);
      const counted = countingLookups(t.sc.state);
      expect(playableActions(counted.state, t.sc.lib, 0).filter((h) => h.action.t === 'cast')).toHaveLength(2);
      return counted.lookups();
    };
    // Five times the creatures cost less than eight times the lookups; before, more than ten times.
    expect(lookups(100)).toBeLessThan(lookups(20) * 8);
  });
  it('asking changes nothing, and what is asked next sees the board as it then is', () => {
    const t = big(3);
    const before = JSON.stringify(t.sc.state);
    const casts = () => playableActions(t.sc.state, t.sc.lib, 0).filter((h) => h.action.t === 'cast').length;
    expect([casts(), casts()]).toStrictEqual([2, 2]);
    expect(JSON.stringify(t.sc.state)).toBe(before);
    // The same state object, changed: nothing is remembered from one question to the next.
    for (let i = 0; i < 3; i++) t.sc.find('Test Guard ' + i).zone = 'exile';
    t.sc.state.zones.battlefield = t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.zone === 'battlefield');
    expect(casts()).toBe(0);
  });
  it('a rule in force is found whether or not the board is kept', () => {
    const t = big(1);
    const rules = () => ruleBoard(t.sc.state, t.sc.lib).mods.map((m) => m.rule.k);
    const [apart, kept] = [rules(), withOneBoard(t.sc.state, t.sc.lib, () => [rules(), rules()])];
    expect(apart.length).toBeGreaterThan(0);
    expect(kept).toStrictEqual([apart, apart]);
    // A board given by the caller is the caller's.
    expect(withOneBoard(t.sc.state, t.sc.lib, () => [ruleBoard(t.sc.state, t.sc.lib).all.length > 0, ruleBoard(t.sc.state, t.sc.lib, []).all.length])).toStrictEqual([true, 0]);
  });
});

describe('showing the table', () => {
  const guards = (n: number) => Array.from({ length: n }, (_, i) => written('Test Guard ' + i, 'Creature — Soldier', '{1}', '', { pt: '2/2' }));
  const captain = () => written('Test Captain', 'Creature — Soldier', '{1}', 'Other creatures you control get +1/+1.', { pt: '2/2' });
  const table = (n: number) => playTable({ battlefield: [[captain(), ...guards(n)], guards(n)] }).sc;

  it('works the board out once for a view, however many permanents are on it', () => {
    const lookups = (n: number): number => {
      const sc = table(n);
      const counted = countingLookups(sc.state);
      expect(viewFor(counted.state, sc.lib, null).battlefield).toHaveLength(2 * n + 1);
      return counted.lookups();
    };
    // Four times the permanents: about four times the work, not sixteen.
    expect(lookups(40)).toBeLessThan(lookups(10) * 6);
  });

  it('works the board out once for all the seats that are shown the same state', () => {
    const sc = table(20);
    const seats = [0, 1, null];
    const show = (state: GameState) => seats.map((seat) => [viewFor(state, sc.lib, seat), eventsFor(state, sc.lib, seat, state.events)]);
    const apart = countingLookups(sc.state);
    const together = countingLookups(sc.state);
    const alone = show(apart.state);
    // Sharing changes the work and never what a seat is shown.
    expect(withOneBoard(together.state, sc.lib, () => show(together.state))).toStrictEqual(alone);
    expect(together.lookups()).toBeLessThan(apart.lookups());
  });
});

describe('remembering an action for loops', () => {
  it('the table is read once for all the objects it names, not once for each and everything like it', () => {
    const lookups = (n: number): number => {
      const t = playTable({ battlefield: [Array.from({ length: n }, () => token('Test Frog', 1, 1)), []] });
      const ids = [...t.sc.state.zones.battlefield];
      ids.slice(0, 3).forEach((id, i) => { t.sc.state.objects[id]!.counters = { charge: i === 2 ? 2 : 1 }; });
      const counted = countingLookups(t.sc.state);
      const entry = beforeAction(counted.state, 0, { t: 'activate', obj: ids[0], ability: 0, taps: ids } as unknown as Action);
      if (entry === null || entry === 'break') throw new Error('it is not remembered');
      // Which of those that look alike each is: two with one counter, one with two, and the rest.
      expect((entry.act as unknown as { taps: { $n: number }[] }).taps.map((r) => r.$n)).toStrictEqual([0, 1, 0, ...Array.from({ length: n - 3 }, (_, i) => i)]);
      return counted.lookups();
    };
    // Twice as many took about eight times as many lookups.
    expect(lookups(40)).toBeLessThan(lookups(20) * 2.5);
  });
});

describe('what was learned from an action', () => {
  it('the board of each state is worked out once for all the seats, not once for each', () => {
    const lookups = (players: number): number => {
      const guards = Array.from({ length: 40 }, (_, i) => written('Test Guard ' + i, 'Creature — Soldier', '{1}', '', { pt: '2/2' }));
      const sc = playTable({ players, battlefield: [guards] }).sc;
      const [before, after] = [countingLookups(sc.state), countingLookups(clone(sc.state))];
      expect(learnedHidden(before.state, after.state, sc.lib, 0)).toBe(false);
      return before.lookups() + after.lookups();
    };
    // Twice the players took 1.9 times the lookups.
    expect(lookups(4)).toBeLessThan(lookups(2) * 1.3);
  });
});

describe('many that leave or are made one after another', () => {
  const guards = (n: number) => Array.from({ length: n }, (_, i) => written('Test Guard ' + i, 'Creature — Soldier', '{1}', '', { pt: '2/2' }));
  const idle = () => written('Test Idle', 'Enchantment', '{1}', '');
  const ashes = () => written('Test Ashes', 'Enchantment', '{1}', 'If a creature would die, exile it instead.');
  const wall = () => written('Test Wall', 'Enchantment', '{1}', "If a nontoken creature would enter and it wasn't cast, exile it instead.");
  /** What is asked of each of them, and how often a permanent was looked at for it. */
  const ask = <T>(extra: ReturnType<typeof written>, about: (state: GameState, lib: CardLibrary, id: string) => T): { said: T; lookups: number } => {
    const { sc } = playTable({ battlefield: [[extra, ...guards(40)], []] });
    const counted = countingLookups(sc.state);
    return { said: about(counted.state, sc.lib, sc.id('Test Guard 0')), lookups: counted.lookups() };
  };
  const leaving = (state: GameState, lib: CardLibrary, id: string) => { const to = replaceLeaving(state, lib, state.objects[id]!, makeMoveRequest(id, 'graveyard', 'destroy')); return 'req' in to ? to.req.to : 'asked'; };
  it('the battlefield is not worked out for each where nothing says that it goes elsewhere', () => {
    const [free, sent] = [ask(idle(), leaving), ask(ashes(), leaving)];
    expect([free.said, sent.said]).toStrictEqual(['graveyard', 'exile']);
    // Each permanent is looked at once, to see what its card and it say.
    expect(free.lookups).toBeLessThan(50);
    expect(sent.lookups).toBeGreaterThan(100);
  });
  it('nor for each that enters', () => {
    const entering = (state: GameState, lib: CardLibrary, id: string) => [exiledInstead(state, lib, { ...state.objects[id]!, zone: 'graveyard' }, 0), entersAsCopy(state, lib, state.objects[id]!, 0)];
    const [free, kept] = [ask(idle(), entering), ask(wall(), entering)];
    expect([free.said, kept.said]).toStrictEqual([[null, false], ['Test Wall', false]]);
    expect(free.lookups).toBeLessThan(200);
    expect(kept.lookups).toBeGreaterThan(free.lookups);
  });
  it('what a fix wrote on a token is found, also where it gives it to others, and what an effect gives', () => {
    const t = playTable({ battlefield: [[...guards(2)], []] });
    const found = () => effectsOn(t.sc.state, t.sc.lib, 'zoneChange').map((c) => c.name);
    expect(found()).toStrictEqual([]);
    const def = tokenDefOf(token('Test Imp', 1, 1));
    const lends = [{ kind: 'static' as const, mods: [{ layer: '6' as const, affected: { filter: { types: ['creature' as const] } }, modify: { k: 'addAbilities' as const, abilities: [...ashes().extra] } }], conf: 'understood' as const, span: { line: 0, from: 0, to: 0, text: '' } }];
    const made = (abilities: typeof def.values.abilities) => t.d.act(0, { t: 'fix', op: { op: 'token', def: { ...def, values: { ...def.values, abilities } }, controller: 0, n: 1, tapped: false } });
    made([...ashes().extra]);
    expect(found()).toStrictEqual(['Test Imp']);
    made(lends);
    expect(found()).toHaveLength(5);
    const u = playTable({ battlefield: [[...guards(2)], []] });
    u.sc.state.effects.push({ id: 'e1', source: null, controller: 0, timestamp: 1, layer: '6', affected: { locked: [u.sc.id('Test Guard 1')] }, modify: { k: 'addAbilities', abilities: [...ashes().extra] }, cda: false, duration: 'permanent', createdTurn: 1, origin: 'resolved' });
    expect(effectsOn(u.sc.state, u.sc.lib, 'zoneChange').map((c) => c.name)).toStrictEqual(['Test Guard 1']);
  });
  it('a check of state-based actions does not work it out again for battles and for speed where no card of the game has to do with them', () => {
    const lookups = (...hand: ReturnType<typeof written>[]): number => {
      const { sc } = playTable({ hands: [hand, []], battlefield: [guards(40), []] });
      const counted = countingLookups(sc.state);
      expect(performSBAs(counted.state, sc.lib)).toBe(false);
      return counted.lookups();
    };
    const racer = written('Test Racer', 'Creature — Goblin', '{1}', 'Start your engines!', { pt: '1/1' });
    const ram = written('Test Ram', 'Instant', '{1}', 'Destroy target battle.');
    const [none, speed, battle] = [lookups(idle()), lookups(racer), lookups(ram)];
    expect(none).toBeLessThan(speed);
    expect(none).toBeLessThan(battle);
  });
});

describe('hundreds of things for one cost', () => {
  it('each is not looked for from the start of the list again', () => {
    let read = 0;
    const ids = new Proxy(Array.from({ length: 200 }, (_, i) => 'o' + i), { get: (t, k, r) => { read++; return Reflect.get(t, k, r) as unknown; } });
    const given = apart([{ from: ids, n: 150 }, { from: ids, n: 50 }]);
    expect(given?.map((g) => g.length)).toStrictEqual([150, 50]);
    expect(new Set(given?.flat()).size).toBe(200);
    // Before, over a million times.
    expect(read).toBeLessThan(200 * 200 * 4);
  });
});
