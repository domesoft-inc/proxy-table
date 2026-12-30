import { expect, it } from 'vitest';
import { settled } from './settle.js';

it('waits for an edit made while the retry was running', async () => {
  const pending: { done: () => void; fail: () => void }[] = [];
  let last: Promise<void>;
  let unsaved = true;
  let went = false;
  const save = (): Promise<void> => (last = new Promise<void>((done, fail) => pending.push({ done, fail })));
  void save().catch(() => {});
  settled({ unsaved: () => unsaved, last: () => last, retry: save, saved: () => (unsaved = false), ask: () => {} }, () => (went = true));
  const tick = (): Promise<void> => new Promise((r) => queueMicrotask(() => queueMicrotask(r)));
  pending[0]!.fail();
  await tick();
  void save().catch(() => {});
  pending[1]!.done();
  await tick();
  expect(went).toBe(false);
  pending[2]!.done();
  unsaved = false;
  await tick();
  expect(went).toBe(true);
});
