// What the table says of a card: marks on exiled cards, what lies face down in a merged permanent,
// and "none" chosen in the fix tool.
import { describe, expect, it } from 'vitest';
import { asFake } from '../../testing/fakeDom.js';
import { fakeRulesLink, obj, objRules, seatView } from '../../testing/rulesKit.js';
import { cardView, indexCard, lookup, useFakeDom } from '../../testing/tableKit.js';
import type { Ui } from '../uiTypes.js';
import { ZoomPanel } from '../zoom.js';
import { rulesBadges } from './cardRules.js';
import { RulesController } from './controller.js';
import { buildFixOp } from './fixOps.js';

useFakeDom(true);

const face = (iid: string) => ({ iid, ref: null, owner: 0, tapped: false, faceDown: false, counters: {}, token: false, commander: false });
const control = (view: Parameters<typeof seatView>[0]) => new RulesController(fakeRulesLink(seatView(view)).link, { card: () => undefined });
const titles = (rules: RulesController, id: string, zone: 'exile' | 'battlefield', cls: string): string[] =>
  rulesBadges(rules, face(id), zone).filter((b) => b.className.includes(cls)).map((b) => b.title);

describe('the mark on a card in exile', () => {
  it('says what it does there: haunting when the creature dies, encoded when it deals combat damage', () => {
    const marked = (mark: string) => titles(control({ exile: [obj('x', 'Test Code', { zone: 'exile', rules: objRules('Test Code', { marks: [mark] }) })] }), 'x', 'exile', 'r-mark')[0];
    expect(marked('haunting Test Ox')).toContain('when that creature dies');
    expect(marked('encoded on Test Spy')).toContain('combat damage to a player');
    expect(marked('encoded on Test Spy')).not.toContain('dies');
  });
});

describe('a card that lies face down in a merged permanent', () => {
  const view = (down: boolean, whole = false) => ({
    battlefield: [obj('m', 'Test Boar', { faceDown: whole, rules: objRules('Test Boar'), under: [{ key: '0/test morph', name: 'Test Morph', face: 'front' as const, ...(down ? { faceDown: true as const } : {}) }] })],
  });
  const zoomed = (rules: RulesController): string => {
    const index = lookup([indexCard('Test Boar', 'Creature — Boar', '{1}', 'Vigilance'), indexCard('Test Morph', 'Creature — Beast', '{1}', 'Trample')]);
    const ui = { index, images: { peek: () => null, load: () => Promise.resolve(null), markBroken: () => {}, markLoaded: () => {} }, view: { seat: 0, hand: [] }, casts: new Map(), send: () => {}, rules };
    const panel = new ZoomPanel(() => ui as unknown as Ui);
    panel.show({ ...cardView('Test Boar'), iid: 'm' }, 'battlefield');
    return asFake(panel.element).textContent;
  };
  it('gives it no abilities, and neither the tag nor the large card says it does (CR 708.2a)', () => {
    expect(titles(control(view(false)), 'm', 'battlefield', 'r-merged')[0]).toContain('abilities of all');
    expect(titles(control(view(true)), 'm', 'battlefield', 'r-merged')[0]).toContain('no abilities');
    expect(titles(control(view(false, true)), 'm', 'battlefield', 'r-merged')[0]).toContain('no abilities');
    expect(zoomed(control(view(false)))).toContain('Trample');
    expect(zoomed(control(view(true)))).toContain('Merged with Test Morph, face down');
    expect(zoomed(control(view(true)))).not.toContain('Trample');
  });
});

describe('"none" in the fix tool', () => {
  it('stays none where the form opens with something else', () => {
    expect(buildFixOp('dayNight', { is: null }, 0)).toStrictEqual({ op: 'dayNight', is: null });
    expect(buildFixOp('dayNight', {}, 0)).toStrictEqual({ op: 'dayNight', is: 'day' });
  });
});
