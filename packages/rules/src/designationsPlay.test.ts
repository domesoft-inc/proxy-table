// Designations of players, Auras on players, emblems and state triggers, played at a three-player
// table: each wording is written on an invented card, read by the text compiler and carried through
// engine.apply (CR 114, 303.4, 603.8, 702.5d, 702.131, 704.5m, 726), in both directions. The fixes
// that give and take each are tried too.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import type { GameState, Seat, Step } from './state.js';
import { chars } from './characteristics.js';
import { viewFor } from './view.js';
import { aimAt, fight, playTable, written, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { keywordAbility } from './ir.js';
import { basic, expectInvariants, token, tokenDefOf, type CardSpec } from './testing/scenario.js';

/** A written card every ability of which the engine carries out by itself. */
const vanilla = (name: string, pt = '2/2') => written(name, 'Creature \u{2014} Bear', '{1}{G}', '', { pt });
const deck = (tag: string): CardSpec[] => Array.from({ length: 24 }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const libs = (players = 3): CardSpec[][] => Array.from({ length: players }, (_x, s) => deck('S' + s));
const lands = (tag: string, n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' ' + (i + 1)));
type FixOp = Extract<Parameters<PlayTable['d']['act']>[1], { t: 'fix' }>['op'];
const fix = (t: PlayTable, seat: number, op: FixOp) => t.d.act(seat, { t: 'fix', op });
const mana = (t: PlayTable, seat: number, letters: string) => fix(t, seat, { op: 'addMana', seat, mana: [...letters] as never });

/** Everyone takes their default (prompts by choose) until done holds. */
function advance(t: PlayTable, done: (s: GameState) => boolean, choose: Chooser = () => undefined): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < 4000 && !done(t.sc.state); i++) {
    const waiting = waitingOn(t.sc.state)[0];
    if (!waiting) return events;
    const action = defaultAnswer(t.sc.state, t.sc.lib, waiting.seat);
    if (!action) throw new Error('no default for seat ' + waiting.seat);
    if (action.t === 'answer') {
      const prompt = t.sc.state.pending?.prompts.find((p) => p.id === action.prompt) as Prompt;
      t.asked.push(prompt);
      events.push(...t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? action.answer }).events);
    } else events.push(...t.d.act(waiting.seat, action).events);
  }
  return events;
}
const at = (active: number, step: Step, turnAfter = 0) => (s: GameState): boolean =>
  s.turn.active === active && s.turn.step === step && s.turn.number > turnAfter && s.turn.priority !== null && s.zones.stack.length === 0 && !s.pending;
const players = (t: PlayTable, viewer: Seat | null = 0) => viewFor(t.sc.state, t.sc.lib, viewer).players;
const monarch = (t: PlayTable): Seat | null => { const p = players(t).filter((x) => x.monarch); expect(p.length).toBeLessThanOrEqual(1); return p[0]?.seat ?? null; };
const blessed = (t: PlayTable): Seat[] => players(t).filter((x) => x.blessing).map((x) => x.seat);
const emblems = (t: PlayTable, seat: Seat) => players(t)[seat]?.emblems ?? [];
const pt = (t: PlayTable, name: string): [number | null, number | null] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const count = (t: PlayTable, name: string, zone: 'battlefield' | 'graveyard' | 'stack' = 'battlefield'): number => t.sc.all(name, { zone }).length;
const tokens = (t: PlayTable, seat: Seat): number => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.kind === 'token' && t.sc.state.objects[id]?.controller === seat).length;
const notes = (events: readonly GameEvent[]): string[] => events.flatMap((e) => (e.e.k === 'note' ? [e.e.text] : []));
const ok = (t: PlayTable): void => expectInvariants(t.sc.state, t.sc.lib);

// ---------------------------------------------------------------------------------------------
// The monarch (CR 726)
// ---------------------------------------------------------------------------------------------

const herald = readCard('Test Court Herald', 'Creature \u{2014} Human', '{2}{W}', 'When ~ enters, you become the monarch.', '2/2');
const crowning = readCard('Test Crowning', 'Sorcery', '{1}{W}', 'Target player becomes the monarch.');
const usurp = readCard('Test Usurpation', 'Sorcery', '{1}{B}', 'Target opponent becomes the monarch. That player draws a card.');
const republic = readCard('Test Republic', 'Enchantment', '{1}{W}', "You can't become the monarch.");
const treasury = readCard('Test Royal Treasury', 'Artifact', '{2}', 'Whenever you become the monarch, create a Treasure token.');
const guard = readCard('Test Royal Guard', 'Creature \u{2014} Soldier', '{1}{W}', "As long as you're the monarch, ~ gets +2/+2.", '1/1');
const heavyCrown = readCard('Test Heavy Crown', 'Artifact', '{2}', 'The monarch has "Whenever you draw a card, you lose 2 life."');
const taxman = readCard('Test Tax Collector', 'Enchantment', '{2}', "At the beginning of your upkeep, if you're the monarch, you gain 2 life.");

describe('"you become the monarch" (CR 726)', () => {
  it('there is one monarch, shown to everyone, who draws a card at their own end step and at no other', () => {
    const t = playTable({ players: 3, hands: [[herald], [], []], libraries: libs() });
    expect(monarch(t)).toBeNull();
    t.cast(0, 'Test Court Herald');
    expect(monarch(t)).toBe(0);
    for (const viewer of [0, 1, 2, null] as const) expect(players(t, viewer).map((p) => p.monarch ?? false)).toStrictEqual([true, false, false]);
    const hand = t.hand(0).length;
    advance(t, at(1, 'upkeep'));
    // CR 726.2: one card at the monarch's end step.
    expect(t.hand(0).length).toBe(hand + 1);
    const before = [t.hand(0).length, t.hand(1).length];
    advance(t, at(2, 'upkeep'));
    // Seat 1's turn: its own draw step and nothing for the monarch.
    expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([before[0], (before[1] as number) + 1]);
    ok(t);
  });

  it('a creature that deals combat damage to the monarch makes its controller the monarch; damage to another player does not', () => {
    const make = () => {
      const t = playTable({ players: 3, battlefield: [[], [vanilla('Test Raider')], []], libraries: libs(), turn: { active: 1, priority: 1 } });
      fix(t, 1, { op: 'monarch', seat: 0 });
      return t;
    };
    const hit = make();
    fight(hit, [['Test Raider', 0]]);
    expect(hit.life(0)).toBe(38);
    expect(monarch(hit)).toBe(1);
    const miss = make();
    fight(miss, [['Test Raider', 2]]);
    expect(miss.life(2)).toBe(38);
    expect(monarch(miss)).toBe(0);
    ok(hit);
  });

  it('"target player becomes the monarch" takes it from the one who was; a player who can\'t become the monarch does not', () => {
    const t = playTable({ players: 3, hands: [[crowning, { ...crowning, card: { ...crowning.card, name: 'Test Second Crowning' } }], [], []], battlefield: [[], [republic], []], libraries: libs() });
    fix(t, 0, { op: 'monarch', seat: 0 });
    const said = notes(t.cast(0, 'Test Crowning', aimAt([1])));
    // CR 101.2: the "can't" wins; the monarch stays who it was.
    expect(monarch(t)).toBe(0);
    expect(said.join(' ')).toContain('Test Republic');
    t.cast(0, 'Test Second Crowning', aimAt([2]));
    expect(monarch(t)).toBe(2);
    ok(t);
  });

  it('"target opponent becomes the monarch. That player draws a card."', () => {
    const t = playTable({ players: 3, hands: [[usurp], [], []], libraries: libs() });
    const hand = t.hand(2).length;
    t.cast(0, 'Test Usurpation', aimAt([2]));
    expect(monarch(t)).toBe(2);
    expect(t.hand(2).length).toBe(hand + 1);
  });

  it('"whenever you become the monarch" and "as long as you\'re the monarch" see it come and go', () => {
    const t = playTable({ players: 3, battlefield: [[treasury, guard], [], []], libraries: libs() });
    expect(pt(t, 'Test Royal Guard')).toStrictEqual([1, 1]);
    fix(t, 0, { op: 'monarch', seat: 0 });
    t.settle();
    expect(pt(t, 'Test Royal Guard')).toStrictEqual([3, 3]);
    expect(tokens(t, 0)).toBe(1);
    // Another player becomes the monarch: no Treasure for seat 0, and the guard is small again.
    fix(t, 0, { op: 'monarch', seat: 1 });
    t.settle();
    expect(pt(t, 'Test Royal Guard')).toStrictEqual([1, 1]);
    expect(tokens(t, 0)).toBe(1);
    // Being made the monarch while being it is not becoming it.
    fix(t, 0, { op: 'monarch', seat: 1 });
    fix(t, 0, { op: 'monarch', seat: null });
    t.settle();
    expect(monarch(t)).toBeNull();
    expect(tokens(t, 0)).toBe(1);
    ok(t);
  });

  it('"if you\'re the monarch" on a trigger is looked at as it triggers', () => {
    const t = playTable({ players: 3, battlefield: [[taxman], [], []], libraries: libs() });
    advance(t, at(0, 'draw', t.sc.state.turn.number));
    expect(t.life(0)).toBe(40);
    fix(t, 0, { op: 'monarch', seat: 0 });
    advance(t, at(0, 'draw', t.sc.state.turn.number));
    expect(t.life(0)).toBe(42);
  });

  it('an ability the monarch is given works for whoever the monarch is', () => {
    expect(heavyCrown.extra[0]).toMatchObject({ kind: 'triggered', when: { ev: 'draws', player: 'monarch' }, effect: { steps: [{ op: 'loseLife', who: 'thatPlayer', n: 2 }] } });
    const t = playTable({ players: 3, battlefield: [[heavyCrown], [], []], libraries: libs() });
    fix(t, 0, { op: 'draw', seat: 1, n: 1 });
    t.settle();
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 40, 40]);
    fix(t, 0, { op: 'monarch', seat: 1 });
    fix(t, 0, { op: 'draw', seat: 1, n: 1 });
    fix(t, 0, { op: 'draw', seat: 2, n: 1 });
    t.settle();
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 38, 40]);
  });

  it('when the monarch leaves the game the active player becomes the monarch, or the next player in turn order when the monarch was the active player (CR 726.4)', () => {
    const other = playTable({ players: 3, libraries: libs(), turn: { active: 1, priority: 1 } });
    fix(other, 1, { op: 'monarch', seat: 0 });
    other.d.act(0, { t: 'concede' });
    expect(monarch(other)).toBe(1);
    const own = playTable({ players: 3, libraries: libs(), turn: { active: 1, priority: 1 } });
    fix(own, 1, { op: 'monarch', seat: 1 });
    own.d.act(1, { t: 'concede' });
    expect(monarch(own)).toBe(2);
    // Nobody was the monarch: nobody becomes it.
    const none = playTable({ players: 3, libraries: libs() });
    none.d.act(2, { t: 'concede' });
    expect(monarch(none)).toBeNull();
    ok(own);
  });
});

// ---------------------------------------------------------------------------------------------
// Ascend and the city's blessing (CR 702.131)
// ---------------------------------------------------------------------------------------------

const climber = readCard('Test Summit Climber', 'Creature \u{2014} Human Scout', '{1}{G}', "Ascend\nAs long as you have the city's blessing, ~ gets +2/+2 and has flying.", '1/1');
const insight = readCard('Test High Insight', 'Sorcery', '{2}{U}', "Ascend\nDraw two cards. If you have the city's blessing, draw three cards instead.");
const plainInsight = readCard('Test Low Insight', 'Sorcery', '{2}{U}', "Draw a card. If you have the city's blessing, you gain 3 life.");

describe("ascend and the city's blessing (CR 702.131)", () => {
  it('a permanent with ascend gives it with ten permanents and not with nine; it is never lost', () => {
    const t = playTable({ players: 3, battlefield: [[climber, ...lands('Test Field', 8)], lands('Test Far Field', 12), []], hands: [[basic('Forest', 'Test Tenth')], [], []], libraries: libs() });
    t.d.pass(0); t.settle();
    // Nine permanents; the twelve of seat 1 have no ascend among them.
    expect(blessed(t)).toStrictEqual([]);
    expect(pt(t, 'Test Summit Climber')).toStrictEqual([1, 1]);
    const t2 = playTable({ players: 3, battlefield: [[climber, ...lands('Test Field', 8)], lands('Test Far Field', 12), []], hands: [[basic('Forest', 'Test Tenth')], [], []], libraries: libs() });
    const played = t2.d.act(0, { t: 'playLand', obj: t2.sc.id('Test Tenth'), face: 'front' }).events;
    expect(blessed(t2)).toStrictEqual([0]);
    expect(played.some((e) => e.e.k === 'designation' && e.e.as === 'cityBlessing' && e.e.seat === 0)).toBe(true);
    expect(pt(t2, 'Test Summit Climber')).toStrictEqual([3, 3]);
    for (const viewer of [1, 2, null] as const) expect(players(t2, viewer)[0]?.blessing).toBe(true);
    // CR 702.131c: for the rest of the game, whatever is left.
    for (let i = 1; i <= 8; i++) fix(t2, 0, { op: 'move', obj: t2.sc.id('Test Field ' + i), to: 'graveyard', pos: 'top', controller: null, tapped: false });
    fix(t2, 0, { op: 'move', obj: t2.sc.id('Test Summit Climber'), to: 'hand', pos: 'top', controller: null, tapped: false });
    expect(blessed(t2)).toStrictEqual([0]);
    ok(t2);
  });

  it('ascend that no card of the game has still counts: given by a fix, or written on a token by one', () => {
    const table = () => playTable({ players: 3, battlefield: [[vanilla('Test Plain Climber', '1/1'), ...lands('Test Field', 9)], [], []], libraries: libs() });
    const given = table();
    given.d.pass(0); given.settle();
    expect(blessed(given)).toStrictEqual([]);
    fix(given, 0, { op: 'keyword', obj: given.sc.id('Test Plain Climber'), kw: 'ascend', grant: true, until: 'permanent' });
    expect(blessed(given)).toStrictEqual([0]);
    const made = table();
    const def = tokenDefOf(token('Test Climbing Imp', 1, 1));
    fix(made, 0, { op: 'token', def: { ...def, values: { ...def.values, abilities: [keywordAbility('ascend')] } }, controller: 0, n: 1, tapped: false });
    expect(blessed(made)).toStrictEqual([0]);
  });

  it('a spell with ascend looks as it resolves', () => {
    const rich = playTable({ players: 3, battlefield: [lands('Test Field', 10), [], []], hands: [[insight], [], []], libraries: libs() });
    expect(blessed(rich)).toStrictEqual([]);
    const hand = rich.hand(0).length;
    rich.cast(0, 'Test High Insight');
    expect(blessed(rich)).toStrictEqual([0]);
    expect(rich.hand(0).length).toBe(hand - 1 + 3);
    const poor = playTable({ players: 3, battlefield: [lands('Test Field', 9), [], []], hands: [[insight], [], []], libraries: libs() });
    poor.cast(0, 'Test High Insight');
    expect(blessed(poor)).toStrictEqual([]);
    expect(poor.hand(0).length).toBe(hand - 1 + 2);
  });

  it('"if you have the city\'s blessing" without ascend only asks, and the fix gives and takes the blessing', () => {
    const t = playTable({ players: 3, battlefield: [lands('Test Field', 11), [], []], hands: [[plainInsight, { ...plainInsight, card: { ...plainInsight.card, name: 'Test Lower Insight' } }], [], []], libraries: libs() });
    t.cast(0, 'Test Low Insight');
    expect(t.life(0)).toBe(40);
    expect(blessed(t)).toStrictEqual([]);
    fix(t, 1, { op: 'blessing', seat: 0, has: true });
    expect(blessed(t)).toStrictEqual([0]);
    t.cast(0, 'Test Lower Insight');
    expect(t.life(0)).toBe(43);
    fix(t, 1, { op: 'blessing', seat: 0, has: false });
    expect(blessed(t)).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Auras on players (CR 303.4, 702.5d, 704.5m)
// ---------------------------------------------------------------------------------------------

const infestation = readCard('Test Cellar Infestation', 'Enchantment \u{2014} Aura', '{1}{B}', 'Enchant player\nWhenever enchanted player casts a spell, create a 1/1 black Rat creature token with deathtouch.');
const grudge = readCard('Test Old Grudge', 'Enchantment \u{2014} Aura', '{1}{B}', "Enchant opponent\nAt the beginning of enchanted player's upkeep, that player loses 1 life.");
const famine = readCard('Test Famine', 'Enchantment \u{2014} Aura', '{1}{B}', "Enchant player\nAt the beginning of enchanted player's upkeep, enchanted player sacrifices a creature.");
// Written without the Aura subtype and with the event last, as hand-made cards sometimes are.
const levy = readCard('Test Road Levy', 'Enchantment', '{1}{W}', 'Enchant player\nYou may create a Treasure token every time enchanted player draws a card from their library.');
const spark = readCard('Test Spark', 'Instant', '{R}', 'You gain 1 life.');

describe('an Aura with "enchant player" (CR 303.4, 702.5d)', () => {
  it('is attached to the player it targeted, and its trigger is about that player alone', () => {
    const sparkOf = (n: number): CardSpec => ({ ...spark, card: { ...spark.card, name: 'Test Spark ' + n } });
    const t = playTable({ players: 3, hands: [[infestation, sparkOf(0)], [sparkOf(1)], [sparkOf(2)]], libraries: libs() });
    t.cast(0, 'Test Cellar Infestation', aimAt([1]));
    const aura = t.sc.find('Test Cellar Infestation');
    expect(aura.zone).toBe('battlefield');
    expect(aura.attachedTo).toStrictEqual({ player: 1 });
    t.cast(0, 'Test Spark 0');
    expect(tokens(t, 0)).toBe(0);
    fix(t, 0, { op: 'setPriority', seat: 1 });
    t.cast(1, 'Test Spark 1');
    expect(tokens(t, 0)).toBe(1);
    fix(t, 0, { op: 'setPriority', seat: 2 });
    t.cast(2, 'Test Spark 2');
    expect(tokens(t, 0)).toBe(1);
    ok(t);
  });

  it('"enchant opponent" offers only opponents; "at the beginning of enchanted player\'s upkeep" is that player\'s upkeep', () => {
    const t = playTable({ players: 3, hands: [[grudge], [], []], libraries: libs() });
    t.cast(0, 'Test Old Grudge', (prompt) => {
      if (prompt.body.k !== 'targets') return undefined;
      expect(JSON.stringify(prompt.body)).not.toContain('{"player":0}');
      return { k: 'targets', chosen: [[{ player: 2 }]] };
    });
    expect(t.sc.find('Test Old Grudge').attachedTo).toStrictEqual({ player: 2 });
    advance(t, at(1, 'draw'));
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 40, 40]);
    advance(t, at(2, 'draw'));
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 40, 39]);
    advance(t, at(0, 'draw', t.sc.state.turn.number));
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 40, 39]);
    ok(t);
  });

  it('"enchanted player sacrifices a creature" is the player it is attached to', () => {
    const t = playTable({ players: 3, hands: [[famine], [], []], battlefield: [[vanilla('Test Own Bear')], [vanilla('Test Their Bear')], [vanilla('Test Third Bear')]], libraries: libs() });
    t.cast(0, 'Test Famine', aimAt([1]));
    advance(t, at(1, 'draw'));
    expect([count(t, 'Test Own Bear'), count(t, 'Test Their Bear'), count(t, 'Test Third Bear')]).toStrictEqual([1, 0, 1]);
  });

  it('is put into its owner\'s graveyard when the enchanted player leaves the game (CR 704.5m), and stays when another does', () => {
    const make = () => {
      const t = playTable({ players: 3, hands: [[infestation], [], []], libraries: libs() });
      t.cast(0, 'Test Cellar Infestation', aimAt([1]));
      return t;
    };
    const stays = make();
    stays.d.act(2, { t: 'concede' });
    stays.settle();
    expect(count(stays, 'Test Cellar Infestation')).toBe(1);
    const goes = make();
    goes.d.act(1, { t: 'concede' });
    goes.settle();
    expect(count(goes, 'Test Cellar Infestation')).toBe(0);
    expect(count(goes, 'Test Cellar Infestation', 'graveyard')).toBe(1);
  });

  it('an Enchantment written with an enchant ability and no Aura subtype is played as an Aura', () => {
    expect(levy.extra[1]).toMatchObject({ kind: 'triggered', when: { ev: 'draws', player: 'enchanted' }, optional: true });
    const t = playTable({ players: 3, hands: [[levy], [], []], libraries: libs() });
    t.cast(0, 'Test Road Levy', aimAt([2]));
    expect(t.sc.find('Test Road Levy').attachedTo).toStrictEqual({ player: 2 });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Road Levy')).subtypes).toContain('Aura');
    fix(t, 0, { op: 'draw', seat: 1, n: 1 });
    t.settle();
    expect(tokens(t, 0)).toBe(0);
    fix(t, 0, { op: 'draw', seat: 2, n: 1 });
    t.settle((prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(tokens(t, 0)).toBe(1);
    ok(t);
  });
});

// ---------------------------------------------------------------------------------------------
// Emblems (CR 114)
// ---------------------------------------------------------------------------------------------

const banner = readCard('Test Lasting Banner', 'Sorcery', '{2}{W}', 'You get an emblem with "Creatures you control get +1/+1."');
const echo = readCard('Test Lasting Echo', 'Sorcery', '{2}{U}', 'You get an emblem with "Whenever you cast a spell, you gain 1 life."');
const sage = readCard('Test Parting Sage', 'Creature \u{2014} Human Wizard', '{2}{U}', 'When ~ dies, you get an emblem with "At the beginning of your upkeep, draw a card."', '1/1');

describe('"you get an emblem with ..." (CR 114)', () => {
  it('the emblem is in the command zone, public, and its static ability works from there for its owner alone', () => {
    const t = playTable({ players: 3, hands: [[banner], [], []], battlefield: [[vanilla('Test Own Bear')], [vanilla('Test Their Bear')], []], libraries: libs() });
    t.cast(0, 'Test Lasting Banner');
    expect(pt(t, 'Test Own Bear')).toStrictEqual([3, 3]);
    expect(pt(t, 'Test Their Bear')).toStrictEqual([2, 2]);
    for (const viewer of [0, 1, 2, null] as const) {
      const v = viewFor(t.sc.state, t.sc.lib, viewer);
      expect(v.players.map((p) => (p.emblems ?? []).map((e) => e.text))).toStrictEqual([[['Creatures you control get +1/+1.']], [], []]);
      expect(v.command.filter((o) => o.kind === 'emblem').map((o) => [o.owner, o.zone])).toStrictEqual([[0, 'command']]);
    }
    // The sorcery is in the graveyard; the emblem stays (CR 114.1), turn after turn.
    expect(count(t, 'Test Lasting Banner', 'graveyard')).toBe(1);
    advance(t, at(0, 'main1', t.sc.state.turn.number));
    expect(pt(t, 'Test Own Bear')).toStrictEqual([3, 3]);
    ok(t);
  });

  it('a triggered ability of an emblem triggers from the command zone, for its owner\'s events alone; two emblems are two', () => {
    const sparkOf = (n: number): CardSpec => ({ ...spark, card: { ...spark.card, name: 'Test Spark ' + n } });
    const t = playTable({ players: 3, hands: [[echo, { ...echo, card: { ...echo.card, name: 'Test Second Echo' } }, sparkOf(0)], [sparkOf(1)], []], libraries: libs() });
    t.cast(0, 'Test Lasting Echo');
    expect(t.life(0)).toBe(40);
    mana(t, 0, 'UUU');
    t.cast(0, 'Test Second Echo');
    // The first emblem saw the second spell cast.
    expect(t.life(0)).toBe(41);
    expect(emblems(t, 0).length).toBe(2);
    mana(t, 0, 'R');
    t.cast(0, 'Test Spark 0');
    expect(t.life(0)).toBe(41 + 1 + 2);
    fix(t, 0, { op: 'setPriority', seat: 1 });
    t.cast(1, 'Test Spark 1');
    expect(t.life(0)).toBe(44);
    ok(t);
  });

  it('an emblem got as a creature dies works at each of its owner\'s upkeeps', () => {
    const t = playTable({ players: 3, battlefield: [[sage], [], []], libraries: libs() });
    fix(t, 0, { op: 'move', obj: t.sc.id('Test Parting Sage'), to: 'graveyard', pos: 'top', controller: null, tapped: false });
    t.settle();
    expect(emblems(t, 0).map((e) => e.text)).toStrictEqual([['At the beginning of your upkeep, draw a card.']]);
    advance(t, at(1, 'upkeep'));
    const hand = t.hand(0).length;
    advance(t, at(0, 'draw', t.sc.state.turn.number));
    // The emblem's card at upkeep, then the draw step's own.
    expect(t.hand(0).length).toBe(hand + 2);
    const hands = [t.hand(1).length, t.hand(2).length];
    advance(t, at(1, 'upkeep', t.sc.state.turn.number));
    expect([t.hand(1).length, t.hand(2).length]).toStrictEqual(hands);
  });

  it('leaves the game with its owner (CR 800.4a)', () => {
    const t = playTable({ players: 3, hands: [[], [banner], []], battlefield: [[], [], []], libraries: libs(), turn: { active: 1, priority: 1 } });
    t.cast(1, 'Test Lasting Banner');
    expect(emblems(t, 1).length).toBe(1);
    t.d.act(1, { t: 'concede' });
    expect(t.sc.state.zones.command.filter((id) => t.sc.state.objects[id]?.kind === 'emblem')).toStrictEqual([]);
    ok(t);
  });

  it('a fix gives an emblem from typed words and takes one away', () => {
    const t = playTable({ players: 3, battlefield: [[], [vanilla('Test Their Bear')], []], libraries: libs() });
    fix(t, 0, { op: 'emblem', seat: 1, text: 'Creatures you control get +2/+2.' });
    expect(pt(t, 'Test Their Bear')).toStrictEqual([4, 4]);
    const id = emblems(t, 1)[0]?.id as string;
    expect(t.d.refuse(2, { t: 'fix', op: { op: 'removeEmblem', obj: t.sc.id('Test Their Bear') } })).toBe('That is not an emblem.');
    fix(t, 2, { op: 'removeEmblem', obj: id });
    expect(emblems(t, 1)).toStrictEqual([]);
    expect(pt(t, 'Test Their Bear')).toStrictEqual([2, 2]);
    expect(t.sc.state.zones.command).not.toContain(id);
    ok(t);
  });
});

// ---------------------------------------------------------------------------------------------
// State triggers (CR 603.8)
// ---------------------------------------------------------------------------------------------

const lighthouse = readCard('Test Tide Lighthouse', 'Artifact', '{2}', 'When you control no Islands, sacrifice ~.');
const thesis = readCard('Test Long Thesis', 'Enchantment', '{2}{U}', 'When ~ has three or more study counters on it, sacrifice it. When you do, draw two cards.');

describe('state triggers (CR 603.8)', () => {
  it('"When you control no Islands, sacrifice ~": nothing while the state is false; once when it is true, and not again while that trigger is on the stack', () => {
    const t = playTable({ players: 3, battlefield: [[lighthouse, basic('Island', 'Test Shoal')], [basic('Island', 'Test Other Shoal')], []], libraries: libs() });
    t.d.pass(0); t.d.pass(1); t.d.pass(2);
    expect(t.sc.state.zones.stack.length).toBe(0);
    expect(count(t, 'Test Tide Lighthouse')).toBe(1);
    // Seat 1's Island is not "you control".
    fix(t, 0, { op: 'move', obj: t.sc.id('Test Shoal'), to: 'graveyard', pos: 'top', controller: null, tapped: false });
    expect(t.sc.state.zones.stack.length).toBe(1);
    // The state is still true: checked again and again, one trigger.
    mana(t, 0, 'G');
    fix(t, 0, { op: 'life', seat: 0, set: 39 });
    expect(t.sc.state.zones.stack.length).toBe(1);
    t.settle();
    expect(count(t, 'Test Tide Lighthouse')).toBe(0);
    expect(count(t, 'Test Tide Lighthouse', 'graveyard')).toBe(1);
    expect(t.sc.state.zones.stack.length).toBe(0);
    ok(t);
  });

  it('"When ~ has three or more study counters on it, sacrifice it. When you do, ...": at three and not at two; nothing more when it left before the trigger resolved', () => {
    const make = () => playTable({ players: 3, battlefield: [[thesis], [], []], libraries: libs() });
    const t = make();
    const hand = t.hand(0).length;
    fix(t, 0, { op: 'counters', on: { obj: t.sc.id('Test Long Thesis') }, kind: 'study', delta: 2 });
    t.settle();
    expect(count(t, 'Test Long Thesis')).toBe(1);
    fix(t, 0, { op: 'counters', on: { obj: t.sc.id('Test Long Thesis') }, kind: 'study', delta: 1 });
    expect(t.sc.state.zones.stack.length).toBe(1);
    t.settle();
    expect(count(t, 'Test Long Thesis', 'graveyard')).toBe(1);
    expect(t.hand(0).length).toBe(hand + 2);
    expect(t.sc.state.zones.stack.length).toBe(0);
    // Returned to its owner's hand in response: nothing is sacrificed, so nothing is drawn.
    const gone = make();
    fix(gone, 0, { op: 'counters', on: { obj: gone.sc.id('Test Long Thesis') }, kind: 'study', delta: 3 });
    expect(gone.sc.state.zones.stack.length).toBe(1);
    fix(gone, 0, { op: 'move', obj: gone.sc.id('Test Long Thesis'), to: 'hand', pos: 'top', controller: null, tapped: false });
    gone.settle();
    expect(gone.hand(0).length).toBe(hand + 1);
    expect(gone.sc.state.zones.stack.length).toBe(0);
    ok(gone);
  });

  it('a state the engine could not stop from triggering for ever is left to the players', () => {
    for (const text of ['When you control no creatures, draw a card.', 'When you control no Islands, you may sacrifice ~.']) {
      const card = written('Test Endless', 'Enchantment', '{1}', text);
      expect(card.extra.map((a) => isAutomatic(a)), text).toStrictEqual([false]);
    }
  });
});

describe('what is left unread on purpose', () => {
  it('"enchanted player" and "the monarch" where the engine does not know whom the words mean', () => {
    for (const [type, text] of [
      ['Enchantment \u{2014} Aura', "Enchant player\nEnchanted player can't gain life."],
      ['Sorcery', 'Enchanted player draws a card.'],
      ['Enchantment', 'The monarch has "Whenever you cast a spell, draw a card for each creature you control."'],
    ] as const) {
      const card = written('Test Unread', type, '{1}', text);
      expect(isAutomatic(card.extra[card.extra.length - 1] as never), text).toBe(false);
    }
  });

  it('"Enchant player" on a card that means a creature by "player" is not the enchant ability of CR 702.5d', () => {
    const card = written('Test Star Signing', 'Enchantment \u{2014} Aura', '{1}{W}', 'Enchant player\nEnchanted player gets +2/+2 and has hexproof.');
    expect(card.extra.map((a) => a.kind)).toStrictEqual(['unread', 'unread']);
  });
});
