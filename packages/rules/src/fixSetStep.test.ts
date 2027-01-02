// The "go to a step" fix (docs/RULES-ENGINE.md section 5.4): "If a player goes to the attack
// phase, they cannot go back to previous phases with a fix." It must reach any step of the turn,
// forwards or backwards, from any state: with attackers declared, with a question open, with a
// spell on the stack. Everything goes through engine.apply, as a player's fix does.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { defaultAnswer, describeEvent, viewFor, waitingOn } from './index.js';
import type { GameEvent } from './events.js';
import type { Step } from './state.js';
import { STEPS } from './state.js';
import { playTable, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const ogre = creature('Test Ogre', '{3}{R}', 4, 4);
const guard = creature('Test Guard', '{2}{W}', 2, 3, { keywords: ['vigilance'] });
const worker = creature('Test Worker', '{1}', 1, 1);
const bear = creature('Test Bear', '{1}{G}', 2, 2);
const cub = creature('Test Cub', '{G}', 1, 1);
const growth = written('Test Growth', 'Instant', '{G}', 'Target creature gets +3/+3 until end of turn.');
const rite = written('Test Rite', 'Sorcery', '{1}{B}', 'Each opponent loses 2 life.');
const NAMES = ['Ann', 'Bo'];

const table = (more: Parameters<typeof playTable>[0] = {}): PlayTable => playTable({
  battlefield: [[ogre, guard, placed(worker, { tapped: true })], [bear, cub]],
  hands: [[growth, rite], []],
  libraries: [Array.from({ length: 6 }, () => basic('Forest')), Array.from({ length: 6 }, () => basic('Island'))],
  ...more,
});
const goTo = (t: PlayTable, step: Step, active: number | null = null, by = 1): GameEvent[] => t.d.act(by, { t: 'fix', op: { op: 'setStep', step, active } }).events;
const lines = (t: PlayTable, events: GameEvent[]): string[] => events.map((e) => describeEvent(t.sc.state, t.sc.lib, e, NAMES)).filter((l): l is string => l !== null);
const open = (t: PlayTable): string | null => t.sc.state.pending?.prompts[0]?.body.k ?? null;
const tapped = (t: PlayTable, name: string): boolean => t.sc.find(name).status.tapped;

/** Plays on, attacking with these and blocking so, until the wanted question is open or the wanted step has priority. */
function playTo(t: PlayTable, want: (t: PlayTable) => boolean, attack: string[] = ['Test Ogre', 'Test Guard'], blocks: [string, string][] = [['Test Bear', 'Test Ogre'], ['Test Cub', 'Test Ogre']]): void {
  for (let i = 0; i < 200; i++) {
    if (want(t)) return;
    const s = t.sc.state;
    const w = waitingOn(s)[0];
    if (!w) throw new Error('nobody to wait for');
    const p = s.pending?.prompts.find((x) => x.seat === w.seat);
    if (p?.body.k === 'attackers') t.d.act(w.seat, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: attack.map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } });
    else if (p?.body.k === 'blockers') t.d.act(w.seat, { t: 'answer', prompt: p.id, answer: { k: 'blockers', blocks: blocks.map(([b, a]) => ({ id: t.sc.id(b), attackers: [t.sc.id(a)] })) } });
    else t.d.act(w.seat, defaultAnswer(s, t.sc.lib, w.seat)!);
  }
  throw new Error('never got there');
}
const asked = (kind: string) => (t: PlayTable): boolean => open(t) === kind;
const holding = (step: Step) => (t: PlayTable): boolean => t.sc.state.turn.step === step && t.sc.state.turn.priority !== null && !t.sc.state.pending && t.sc.state.zones.stack.length === 0;

describe('going back from combat', () => {
  it('while attackers are being chosen: the question goes, and it is the first main phase again', () => {
    const t = table({ battlefield: [[ogre, guard, basic('Swamp'), basic('Swamp')], [bear, cub]] });
    playTo(t, asked('attackers'));
    const events = goTo(t, 'main1');
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', active: 0, priority: 0, combat: null });
    expect(t.sc.state.pending).toBeNull();
    expect(t.sc.state.agenda).toStrictEqual([]);
    expect(lines(t, events)).toStrictEqual([
      'Bo fixes the game: moves the game to the first main phase.',
      'Turn 3 (Ann): first main phase.',
      'The question that was open (declaring attackers) is dropped.',
    ]);
    // A sorcery can be cast again, which is what the player went back for.
    t.cast(0, 'Test Rite');
    expect(t.life(1)).toBe(38);
    // And the turn goes on to a combat as if it were the first.
    playTo(t, asked('attackers'));
    expect(t.sc.state.turn.step).toBe('declareAttackers');
  });

  it('with attackers declared: they leave combat and untap; what was tapped before stays tapped', () => {
    const t = table();
    playTo(t, holding('declareAttackers'));
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toStrictEqual([t.sc.id('Test Ogre'), t.sc.id('Test Guard')]);
    expect([tapped(t, 'Test Ogre'), tapped(t, 'Test Guard'), tapped(t, 'Test Worker')]).toStrictEqual([true, false, true]);
    const events = goTo(t, 'main1', null, 0);
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 0, combat: null });
    expect([tapped(t, 'Test Ogre'), tapped(t, 'Test Guard'), tapped(t, 'Test Worker')]).toStrictEqual([false, false, true]);
    expect(lines(t, events)).toContain('2 attacking creatures are removed from combat, and what tapped to attack is untapped.');
    expect(viewFor(t.sc.state, t.sc.lib, 1).battlefield.every((o) => o.rules?.attacking === null)).toBe(true);
    // The same creatures can attack again.
    playTo(t, asked('attackers'));
    const offer = t.sc.state.pending?.prompts[0]?.body;
    expect(offer?.k === 'attackers' ? t.names(offer.options.map((o) => o.id)) : null).toStrictEqual(['Test Ogre', 'Test Guard']);
  });

  it('while blockers are being chosen, and while combat damage is being assigned', () => {
    for (const kind of ['blockers', 'assignDamage']) {
      const t = table();
      playTo(t, asked(kind));
      const events = goTo(t, 'main1');
      expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 0, combat: null });
      expect(t.sc.state.pending).toBeNull();
      expect(t.sc.state.agenda).toStrictEqual([]);
      expect(tapped(t, 'Test Ogre')).toBe(false);
      expect(t.sc.find('Test Bear').damage).toBe(0);
      expect(lines(t, events).join(' ')).toMatch(kind === 'blockers' ? /declaring blockers\) is dropped/ : /assigning combat damage\) is dropped.*2 blocking creatures/);
    }
  });

  it('to the declare attackers step: the attack is taken back and declared again', () => {
    const t = table();
    playTo(t, asked('blockers'));
    goTo(t, 'declareAttackers');
    expect(open(t)).toBe('attackers');
    expect(t.sc.state.turn.combat?.attackers).toStrictEqual([]);
    expect(tapped(t, 'Test Ogre')).toBe(false);
    playTo(t, holding('declareAttackers'), ['Test Guard']);
    expect(t.sc.state.turn.combat?.attackers.map((a) => a.id)).toStrictEqual([t.sc.id('Test Guard')]);
  });

  it('to the declare blockers step: the attackers stay, the blocks are declared again', () => {
    const t = table();
    playTo(t, asked('assignDamage'));
    const events = goTo(t, 'declareBlockers');
    expect(lines(t, events)).toContain('The 2 blocking creatures are removed from combat: blockers are declared again.');
    expect(open(t)).toBe('blockers');
    expect(t.sc.state.turn.combat).toMatchObject({ blockers: [], blockersDeclared: false, attackers: [{ id: t.sc.id('Test Ogre'), blocked: false, blockedBy: [] }, { id: t.sc.id('Test Guard') }] });
    expect(tapped(t, 'Test Ogre')).toBe(true);
    // No blocks this time: the damage goes through.
    playTo(t, holding('main2'), [], []);
    expect(t.life(1)).toBe(34);
  });

  it('after the combat is over: back to the first main phase, and the attack can be made again, but nothing else is undone or repeated', () => {
    const saga = written('Test Chronicle', 'Enchantment \u{2014} Saga', '{1}', 'I, II, III, IV \u{2014} You gain 1 life.');
    const t = table({ battlefield: [[ogre, saga], [bear]] });
    const lore = (): number => t.sc.find('Test Chronicle').counters.lore ?? 0;
    const before = lore();
    playTo(t, holding('main2'), ['Test Ogre'], []);
    expect(t.life(1)).toBe(36);
    const hand = t.hand(0).length;
    const events = goTo(t, 'main1');
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 0 });
    expect(lore()).toBe(before);
    expect(lines(t, events)).toContain('This turn has had its first main phase begin: Sagas get no second lore counter.');
    expect(tapped(t, 'Test Ogre')).toBe(false);
    expect(t.life(1)).toBe(36);
    // Back to the draw step draws nothing; forward from the upkeep of a later turn it would.
    expect(lines(t, goTo(t, 'draw'))).toContain('No card is drawn again: this turn has had its draw.');
    expect(t.hand(0)).toHaveLength(hand);
    expect(t.sc.state.turn).toMatchObject({ step: 'draw', priority: 0 });
  });

  it('going forward to a step the turn has not had does what that step does', () => {
    const t = table({ turn: { step: 'upkeep' } });
    const hand = t.hand(0).length;
    goTo(t, 'draw');
    expect(t.hand(0)).toHaveLength(hand + 1);
    // Forward out of a combat leaves the attackers tapped, as after any combat.
    playTo(t, holding('declareAttackers'));
    const events = goTo(t, 'main2');
    expect(tapped(t, 'Test Ogre')).toBe(true);
    expect(lines(t, events)).toContain('2 attacking creatures are removed from combat; what tapped to attack stays tapped.');
  });
});

describe('what a change of step leaves alone', () => {
  it('the stack, and an effect that lasts until end of turn', () => {
    const t = table();
    t.cast(0, 'Test Growth', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ogre') }]] } : undefined));
    const power = (): number | null => chars(t.sc.state, t.sc.lib, t.sc.id('Test Ogre')).power;
    expect(power()).toBe(7);
    const spell = t.put(0, 'Test Rite');
    playTo(t, () => t.sc.state.turn.priority === 0 && !t.sc.state.pending);
    goTo(t, 'end');
    expect(t.sc.state.zones.stack).toStrictEqual([spell]);
    expect(t.sc.state.turn).toMatchObject({ step: 'end', priority: 0 });
    expect(power()).toBe(7);
    t.settle();
    expect(t.life(1)).toBe(38);
    goTo(t, 'main1');
    expect(power()).toBe(7);
  });

  it('a question that is not the step\'s own: a spell being paid for is still being paid for, and then the step begins', () => {
    const t = table({ pools: ['', ''], battlefield: [[ogre, basic('Swamp'), basic('Swamp')], [bear]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Rite'), face: 'front' });
    expect(open(t)).toBe('pay');
    const events = goTo(t, 'beginCombat');
    expect(open(t)).toBe('pay');
    expect(lines(t, events)).toStrictEqual(['Bo fixes the game: moves the game to the beginning of combat.', 'Turn 3 (Ann): beginning of combat.']);
    t.d.answerDefault(0);
    expect(t.sc.state.turn).toMatchObject({ step: 'beginCombat', priority: 0, tbaDone: true });
    expect(t.sc.state.turn.combat).not.toBeNull();
    t.settle();
    expect(t.life(1)).toBe(38);
  });
});

describe('whose turn it is', () => {
  it('becomes another player\'s, whose creatures can then attack', () => {
    const t = table();
    playTo(t, asked('attackers'));
    const events = goTo(t, 'main1', 1, 0);
    expect(lines(t, events)[0]).toBe("Ann fixes the game: moves the game to the first main phase of Bo's turn.");
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', active: 1, priority: 1, combat: null });
    expect(t.sc.state.pending).toBeNull();
    playTo(t, asked('attackers'));
    const offer = t.sc.state.pending?.prompts[0];
    expect(offer?.seat).toBe(1);
    expect(offer?.body.k === 'attackers' ? t.names(offer.body.options.map((o) => o.id)) : null).toStrictEqual(['Test Bear', 'Test Cub']);
  });
});

describe('from every step to every step', () => {
  const stops: ((t: PlayTable) => boolean)[] = [
    ...STEPS.filter((s) => s !== 'untap' && s !== 'cleanup' && s !== 'firstStrikeDamage').map((s) => holding(s)),
    asked('attackers'), asked('blockers'), asked('assignDamage'),
  ];
  it('the game is at the step asked for, somebody can act, and it plays on to the next turn', () => {
    for (let from = 0; from < stops.length; from++) {
      // Played to once: an action leaves the state it is given as it was, so each fix below starts from a copy of it.
      const t = table();
      playTo(t, stops[from]!);
      const there = t.sc.state;
      for (const to of STEPS) {
        t.sc.state = clone(there);
        goTo(t, to);
        const s = t.sc.state;
        // The untap step and a cleanup with nothing to do pass by themselves (CR 502.4, 514.3).
        if (to !== 'untap' && to !== 'cleanup') expect(s.turn.step, STEPS[from] + ' to ' + to).toBe(to);
        expect(waitingOn(s).length, from + ' to ' + to).toBeGreaterThan(0);
        for (const w of waitingOn(s)) expect(defaultAnswer(s, t.sc.lib, w.seat), from + ' to ' + to).not.toBeNull();
        const turn = s.turn.number;
        t.d.run((x) => x.turn.number > turn, 400);
      }
    }
  });
});
