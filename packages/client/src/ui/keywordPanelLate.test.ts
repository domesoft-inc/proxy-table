// The dictionary still on its way when the pointer has already left the card.
import { expect, it, vi } from 'vitest';
import type { FakeElement } from '../testing/fakeDom.js';
import { cardView, indexCard, lookup, useFakeDom } from '../testing/tableKit.js';
import { KeywordPanel, loadKeywordHelp } from './keywordPanel.js';
import type { Ui } from './uiTypes.js';

const gate = vi.hoisted(() => {
  let open = (): void => {};
  return { wait: new Promise<void>((done) => (open = done)), open: () => open() };
});
vi.mock('../keywordHelp/index.js', async (original) => {
  await gate.wait;
  return original();
});
useFakeDom();

it('draws what was asked for last, and nothing for a card that is no longer shown', async () => {
  const ui = { index: lookup([indexCard('Lantern Moth', 'Creature — Moth', '{U}', 'Flying')]) } as unknown as Pick<Ui, 'index'>;
  const show = (panel: KeywordPanel): void => panel.show(ui, cardView('Lantern Moth'), { left: 712, top: 146, width: 320, height: 448 }, { left: 600, top: 300, width: 100, height: 140 }, { width: 1600, height: 900 });
  const panels = (): number => (document.body as unknown as FakeElement).elements().filter((e) => e.classList.contains('kw-help')).length;
  const left = new KeywordPanel();
  show(left);
  left.hide();
  const kept = new KeywordPanel();
  show(kept);
  expect(panels()).toBe(0);
  gate.open();
  await loadKeywordHelp();
  expect(panels()).toBe(1);
  kept.hide();
  expect(panels()).toBe(0);
});
