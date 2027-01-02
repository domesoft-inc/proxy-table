// Sends the statistics of finished games to the group's Drive folder, through the script that lists
// its cards (tools/drive-manifest/Code.gs). A game waits here until the script says it is saved, and
// is then deleted from this computer. No connection, or a script that fails: tried again later.
// POSSIBLE POINT OF FAILURE: the script takes games from anyone who has its address (see Code.gs).
import type { GameResultMsg } from '../progress/profile.js';
import { MANIFEST_URL } from './config.js';

const KEY = 'proxytable:stats-waiting';
/** Games kept while Drive cannot be reached; the oldest go first. */
const MOST_WAITING = 100;
const AT_ONCE = 30;
/** What the script takes for one game. */
const MOST_LETTERS = 20_000;
const RETRY_MS = 5 * 60_000;
const PATIENCE_MS = 60_000;

interface Waiting {
  player: string;
  /** Earlier endings of the same game, which were taken back. */
  drop: string[];
  game: { id: string; at: number } & Record<string, unknown>;
}

export interface UploadDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Sends the words and returns the answer's words; rejects when there is none. */
  post(body: string): Promise<string>;
  later(fn: () => void, ms: number): void;
  now(): number;
}

const browserDeps: UploadDeps = {
  get storage() {
    return localStorage;
  },
  async post(body) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), PATIENCE_MS);
    try {
      // As plain text the browser asks no permission first, which the script cannot answer.
      const response = await fetch(MANIFEST_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body, signal: stop.signal });
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  },
  later: (fn, ms) => void setTimeout(fn, ms),
  now: () => Date.now(),
};

export function statsUpload(deps: UploadDeps): { add(player: string, result: GameResultMsg): void; send(): Promise<void> } {
  let busy = false;
  let planned = false;

  const read = (): Waiting[] => {
    try {
      const all: unknown = JSON.parse(deps.storage.getItem(KEY) ?? '[]');
      return Array.isArray(all) ? all.filter((w: Waiting | null) => typeof w?.player === 'string' && typeof w.game?.id === 'string' && Array.isArray(w.drop)) : [];
    } catch {
      return [];
    }
  };
  const write = (all: Waiting[]): void => {
    if (all.length) deps.storage.setItem(KEY, JSON.stringify(all));
    else deps.storage.removeItem(KEY);
  };
  const retry = (): void => {
    if (planned) return;
    planned = true;
    deps.later(() => {
      planned = false;
      void send();
    }, RETRY_MS);
  };

  async function send(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      for (let all = read(); all.length; all = read()) {
        const player = all[0]!.player;
        const batch = all.filter((w) => w.player === player).slice(0, AT_ONCE);
        // What the script answers when it cannot run is a web page, which does not parse.
        const answer = JSON.parse(await deps.post(JSON.stringify({ player, games: batch.map((w) => w.game), drop: batch.flatMap((w) => w.drop) }))) as { ok?: unknown; saved?: unknown };
        const saved = answer.ok === true && Array.isArray(answer.saved) ? answer.saved : [];
        if (!batch.some((w) => saved.includes(w.game.id))) throw new Error('Drive did not save the statistics.');
        // Read again: another game may have ended meanwhile.
        write(read().filter((w) => w.player !== player || !saved.includes(w.game.id)));
      }
    } catch {
      retry();
    } finally {
      busy = false;
    }
  }

  return {
    add(player, result) {
      const { gameId, seconds, stats, advanced, won, draw, players, place, deck } = result;
      if (!advanced) return;
      const game = { id: gameId, at: deps.now(), seconds, won, draw, players, place, deck: deck?.name ?? '', stats, advanced };
      if (JSON.stringify(game).length > MOST_LETTERS) return;
      const drop = [...new Set([...(result.replaces ?? []), ...(result.supersedes === undefined ? [] : [result.supersedes])])];
      try {
        write([...read().filter((w) => w.game.id !== gameId && !drop.includes(w.game.id)), { player, drop, game }].slice(-MOST_WAITING));
      } catch {
        // No room on this computer: the game's statistics are lost, its XP is not.
        return;
      }
      void send();
    },
    send,
  };
}

/** Every game of this player that is kept in Drive, oldest first. Rejects when Drive cannot be read. */
export async function readStats(player: string, post: UploadDeps['post'] = browserDeps.post): Promise<unknown[]> {
  const answer = JSON.parse(await post(JSON.stringify({ player, read: true }))) as { ok?: unknown; games?: unknown };
  if (answer.ok !== true || !Array.isArray(answer.games)) throw new Error('Drive did not answer with the statistics.');
  return answer.games;
}

const upload = statsUpload(browserDeps);
/** Keeps a finished game's statistics and sends them. */
export const saveStats = upload.add;
/** Sends what still waits from before. */
export const sendWaitingStats = upload.send;
