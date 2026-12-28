// Card reports kept in the player's own browser: the cap, storage that is full or broken, deleting,
// and the file they are saved into.
import { describe, expect, it } from 'vitest';
import { createMemoryStore, type KeyValueStore } from './kvStore.js';
import { createCardReports, exportCardReports, MAX_REPORTS, type CardReport } from './cardReports.js';

let n = 0;
export function report(name: string, date = '2026-01-01T00:00:00.000Z'): CardReport {
  n += 1;
  return {
    id: 'r' + n,
    date,
    appVersion: '9.9.9',
    pick: 'nothing',
    note: '',
    card: { name, set: '', num: '', text: '', typeLine: '', manaCost: '', pt: null, token: false },
    reading: { confidence: null, lines: [] },
    game: { turn: 1, step: 'main1', activePlayer: 'Ann', zone: 'battlefield', counters: {}, attachedTo: null, attachments: [], stack: [], log: [] },
    refusal: null,
    fixes: [],
  };
}

describe('the stored card reports', () => {
  it('keeps two reports of the same card', async () => {
    const reports = createCardReports(createMemoryStore());
    await reports.add(report('Ember Fox'));
    await reports.add(report('Ember Fox'));
    expect((await reports.list()).map((r) => r.card.name)).toEqual(['Ember Fox', 'Ember Fox']);
  });

  it('keeps both of two reports saved at the same moment', async () => {
    const reports = createCardReports(createMemoryStore());
    await Promise.all([reports.add(report('One')), reports.add(report('Two'))]);
    expect((await reports.list()).map((r) => r.card.name)).toEqual(['One', 'Two']);
  });

  it(`keeps ${MAX_REPORTS}, dropping the oldest`, async () => {
    const reports = createCardReports(createMemoryStore());
    for (let i = 0; i < MAX_REPORTS + 3; i++) await reports.add(report('Card ' + i));
    const list = await reports.list();
    expect(list).toHaveLength(MAX_REPORTS);
    expect(list[0]!.card.name).toBe('Card 3');
    expect(list.at(-1)!.card.name).toBe('Card ' + (MAX_REPORTS + 2));
  });

  it('says so and keeps what it has when the storage is full', async () => {
    const memory = createMemoryStore();
    let full = false;
    const store: KeyValueStore = { ...memory, update: (k, fn) => (full ? Promise.reject(new Error('QuotaExceededError')) : memory.update(k, fn)) };
    const reports = createCardReports(store);
    expect(await reports.add(report('Kept'))).toBe(true);
    full = true;
    expect(await reports.add(report('Lost'))).toBe(false);
    expect((await reports.list()).map((r) => r.card.name)).toEqual(['Kept']);
    full = false;
    expect(await reports.add(report('Later'))).toBe(true);
  });

  it('lists nothing and saves nothing over a store that cannot be read', async () => {
    let written = false;
    const store: KeyValueStore = { get: () => Promise.reject(new Error('blocked')), set: async () => void (written = true), update: () => Promise.reject(new Error('blocked')), del: async () => {} };
    const reports = createCardReports(store);
    expect(await reports.list()).toEqual([]);
    expect(await reports.add(report('Lost'))).toBe(false);
    expect(written).toBe(false);
  });

  it('deletes one, and clears all', async () => {
    const reports = createCardReports(createMemoryStore());
    const a = report('A');
    await reports.add(a);
    await reports.add(report('B'));
    await reports.remove(a.id);
    expect((await reports.list()).map((r) => r.card.name)).toEqual(['B']);
    await reports.clear();
    expect(await reports.list()).toEqual([]);
  });
});

describe('the saved file', () => {
  it('is versioned JSON, grouped by card with the most reported first', () => {
    const list = [report('Ash Wolf'), report('Ember Fox', '2026-01-02T00:00:00.000Z'), report('Ember Fox', '2026-01-03T00:00:00.000Z'), report('Brine Crab')];
    const file = JSON.parse(exportCardReports(list, new Date('2026-02-01T10:00:00Z')));
    expect(file.format).toBe('proxy-table-card-reports');
    expect(file.version).toBe(1);
    expect(file.exported).toBe('2026-02-01T10:00:00.000Z');
    expect(file.cards.map((c: { name: string; count: number }) => [c.name, c.count])).toEqual([['Ember Fox', 2], ['Ash Wolf', 1], ['Brine Crab', 1]]);
    expect(file.cards[0].reports.map((r: CardReport) => r.date)).toEqual(['2026-01-02T00:00:00.000Z', '2026-01-03T00:00:00.000Z']);
  });
});

describe('two tabs', () => {
  it('keeps both reports when they save at once', async () => {
    const store = createMemoryStore();
    const [one, two] = [createCardReports(store), createCardReports(store)];
    await Promise.all([one.add(report('One')), two.add(report('Two'))]);
    expect((await one.list()).map((r) => r.card.name).sort()).toEqual(['One', 'Two']);
  });
});
