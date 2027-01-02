// A state update arrives between a player's clicks (their own earlier ones, or anyone's move). The
// controls must stay the same elements, in place, or a click that has started is lost. These draw
// the real table from the real game state, on the fake DOM.
import { expect, describe, it, vi } from 'vitest';
import { DEMO_SEAT } from '../demo/demoGame.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { mountTable } from '../testing/mountKit.js';
import { byClass, fireOnDocument, useFakeDom } from '../testing/tableKit.js';

useFakeDom(true);

/** Holds on to these controls and checks later that none of them ever left the page. */
function watch(root: FakeElement, controls: Record<string, FakeElement>) {
  const before = new Map(Object.entries(controls).map(([name, el]) => [name, el.disturbances]));
  return (): void => {
    for (const [name, el] of Object.entries(controls)) {
      expect(root.contains(el), `${name} is still on the page`).toBe(true);
      expect(el.disturbances, `${name} was never taken out`).toBe(before.get(name));
    }
  };
}

describe('table controls under state updates', () => {
  it('counts seven fast clicks on the life button, each with an update behind it', () => {
    const t = mountTable();
    const lose = t.root.byTitle('Lose 1 life (Shift: 5)');
    const unmoved = watch(t.root, { lose, gain: t.root.byTitle('Gain 1 life (Shift: 5)') });
    const start = t.me().life;
    for (let i = 0; i < 7; i++) {
      unmoved();
      lose.click();
      t.echo();
    }
    expect(t.me().life).toBe(start - 7);
    expect(byClass(t.root, 'life-val').textContent).toBe(String(start - 7));
    lose.click({ shiftKey: true });
    expect(t.last()).toEqual({ t: 'life', delta: -5 });
  });

  it('keeps the counter buttons, their numbers following the game', () => {
    const t = mountTable();
    const add = t.root.byTitle('Add a energy counter');
    const unmoved = watch(t.root, {
      add,
      remove: t.root.byTitle('Remove a energy counter'),
      commander: t.root.byTitle('Add a cmdr Birch counter'),
      more: t.root.button('+ Counter'),
    });
    add.click();
    t.echo();
    add.click();
    t.echo();
    t.happen(DEMO_SEAT, { t: 'counter', iid: null, kind: 'poison', delta: 1 }); // a new row appears
    unmoved();
    const panel = byClass(t.root, 'p-counters');
    expect(panel.textContent).toContain('energy−4+');
    expect(panel.textContent).toContain('poison−1+');
    t.happen(DEMO_SEAT, { t: 'counter', iid: null, kind: 'energy', delta: -4 }); // back to nothing: the row goes
    expect(panel.textContent).not.toContain('energy');

    t.root.button('+ Counter').click({ clientX: 1, clientY: 1 });
    const menu = byClass(document.body as unknown as FakeElement, 'menu');
    expect(menu.textContent).toContain('poison−1+');
  });

  it('closes a menu on a press outside it, or on Escape, but not on the press that opened it', () => {
    const t = mountTable();
    const open = (): FakeElement => {
      t.root.button('+ Counter').click({ clientX: 1, clientY: 1 });
      return byClass(document.body as unknown as FakeElement, 'menu');
    };
    const menu = open();
    fireOnDocument('mousedown', { target: t.root }); // not yet listening: the opening click is still going
    expect(menu.isConnected).toBe(true);
    vi.advanceTimersByTime(0);
    fireOnDocument('mousedown', { target: menu });
    expect(menu.isConnected).toBe(true);
    fireOnDocument('mousedown', { target: t.root });
    expect(menu.isConnected).toBe(false);
    const again = open();
    fireOnDocument('keydown', { key: 'Escape' });
    expect(again.isConnected).toBe(false);
  });

  it('keeps the turn bar, which follows whose turn it is', () => {
    const t = mountTable();
    const controls = Object.fromEntries(['Next ▸', 'Pass turn', 'Combat', 'd6', 'd20', 'Coin', 'Token…', 'Undo'].map((n) => [n, t.root.button(n)]));
    const unmoved = watch(t.root, controls);

    controls['Next ▸']!.click();
    expect(t.last()).toEqual({ t: 'phase', phase: 'Combat' });
    t.echo();
    expect(controls['Combat']!.className).toContain('current');
    controls['Next ▸']!.click();
    expect(t.last()).toEqual({ t: 'phase', phase: 'Main2' });

    controls['Pass turn']!.click();
    expect(t.last()).toEqual({ t: 'passTurn' });
    t.echo();
    unmoved();
    expect(['Next ▸', 'Pass turn', 'Combat'].map((n) => controls[n]!.disabled)).toEqual([true, true, true]);
    expect(t.root.find('turn label', (el) => el.className.startsWith('turn-who')).textContent).toBe("Birch's turn");
  });

  it('keeps Mulligan and Reveal hand, which act on the hand of the moment', () => {
    const t = mountTable();
    const mulligan = t.root.button('Mulligan');
    const reveal = t.root.button('Reveal hand');
    const unmoved = watch(t.root, { mulligan, reveal });
    t.happen(DEMO_SEAT, { t: 'draw', n: 1 });
    t.happen(1, { t: 'life', delta: -1 });
    unmoved();
    reveal.click();
    expect(t.last()).toEqual({ t: 'reveal', iids: t.hand().map((c) => c.iid) });

    t.happen(DEMO_SEAT, { t: 'mulligan' });
    unmoved();
    expect(mulligan.textContent).toBe('Mulligan (1)');
    expect(byClass(t.root, 'owed').textContent).toContain('Put 1 card on the bottom');
  });

  it("keeps an opponent's pile buttons and revealed cards", () => {
    const t = mountTable();
    const graveyard = t.root.byTitle("Look at Birch's graveyard");
    const revealed = t.root.find('revealed row', (el) => el.className === 'opp-revealed' && !el.hidden);
    expect(revealed.parentNode?.className).toBe('opp-body'); // beside the battlefield, taking no height from it
    const unmoved = watch(t.root, {
      graveyard,
      exile: t.root.byTitle("Look at Birch's exile"),
      command: t.root.byTitle("Look at Birch's command"),
      card: revealed.find('revealed card', (el) => el.className.includes('card')),
    });
    t.happen(1, { t: 'mill', n: 2, to: 'graveyard' });
    t.happen(DEMO_SEAT, { t: 'life', delta: -1 });
    unmoved();
    expect(graveyard.textContent).toBe('Graveyard 4');
    graveyard.click();
    const viewer = t.root.find('pile viewer', (el) => el.className === 'pile-viewer');
    expect(viewer.find('title', (el) => el.className === 'viewer-title').textContent).toBe("Birch's graveyard4 cards");
  });

  it('keeps the library look buttons, the reveal banner and the token picker', () => {
    const t = mountTable();
    t.happen(DEMO_SEAT, { t: 'look', n: 3 });
    t.happen(DEMO_SEAT, { t: 'reveal', iids: [t.hand()[0]!.iid] });
    t.root.button('Token…').click();
    const search = t.root.find('token search', (el) => el.placeholder.startsWith('Search tokens'));
    search.value = 'go';
    search.dispatch('input');
    const goblin = t.root.find('goblin token', (el) => el.className === 'token-item' && el.textContent.startsWith('Goblin'));
    const controls = { done: t.root.button('Done'), revealAll: t.root.button('Reveal all'), hide: t.root.button('Hide'), goblin };
    const unmoved = watch(t.root, controls);

    for (let i = 0; i < 2; i++) {
      goblin.click();
      t.echo();
    }
    t.happen(1, { t: 'life', delta: -1 });
    unmoved();
    expect(t.me().zones.battlefield.filter((c) => c.ref?.name === 'Goblin')).toHaveLength(2);
    controls.done.click();
    expect(t.last()).toEqual({ t: 'closeLook' });
    controls.revealAll.click();
    expect(t.last()).toEqual({ t: 'reveal', iids: t.game.viewFor(DEMO_SEAT).looking.map((c) => c.iid) });
  });

  it('keeps the Transform button of the card detail and the Mana panel Export and Import', () => {
    vi.useFakeTimers();
    const t = mountTable();
    const stalker = t.me().zones.battlefield.find((c) => c.ref?.name === 'Hollow Moon Stalker')!;
    t.root.find('stalker', (el) => el.dataset.iid === stalker.iid).dispatch('mouseenter');
    vi.advanceTimersByTime(500);
    const transform = t.root.find('transform button', (el) => el.className.includes('transform'));
    const unmoved = watch(t.root, { transform, export: t.root.button('Export'), import: t.root.button('Import') });
    t.happen(DEMO_SEAT, { t: 'tap', iid: stalker.iid, tapped: true });
    t.happen(DEMO_SEAT, { t: 'counter', iid: stalker.iid, kind: '+1/+1', delta: 1 });
    unmoved();
    transform.click();
    expect(t.last()).toMatchObject({ t: 'transform', iid: stalker.iid });
  });
});
