// "Report this card": what a player saved about cards that misbehaved. It stays in their own
// browser (data/kvStore.ts) until they save it to a file; nothing here is sent anywhere.
import { defaultStore, type KeyValueStore } from './kvStore.js';

export const MAX_REPORTS = 200;
const KEY = 'cardReports';

export type ReportPick = 'nothing' | 'wrong' | 'byHand' | 'refused' | 'other';
export const PICK_WORDS: Readonly<Record<ReportPick, string>> = {
  nothing: 'Did nothing',
  wrong: 'Did the wrong thing',
  byHand: 'Had to do it by hand',
  refused: "Wouldn't let me",
  other: 'Other',
};

export interface CardReport {
  id: string;
  /** ISO time the report was opened. */
  date: string;
  appVersion: string;
  pick: ReportPick | null;
  note: string;
  card: {
    name: string;
    set: string;
    num: string;
    /** The words printed on the card. */
    text: string;
    typeLine: string;
    manaCost: string;
    pt: string | null;
    token: boolean;
    faceDown?: true;
  };
  /** How the engine reads the card: each line, how sure it is, and what it takes the line to mean. */
  reading: { confidence: string | null; lines: { text: string; conf: string; reads: string | null }[] };
  /** What could be seen of the game when the report was opened. */
  game: {
    turn: number;
    step: string;
    activePlayer: string;
    zone: string;
    counters: Record<string, number>;
    attachedTo: string | null;
    attachments: string[];
    stack: { name: string; kind: string; controller: string; text: string; targets: string[] }[];
    /** The newest public lines of the rules log. */
    log: string[];
  };
  /** The last time the game said no to this player. */
  refusal: { reason: string; turn: number } | null;
  /** Fixes just made to this card by this player. */
  fixes: { turn: number; op: Record<string, string | number | boolean> }[];
}

export interface CardReports {
  /** Oldest first. */
  list(): Promise<CardReport[]>;
  /** False when it could not be saved (full or blocked storage); what was stored stays. */
  add(report: CardReport): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  /** ids: delete only these, such as the ones the player was shown. */
  clear(ids?: readonly string[]): Promise<boolean>;
  /** Runs after each change that was saved. Returns what stops it. */
  onChange(fn: () => void): () => void;
}

const isReport = (r: unknown): r is CardReport => typeof (r as CardReport | null)?.card?.name === 'string';

export function createCardReports(store: KeyValueStore): CardReports {
  // One stored without an id is given one by its place that no other has, or deleting it would delete
  // others too. The first change saves it.
  const reportsIn = (stored: unknown): CardReport[] => {
    const reports = Array.isArray(stored) ? stored.filter(isReport) : [];
    const taken = new Set(reports.map((r) => r.id));
    return reports.map((r, i) => {
      if (typeof r.id === 'string') return r;
      let id = 'no-id-' + i;
      while (taken.has(id)) id += '-';
      taken.add(id);
      return { ...r, id };
    });
  };
  const read = async (): Promise<CardReport[]> => reportsIn(await store.get<unknown>(KEY));
  const listeners = new Set<() => void>();
  // One change at a time, each made to what the one before left.
  let last: Promise<unknown> = Promise.resolve();
  const change = (to: (list: CardReport[]) => CardReport[]): Promise<boolean> => {
    const done = last.then(async () => {
      try {
        await store.update<unknown>(KEY, (stored) => to(reportsIn(stored)));
        for (const fn of [...listeners]) fn();
        return true;
      } catch (error) {
        console.warn('Card reports could not be saved.', error);
        return false;
      }
    });
    last = done;
    return done;
  };
  return {
    list: () => last.then(read).catch(() => []),
    add: (report) => change((list) => [...list, report].slice(-MAX_REPORTS)),
    remove: (id) => change((list) => list.filter((r) => r.id !== id)),
    clear: (ids) => change((list) => (ids ? list.filter((r) => !ids.includes(r.id)) : [])),
    onChange: (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

let shared: CardReports | undefined;

/** The app's own reports. */
export function cardReports(): CardReports {
  return (shared ??= createCardReports(defaultStore()));
}

/** For the tests: a store of their own. */
export function useCardReports(reports: CardReports): void {
  shared = reports;
}

/** The file "Save all to a file" writes: grouped by card, the most reported first. */
export function exportCardReports(reports: readonly CardReport[], now: Date = new Date()): string {
  const byName = new Map<string, CardReport[]>();
  for (const r of reports) {
    const key = r.card.name.trim().toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), r]);
  }
  const cards = [...byName.values()]
    .map((list) => ({ name: list[0]!.card.name, count: list.length, reports: list }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return JSON.stringify({ format: 'proxy-table-card-reports', version: 1, exported: now.toISOString(), cards }, null, 2);
}
