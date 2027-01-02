// The floating panels (pile viewer, look panel, reveal banner), card dragging, table features and the
// Mana panel's notes, on the fake DOM.
import type { ClientMsg } from '@proxytable/shared';
import { describe, expect, it, vi } from 'vitest';
import { DEMO_SEAT } from '../demo/demoGame.js';
import { mountTable } from '../testing/mountKit.js';
import { documentListeners, fireOnDocument, useFakeDom } from '../testing/tableKit.js';
import { registerTableFeature } from './tableFeatures.js';

useFakeDom();

describe('Escape closes floating panels, the top-most first', () => {
  it('closes a pile viewer, and another pile button still opens its own', () => {
    const t = mountTable();
    t.root.byTitle("Look at Birch's graveyard").click();
    expect(t.panel('pile-viewer').hidden).toBe(false);
    t.root.byTitle("Look at Birch's exile").click();
    expect(t.panel('pile-viewer').textContent).toContain("Birch's exile");
    t.escape();
    expect(t.panel('pile-viewer').hidden).toBe(true);
  });

  it('closes the pile viewer before the look panel, then the look panel', () => {
    const t = mountTable();
    t.happen(DEMO_SEAT, { t: 'look', n: 3 });
    t.root.byTitle("Look at Birch's graveyard").click();
    t.escape();
    expect(t.panel('pile-viewer').hidden).toBe(true);
    expect(t.panel('look-panel').hidden).toBe(false);
    expect(t.sent.some((m) => m.t === 'closeLook')).toBe(false);
    t.escape();
    expect(t.last()).toEqual({ t: 'closeLook' });
  });

  it('Done and shuffle only shuffles, which ends the search: a close of its own would be logged as one without a shuffle', () => {
    const t = mountTable();
    t.happen(DEMO_SEAT, { t: 'look', n: 'all' });
    t.sent.length = 0;
    t.root.button('Done and shuffle').click();
    expect(t.sent).toEqual([{ t: 'shuffle' }]);
    t.happen(DEMO_SEAT, { t: 'shuffle' });
    expect(t.panel('look-panel').hidden).toBe(true);
  });

  it('does nothing when no panel is open, and leaves no key handler once the table is gone', () => {
    const t = mountTable();
    t.escape();
    expect(t.sent).toEqual([]);
    expect(documentListeners('keydown')).toBeGreaterThan(0);
    t.close();
    expect(documentListeners('keydown')).toBe(0);
  });
});

describe("each zone's window has its own colour and emblem", () => {
  it('is marked with the zone it shows, one zone at a time', () => {
    const t = mountTable();
    const zones = (name: string): string[] => (t.panel(name).childNodes[0] as unknown as { className: string }).className.split(' ').filter((c) => c.startsWith('zone-'));
    t.root.byTitle("Look at Birch's graveyard").click();
    expect(zones('pile-viewer')).toEqual(['zone-graveyard']);
    t.root.byTitle("Look at Birch's exile").click();
    expect(zones('pile-viewer')).toEqual(['zone-exile']);
    expect(zones('look-panel')).toEqual(['zone-library']);
  });
});

describe('the reveal banner', () => {
  const closeNote = 'Close this note. Your cards stay revealed to the others.';
  const reveal = (t: ReturnType<typeof mountTable>, card: number): void =>
    t.happen(DEMO_SEAT, { t: 'reveal', iids: [t.hand()[card]!.iid] });

  it('lets the keyboard reach a long list of names, to scroll it', () => {
    const t = mountTable();
    t.happen(DEMO_SEAT, { t: 'reveal', iids: t.hand().map((c) => c.iid) });
    const said = t.panel('reveal-banner').find('its text', (el) => el.tagName === 'span');
    expect(said.textContent).toContain('You are revealing');
    expect(said.getAttribute('tabindex')).toBe('0');
  });

  it('can be dismissed for the viewer without ending the reveal', () => {
    const t = mountTable();
    reveal(t, 0);
    const banner = t.panel('reveal-banner');
    expect(banner.hidden).toBe(false);
    t.root.byTitle(closeNote).click();
    expect(banner.hidden).toBe(true);
    expect(t.sent.some((m) => m.t === 'hideRevealed')).toBe(false);
    t.happen(1, { t: 'life', delta: -1 });
    expect(banner.hidden).toBe(true);
    reveal(t, 1); // different cards are news again
    expect(banner.hidden).toBe(false);
    t.root.byTitle(closeNote).click();
    t.root.button('Reveal hand').click(); // pressing Reveal hand brings it back, even for the same cards
    t.echo();
    expect(banner.hidden).toBe(false);
  });

  it("keeps the owner's Hide ending the reveal for everyone", () => {
    const t = mountTable();
    reveal(t, 0);
    t.root.button('Hide').click();
    expect(t.last()).toEqual({ t: 'hideRevealed' });
  });
});

describe('dragging a card onto the library', () => {
  const drag = (shiftAtStart: boolean, endAt: number, shiftAtEnd = shiftAtStart) => {
    const t = mountTable();
    const card = t.hand()[0]!;
    const face = t.root.find('hand card', (el) => el.dataset.iid === card.iid && el.draggable);
    const library = t.root.find('library', (el) => el.dataset.drop === 'library');
    face.dispatch('mousedown', { button: 0, shiftKey: shiftAtStart, clientX: 10, clientY: 10, target: face });
    if (endAt > 20) fireOnDocument('mousemove', { clientX: 40, clientY: 40, target: face });
    fireOnDocument('mouseup', { clientX: endAt, clientY: endAt, shiftKey: shiftAtEnd, target: library });
    return { sent: t.sent, card };
  };

  it('puts the card on the bottom when Shift was already down as the drag began', () => {
    const { sent, card } = drag(true, 90);
    expect(sent.at(-1)).toEqual({ t: 'move', iid: card.iid, to: 'library', index: -1 });
  });

  it('does nothing for a Shift-click that never moved, and leaves a plain drag to the browser', () => {
    expect(drag(true, 11).sent).toEqual([]);
    expect(drag(false, 90).sent).toEqual([]);
  });
});

describe('table features', () => {
  it('are told what the viewer sends', () => {
    const told: ClientMsg[] = [];
    registerTableFeature(() => ({ sent: (m) => void told.push(m) }));
    const t = mountTable();
    t.root.button('Reveal hand').click();
    expect(told.at(-1)?.t).toBe('reveal');
    expect(told).toEqual(t.sent);
  });
});

describe('the Mana panel import note', () => {
  async function failImport(t: ReturnType<typeof mountTable>): Promise<void> {
    const input = t.root.find('import input', (el) => el.type === 'file');
    (input as unknown as { files: unknown }).files = [{ text: async () => 'not json' }];
    input.dispatch('change');
    await vi.advanceTimersByTimeAsync(0);
  }

  it('is forgotten after a few seconds', async () => {
    vi.useFakeTimers();
    const t = mountTable();
    await failImport(t);
    expect(t.root.textContent).toContain('Import failed');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.root.textContent).not.toContain('Import failed');
  });

  it('is forgotten at the next successful action', async () => {
    vi.useFakeTimers();
    const t = mountTable();
    await failImport(t);
    t.root.button('Export').click();
    expect(t.root.textContent).not.toContain('Import failed');
  });
});

describe('the order of the look panel', () => {
  const names = (t: ReturnType<typeof mountTable>, looked: number) => {
    t.happen(DEMO_SEAT, { t: 'look', n: looked });
    const { looking } = t.game.viewFor(DEMO_SEAT);
    const byId = new Map(looking.map((c) => [c.iid, c.ref!.name]));
    const shown = t.panel('look-panel').elements().flatMap((el) => byId.get(el.dataset.iid ?? '') ?? []);
    return { shown, inDeck: looking.map((c) => c.ref!.name) };
  };

  it('a search of the whole library goes by name', () => {
    const t = mountTable();
    const { shown, inDeck } = names(t, t.me().libraryCount);
    const sorted = [...inDeck].sort((a, b) => a.localeCompare(b));
    expect(inDeck).not.toEqual(sorted);
    expect(shown).toEqual(sorted);
  });

  it('cards looked at from the top stay in their order', () => {
    const { shown, inDeck } = names(mountTable(), 5);
    expect(inDeck).toHaveLength(5);
    expect(shown).toEqual(inDeck);
  });
});
