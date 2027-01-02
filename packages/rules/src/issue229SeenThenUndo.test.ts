// An action after which somebody may look at a hidden card cannot be undone, though no event shows the card (CR 708.5, 401.5, 402.3).
import { expect, it } from 'vitest';
import { aimAt, playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, creature, token } from './testing/scenario.js';
import type { Seat } from './state.js';
import { viewFor } from './view.js';

const woods = Array.from({ length: 5 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const steal = readCard('Test Steal', 'Sorcery', '{0}', 'Gain control of target creature.');
const give = readCard('Test Gift', 'Sorcery', '{0}', 'Target opponent gains control of target creature you control.');
const whale = creature('Test Whale', '{5}', 6, 6);
const table = (hand: ReturnType<typeof readCard>[], mine: ReturnType<typeof creature>[] = [], theirs: ReturnType<typeof creature>[] = []): PlayTable =>
  playTable({ hands: [hand, [creature('Test Secret', '{1}', 1, 1)]], battlefield: [mine, theirs], libraries: [woods, woods] });
const knows = (t: PlayTable, seat: Seat, name: string): boolean => JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat)).includes(name);
/** Casts it and passes until it has resolved; whether the last of those actions was final. */
function resolved(t: PlayTable, name: string, ...aims: (string | Seat)[][]): boolean {
  t.d.act(0, { t: 'cast', obj: t.sc.id(name), face: 'front' });
  let last = false;
  for (let k = 0; k < 20 && (t.sc.state.zones.stack.length > 0 || t.sc.state.pending || t.sc.state.casting); k++) {
    const p = t.sc.state.pending?.prompts[0];
    last = p ? t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: aimAt(...aims)(p, t) ?? p.default }).final : t.d.pass(t.sc.state.turn.priority!).final;
  }
  return last;
}

it('a face-down permanent taken from another player was seen: final; one that is face up was known', () => {
  const t = table([steal], [], [whale]);
  t.sc.find('Test Whale').status.faceDown = true;
  expect(knows(t, 0, 'Test Whale')).toBe(false);
  expect([resolved(t, 'Test Steal', ['Test Whale']), knows(t, 0, 'Test Whale')]).toStrictEqual([true, true]);
  const u = table([steal], [], [whale]);
  expect(resolved(u, 'Test Steal', ['Test Whale'])).toBe(false);
});

it('so was a stack of face-down tokens, one of which is taken', () => {
  const t = table([steal], [], [token('Test Imp', 1, 1)]);
  Object.assign(t.sc.find('Test Imp'), { many: 3 }).status.faceDown = true;
  expect(resolved(t, 'Test Steal', ['Test Imp'])).toBe(true);
});

it('a fix that gives control of it is final too, and is still taken during a cast', () => {
  const t = table([steal], [], [whale, creature('Test Elf', '{G}', 1, 1)]);
  t.sc.find('Test Whale').status.faceDown = true;
  t.d.act(0, { t: 'cast', obj: t.sc.id('Test Steal'), face: 'front' });
  const fix = { t: 'fix', op: { op: 'control', obj: t.sc.id('Test Whale'), to: 0, until: 'permanent' } } as const;
  expect(t.sc.state.casting).not.toBeNull();
  expect(t.d.act(1, fix).final).toBe(true);
});

it('so is giving away one of their own', () => {
  const t = table([give], [whale]);
  t.sc.find('Test Whale').status.faceDown = true;
  expect([resolved(t, 'Test Gift', [1], ['Test Whale']), knows(t, 1, 'Test Whale')]).toStrictEqual([true, true]);
});

it('so is a rule that shows a library\'s top card or the hands of others, but not casting a card the others did not know', () => {
  const eye = readCard('Test Eye', 'Artifact', '{0}', 'You may look at the top card of your library any time.');
  const glass = readCard('Test Glass', 'Artifact', '{0}', 'Your opponents play with their hands revealed.');
  const plain = readCard('Test Plain', 'Artifact', '{0}', 'You have no maximum hand size.');
  expect([eye, glass, plain].map((c) => resolved(table([c]), c.card.name))).toStrictEqual([true, true, false]);
});
