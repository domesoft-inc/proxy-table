// The server sends the whole view after every action. Drawing one that says almost the same as the
// last must make almost nothing: what is thrown away on each of hundreds of views is what piles up.
import { describe, expect, it, vi } from 'vitest';
import { asFake, FakeElement } from '../../testing/fakeDom.js';
import { fakeRules, mountRulesView, obj, objRules, prompt, seatView } from '../../testing/rulesKit.js';
import type { Prompt } from '@proxytable/rules';
import type { RulesIn } from '../../net/rulesTypes.js';
import { indexCard, lookup, makeView, playerSummary, useFakeDom } from '../../testing/tableKit.js';
import { ChatPanel } from '../chat.js';
import type { Ui } from '../uiTypes.js';

useFakeDom(true);

/** How many elements are made while `run` runs. */
function made(run: () => void): number {
  const real = document.createElement;
  let count = 0;
  document.createElement = ((tag: string) => (count++, new FakeElement(tag))) as unknown as typeof document.createElement;
  try {
    run();
  } finally {
    document.createElement = real;
  }
  return count;
}

describe('a table drawn again with little changed', () => {
  it('makes labels only for the cards that say something new', () => {
    const field = (damaged: string | null) =>
      Array.from({ length: 12 }, (_, i) => obj('c' + i, 'Creature ' + i, { owner: i % 2, rules: objRules('Creature ' + i, { sick: true, damage: 'c' + i === damaged ? 1 : 0 }) }));
    const t = mountRulesView(seatView({ battlefield: field(null) }));
    const labels = () => t.root.elements().filter((e) => e.classList.contains('badge'));
    const before = labels();
    expect(before.length).toBeGreaterThanOrEqual(24);
    // What is drawn each time (parts of the seat plates and the bar), measured with no card in play.
    const bare = mountRulesView(seatView());
    const always = made(() => bare.draw());
    bare.close();
    const same = made(() => {
      for (let i = 0; i < 20; i++) t.arrive({ t: 'rulesView', view: seatView({ battlefield: field(null) }) } as RulesIn);
    });
    expect(labels().every((el, i) => el === before[i])).toBe(true);
    expect(same).toBeLessThanOrEqual(always * 20);
    // One creature is dealt damage: one label more.
    const one = made(() => t.arrive({ t: 'rulesView', view: seatView({ battlefield: field('c3') }) } as RulesIn));
    expect(labels()).toHaveLength(before.length + 1);
    expect(one).toBeLessThanOrEqual(always + 1);
    t.close();
  });
});

describe('the prompt being answered', () => {
  it('is compared with the last one once a view, however often it is asked for', () => {
    const view = seatView({});
    const { controller } = fakeRules(view);
    const ask = () => prompt({ k: 'choosePlayer', options: [0, 1] } as Prompt['body'], { t: 'pass' } as unknown as Prompt['default']);
    Object.assign(view, { myPrompt: ask() });
    const first = controller.draft;
    const written = vi.spyOn(JSON, 'stringify');
    const same = Array.from({ length: 100 }, () => controller.draft);
    expect(written).toHaveBeenCalledTimes(0);
    // The same question in a new view: compared once, and what was picked is kept.
    Object.assign(view, { myPrompt: ask() });
    same.push(...Array.from({ length: 100 }, () => controller.draft));
    expect(written).toHaveBeenCalledTimes(2);
    written.mockRestore();
    expect(same.every((d) => d === first)).toBe(true);
  });
});

describe('the full log of a rules game', () => {
  const steps = ['untap step', 'upkeep', 'draw step', 'first main phase', 'end step'];
  const all = Array.from({ length: 300 }, (_, i) => {
    const turn = Math.floor(i / 10) + 1;
    return i % 2 === 0 ? `Turn ${turn} (Ann): ${steps[(i % 10) / 2]}.` : `Ann draws card ${i}.`;
  });

  it('draws the new lines only, as the oldest turn loses its first', () => {
    const view = makeView({ seat: 0, players: [playerSummary(0, {}, { name: 'Ann' })] });
    Object.assign(view.settings, { mode: 'rules' });
    const ui = { view, index: lookup([indexCard('Test Bear', 'Creature', '', '')]), send: () => {} } as unknown as Ui;
    const chat = new ChatPanel(() => ui);
    view.log = all.slice(0, 100);
    chat.render();
    const texts = () => asFake(chat.element).elements().filter((e) => e.classList.contains('log-line')).map((e) => e.textContent);
    const count = made(() => {
      for (let at = 1; at <= 100; at++) {
        view.log = all.slice(at, at + 100);
        chat.render();
      }
    });
    // A hundred lines and ten headings.
    expect(count).toBeLessThanOrEqual(115);
    // And it reads as one drawn from nothing.
    const kept = texts();
    const fresh = new ChatPanel(() => ui);
    fresh.render();
    expect(kept).toEqual(asFake(fresh.element).elements().filter((e) => e.classList.contains('log-line')).map((e) => e.textContent));
  });
});
