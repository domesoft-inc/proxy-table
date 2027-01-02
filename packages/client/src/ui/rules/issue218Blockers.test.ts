// Choosing blockers: how hard each attacker hits, as the game counts it now, is read in the
// question, on the table and on the enlarged card.
import { describe, expect, it } from 'vitest';
import type { ObjectView } from '@proxytable/rules';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { fakeRules, fakeRulesLink, mountRulesView, obj, objRules, prompt, rulesPlayer, rulesUi, seatView } from '../../testing/rulesKit.js';
import { cardView, indexCard, lookup, useFakeDom } from '../../testing/tableKit.js';
import { ImageCache } from '../cardFace.js';
import { buildPreview } from '../hoverZoom.js';
import { ZoomPanel } from '../zoom.js';
import { standingLabels } from './cardRules.js';
import { RulesController } from './controller.js';
import { renderPrompt } from './promptPanel.js';

useFakeDom(true);

const raider = (id: string, pt: [number, number], at: number | string = 0, extra: Partial<NonNullable<ObjectView['rules']>> = {}, more: Partial<ObjectView> = {}): ObjectView =>
  obj(id, 'Grave Whisperer', { owner: 1, rules: objRules('Grave Whisperer', { pt, attacking: typeof at === 'number' ? { player: at } : { obj: at }, ...extra }), ...more });
const mine = obj('a1', 'Dawn Recruit', { rules: objRules('Dawn Recruit', { pt: [1, 4] }) });
const question = (canBlock: string[], maxBlocks = 1) => prompt({ k: 'blockers', options: canBlock.length > 0 ? [{ id: 'a1', canBlock, maxBlocks }] : [] }, { k: 'blockers', blocks: [] });

function panel(battlefield: ObjectView[], canBlock: string[], life = 12) {
  const f = fakeRules(seatView({ battlefield, players: [rulesPlayer(0, { life }), rulesPlayer(1)], myPrompt: question(canBlock) }));
  const ui = rulesUi(f.controller, { rerender: () => (root = draw()) });
  const draw = (): FakeElement => asFake(renderPrompt(ui, () => {})!);
  let root = draw();
  const chip = (text: string): FakeElement => root.find('chip ' + text, (el) => el.classList.contains('r-chip') && el.textContent === text);
  return { chip, total: () => root.elements().find((el) => el.classList.contains('r-incoming-total'))?.textContent };
}

describe('the question which creatures block', () => {
  it('names each attacker and blocker with its power and toughness now, and adds up what is not blocked', () => {
    const p = panel([mine, raider('b1', [5, 5]), raider('b2', [3, 1])], ['b1', 'b2']);
    expect(p.total()).toBe('Not blocked: 8 damage to you (12 life)');
    p.chip('Grave Whisperer 5/5').click();
    expect(p.total()).toBe('Not blocked: 3 damage to you (12 life)');
    p.chip('Grave Whisperer 5/5').click();
    expect(p.total()).toBe('Not blocked: 8 damage to you (12 life)');
  });

  it('counts double strike twice, a power below 0 as none, and every token of a stack but the one blocked', () => {
    const p = panel([mine, raider('b1', [2, 2], 0, { keywords: ['doubleStrike'] }), raider('b2', [-1, 3]), raider('b3', [1, 1], 0, {}, { many: 10 })], ['b3']);
    expect(p.total()).toBe('Not blocked: 14 damage to you (12 life)');
    p.chip('Grave Whisperer ×10 1/1').click();
    expect(p.total()).toBe('Not blocked: 13 damage to you (12 life)');
  });

  it('counts what an attacker assigns where that is not its power (CR 510.1a)', () => {
    const p = panel([mine, raider('b1', [1, 4], 0, { assigns: 4 }), raider('b2', [6, 6], 0, { assigns: 0 }), raider('b3', [2, 2])], ['b1']);
    expect(p.total()).toBe('Not blocked: 6 damage to you (12 life)');
  });

  it('leaves out what attacks another player or a planeswalker', () => {
    const walker = obj('w1', 'Quiet Sage', { rules: objRules('Quiet Sage', { types: ['planeswalker'], pt: null, basePt: null }) });
    expect(panel([mine, walker, raider('b1', [5, 5], 1), raider('b2', [3, 1], 'w1')], ['b2']).total()).toBeUndefined();
    expect(panel([mine, walker, raider('b1', [4, 4]), raider('b2', [3, 1], 'w1')], ['b2']).total()).toBe('Not blocked: 4 damage to you (12 life)');
  });

  it('says it also when nothing can block', () => {
    expect(panel([raider('b1', [5, 5])], []).total()).toBe('Not blocked: 5 damage to you (12 life)');
  });
});

describe('the attackers on the table while blockers are chosen', () => {
  it('are marked as coming at the viewer, and only for that question', () => {
    const walker = obj('w1', 'Quiet Sage', { rules: objRules('Quiet Sage', { types: ['planeswalker'], pt: null, basePt: null }) });
    const view = seatView({ battlefield: [mine, walker, raider('b1', [5, 5]), raider('b2', [3, 1], 'w1'), raider('b3', [2, 2], 1)], myPrompt: question(['b1']) });
    const t = mountRulesView(view);
    const marked = (): string[] => ['a1', 'w1', 'b1', 'b2', 'b3'].filter((id) => t.card(id).classList.contains('r-incoming'));
    expect(marked()).toEqual(['b1', 'b2']);
    t.arrive({ t: 'rulesView', view: { ...view, myPrompt: null, v: 6 }, v: 6 });
    expect(marked()).toEqual([]);
    t.close();
  });
});

describe('the enlarged card of a permanent', () => {
  const entry = indexCard('Grave Whisperer', 'Creature — Spirit', '{1}{B}', '', { pt: '2/2' });
  const index = lookup([entry]);
  const size = { width: 300, height: 420 };
  const big = (o: ObjectView, counters: Record<string, number> = {}): FakeElement => {
    const { controller } = fakeRules(seatView({ battlefield: [o] }));
    const ui = rulesUi(controller, { index, images: new ImageCache(async () => null) } as never);
    const card = cardView('Grave Whisperer', { iid: o.id, counters });
    return asFake(buildPreview(ui, card, size, standingLabels(ui, card, 'battlefield')));
  };
  const labels = (el: FakeElement): string[] => el.elements().filter((e) => e.classList.contains('hover-now')).flatMap((e) => e.elements().filter((x) => x.classList.contains('badge')).map((x) => x.textContent));

  it('says its power and toughness now, its damage and its counters', () => {
    expect(labels(big(raider('b1', [5, 5], 0, { damage: 3 }), { '+1/+1': 2, charge: 1 }))).toEqual(['5/5', '3 dmg', '+2/+2', '1 charge']);
  });

  it('is only the card when nothing differs from what is printed', () => {
    expect(big(raider('b1', [2, 2])).childNodes).toHaveLength(1);
  });

  it('tells nothing of a card that is not on the battlefield, or at a table without the rules', () => {
    const card = cardView('Grave Whisperer', { iid: 'b1', counters: { '+1/+1': 2 } });
    const { controller } = fakeRules(seatView({ battlefield: [raider('b1', [5, 5])] }));
    expect(standingLabels(rulesUi(controller, { index } as never), card, 'graveyard')).toEqual([]);
    expect(standingLabels({ index } as never, card, 'battlefield')).toEqual([]);
  });

  it('a token the database only has another of by that name: also where only the picture of that other one differs', () => {
    const made = { types: ['creature'], subtypes: ['Spirit'], supertypes: [], colors: [], pt: '4/4', text: [] };
    const token = (pt: [number, number]): ObjectView => raider('t1', pt, 0, { basePt: [4, 4], token: true }, { kind: 'token', def: { key: 'k', name: 'Grave Whisperer', face: 'front', made } } as never);
    const said = (pt: [number, number]): string[] => {
      const ui = rulesUi(new RulesController(fakeRulesLink(seatView({ battlefield: [token(pt)] })).link, { card: () => entry }), { index } as never);
      return standingLabels(ui, cardView('Grave Whisperer', { iid: 't1', token: true }), 'battlefield').map((b) => b.text);
    };
    expect([said([2, 2]), said([3, 3]), said([4, 4])]).toEqual([['2/2'], ['3/3'], ['4/4']]);
  });

  it('says large numbers in full in the Card tab, and follows a change the badge does not show', () => {
    const f = fakeRules(seatView({ battlefield: [raider('b1', [100001, 100001])] }));
    const ui = rulesUi(f.controller, { index, images: { peek: () => null, load: () => Promise.resolve(null), markBroken() {}, markLoaded() {} }, view: { seat: 0, hand: [], players: [] }, casts: new Map() } as never);
    const panel = new ZoomPanel(() => ui);
    const card = cardView('Grave Whisperer', { iid: 'b1', owner: 1 });
    const stats = (): string => asFake(panel.element).find('stats', (e) => e.classList.contains('zoom-stats')).textContent;
    panel.show(card, 'battlefield');
    expect(stats()).toBe('100001/100001 now (the card says 2/2)');
    f.receive({ t: 'rulesView', view: seatView({ battlefield: [raider('b1', [100002, 100002])], v: 6 }), v: 6 });
    panel.refresh(() => ({ card, zone: 'battlefield' }));
    expect(stats()).toBe('100002/100002 now (the card says 2/2)');
  });

  it('has its power and toughness now in the Card tab too, which follows a change', () => {
    const f = fakeRules(seatView({ battlefield: [raider('b1', [5, 5])] }));
    const ui = rulesUi(f.controller, { index, images: { peek: () => null, load: () => Promise.resolve(null), markBroken() {}, markLoaded() {} }, view: { seat: 0, hand: [], players: [] }, casts: new Map() } as never);
    const panel = new ZoomPanel(() => ui);
    const card = cardView('Grave Whisperer', { iid: 'b1', owner: 1 });
    const stats = (): string => asFake(panel.element).find('stats', (e) => e.classList.contains('zoom-stats')).textContent;
    panel.show(card, 'battlefield');
    expect(stats()).toBe('5/5 now (the card says 2/2)');
    f.receive({ t: 'rulesView', view: seatView({ battlefield: [raider('b1', [2, 2])], v: 6 }), v: 6 });
    panel.refresh(() => ({ card, zone: 'battlefield' }));
    expect(stats()).toBe('2/2');
  });
});
