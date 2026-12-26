// "Whenever ~ or another Dragon you control enters, it deals X damage to any target, where X is the
// number of Dragons you control" (CR 603.2, 608.2h, 113.7a): one ability about the source and about
// every other such permanent; the permanent that entered is the source of the damage, also when it
// has left by then, and X is counted as the ability resolves.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { GameEvent } from './events.js';
import type { Prompt } from './prompts.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, written, type Chooser, type PlayTable } from './testing/play.js';

const scourge = () => written('Test Scourge', 'Creature — Dragon', '{2}{R}{R}{R}', 'Flying\nWhenever Test Scourge or another Dragon you control enters, it deals X damage to any target, where X is the number of Dragons you control.', { pt: '4/4' });
const whelp = () => written('Test Whelp', 'Creature — Dragon', '{1}{R}', 'Flying', { pt: '2/2' });
const bear = () => written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');

/** Answers and passes until done holds. */
function until(t: PlayTable, done: () => boolean, choose: Chooser = () => undefined): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < 100 && !done(); i++) {
    const waiting = waitingOn(t.sc.state)[0];
    if (!waiting) break;
    const fallback = defaultAnswer(t.sc.state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('no default');
    if (fallback.t !== 'answer') { events.push(...t.d.act(waiting.seat, fallback).events); continue; }
    const prompt = t.sc.state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
    events.push(...t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? fallback.answer }).events);
  }
  return events;
}
const damageOf = (events: readonly GameEvent[]) => events.flatMap((e) => (e.e.k === 'damage' ? [e.e] : []));

describe('"~ or another Dragon you control enters, it deals X damage"', () => {
  it('reads whole and says what it does', () => {
    const a = scourge().extra[1]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('Whenever ~ or another Dragon you control enters, it deals 1 damage to any target for each Dragon you control.');
  });

  it('triggers for itself: one Dragon, 1 damage, dealt by itself', () => {
    const t = playTable({ hands: [[scourge()], []], battlefield: [[bear()], []] });
    const events = t.cast(0, 'Test Scourge', aimAt([1]));
    expect(damageOf(events)).toMatchObject([{ src: t.sc.id('Test Scourge'), to: { player: 1 }, n: 1 }]);
    expect(t.life(1)).toBe(39);
  });

  it('triggers for another Dragon, which is the source; a creature that is no Dragon does not trigger it', () => {
    const t = playTable({ hands: [[whelp(), bear()], []], battlefield: [[scourge()], []] });
    expect(damageOf(t.cast(0, 'Test Bear'))).toStrictEqual([]);
    const events = t.cast(0, 'Test Whelp', aimAt([1]));
    expect(damageOf(events)).toMatchObject([{ src: t.sc.id('Test Whelp'), to: { player: 1 }, n: 2 }]);
    expect(t.life(1)).toBe(38);
  });

  it('X is counted as it resolves, and a Dragon that has left still deals the damage (CR 608.2h, 113.7a)', () => {
    const t = playTable({ hands: [[whelp()], [snuff()]], battlefield: [[scourge()], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Whelp'), face: 'front' });
    const top = () => { const id = t.sc.state.zones.stack[t.sc.state.zones.stack.length - 1]; return id === undefined ? undefined : t.sc.state.objects[id]; };
    until(t, () => top()?.stack?.kind === 'triggered' && t.sc.state.pending === null && t.sc.state.turn.priority === 1, aimAt([1]));
    const whelpId = t.sc.id('Test Whelp');
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Snuff'), face: 'front' });
    const events = t.settle(aimAt(['Test Whelp']));
    expect(t.sc.find('Test Whelp').zone).toBe('graveyard');
    // One Dragon is left as the ability resolves; the Whelp, as it last was, dealt the damage.
    expect(damageOf(events)).toMatchObject([{ src: whelpId, to: { player: 1 }, n: 1 }]);
    expect(t.life(1)).toBe(39);
  });
});

describe('"~ or another creature you control dies during your turn or you cast a spell"', () => {
  const mourner = () => written('Test Mourner', 'Creature — Cleric', '{W}', 'Whenever Test Mourner or another creature you control dies during your turn or you cast a spell, draw a card.', { pt: '1/1' });
  const lands = (tag: string) => Array.from({ length: 6 }, (_x, i) => written('Spare Land ' + tag + i, 'Land', '', '{T}: Add {C}.'));

  it('"during your turn" is said of the source and of the other creature alike, not of the spell', () => {
    const a = mourner().extra[0]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(a).toMatchObject({ when: { ev: 'dies', turn: 'your', or: [{ ev: 'dies', turn: 'your', filter: { other: true } }, { ev: 'cast' }] } });
    expect((a as { when: { or: { turn?: string }[] } }).when.or[1]!.turn).toBeUndefined();
  });

  it('another creature of yours dying on an opponent\'s turn draws nothing; on your own turn it draws a card', () => {
    const theirs = playTable({ turn: { active: 1 }, hands: [[], [snuff()]], battlefield: [[mourner(), bear()], []], libraries: [lands('a'), lands('b')] });
    theirs.cast(1, 'Test Snuff', aimAt(['Test Bear']));
    expect([theirs.sc.find('Test Bear').zone, theirs.hand(0).length]).toStrictEqual(['graveyard', 0]);
    // On your own turn: one card for the spell you cast, one for the creature that died.
    const yours = playTable({ hands: [[snuff()], []], battlefield: [[mourner(), bear()], []], libraries: [lands('a'), lands('b')] });
    yours.cast(0, 'Test Snuff', aimAt(['Test Bear']));
    expect([yours.sc.find('Test Bear').zone, yours.hand(0).length]).toStrictEqual(['graveyard', 2]);
  });
});
