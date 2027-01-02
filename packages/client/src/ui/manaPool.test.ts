// Mana on the seat plates: what floats in the pool and what untapped cards can still make are two
// displays that are never added together.
import { afterEach, describe, expect, it } from 'vitest';
import { mountRulesView, obj, objRules, rulesPlayer, seatView } from '../testing/rulesKit.js';
import { mountTable } from '../testing/mountKit.js';
import { byClass, useFakeDom } from '../testing/tableKit.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { poolCounts, poolTitle, type PoolMana } from './manaPool.js';

useFakeDom();

const tables: { close(): void }[] = [];
const open = (view: ReturnType<typeof seatView>) => {
  const t = mountRulesView(view);
  tables.push(t);
  return t;
};
afterEach(() => {
  for (const t of tables.splice(0)) t.close();
});

const m = (type: string, extra: Partial<PoolMana> = {}): PoolMana => ({ type, snow: false, restricted: false, ...extra });
const pool = (...units: PoolMana[]) => ({ pool: units as never });
const forest = (id: string, tapped = false) => obj(id, 'Forest', { tapped, rules: objRules('Forest', { types: ['land'], pt: null, basePt: null }) });
const plate = (root: FakeElement): FakeElement => root.find('own plate', (el) => el.classList.contains('me-panel'));
const row = (root: FakeElement, cls: string): FakeElement => plate(root).find(cls, (el) => el.classList.contains(cls));

describe('mana on the own plate in a rules game', () => {
  it('shows floating mana by color, apart from what untapped lands can make', () => {
    const t = open(seatView({ battlefield: [forest('l1'), forest('l2'), forest('l3', true)], players: [rulesPlayer(0, pool(m('G'), m('U'), m('G'))), rulesPlayer(1)] }));
    expect(row(t.root, 'mana-pool').textContent).toBe('FloatingU1G2');
    expect(row(t.root, 'mana-bank').textContent).toBe('Can make2G2');
    expect(row(t.root, 'mana-pool').getAttribute('aria-label')).toContain('1 blue, 2 green');
  });

  it('keeps its place with "none" when nothing floats, and follows the pool', () => {
    const view = seatView({ battlefield: [forest('l1')] });
    const t = open(view);
    const shown = row(t.root, 'mana-pool');
    expect(shown.hidden).toBe(false);
    expect(shown.classList.contains('empty')).toBe(true);
    expect(shown.textContent).toBe('Floatingnone');
    // The land is tapped: its mana moves from one display to the other.
    t.arrive({ t: 'rulesView', view: { ...view, v: 6, battlefield: [forest('l1', true)], players: [rulesPlayer(0, pool(m('G'))), rulesPlayer(1)] }, v: 6 });
    expect(shown.textContent).toBe('FloatingG1');
    expect(shown.classList.contains('empty')).toBe(false);
    expect(row(t.root, 'mana-bank').textContent).toBe('Can make0');
  });

  it('writes a count, not a symbol for each mana, on the plate and in the dock', () => {
    const t = open(seatView({ players: [rulesPlayer(0, pool(...Array.from({ length: 700 }, () => m('R')))), rulesPlayer(1)] }));
    expect(row(t.root, 'mana-pool').textContent).toBe('FloatingR700');
    expect(t.dock().find('pool', (el) => el.classList.contains('r-pool')).textContent).toBe('Floating R700');
  });
});

describe('mana on an opponent plate', () => {
  it('shows their floating mana only when they have any', () => {
    const view = seatView();
    const t = open(view);
    const theirs = () => t.seat(1).elements().filter((el) => el.classList.contains('r-pool')).map((el) => el.textContent);
    expect(theirs()).toEqual([]);
    t.arrive({ t: 'rulesView', view: { ...view, v: 6, players: [rulesPlayer(0), rulesPlayer(1, pool(m('C'), m('B'), m('C')))] }, v: 6 });
    expect(theirs()).toEqual(['FloatingB1C2']);
    t.arrive({ t: 'rulesView', view: { ...view, v: 7 }, v: 7 });
    expect(theirs()).toEqual([]);
  });
});

describe('mana at the free table', () => {
  it('has no pool: only what untapped cards can make', () => {
    const t = mountTable();
    expect(row(t.root, 'mana-pool').hidden).toBe(true);
    expect(byClass(t.root, 'mana-bank-label').textContent).toBe('Can make');
  });
});

describe('the tooltip of floating mana', () => {
  it('counts by color and names snow and restricted mana', () => {
    const units = [m('G', { snow: true }), m('C', { restricted: true }), m('G')];
    expect(poolCounts(units)).toEqual({ G: 2, C: 1 });
    const title = poolTitle(units);
    expect(title).toContain('2 green, 1 colorless');
    expect(title).toContain('1 of it can only be spent on certain things');
    expect(title).toContain('1 of it is snow mana');
    expect(poolTitle([m('G')])).not.toMatch(/snow|certain things/);
  });
});
