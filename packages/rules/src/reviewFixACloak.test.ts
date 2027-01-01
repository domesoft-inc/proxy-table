// A face-down permanent that cannot be turned up is shown to all (CR 701.40g): what was shown cannot be taken back.
import { expect, it } from 'vitest';
import { apply } from './engine.js';
import { playTable, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { viewFor } from './view.js';

it('the action that shows it is final, and the card stays face down', () => {
  const wood = Array.from({ length: 6 }, (_x, i) => basic('Forest', 'W' + i));
  const t = playTable({
    hands: [[readCard('Test Hoax', 'Sorcery', '{0}', 'Manifest the top card of your library.'), readCard('Test Unveil', 'Instant', '{0}', 'Turn target face-down creature face up.')]],
    libraries: [[readCard('Test Song', 'Instant', '{0}', 'You gain 1 life.'), ...wood], wood],
  });
  t.cast(0, 'Test Hoax');
  t.put(0, 'Test Unveil');
  const last = () => apply(t.sc.state, t.sc.lib, t.sc.state.turn.priority!, { t: 'pass' }, t.sc.state.v);
  const first = last();
  if (!first.ok) throw new Error(first.reason);
  t.sc.state = first.state;
  const r = last();
  if (!r.ok) throw new Error(r.reason);
  expect([first.final, r.final]).toStrictEqual([false, true]);
  expect(r.events.some(({ e }) => e.k === 'note' && e.text.includes('Test Song'))).toBe(true);
  expect(viewFor(r.state, t.sc.lib, 1).battlefield.map((o) => [o.faceDown, o.def?.name ?? null])).toStrictEqual([[true, null]]);
});
