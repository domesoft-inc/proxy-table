// The loop shortcut on the screen: the chip for the player whose loop it is, and the question the others get.
import type { SeatView } from '@proxytable/rules';
import { afterEach, describe, expect, it } from 'vitest';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { fakeRules, mountRulesView, prompt, seatView } from '../../testing/rulesKit.js';
import { fireOnDocument, useFakeDom } from '../../testing/tableKit.js';
import { escapeLayerOpen } from '../escape.js';
import { LoopOfferChip, typedTimes } from './loopOffer.js';

useFakeDom();
const tables: { close(): void }[] = [];
const chips: LoopOfferChip[] = [];
afterEach(() => {
  tables.splice(0).forEach((t) => t.close());
  chips.splice(0).forEach((c) => c.destroy());
});

const LOOP = { id: 'abc', steps: ['Seat 1 activates Candle Mite.'], changes: ['Seat 1 gains 1 life'], max: 500 };
const names = { players: ['Ann', 'Bob'], objects: new Map(), stack: [] };
const at = (over: Partial<SeatView> = {}): SeatView => seatView({ v: 5, loop: LOOP, ...over });
const press = (el: FakeElement, label: string): void => el.button(label).click();

function chip() {
  const f = fakeRules(at());
  const c = new LoopOfferChip(() => f.controller);
  chips.push(c);
  c.update(at(), names);
  return { f, c, el: asFake(c.element) };
}

describe('the offer to repeat a loop', () => {
  it('pops up by itself with the loop, in the players\' names, and sends the number typed', () => {
    const { f, el } = chip();
    expect(el.hidden).toBe(false);
    expect(el.textContent).toContain('Infinite loop detected');
    expect(el.textContent).toContain('Would you like to repeat this loop?');
    expect(el.textContent).toContain('Ann activates Candle Mite.');
    expect(el.textContent).toContain('Each time: Ann gains 1 life.');
    const input = el.find('the number', (x) => x.tagName.toLowerCase() === 'input');
    for (const bad of ['', '0', '501', '-3', 'many']) {
      input.value = bad;
      press(el, 'Repeat it');
    }
    expect(f.sent).toEqual([]);
    expect(el.textContent).toContain('Type a whole number from 1 to 500.');
    input.value = '40';
    press(el, 'Repeat it');
    expect(f.sent).toEqual([{ t: 'rules', action: { t: 'loop', id: 'abc', times: 40 }, v: 5 }]);
  });

  it('folds to a chip that opens it again, and stays folded for that loop', () => {
    const { c, el } = chip();
    press(el, 'Not now');
    expect(el.textContent).not.toContain('Infinite loop detected');
    // The offer goes and comes back as others get to act.
    c.update(seatView({ v: 6 }), names);
    c.update(at({ v: 7 }), names);
    expect(el.textContent).not.toContain('Infinite loop detected');
    press(el, 'Repeat this loop…');
    expect(el.textContent).toContain('Infinite loop detected');
  });

  it('folds on Escape, and lets go of the key once it is folded or gone', () => {
    const { c, el } = chip();
    expect(escapeLayerOpen()).toBe(true);
    fireOnDocument('keydown', { key: 'Escape', defaultPrevented: false, target: document.body, preventDefault: () => {} });
    expect(el.textContent).not.toContain('Infinite loop detected');
    expect(escapeLayerOpen()).toBe(false);
    press(el, 'Repeat this loop…');
    expect(escapeLayerOpen()).toBe(true);
    c.destroy();
    expect(escapeLayerOpen()).toBe(false);
  });

  it('takes a number with commas or spaces', () => {
    expect(['1,000,000', '9 007', '12', '1.5', ''].map(typedTimes)).toEqual([1_000_000, 9007, 12, null, null]);
  });

  it('once put away stays away for that loop until the next turn', () => {
    const { c, el } = chip();
    press(el, 'Not now');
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

  it('asks about a draw in words of its own', () => {
    const body = { k: 'yesNo' as const, text: 'x', pick: true as const, loop: { by: 1, times: 0, steps: LOOP.steps, changes: [], draw: true as const } };
    const t = mountRulesView(seatView({ myPrompt: prompt(body, { k: 'yesNo', yes: true }) }));
    tables.push(t);
    const box = t.dock().find('the question', (x) => x.classList.contains('r-prompt-box'));
    expect(box.textContent).toContain('It is a draw unless somebody can stop it');
    expect(box.button('Agree to a draw')).toBeDefined();
    expect(box.button('I can stop it now')).toBeDefined();
    // (No number where it cannot be repeated.)
    expect(box.elements().some((x) => x.tagName.toLowerCase() === 'input')).toBe(false);
  });

  it('says why it asks about a draw again, and only then', () => {
    for (const again of [false, true]) {
      const body = { k: 'yesNo' as const, text: 'x', pick: true as const, loop: { by: 1, times: 0, steps: LOOP.steps, changes: [], draw: true as const, ...(again ? { again: true as const } : {}) } };
      const t = mountRulesView(seatView({ myPrompt: prompt(body, { k: 'yesNo', yes: true }) }));
      expect(t.dock().textContent.includes('Nobody stopped the loop for three rounds')).toBe(again);
      t.close();
    }
  });

  it('lets the one who can stop a loop that never ends say how often it runs first', () => {
    const body = { k: 'yesNo' as const, text: 'x', pick: true as const, loop: { by: 0, times: 500, steps: LOOP.steps, changes: [], draw: true as const } };
    const t = mountRulesView(seatView({ myPrompt: prompt(body, { k: 'yesNo', yes: true }) }));
    tables.push(t);
    const box = t.dock().find('the question', (x) => x.classList.contains('r-prompt-box'));
    const input = box.find('the number', (x) => x.tagName.toLowerCase() === 'input');
    input.value = '501';
    press(box, 'I stop it after that');
    expect(t.sent).toEqual([]);
    input.value = '500';
    press(box, 'I stop it after that');
    expect(t.sent.at(-1)).toMatchObject({ action: { t: 'answer', answer: { k: 'yesNo', yes: false, after: 500 } } });
  });

  it('is not there without a loop', () => {
    const { c, el } = chip();
    c.update(seatView({ v: 6 }), names);
    expect(el.hidden).toBe(true);
  });

  it('asks the others to let it run or to respond, with no one-key answer', () => {
    const body = { k: 'yesNo' as const, text: 'A loop', pick: true as const, loop: { by: 1, times: 40, steps: LOOP.steps, changes: LOOP.changes } };
    const view = seatView({ myPrompt: prompt(body, { k: 'yesNo', yes: true }) });
    const t = mountRulesView(view);
    tables.push(t);
    const box = t.dock().find('the question', (x) => x.classList.contains('r-prompt-box'));
    expect(box.textContent).toContain('has an infinite loop and wants to repeat this loop 40 times');
    expect(box.button('Let it run')).toBeDefined();
    expect(box.button('Respond now')).toBeDefined();
    expect(fakeRules(view).controller.primaryAction()).toBeNull();
  });

  it('lets the others say after how many times they respond, fewer than were asked for', () => {
    const ask = (times: number) => {
      const body = { k: 'yesNo' as const, text: 'A loop', pick: true as const, loop: { by: 1, times, steps: LOOP.steps, changes: LOOP.changes } };
      const t = mountRulesView(seatView({ myPrompt: prompt(body, { k: 'yesNo', yes: true }) }));
      tables.push(t);
      return { t, box: () => t.dock().find('the question', (x) => x.classList.contains('r-prompt-box')) };
    };
    const { t, box } = ask(40);
    const input = () => box().find('the number', (x) => x.tagName.toLowerCase() === 'input');
    for (const bad of ['', '0', '40', 'some']) {
      input().value = bad;
      press(box(), 'Respond after that');
    }
    expect(t.sent).toEqual([]);
    expect(box().textContent).toContain('Type a whole number from 1 to 39.');
    input().value = '10';
    press(box(), 'Respond after that');
    expect(t.sent.at(-1)).toMatchObject({ action: { t: 'answer', answer: { k: 'yesNo', yes: false, after: 10 } } });
    // Once is all or nothing.
    expect(ask(1).box().elements().some((x) => x.tagName.toLowerCase() === 'input')).toBe(false);
  });
});
