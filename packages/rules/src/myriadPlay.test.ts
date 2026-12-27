// Myriad (CR 702.116): when the creature attacks, for each opponent other than the defending
// player its controller may create a token copy of it, tapped and attacking that player or a
// planeswalker they control; the tokens are exiled at end of combat. The tokens were never
// declared as attackers (CR 508.4), so nothing triggers on their attack.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { defaultAnswer, waitingOn } from './engine.js';
import type { Answer, Prompt } from './prompts.js';
import type { GameObject, Seat } from './state.js';
import { explainAbility } from './text/explain.js';
import { both, fight, playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec, type Placed } from './testing/scenario.js';

const raider = () => written('Test Raider', 'Creature — Human Warrior', '{3}{R}', 'Myriad\nWhenever a creature you control attacks, you gain 1 life.', { pt: '4/3' });
const brute = () => written('Test Brute', 'Creature — Ogre', '{2}{R}', '', { pt: '3/3' });
const blade = () => written('Test Blade', 'Artifact — Equipment', '{2}', 'Equipped creature has myriad.\nEquip {4}');
const wall = (name: string) => written(name, 'Creature — Wall', '{1}{W}', 'Defender', { pt: '0/5' });
const walker = () => written('Test Walker', 'Legendary Planeswalker — Tester', '{2}{U}', '+1: Draw a card.', { loyalty: '6' });
const deck = (tag: string): CardSpec[] => Array.from({ length: 8 }, (_x, i) => basic('Forest', 'Spare Forest ' + tag + i));
const decks = (n: number): CardSpec[][] => Array.from({ length: n }, (_x, i) => deck(String(i)));

const tokens = (t: PlayTable): GameObject[] => Object.values(t.sc.state.objects).filter((o) => o.kind === 'token' && o.zone === 'battlefield');
/** Yes to the myriad token for these seats (the prompt names the seat by its number), no to the others. */
const tokenFor = (...seats: number[]): Chooser => (prompt) => (prompt.body.k === 'yesNo' && prompt.body.text.startsWith('Myriad')
  ? { k: 'yesNo', yes: seats.some((s) => (prompt.body as { text: string }).text.includes('Seat ' + (s + 1) + '?')) } : undefined);
interface Seen { name: string; tapped: boolean; attacks: unknown; keywords: string[] }
/**
 * One combat like fight (testing/play.ts), which stops on the way to look at the tokens: in the
 * declare blockers step the trigger has resolved and combat is still on.
 */
function fightAndLook(t: PlayTable, attacks: [string, Seat][], choose: Chooser, seen: Seen[]): void {
  let looked = false;
  for (let i = 0; i < 400 && !looked; i++) {
    const state = t.sc.state;
    if (state.turn.step === 'declareBlockers' && state.zones.stack.length === 0 && !state.pending) {
      looked = true;
      for (const o of tokens(t)) {
        const d = chars(state, t.sc.lib, o.id);
        seen.push({ name: d.name, tapped: o.status.tapped, attacks: state.turn.combat?.attackers.find((a) => a.id === o.id)?.target ?? null, keywords: d.keywords });
      }
      break;
    }
    const waiting = waitingOn(state)[0];
    const fallback = waiting ? defaultAnswer(state, t.sc.lib, waiting.seat) : null;
    if (!waiting || !fallback) break;
    if (fallback.t !== 'answer') { t.d.act(waiting.seat, fallback); continue; }
    const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
    t.asked.push(prompt);
    const answer: Answer = prompt.body.k === 'attackers'
      ? { k: 'attackers', attacks: attacks.map(([name, seat]) => ({ id: t.sc.id(name), target: { player: seat } })) }
      : choose(prompt, t) ?? fallback.answer;
    t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer });
  }
  expect(looked).toBe(true);
  fight(t, attacks, [], choose);
}

describe('myriad', () => {
  const table = (players: number, theirs: (CardSpec | Placed)[][] = []): PlayTable => playTable({
    players, battlefield: [[raider(), basic('Mountain', 'My Mountain')], ...Array.from({ length: players - 1 }, (_x, i) => theirs[i] ?? [])], libraries: decks(players),
  });

  it('reads, and says what it does', () => {
    const a = raider().extra[0]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('Myriad');
  });

  it('a token copy for each other opponent, tapped and attacking that player; each deals its damage; they are exiled at end of combat', () => {
    const t = table(4, [[], [wall('Wall B')], [wall('Wall C')]]);
    const seen: Seen[] = [];
    fightAndLook(t, [['Test Raider', 1]], tokenFor(2, 3), seen);
    expect(seen.map((s) => [s.name, s.tapped, s.attacks])).toStrictEqual([['Test Raider', true, { player: 2 }], ['Test Raider', true, { player: 3 }]]);
    expect(seen[0]?.keywords).toContain('myriad');
    expect([t.life(1), t.life(2), t.life(3)]).toStrictEqual([36, 36, 36]);
    expect(tokens(t)).toStrictEqual([]);
    expect(t.sc.find('Test Raider').zone).toBe('battlefield');
    // Asked once for each opponent other than the defending player: the tokens' own myriad did
    // not trigger, and neither did "whenever a creature you control attacks" for them.
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(2);
    expect(t.life(0)).toBe(41);
  });

  it('each token is its own choice: one made, one declined', () => {
    const t = table(4, [[], [wall('Wall B')], [wall('Wall C')]]);
    const seen: Seen[] = [];
    fightAndLook(t, [['Test Raider', 2]], tokenFor(3), seen);
    expect(seen.map((s) => s.attacks)).toStrictEqual([{ player: 3 }]);
    expect([t.life(1), t.life(2), t.life(3)]).toStrictEqual([40, 36, 36]);
  });

  it('a token may attack a planeswalker of that opponent instead', () => {
    const t = table(3, [[], [placed(walker(), { counters: { loyalty: 6 } }), wall('Wall B')]]);
    const seen: Seen[] = [];
    const atWalker: Chooser = (prompt, tt) => (prompt.body.k === 'chooseObjects' && prompt.body.text.includes('planeswalker') ? { k: 'chooseObjects', objs: [tt.sc.id('Test Walker')] } : undefined);
    fightAndLook(t, [['Test Raider', 1]], both(tokenFor(2), atWalker), seen);
    expect(seen.map((s) => s.attacks)).toStrictEqual([{ obj: t.sc.id('Test Walker') }]);
    expect(t.life(2)).toBe(40);
    expect(t.sc.find('Test Walker').counters.loyalty).toBe(2);
  });

  it('attacking a planeswalker and taken by another player before the trigger resolves: the defending player is still that planeswalker\'s controller (CR 508.5)', () => {
    const grab = written('Test Grab', 'Instant', '{0}', 'Gain control of target creature until end of turn.');
    const t = playTable({ players: 3, hands: [[], [], [grab]], battlefield: [[brute(), blade()], [placed(walker(), { counters: { loyalty: 6 } })], []], libraries: decks(3) });
    const attacker = t.sc.id('Test Brute');
    t.sc.find('Test Blade').attachedTo = { obj: attacker };
    let grabbed = false;
    for (let i = 0; i < 200 && !grabbed; i++) {
      const state = t.sc.state;
      if (state.zones.stack.length === 1 && !state.pending && state.turn.priority === 2) {
        grabbed = true;
        t.d.act(2, { t: 'cast', obj: t.sc.id('Test Grab'), face: 'front' });
        t.settle(both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: attacker }]] } : undefined), tokenFor(2)));
        break;
      }
      const waiting = waitingOn(state)[0];
      const fallback = waiting ? defaultAnswer(state, t.sc.lib, waiting.seat) : null;
      if (!waiting || !fallback) break;
      if (fallback.t !== 'answer') { t.d.act(waiting.seat, fallback); continue; }
      const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
      const answer: Answer = prompt.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: attacker, target: { obj: t.sc.id('Test Walker') } }] } : fallback.answer;
      t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer });
    }
    expect(grabbed).toBe(true);
    expect(chars(t.sc.state, t.sc.lib, attacker).controller).toBe(2);
    // Asked about the one opponent who is not the defending player, and the token attacks that player.
    expect(t.asked.filter((p) => p.body.k === 'yesNo' && p.body.text.startsWith('Myriad')).map((p) => (p.body as { text: string }).text)).toStrictEqual([expect.stringContaining('Seat 3?')]);
    expect(tokens(t).map((o) => [o.controller, t.sc.state.turn.combat?.attackers.find((a) => a.id === o.id)?.target])).toStrictEqual([[0, { player: 2 }]]);
  });

  it('the creature is destroyed with the trigger on the stack: the tokens are still made, as copies of it as it last was (CR 608.2h)', () => {
    const bolt = written('Test Ending', 'Instant', '{0}', 'Destroy target creature.');
    const t = playTable({ players: 3, hands: [[], [], [bolt]], battlefield: [[raider()], [], [wall('Wall C')]], libraries: decks(3) });
    const attacker = t.sc.id('Test Raider');
    let destroyed = false;
    for (let i = 0; i < 200 && !destroyed; i++) {
      const state = t.sc.state;
      // Both attack triggers are on the stack and the third player has priority.
      if (state.zones.stack.length === 2 && !state.pending && state.turn.priority === 2) {
        destroyed = true;
        t.d.act(2, { t: 'cast', obj: t.sc.id('Test Ending'), face: 'front' });
        t.settle(both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: attacker }]] } : undefined), tokenFor(2)));
        break;
      }
      const waiting = waitingOn(state)[0];
      const fallback = waiting ? defaultAnswer(state, t.sc.lib, waiting.seat) : null;
      if (!waiting || !fallback) break;
      if (fallback.t !== 'answer') { t.d.act(waiting.seat, fallback); continue; }
      const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
      const answer: Answer = prompt.body.k === 'attackers' ? { k: 'attackers', attacks: [{ id: attacker, target: { player: 1 } }] } : fallback.answer;
      t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer });
    }
    expect(destroyed).toBe(true);
    expect(t.sc.state.objects[attacker]).toBeUndefined();
    // Nothing was handed to the players, and the token is the creature as it was: its name, its size, its myriad.
    expect(t.asked.filter((p) => p.body.k === 'resolveByHand')).toStrictEqual([]);
    expect(tokens(t).map((o) => {
      const d = chars(t.sc.state, t.sc.lib, o.id);
      return [d.name, d.power, d.toughness, d.keywords.includes('myriad'), o.controller, o.status.tapped, t.sc.state.turn.combat?.attackers.find((a) => a.id === o.id)?.target];
    })).toStrictEqual([['Test Raider', 4, 3, true, 0, true, { player: 2 }]]);
    // It deals its damage and is exiled at end of combat like any other.
    fight(t, [], [], tokenFor(2));
    expect([t.life(1), t.life(2)]).toStrictEqual([40, 36]);
    expect(tokens(t)).toStrictEqual([]);
  });

  it('with one opponent there is nobody else to attack: no token and no question', () => {
    const t = table(2);
    fight(t, [['Test Raider', 1]], [], tokenFor(1));
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toStrictEqual([]);
    expect(t.life(1)).toBe(36);
  });

  it('"Equipped creature has myriad": the tokens copy the creature, not the Equipment on it, so they have no myriad', () => {
    const t = playTable({
      players: 3, battlefield: [[brute(), blade(), ...Array.from({ length: 4 }, (_x, i) => basic('Mountain', 'My Mountain ' + i))], [], [wall('Wall B')]], libraries: decks(3),
    });
    t.activate(0, 'Test Blade', 2, (prompt, tt) => (prompt.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: tt.sc.id('Test Brute') }]] } : undefined));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Brute')).keywords).toContain('myriad');
    const seen: Seen[] = [];
    fightAndLook(t, [['Test Brute', 1]], tokenFor(2), seen);
    expect(seen.map((s) => [s.name, s.tapped, s.attacks, s.keywords.includes('myriad')])).toStrictEqual([['Test Brute', true, { player: 2 }, false]]);
    expect([t.life(1), t.life(2)]).toStrictEqual([37, 37]);
    expect(tokens(t)).toStrictEqual([]);
    expect(t.sc.find('Test Blade').zone).toBe('battlefield');
  });
});
