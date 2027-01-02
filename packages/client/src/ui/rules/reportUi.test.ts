// "Report this card" at the table: where the entry is offered (rules games only), the small dialog,
// and the "Card reports" list with deleting, clearing and saving to a file.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCardReports, useCardReports } from '../../data/cardReports.js';
import { createMemoryStore } from '../../data/kvStore.js';
import { asFake, FakeElement } from '../../testing/fakeDom.js';
import { mountRulesView, obj, objRules, prompt, roomOf, seatView } from '../../testing/rulesKit.js';
import { mountTable } from '../../testing/mountKit.js';
import { settle, useFakeDom } from '../../testing/tableKit.js';
import { closeConfirm } from '../confirm.js';
import { closeMenu } from '../menus.js';
import { closeReportsList, openReportsList, reportsButton } from '../reportsList.js';
import { closeReportDialog } from './reportDialog.js';

useFakeDom();

const body = (): FakeElement => asFake(document.body);
const event = { clientX: 1, clientY: 1, preventDefault() {}, stopPropagation() {} };
const hasEntry = (): boolean => body().elements().some((el) => el.classList.contains('menu-item') && el.textContent === 'Report this card…');
const dialog = (): FakeElement => body().find('the report dialog', (el) => el.classList.contains('r-bug'));
const dialogs = (): number => body().elements().filter((el) => el.classList.contains('r-bug')).length;
const named = (root: FakeElement, text: string): FakeElement => root.find('button ' + text, (el) => el.tagName === 'button' && el.textContent === text);

const tables: { close(): void }[] = [];
const open = (...args: Parameters<typeof mountRulesView>) => {
  const t = mountRulesView(...args);
  tables.push(t);
  return t;
};
const reports = () => {
  const store = createCardReports(createMemoryStore());
  useCardReports(store);
  return store;
};

afterEach(() => {
  closeMenu();
  closeReportDialog();
  closeReportsList();
  closeConfirm();
  for (const t of tables.splice(0)) t.close();
});

const table = seatView({
  battlefield: [obj('a1', 'Dawn Recruit', { rules: objRules('Dawn Recruit') }), obj('f1', null, { owner: 1, faceDown: true })],
  stack: [{ id: 's1', kind: 'triggered', controller: 1, source: { key: '1/tide', name: 'Tidecaller Adept' }, text: 'Scry 2.', targets: [], x: null, modes: [], confidence: 'understood', inProgress: false }],
});

describe('where "Report this card…" is offered', () => {
  it('in the menu of a card in a rules game, also for a watcher', () => {
    reports();
    const t = open(table);
    t.card('a1').dispatch('contextmenu', event);
    expect(hasEntry()).toBe(true);
    closeMenu();
    const watching = open(seatView({ ...table, viewer: null }), { spectator: true });
    watching.card('a1').dispatch('contextmenu', event);
    expect(hasEntry()).toBe(true);
  });

  it('not for a card the player cannot identify', () => {
    reports();
    const t = open(table);
    t.card('f1').dispatch('contextmenu', event);
    expect(hasEntry()).toBe(false);
  });

  it('on a thing on the stack', () => {
    reports();
    const t = open(table);
    t.root.find('stack item', (el) => el.dataset.id === 's1').dispatch('contextmenu', event);
    t.menuItem('Report this card…').click();
    expect(dialog().textContent).toContain('Tidecaller Adept');
  });

  it('beside "Fix…" when the game asks for something to be done by hand', () => {
    reports();
    const t = open(seatView({ ...table, myPrompt: prompt({ k: 'resolveByHand', obj: 'a1', text: 'Do it.' }, { k: 'resolveByHand', done: true }) }));
    named(t.root, 'Report this card…').click();
    expect(dialog().textContent).toContain('Dawn Recruit');
  });

  it('not at a free table', () => {
    const t = mountTable();
    tables.push(t);
    t.root.find('a hand card', (el) => el.classList.contains('card') && el.dataset.iid === t.hand()[0]!.iid).dispatch('contextmenu', event);
    expect(body().elements().some((el) => el.classList.contains('menu-item'))).toBe(true);
    expect(hasEntry()).toBe(false);
  });
});

describe('the report dialog', () => {
  const start = () => {
    const store = reports();
    const t = open(table, { room: { ...roomOf('Ann', 'Bob') } });
    t.card('a1').dispatch('contextmenu', event);
    t.menuItem('Report this card…').click();
    return { store, t };
  };

  it('saves the pick and the note, says so, and sends nothing', async () => {
    const { store, t } = start();
    named(dialog(), 'Did the wrong thing').click();
    const note = dialog().find('the note', (el) => el.tagName === 'input');
    note.value = 'It drew two.';
    named(dialog(), 'Save').click();
    await settle();
    expect((await store.list()).map((r) => [r.card.name, r.pick, r.note])).toEqual([['Dawn Recruit', 'wrong', 'It drew two.']]);
    expect(dialogs()).toBe(0);
    expect(t.controller.notice).toBe('Report saved');
    expect(t.sent).toEqual([]);
  });

  it('saves on Enter', async () => {
    const { store } = start();
    dialog().dispatch('keydown', { key: 'Enter', target: dialog(), preventDefault() {}, stopPropagation() {} });
    await settle();
    expect(await store.list()).toHaveLength(1);
  });

  it('saves nothing on Cancel', async () => {
    const { store } = start();
    named(dialog(), 'Cancel').click();
    await settle();
    expect(dialogs()).toBe(0);
    expect(await store.list()).toEqual([]);
  });

  it('says so when the report cannot be saved', async () => {
    const { t } = start();
    const memory = createMemoryStore();
    useCardReports(createCardReports({ ...memory, update: () => Promise.reject(new Error('QuotaExceededError')) }));
    named(dialog(), 'Save').click();
    await settle();
    expect(t.controller.notice).toContain('not saved');
  });
});

describe('the Card reports list', () => {
  const two = async () => {
    const store = reports();
    for (const [id, name] of [['1', 'Ember Fox'], ['2', 'Ash Wolf']] as const) {
      await store.add({ id, date: '2026-01-0' + id + 'T00:00:00.000Z', appVersion: 'dev', pick: 'byHand', note: 'note ' + id, card: { name, set: '', num: '', text: '', typeLine: '', manaCost: '', pt: null, token: false }, reading: { confidence: null, lines: [] }, game: { turn: 1, step: 'main1', activePlayer: 'Ann', zone: 'battlefield', counters: {}, attachedTo: null, attachments: [], stack: [], log: [] }, refusal: null, fixes: [] });
    }
    return store;
  };
  const list = (): FakeElement => body().find('the list', (el) => el.classList.contains('r-reports'));

  it('shows the count and each report, and deletes one', async () => {
    const store = await two();
    openReportsList();
    await settle();
    expect(list().textContent).toContain('2 reports');
    expect(list().textContent).toContain('Had to do it by hand');
    expect(list().textContent).toContain('note 1');
    list().find('delete Ash Wolf', (el) => el.title === 'Delete the report on Ash Wolf').click();
    await settle();
    expect(list().textContent).toContain('1 report');
    expect(await store.list()).toHaveLength(1);
  });

  it('clears all only after a yes', async () => {
    const store = await two();
    openReportsList();
    await settle();
    named(list(), 'Clear all').click();
    expect(await store.list()).toHaveLength(2);
    named(body(), 'Delete them all').click();
    await settle();
    expect(await store.list()).toEqual([]);
  });

  it('saves all to one file', async () => {
    await two();
    const save = vi.fn(async () => true);
    openReportsList(save);
    await settle();
    named(list(), 'Save all to a file').click();
    await settle();
    const [text, fileName] = save.mock.calls[0] as unknown as [string, string];
    expect(fileName).toMatch(/^proxy-table-card-reports-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(text).cards).toHaveLength(2);
  });

  it('has a button that carries the count', async () => {
    const store = await two();
    const { element, destroy } = reportsButton();
    const button = asFake(element);
    body().append(button);
    await settle();
    expect(button.textContent).toBe('Card reports (2)');
    await store.clear();
    await settle();
    expect(button.textContent).toBe('Card reports');
    destroy();
    await store.add({ id: '9', date: '2026-01-09T00:00:00.000Z', appVersion: 'dev', pick: null, note: '', card: { name: 'Late', set: '', num: '', text: '', typeLine: '', manaCost: '', pt: null, token: false }, reading: { confidence: null, lines: [] }, game: { turn: 1, step: 'main1', activePlayer: 'Ann', zone: 'battlefield', counters: {}, attachedTo: null, attachments: [], stack: [], log: [] }, refusal: null, fixes: [] });
    await settle();
    expect(button.textContent).toBe('Card reports');
    button.remove();
  });
});

describe('a stored report of another shape', () => {
  it('is still listed, and can be deleted and cleared', async () => {
    const kept = createMemoryStore();
    // As another version might have left it: a card and nothing about the game.
    await kept.update<unknown>('cardReports', () => [{ id: 'x', card: { name: 'Zz Bear' } }]);
    const store = createCardReports(kept);
    useCardReports(store);
    openReportsList();
    await settle();
    const list = body().find('the list', (el) => el.classList.contains('r-reports'));
    expect(list.textContent).toContain('1 report');
    expect(list.textContent).toContain('Zz Bear');
    expect(list.textContent).not.toContain('Invalid Date');
    expect(named(list, 'Clear all').disabled).toBe(false);
    expect(named(list, 'Save all to a file').disabled).toBe(false);
    list.find('delete Zz Bear', (el) => el.title === 'Delete the report on Zz Bear').click();
    await settle();
    expect(await store.list()).toEqual([]);
  });
});

describe('stored reports without an id', () => {
  it('are deleted one at a time', async () => {
    const kept = createMemoryStore();
    await kept.update<unknown>('cardReports', () => ['Zz Bear', 'Zz Wolf', 'Zz Crab'].map((name) => ({ card: { name } })));
    const store = createCardReports(kept);
    useCardReports(store);
    openReportsList();
    await settle();
    const remove = (name: string) => body().find('delete ' + name, (el) => el.title === 'Delete the report on ' + name);
    // Both pressed before the list is drawn again.
    const [bear, wolf] = [remove('Zz Bear'), remove('Zz Wolf')];
    bear.click();
    wolf.click();
    await settle();
    expect((await store.list()).map((r) => r.card.name)).toEqual(['Zz Crab']);
  });
});

describe('a stored report without an id beside one that has the id it would be given', () => {
  it('is deleted alone, whichever comes first', async () => {
    const without = { card: { name: 'Zz Bear' } };
    for (const [stored, taken] of [
      [[without, { id: 'no-id-0', card: { name: 'Zz Wolf' } }], 'after'],
      [[{ id: 'no-id-1', card: { name: 'Zz Wolf' } }, without], 'before'],
    ] as const) {
      const kept = createMemoryStore();
      await kept.update<unknown>('cardReports', () => stored);
      const store = createCardReports(kept);
      const bear = (await store.list()).find((r) => r.card.name === 'Zz Bear')!;
      await store.remove(bear.id);
      expect((await store.list()).map((r) => r.card.name), taken).toEqual(['Zz Wolf']);
    }
  });
});

describe('clearing while another report arrives', () => {
  it('keeps the report saved while the question was open', async () => {
    const store = reports();
    const one = { id: '1', date: '2026-01-01T00:00:00.000Z', appVersion: 'dev', pick: null, note: '', card: { name: 'Ember Fox', set: '', num: '', text: '', typeLine: '', manaCost: '', pt: null, token: false }, reading: { confidence: null, lines: [] }, game: { turn: 1, step: 'main1', activePlayer: 'Ann', zone: 'battlefield', counters: {}, attachedTo: null, attachments: [], stack: [], log: [] }, refusal: null, fixes: [] };
    await store.add(one);
    openReportsList();
    await settle();
    named(body(), 'Clear all').click();
    await store.add({ ...one, id: '2' });
    named(body(), 'Delete them all').click();
    await settle();
    expect((await store.list()).map((r) => r.id)).toEqual(['2']);
  });
});

describe('saving after another tab changed the reports', () => {
  it('writes what is stored, not what the list last drew', async () => {
    const memory = createMemoryStore();
    useCardReports(createCardReports(memory));
    const elsewhere = createCardReports(memory);
    const one = { id: '1', date: '2026-01-01T00:00:00.000Z', appVersion: 'dev', pick: null, note: '', card: { name: 'Ember Fox', set: '', num: '', text: '', typeLine: '', manaCost: '', pt: null, token: false }, reading: { confidence: null, lines: [] }, game: { turn: 1, step: 'main1', activePlayer: 'Ann', zone: 'battlefield', counters: {}, attachedTo: null, attachments: [], stack: [], log: [] }, refusal: null, fixes: [] };
    await elsewhere.add(one);
    const save = vi.fn(async () => true);
    openReportsList(save);
    await settle();
    await elsewhere.add({ ...one, id: '2', card: { ...one.card, name: 'Ash Wolf' } });
    named(body(), 'Save all to a file').click();
    await settle();
    expect(JSON.parse((save.mock.calls[0] as unknown as [string])[0]).cards).toHaveLength(2);
  });
});

describe('before the reports are read', () => {
  it('cannot save or clear an empty-looking list', () => {
    reports();
    openReportsList();
    expect((named(body(), 'Save all to a file') as unknown as HTMLButtonElement).disabled).toBe(true);
    expect((named(body(), 'Clear all') as unknown as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('what saving in a browser says', () => {
  it('does not claim the file arrived', async () => {
    const store = reports();
    await store.add({ id: '1', date: '2026-01-01T00:00:00.000Z', appVersion: 'dev', pick: null, note: '', card: { name: 'Ember Fox', set: '', num: '', text: '', typeLine: '', manaCost: '', pt: null, token: false }, reading: { confidence: null, lines: [] }, game: { turn: 1, step: 'main1', activePlayer: 'Ann', zone: 'battlefield', counters: {}, attachedTo: null, attachments: [], stack: [], log: [] }, refusal: null, fixes: [] });
    openReportsList(async () => true);
    await settle();
    named(body(), 'Save all to a file').click();
    await settle();
    expect(body().textContent).toContain('Download started');
    expect(body().textContent).not.toContain('Saved.');
  });
});

describe('the report dialog\'s class', () => {
  it('is not the one the lobby\'s deck reading uses', () => {
    reports();
    const t = open(table);
    t.card('a1').dispatch('contextmenu', event);
    t.menuItem('Report this card…').click();
    expect(body().elements().filter((el) => el.classList.contains('r-report'))).toEqual([]);
  });
});

describe('typing with an input method', () => {
  it('keeps the dialog open on the Enter that ends a composition', async () => {
    const store = reports();
    const t = open(table);
    t.card('a1').dispatch('contextmenu', event);
    t.menuItem('Report this card…').click();
    const panel = body().find('the report dialog', (el) => el.getAttribute('role') === 'dialog');
    panel.dispatch('keydown', { key: 'Enter', isComposing: true, target: panel, preventDefault() {}, stopPropagation() {} });
    await settle();
    expect(await store.list()).toEqual([]);
  });
});
