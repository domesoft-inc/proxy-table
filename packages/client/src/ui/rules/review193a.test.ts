// "X can't be 0": the panel does not offer an X the engine would refuse (PromptBody x.min).
import { expect, it } from 'vitest';
import { asFake } from '../../testing/fakeDom.js';
import { fakeRules, prompt, rulesUi, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { renderPrompt } from './promptPanel.js';

useFakeDom();

it.each([[{ k: 'x' as const, max: 5, min: 1 }, false, '1'], [{ k: 'x' as const, max: 5 }, true, '0']])('X goes no lower than %o says', (body, zero, least) => {
  const f = fakeRules(seatView({ myPrompt: prompt(body, { k: 'x', x: 1 }) }));
  let root = asFake(renderPrompt(ui(), () => {})!);
  function ui() { return rulesUi(f.controller, { rerender: () => { root = asFake(renderPrompt(drawn, () => {})!); } }); }
  const drawn = ui();
  root = asFake(renderPrompt(drawn, () => {})!);
  const field = () => root.elements().find((el) => el.tagName === 'input')!;
  root.elements().find((el) => el.title === 'One less')!.click();
  expect(field().value).toBe(least);
  field().value = '0';
  field().dispatch('input');
  f.controller.primary(null);
  expect(f.sent.some((m) => JSON.stringify(m).includes('"x":0'))).toBe(zero);
});
