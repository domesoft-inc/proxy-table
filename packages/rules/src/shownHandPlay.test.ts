// A card of a hand is shown only while a cost is on the stack or an effect resolves (CR 701.20a), from card text to
// what the other seats are sent. Haste from suspend, which likewise ends with something (CR 702.62a), is here too.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { viewFor } from './view.js';

const drake = readCard('Test Drake', 'Creature — Dragon', '{1}{G}', '', '2/2');
const shy = readCard('Test Shy One', 'Creature — Dragon', '{1}{G}', '', '2/2');
const woods = Array.from({ length: 10 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = [woods, woods];
/** The names of the first player's hand that another seat, or a spectator, is sent now. */
const seen = (t: PlayTable, seat: 1 | 2 | null = 1): string[] => { const v = JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat)); return ['Test Drake', 'Test Shy One'].filter((n) => v.includes(n)); };
const pick = (name: string) => (p: { body: { k: string } }, t: PlayTable) => (p.body.k === 'chooseObjects' && (p.body as unknown as { from: string[] }).from.includes(t.sc.id(name)) ? { k: 'chooseObjects' as const, objs: [t.sc.id(name)] } : undefined);

describe('a card of a hand that was shown is hidden again (CR 701.20a)', () => {
  it('shown to cast a spell: until the spell has left the stack', () => {
    const roar = readCard('Test Roar', 'Sorcery', '{G}', 'As an additional cost to cast this spell, reveal a Dragon card from your hand.\nYou gain 3 life.');
    const t = playTable({ players: 3, hands: [[roar, drake, shy], [], []], libraries });
    t.put(0, 'Test Roar', pick('Test Drake'));
    expect([seen(t), seen(t, 2), seen(t, null)]).toStrictEqual([['Test Drake'], ['Test Drake'], ['Test Drake']]);
    t.settle();
    expect([t.life(0), seen(t), seen(t, 2), seen(t, null)]).toStrictEqual([43, [], [], []]);
    expect(t.sc.find('Test Drake')).toMatchObject({ zone: 'hand', revealedTo: [] });
    expect(t.sc.find('Test Drake').shownFor).toBeUndefined();
  });
  it('shown to cast a spell that is countered: until then', () => {
    const roar = readCard('Test Roar', 'Sorcery', '{G}', 'As an additional cost to cast this spell, reveal a Dragon card from your hand.\nYou gain 3 life.');
    const stop = readCard('Test Stop', 'Instant', '{U}', 'Counter target spell.');
    const t = playTable({ hands: [[roar, drake, stop], []], libraries });
    t.put(0, 'Test Roar', pick('Test Drake'));
    t.put(0, 'Test Stop', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Roar') }]] } : undefined));
    expect(seen(t)).toStrictEqual(['Test Drake']);
    t.settle();
    expect([t.life(0), seen(t)]).toStrictEqual([40, []]);
  });
  it('shown to activate an ability: until that has left the stack', () => {
    const idol = readCard('Test Idol', 'Artifact', '{2}', '{1}, Reveal a Dragon card from your hand: You gain 1 life.');
    const t = playTable({ hands: [[drake, shy], []], battlefield: [[idol], []], libraries });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Idol'), ability: 0 });
    for (let i = 0; i < 5 && t.sc.state.pending; i++) {
      const p = t.sc.state.pending.prompts[0]!;
      t.d.act(0, { t: 'answer', prompt: p.id, answer: pick('Test Drake')(p, t) ?? p.default! });
    }
    expect([t.sc.state.zones.stack.length, seen(t)]).toStrictEqual([1, ['Test Drake']]);
    t.settle();
    expect([t.life(0), seen(t)]).toStrictEqual([41, []]);
  });
  it('shown as a land enters: not once a player has priority', () => {
    const den = readCard('Test Den', 'Land', '', 'As ~ enters, you may reveal a Dragon card from your hand. If you don\'t, ~ enters tapped.\n{T}: Add {G}.');
    const t = playTable({ hands: [[den, drake, shy], []], libraries });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Den'), face: 'front' });
    const events = t.settle(pick('Test Drake'));
    expect(events.some((e) => e.e.k === 'reveal')).toBe(true);
    expect([t.sc.find('Test Den').status.tapped, seen(t), t.sc.find('Test Drake').revealedTo]).toStrictEqual([false, [], []]);
  });
  it('a hand revealed by an effect: the one who had it revealed sees it before it is hidden', () => {
    const peek = readCard('Test Peek', 'Sorcery', '{B}', 'Target opponent reveals their hand.');
    const t = playTable({ hands: [[drake, shy], [peek]], turn: { active: 1, priority: 1 }, libraries });
    const during: string[][] = [];
    t.cast(1, 'Test Peek', (p, u) => { if (p.title === 'revealing cards') during.push(seen(u)); return aimAt([0])(p, u); });
    expect([during, seen(t)]).toStrictEqual([[['Test Drake', 'Test Shy One']], []]);
  });
  it('a card searched for and revealed: known by the log, not by the hand', () => {
    const call = readCard('Test Call', 'Sorcery', '{G}', 'Search your library for a Dragon card, reveal it, put it into your hand, then shuffle.');
    const t = playTable({ hands: [[call], []], libraries: [[...woods, drake], woods] });
    const events = t.cast(0, 'Test Call', pick('Test Drake'));
    expect(events.some((e) => e.e.k === 'reveal' && e.e.to === 'all')).toBe(true);
    expect([t.sc.find('Test Drake').zone, seen(t)]).toStrictEqual(['hand', []]);
  });
  it('what the players show each other by hand stays shown, also after a cost showed it too', () => {
    const roar = readCard('Test Roar', 'Sorcery', '{G}', 'As an additional cost to cast this spell, reveal a Dragon card from your hand.\nYou gain 3 life.');
    const t = playTable({ players: 3, hands: [[roar, drake, shy], [], []], libraries });
    t.d.act(0, { t: 'fix', op: { op: 'reveal', objs: [t.sc.id('Test Drake')], to: [1] } });
    t.cast(0, 'Test Roar', pick('Test Drake'));
    expect([seen(t), seen(t, 2)]).toStrictEqual([['Test Drake'], []]);
    t.d.act(0, { t: 'fix', op: { op: 'reveal', objs: [t.sc.id('Test Shy One')], to: 'all' } });
    expect([seen(t), seen(t, 2)]).toStrictEqual([['Test Drake', 'Test Shy One'], ['Test Shy One']]);
  });
});

describe('haste from suspend lasts while its player controls the creature (CR 702.62a)', () => {
  it('and is not there again when they have it back', () => {
    const elder = readCard('Test Elder', 'Creature — Dragon', '{6}{R}', 'Suspend 1—{R}', '5/5');
    const lure = readCard('Test Lure', 'Sorcery', '{R}', 'Gain control of target creature until end of turn. Untap it.');
    const t = playTable({ hands: [[elder], [lure]], libraries });
    const at = chars(t.sc.state, t.sc.lib, t.sc.id('Test Elder')).abilities.findIndex((a) => a.ir.kind === 'activated' && a.ir.special?.k === 'suspend');
    t.activate(0, 'Test Elder', at);
    expect(t.sc.find('Test Elder').zone).toBe('exile');
    const haste = (): boolean => chars(t.sc.state, t.sc.lib, t.sc.id('Test Elder')).keywords.includes('haste');
    const until = (seat: number, step: string): void => { for (let i = 0; i < 300 && !(t.sc.state.turn.active === seat && t.sc.state.turn.step === step && t.sc.state.turn.priority === seat && !t.sc.state.pending); i++) { if (t.sc.state.pending) { const p = t.sc.state.pending.prompts[0]!; t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.default! }); } else t.d.pass(t.sc.state.turn.priority!); } };
    until(1, 'main1');
    until(0, 'main1');
    expect([t.sc.find('Test Elder').zone, haste()]).toStrictEqual(['battlefield', true]);
    until(1, 'main1');
    expect(haste()).toBe(true);
    t.d.act(1, { t: 'fix', op: { op: 'addMana', seat: 1, mana: ['R'] } });
    t.cast(1, 'Test Lure', aimAt(['Test Elder']));
    expect([t.sc.find('Test Elder').controller === 1 || chars(t.sc.state, t.sc.lib, t.sc.id('Test Elder')).controller === 1, haste()]).toStrictEqual([true, false]);
    until(0, 'main1');
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Elder')).controller, haste()]).toStrictEqual([0, false]);
  });
});
