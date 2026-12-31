// The loop shortcut on the screen: the chip for the player whose loop it is, and the question the others get.
import type { SeatView } from '@proxytable/rules';
import { afterEach, describe, expect, it } from 'vitest';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { fakeRules, mountRulesView, prompt, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { LoopOfferChip } from './loopOffer.js';

useFakeDom();
const tables: { close(): void }[] = [];
afterEach(() => tables.splice(0).forEach((t) => t.close()));

const LOOP = { id: 'abc', steps: ['Seat 1 activates Candle Mite.'], changes: ['Seat 1 gains 1 life'], max: 500 };
const names = { players: ['Ann', 'Bob'], objects: new Map(), stack: [] };
const at = (over: Partial<SeatView> = {}): SeatView => seatView({ v: 5, loop: LOOP, ...over });
const press = (el: FakeElement, label: string): void => el.button(label).click();

function chip() {
  const f = fakeRules(at());
  const c = new LoopOfferChip(() => f.controller);
  c.update(at(), names);
  return { f, c, el: asFake(c.element) };
}

describe('the offer to repeat a loop', () => {
  it('is a chip that opens to the loop, in the players\' names, and sends the number typed', () => {
    const { f, el } = chip();
    expect(el.hidden).toBe(false);
    press(el, 'Repeat this loop…');
    expect(el.textContent).toContain('Ann activates Candle Mite.');
    expect(el.textContent).toContain('Each time: Ann gains 1 life.');
    const input = el.find('the number', (x) => x.tagName.toLowerCase() === 'input');
    input.value = '501';
    press(el, 'Repeat it');
    expect(f.sent).toEqual([]);
    input.value = '40';
    press(el, 'Repeat it');
    expect(f.sent).toEqual([{ t: 'rules', action: { t: 'loop', id: 'abc', times: 40 }, v: 5 }]);
  });

  it('once put away stays away for that loop until the next turn', () => {
    const { c, el } = chip();
    press(el, '×');
    expect(el.hidden).toBe(true);
    c.update(at({ v: 6 }), names);
    expect(el.hidden).toBe(true);
    c.update(at({ loop: { ...LOOP, id: 'other' } }), names);
    expect(el.hidden).toBe(false);
    const view = at();
    c.update({ ...view, turn: { ...view.turn, number: view.turn.number + 1 } }, names);
    expect(el.hidden).toBe(false);
  });

  it('is not there without a loop', () => {
    const { c, el } = chip();
    c.update(seatView({ v: 6 }), names);
    expect(el.hidden).toBe(true);
  });

  it('asks the others to let it run or to respond, with no number and no one-key answer', () => {
    const body = { k: 'yesNo' as const, text: 'A loop', pick: true as const, loop: { by: 1, times: 40, steps: LOOP.steps, changes: LOOP.changes } };
    const view = seatView({ myPrompt: prompt(body, { k: 'yesNo', yes: true }) });
    const t = mountRulesView(view);
    tables.push(t);
    const box = t.dock().find('the question', (x) => x.classList.contains('r-prompt-box'));
    expect(box.textContent).toContain('wants to repeat this loop 40 times');
    expect(box.button('Let it run')).toBeDefined();
    expect(box.button('Respond')).toBeDefined();
    expect(box.elements().some((x) => x.tagName.toLowerCase() === 'input')).toBe(false);
    expect(fakeRules(view).controller.primaryAction()).toBeNull();
  });
});
