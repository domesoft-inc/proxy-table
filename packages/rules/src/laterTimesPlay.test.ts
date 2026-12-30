// Later times, graveyard abilities and restrictions, played: each wording is written on an invented
// card, read by the text compiler and seen in both directions through engine.apply. A restriction
// is neither offered (legalActions) nor accepted (apply) while it holds, says why, and never stops
// the fix that does it anyway (CR 113.6, 601.3, 602.2, 602.5, 603.7, 611.2).
import { describe, expect, it } from 'vitest';
import { chars, controllerOf } from './characteristics.js';
import { apply, defaultAnswer, legalActions, waitingOn } from './engine.js';
import type { GameState } from './state.js';
import type { Prompt } from './prompts.js';
import { aimAt, fight, say, written, playTable, type Chooser, type PlayTable, readCard } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

/** A written card every ability of which the engine carries out by itself. */
const named = (card: CardSpec, name: string): CardSpec => ({ ...card, card: { ...card.card, name } });
const vanilla = (name: string, pt = '2/2') => written(name, 'Creature — Bear', '{1}{G}', '', { pt });
const deck = (tag: string): CardSpec[] => Array.from({ length: 14 }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const offered = (t: PlayTable, seat: number, kind: string, name: string): boolean =>
  legalActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === kind && h.obj === t.sc.id(name));
type FixOp = Extract<Parameters<PlayTable['d']['act']>[1], { t: 'fix' }>['op'];
const fix = (t: PlayTable, seat: number, op: FixOp) => t.d.act(seat, { t: 'fix', op });
const mana = (t: PlayTable, seat: number, letters: string) => fix(t, seat, { op: 'addMana', seat, mana: [...letters] as never });
const where = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const controller = (t: PlayTable, name: string): number => controllerOf(t.sc.state, t.sc.lib, t.sc.find(name));
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;

/** Everyone takes their default (prompts by choose) until done holds. */
function advance(t: PlayTable, done: (s: GameState) => boolean, choose: Chooser = () => undefined): void {
  for (let i = 0; i < 3000 && !done(t.sc.state); i++) {
    const waiting = waitingOn(t.sc.state)[0];
    if (!waiting) return;
    const action = defaultAnswer(t.sc.state, t.sc.lib, waiting.seat);
    if (!action) throw new Error('no default for seat ' + waiting.seat);
    if (action.t === 'answer') {
      const prompt = t.sc.state.pending?.prompts.find((p) => p.id === action.prompt) as Prompt;
      t.asked.push(prompt);
      t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? action.answer });
    } else t.d.act(waiting.seat, action);
  }
}
const at = (active: number, step: string, turnAfter = 0) => (s: GameState): boolean =>
  s.turn.active === active && s.turn.step === step && s.turn.number > turnAfter && s.turn.priority !== null && s.zones.stack.length === 0 && !s.pending;

/** The refusal of an action, and that the fix it comes with is accepted ("Do it anyway"). */
function refusedButFixable(t: PlayTable, seat: number, action: Parameters<PlayTable['d']['act']>[1]): string {
  const r = apply(t.sc.state, t.sc.lib, seat, action, t.sc.state.v);
  if (r.ok) throw new Error('the action was accepted');
  expect(r.fix, 'a fix is offered').not.toBeNull();
  const fixed = apply(t.sc.state, t.sc.lib, seat, { t: 'fix', op: r.fix as FixOp }, t.sc.state.v);
  expect(fixed.ok, 'the fix is accepted').toBe(true);
  return r.reason;
}

describe('an activated ability that works from the graveyard (CR 113.6, 602.2)', () => {
  const revenant = readCard('Test Revenant', 'Creature — Zombie', '{1}{B}', '{1}{B}: Return Test Revenant from your graveyard to the battlefield tapped.', '2/2');
  const ghoul = readCard('Test Ghoul', 'Creature — Zombie', '{1}{B}', '{R}: Return Test Ghoul from your graveyard to your hand. Activate only as a sorcery.', '2/2');

  it('is read as working from the graveyard', () => {
    expect(revenant.extra[0]).toMatchObject({ kind: 'activated', zone: 'graveyard', effect: { steps: [{ op: 'move', to: 'battlefield', from: 'graveyard', tapped: true }] } });
    expect(ghoul.extra[0]).toMatchObject({ kind: 'activated', zone: 'graveyard', timing: 'sorcery' });
  });

  it('from the graveyard it is offered and brings the card back tapped', () => {
    const t = playTable({ graveyards: [[revenant], []] });
    expect(offered(t, 0, 'activate', 'Test Revenant')).toBe(true);
    t.activate(0, 'Test Revenant', 0);
    const back = t.sc.find('Test Revenant');
    expect([back.zone, back.status.tapped, controller(t, 'Test Revenant')]).toStrictEqual(['battlefield', true, 0]);
  });

  it('on the battlefield it is neither offered nor accepted, and the fix still is', () => {
    const t = playTable({ battlefield: [[revenant], []] });
    expect(offered(t, 0, 'activate', 'Test Revenant')).toBe(false);
    expect(refusedButFixable(t, 0, { t: 'activate', obj: t.sc.id('Test Revenant'), ability: 0 })).toContain('from there');
  });

  it("another player's graveyard card is not theirs to activate", () => {
    const t = playTable({ graveyards: [[revenant], []], turn: { active: 1, priority: 1 } });
    expect(offered(t, 1, 'activate', 'Test Revenant')).toBe(false);
    expect(t.d.refuse(1, { t: 'activate', obj: t.sc.id('Test Revenant'), ability: 0 })).toContain('do not control');
  });

  it('a card that left the graveyard in response stays where it went (CR 400.7)', () => {
    const t = playTable({ graveyards: [[revenant], []] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Revenant'), ability: 0 });
    advance(t, (s) => s.zones.stack.length === 1 && s.turn.priority === 0 && !s.pending);
    fix(t, 0, { op: 'move', obj: t.sc.id('Test Revenant'), to: 'exile', pos: 'top', controller: 0, tapped: false });
    t.settle();
    expect(where(t, 'Test Revenant')).toBe('exile');
  });

  it('"to your hand", only as a sorcery: refused in another player\'s turn, done in your main phase', () => {
    const theirs = playTable({ graveyards: [[], [ghoul]] });
    theirs.d.pass(0);
    expect(offered(theirs, 1, 'activate', 'Test Ghoul')).toBe(false);
    expect(theirs.d.refuse(1, { t: 'activate', obj: theirs.sc.id('Test Ghoul'), ability: 0 })).toContain('own turn');
    const t = playTable({ graveyards: [[ghoul], []] });
    t.activate(0, 'Test Ghoul', 0);
    expect(where(t, 'Test Ghoul')).toBe('hand');
  });
});

describe('a triggered ability that works from the graveyard (CR 113.6, 603.6)', () => {
  const relic = readCard('Test Relic', 'Artifact', '{2}', 'Whenever you cast a creature spell, you may return Test Relic from your graveyard to the battlefield.');
  const cub = vanilla('Test Cub');

  it('is read as triggering from the graveyard; "When ~ dies" is not', () => {
    expect(relic.extra[0]).toMatchObject({ kind: 'triggered', zone: 'graveyard' });
    const phoenix = readCard('Test Phoenix', 'Creature — Phoenix', '{2}{R}', 'When Test Phoenix dies, return Test Phoenix from your graveyard to the battlefield at the beginning of the next end step.', '2/2');
    expect(phoenix.extra[0]).not.toHaveProperty('zone');
  });

  it('in the graveyard it triggers and comes back if its owner says so', () => {
    const t = playTable({ graveyards: [[relic], []], hands: [[cub], []] });
    t.cast(0, 'Test Cub', say(true));
    expect(where(t, 'Test Relic')).toBe('battlefield');
    const no = playTable({ graveyards: [[relic], []], hands: [[cub], []] });
    no.cast(0, 'Test Cub', say(false));
    expect(where(no, 'Test Relic')).toBe('graveyard');
  });

  it('on the battlefield it does not trigger, and nor does a card in another player\'s graveyard', () => {
    const t = playTable({ battlefield: [[relic], []], graveyards: [[], [named(relic, 'Their Relic')]], hands: [[cub], []] });
    const events = t.cast(0, 'Test Cub', say(true));
    expect(events.some((e) => e.e.k === 'trigger')).toBe(false);
    expect(where(t, 'Their Relic')).toBe('graveyard');
  });

  it('a card that reached the graveyard after the spell was cast saw nothing', () => {
    const t = playTable({ battlefield: [[relic], []], hands: [[cub], []] });
    t.put(0, 'Test Cub');
    fix(t, 0, { op: 'move', obj: t.sc.id('Test Relic'), to: 'graveyard', pos: 'top', controller: 0, tapped: false });
    t.settle(say(true));
    expect(where(t, 'Test Relic')).toBe('graveyard');
  });
});

describe('"until the end of your next turn" and "until the beginning of your next end step" (CR 611.2a-b, 514.2)', () => {
  const sway = readCard('Test Sway', 'Sorcery', '{2}{U}', 'Gain control of target creature until the end of your next turn.');
  const brief = readCard('Test Brief Sway', 'Sorcery', '{2}{U}', 'Gain control of target creature until end of turn.');
  const swell = readCard('Test Swell', 'Instant', '{G}', 'Target creature gets +2/+2 until the beginning of your next end step.');
  const ox = vanilla('Test Ox', '3/3');

  it('control lasts through the other turn and the whole of your next one, then ends', () => {
    const t = playTable({ hands: [[sway], []], battlefield: [[], [ox]], libraries: [deck('My'), deck('Their')] });
    const first = t.sc.state.turn.number;
    t.cast(0, 'Test Sway', aimAt(['Test Ox']));
    expect(controller(t, 'Test Ox')).toBe(0);
    advance(t, at(1, 'main1'));
    expect(controller(t, 'Test Ox')).toBe(0);
    advance(t, at(0, 'end', first));
    expect(controller(t, 'Test Ox')).toBe(0);
    advance(t, at(1, 'upkeep', first + 1));
    expect(controller(t, 'Test Ox')).toBe(1);
    expect(t.sc.state.effects).toStrictEqual([]);
  });

  it('"until end of turn" is over when the next turn begins', () => {
    const t = playTable({ hands: [[brief], []], battlefield: [[], [ox]], libraries: [deck('My'), deck('Their')] });
    t.cast(0, 'Test Brief Sway', aimAt(['Test Ox']));
    expect(controller(t, 'Test Ox')).toBe(0);
    advance(t, at(1, 'upkeep'));
    expect(controller(t, 'Test Ox')).toBe(1);
  });

  it('cast in your own turn, "your next end step" is the one of this turn', () => {
    const t = playTable({ hands: [[swell], []], battlefield: [[ox], []], libraries: [deck('My'), deck('Their')] });
    t.cast(0, 'Test Swell', aimAt(['Test Ox']));
    expect(power(t, 'Test Ox')).toBe(5);
    advance(t, at(0, 'main2'));
    expect(power(t, 'Test Ox')).toBe(5);
    advance(t, at(0, 'end'));
    expect(power(t, 'Test Ox')).toBe(3);
  });

  it("cast in another player's turn, it lasts through that turn into your own until your end step", () => {
    const t = playTable({ hands: [[], [swell]], battlefield: [[], [ox]], libraries: [deck('My'), deck('Their')] });
    t.d.pass(0);
    t.cast(1, 'Test Swell', aimAt(['Test Ox']));
    advance(t, at(0, 'end'));
    expect(power(t, 'Test Ox')).toBe(5);
    advance(t, at(1, 'main2'));
    expect(power(t, 'Test Ox')).toBe(5);
    advance(t, at(1, 'end'));
    expect(power(t, 'Test Ox')).toBe(3);
  });
});

describe('"at the beginning of their next end step" (CR 603.7, 610.3)', () => {
  const blink = readCard('Test Fade', 'Sorcery', '{2}{W}', 'Exile target creature. Its controller may return it to the battlefield under their control at the beginning of their next end step.');
  const warden = readCard('Test Warden', 'Creature — Spirit', '{2}{W}', "When Test Warden enters, exile target creature an opponent controls. Return it to the battlefield under that opponent's control at the beginning of their next end step.", '2/2');
  const ox = vanilla('Test Ox', '3/3');

  it('nothing happens in the end step of another player; in their own, that player is asked and it returns under their control', () => {
    const t = playTable({ hands: [[blink], []], battlefield: [[], [ox]], libraries: [deck('My'), deck('Their')] });
    t.cast(0, 'Test Fade', aimAt(['Test Ox']));
    expect(where(t, 'Test Ox')).toBe('exile');
    advance(t, at(1, 'upkeep'), say(true));
    expect(where(t, 'Test Ox')).toBe('exile');
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(0);
    advance(t, at(0, 'upkeep'), say(true));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([1]);
    expect([where(t, 'Test Ox'), controller(t, 'Test Ox')]).toStrictEqual(['battlefield', 1]);
    expect(t.sc.state.delayed).toStrictEqual([]);
  });

  it('the player may leave it in exile', () => {
    const t = playTable({ hands: [[blink], []], battlefield: [[], [ox]], libraries: [deck('My'), deck('Their')] });
    t.cast(0, 'Test Fade', aimAt(['Test Ox']));
    advance(t, at(0, 'upkeep'), say(false));
    expect(where(t, 'Test Ox')).toBe('exile');
  });

  it('"under that opponent\'s control": the player who controlled it, not its owner (CR 608.2h)', () => {
    const t = playTable({ hands: [[warden], []], battlefield: [[placed(ox, { controller: 1 })], []], libraries: [deck('My'), deck('Their')] });
    expect(controller(t, 'Test Ox')).toBe(1);
    t.cast(0, 'Test Warden', aimAt(['Test Ox']));
    expect(where(t, 'Test Ox')).toBe('exile');
    advance(t, at(1, 'main1'));
    expect(where(t, 'Test Ox')).toBe('exile');
    advance(t, at(0, 'upkeep'));
    expect([where(t, 'Test Ox'), t.sc.find('Test Ox').owner, controller(t, 'Test Ox')]).toStrictEqual(['battlefield', 0, 1]);
  });

  it('"at the beginning of that player\'s next upkeep" waits for that player\'s turn', () => {
    const omen = readCard('Test Omen', 'Sorcery', '{1}{B}', "Target opponent discards a card. Draw a card at the beginning of that player's next upkeep.");
    const t = playTable({ hands: [[omen], [vanilla('Test Cub')]], libraries: [deck('My'), deck('Their')] });
    t.cast(0, 'Test Omen', aimAt([1]));
    expect(t.hand(0)).toHaveLength(0);
    advance(t, at(0, 'end'));
    expect(t.hand(0)).toHaveLength(0);
    advance(t, at(1, 'draw'));
    expect(t.hand(0)).toHaveLength(1);
  });
});

describe('"until end of turn, whenever ..." (CR 603.7b)', () => {
  const chorus = readCard('Test Chorus', 'Instant', '{1}{W}', 'Until end of turn, whenever a player casts a spell, create a 1/1 white Spirit creature token with flying.');
  const spark = readCard('Test Spark', 'Instant', '{R}', 'You gain 1 life.');
  const spirits = (t: PlayTable, seat: number): number => Object.values(t.sc.state.objects).filter((o) => o.zone === 'battlefield' && o.kind === 'token' && o.controller === seat).length;

  it('every spell cast this turn by any player makes a token for the one who set it up, and none next turn', () => {
    const t = playTable({ hands: [[chorus, spark, named(spark, 'Late Spark')], [named(spark, 'Their Spark')]], libraries: [deck('My'), deck('Their')] });
    t.cast(0, 'Test Chorus');
    expect(spirits(t, 0)).toBe(0);
    t.cast(0, 'Test Spark');
    expect(spirits(t, 0)).toBe(1);
    t.d.pass(0);
    t.cast(1, 'Their Spark');
    expect([spirits(t, 0), spirits(t, 1)]).toStrictEqual([2, 0]);
    advance(t, at(0, 'main1', t.sc.state.turn.number));
    expect(t.sc.state.delayed).toStrictEqual([]);
    mana(t, 0, 'R');
    t.cast(0, 'Late Spark');
    expect(spirits(t, 0)).toBe(2);
  });

  it('without it a spell makes nothing', () => {
    const t = playTable({ hands: [[spark], []] });
    t.cast(0, 'Test Spark');
    expect(spirits(t, 0)).toBe(0);
  });
});

describe('"Activate only during ..." and "only ... each turn" (CR 602.5b)', () => {
  const duelist = readCard('Test Duelist', 'Creature — Soldier', '{1}{R}', '{R}: Test Duelist gets +1/+0 until end of turn. Activate only during combat and only once each turn.', '2/2');
  const medic = readCard('Test Medic', 'Creature — Cleric', '{1}{W}', '{W}: You gain 1 life. Activate only during the declare blockers step.', '1/1');
  const font = readCard('Test Font', 'Artifact', '{2}', '{1}: You gain 1 life. Activate only twice each turn.');
  const act = (t: PlayTable, name: string) => ({ t: 'activate' as const, obj: t.sc.id(name), ability: 0 });

  it('"during combat": refused in a main phase with the reason, the fix still offered; accepted in combat, and only once', () => {
    const t = playTable({ battlefield: [[duelist], []] });
    expect(duelist.extra[0]).toMatchObject({ limit: 'oncePerTurn', during: ['beginCombat', 'declareAttackers', 'declareBlockers', 'firstStrikeDamage', 'combatDamage', 'endCombat'] });
    expect(offered(t, 0, 'activate', 'Test Duelist')).toBe(false);
    expect(refusedButFixable(t, 0, act(t, 'Test Duelist'))).toContain('only during combat');
    advance(t, at(0, 'beginCombat'));
    mana(t, 0, 'RR');
    expect(offered(t, 0, 'activate', 'Test Duelist')).toBe(true);
    t.activate(0, 'Test Duelist', 0);
    expect(power(t, 'Test Duelist')).toBe(3);
    expect(offered(t, 0, 'activate', 'Test Duelist')).toBe(false);
    expect(t.d.refuse(0, act(t, 'Test Duelist'))).toContain('once each turn');
  });

  it('"during the declare blockers step": not at the beginning of combat, yes once blockers are declared', () => {
    const early = playTable({ battlefield: [[medic], []], turn: { step: 'beginCombat' } });
    expect(offered(early, 0, 'activate', 'Test Medic')).toBe(false);
    expect(early.d.refuse(0, act(early, 'Test Medic'))).toContain('the declare blockers step');
    const t = playTable({ battlefield: [[medic], []], turn: { step: 'declareBlockers' } });
    expect(offered(t, 0, 'activate', 'Test Medic')).toBe(true);
    t.activate(0, 'Test Medic', 0);
    expect(t.life(0)).toBe(41);
  });

  it('"twice each turn": the third time is refused, and the next turn starts the count again', () => {
    const t = playTable({ battlefield: [[font], []], libraries: [deck('My'), deck('Their')] });
    t.activate(0, 'Test Font', 0);
    t.activate(0, 'Test Font', 0);
    expect(t.life(0)).toBe(42);
    expect(offered(t, 0, 'activate', 'Test Font')).toBe(false);
    expect(refusedButFixable(t, 0, act(t, 'Test Font'))).toContain('twice each turn');
    advance(t, at(1, 'main1'));
    t.d.pass(1);
    mana(t, 0, 'G');
    t.activate(0, 'Test Font', 0);
    expect(t.life(0)).toBe(43);
  });

  it('"during your turn and only if you have more life than each opponent": both must hold', () => {
    const banner = readCard('Test Banner', 'Artifact', '{2}', '{1}: Creatures you control get +1/+1 until end of turn. Activate only during your turn and only if you have more life than each opponent.');
    const ahead = playTable({ battlefield: [[banner, vanilla('Test Cub')], []], life: [30, 20] });
    expect(offered(ahead, 0, 'activate', 'Test Banner')).toBe(true);
    ahead.activate(0, 'Test Banner', 0);
    expect(power(ahead, 'Test Cub')).toBe(3);
    const behind = playTable({ battlefield: [[banner], []], life: [20, 20] });
    expect(offered(behind, 0, 'activate', 'Test Banner')).toBe(false);
    expect(refusedButFixable(behind, 0, act(behind, 'Test Banner'))).toContain('condition');
    const theirTurn = playTable({ battlefield: [[], [banner]], life: [20, 30] });
    theirTurn.d.pass(0);
    expect(offered(theirTurn, 1, 'activate', 'Test Banner')).toBe(false);
    expect(theirTurn.d.refuse(1, act(theirTurn, 'Test Banner'))).toContain('condition');
  });

  it('a mana ability keeps its restriction (CR 605.1a)', () => {
    const cache = readCard('Test Cache', 'Artifact', '{1}', '{T}: Add {G}. Activate only during combat.');
    const t = playTable({ battlefield: [[cache], []] });
    const tap = { t: 'manaAbility' as const, obj: t.sc.id('Test Cache'), ability: 0, choice: null };
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'manaAbility' && h.obj === t.sc.id('Test Cache'))).toBe(false);
    expect(t.d.refuse(0, tap)).toContain('only during combat');
    advance(t, at(0, 'beginCombat'));
    t.d.act(0, tap);
    expect(t.sc.find('Test Cache').status.tapped).toBe(true);
  });
});

describe('"any player may activate this ability" (CR 602.2)', () => {
  const serpent = readCard('Test Serpent', 'Creature — Serpent', '{3}{U}', "{2}: Test Serpent's controller loses 1 life. Any player may activate this ability.", '4/4');
  const quiet = readCard('Test Quiet Serpent', 'Creature — Serpent', '{3}{U}', "{2}: Test Quiet Serpent's controller loses 1 life.", '4/4');
  const spiteful = readCard('Test Thorn', 'Artifact', '{2}', "{2}: Test Thorn's controller loses 1 life. Only your opponents may activate this ability.");
  const act = (t: PlayTable, name: string) => ({ t: 'activate' as const, obj: t.sc.id(name), ability: 0 });

  it('an opponent is offered it, pays for it and controls it; "its controller" is still the permanent\'s', () => {
    const t = playTable({ battlefield: [[serpent, quiet], []], turn: { active: 1, priority: 1 } });
    const mine = legalActions(t.sc.state, t.sc.lib, 1).filter((h) => h.action.t === 'activate').map((h) => h.obj);
    expect(mine).toStrictEqual([t.sc.id('Test Serpent')]);
    t.d.act(1, act(t, 'Test Serpent'));
    advance(t, (s) => s.zones.stack.length === 1 && !s.pending && s.turn.priority === 1);
    expect(t.sc.state.objects[t.sc.state.zones.stack[0] as string]?.controller).toBe(1);
    t.settle();
    expect([t.life(0), t.life(1)]).toStrictEqual([39, 40]);
    expect(t.sc.state.players[1]?.pool.length).toBe(13);
  });

  it('its controller may still activate it; without the sentence nobody else may, and the fix is still there', () => {
    const own = playTable({ battlefield: [[serpent], []] });
    own.activate(0, 'Test Serpent', 0);
    expect(own.life(0)).toBe(39);
    const t = playTable({ battlefield: [[quiet], []], turn: { active: 1, priority: 1 } });
    expect(offered(t, 1, 'activate', 'Test Quiet Serpent')).toBe(false);
    expect(refusedButFixable(t, 1, act(t, 'Test Quiet Serpent'))).toContain('do not control');
  });

  it('"only your opponents may": the controller is refused, an opponent is not', () => {
    const own = playTable({ battlefield: [[spiteful], []] });
    expect(offered(own, 0, 'activate', 'Test Thorn')).toBe(false);
    expect(refusedButFixable(own, 0, act(own, 'Test Thorn'))).toContain('Only an opponent');
    const t = playTable({ battlefield: [[spiteful], []], turn: { active: 1, priority: 1 } });
    expect(offered(t, 1, 'activate', 'Test Thorn')).toBe(true);
    t.activate(1, 'Test Thorn', 0);
    expect([t.life(0), t.life(1)]).toStrictEqual([39, 40]);
  });
});

describe('a restriction of the turn joined to one about what happened in it (CR 602.5b)', () => {
  const toss = readCard('Test Gumshield', 'Artifact — Equipment', '{1}', '{1}, Sacrifice ~: Equipped creature deals damage equal to its power to each opponent. Activate only during your turn and only if equipped creature dealt combat damage this turn.');
  const use = (t: PlayTable) => ({ t: 'activate' as const, obj: t.sc.id('Test Gumshield'), ability: 0 });

  it('shut before the creature connects, open after; the creature it was on deals the damage (CR 113.7a)', () => {
    const t = playTable({ battlefield: [[vanilla('Test Cub', '3/3'), placed(toss, { attachedTo: 'Test Cub' })], []] });
    mana(t, 0, 'G');
    expect(offered(t, 0, 'activate', 'Test Gumshield')).toBe(false);
    expect(refusedButFixable(t, 0, use(t))).toContain('its condition does not hold');
    fight(t, [['Test Cub', 1]]);
    expect(t.life(1)).toBe(37);
    mana(t, 0, 'G');
    expect(offered(t, 0, 'activate', 'Test Gumshield')).toBe(true);
    t.activate(0, 'Test Gumshield', 0);
    expect(where(t, 'Test Gumshield')).toBe('graveyard');
    expect(t.life(1)).toBe(34);
  });
});

describe('"Cast this spell only ..." (CR 601.3)', () => {
  const rally = readCard('Test Rally', 'Sorcery', '{W}', 'Cast this spell only if you control a creature.\nYou gain 4 life.');
  const ambush = readCard('Test Ambush', 'Instant', '{R}', 'Cast this spell only during combat.\nYou gain 2 life.');
  const cast = (t: PlayTable, name: string) => ({ t: 'cast' as const, obj: t.sc.id(name), face: 'front' as const });

  it('"only if you control a creature": not offered and refused with the card\'s words without one, cast with one', () => {
    const t = playTable({ hands: [[rally], []] });
    expect(offered(t, 0, 'cast', 'Test Rally')).toBe(false);
    expect(refusedButFixable(t, 0, cast(t, 'Test Rally'))).toContain('only if you control a creature');
    const ok = playTable({ hands: [[rally], []], battlefield: [[vanilla('Test Cub')], []] });
    expect(offered(ok, 0, 'cast', 'Test Rally')).toBe(true);
    ok.cast(0, 'Test Rally');
    expect(ok.life(0)).toBe(44);
  });

  it('"only during combat": refused in a main phase, cast in combat', () => {
    const t = playTable({ hands: [[ambush], []] });
    expect(offered(t, 0, 'cast', 'Test Ambush')).toBe(false);
    expect(refusedButFixable(t, 0, cast(t, 'Test Ambush'))).toContain('only during combat');
    advance(t, at(0, 'beginCombat'));
    mana(t, 0, 'R');
    expect(offered(t, 0, 'cast', 'Test Ambush')).toBe(true);
    t.cast(0, 'Test Ambush');
    expect(t.life(0)).toBe(42);
  });

  it('"only if an opponent was dealt 3 or more damage this turn": the turn\'s log is asked (CR 120.3)', () => {
    const jab = readCard('Test Jab', 'Instant', '{R}', '~ deals 3 damage to each opponent.');
    const reprisal = readCard('Test Reprisal', 'Instant', '{W}', 'Cast this spell only if an opponent was dealt 3 or more damage this turn.\nYou gain 3 life.');
    const t = playTable({ hands: [[jab, reprisal], []] });
    expect(offered(t, 0, 'cast', 'Test Reprisal')).toBe(false);
    const before = t.sc.state;
    expect(refusedButFixable(t, 0, cast(t, 'Test Reprisal'))).toContain('only if');
    expect(t.sc.state).toBe(before);
    t.cast(0, 'Test Jab');
    expect(t.life(1)).toBe(37);
    expect(offered(t, 0, 'cast', 'Test Reprisal')).toBe(true);
    t.cast(0, 'Test Reprisal');
    expect(t.life(0)).toBe(43);
  });
});
