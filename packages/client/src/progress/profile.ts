// The player's profile: one, kept on their own computer. A browser keeps it in its own storage, the
// desktop app in a file (desktop/profileFile.ts). Until openProfile() has run, which is so on the
// testing screen and in demos, the screens show a separate test profile that is free to change.
import {
  HISTORY_KEPT, PAID_GAMES_KEPT, applyAction, finishGame, freshProfile, normalizeMatches, normalizeProfile, setDeck,
  type ActionResult, type DeckProfile, type Profile, type ProfileAction, type Receipt, type ServerMsg,
} from '@proxytable/shared';
import { getPref, onPref, setPref } from '../prefs.js';

/** What a finished rules game sends each player. */
export type GameResultMsg = Extract<ServerMsg, { t: 'gameResult' }>;

/** Where the player's own profile is kept. */
export interface ProfileBacking {
  /** null: nothing saved yet. Throws when there is something that cannot be read. */
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  /** Calls `fn` when something else (another tab) saved. */
  watch?(fn: (text: string) => void): void;
}

export interface ProfileState {
  profile: Profile;
  /** The test profile of the testing screen and demos. */
  test: boolean;
  /** What is wrong with saving, in words for the player; null when nothing is. */
  problem: string | null;
  /** The saved profile cannot be read, so what is shown is not the player's. */
  unreadable: boolean;
}

const UNREADABLE = 'Your saved profile could not be read. It has been left exactly as it is, and nothing is being saved. Restart to try again, or restore a backup in Settings, under Profile.';
const UNSAVED = 'Your profile could not be saved just now. It is kept while the app is open, and saving is tried again at the next change.';

const TEST_KEY = 'profile.test';
const testProfile = (): Profile => normalizeProfile(getPref<object>(TEST_KEY, freshProfile()));

/** The player's own, once opened. `locked`: what is saved is unreadable, so it is not written over. */
let mine: { backing: ProfileBacking; profile: Profile; locked: boolean } | null = null;
let problem: string | null = null;
let writing: Promise<void> = Promise.resolve();

const listeners = new Set<() => void>();
const tell = (): void => {
  for (const fn of [...listeners]) fn();
};
onPref(TEST_KEY, () => {
  if (!mine) tell();
});

/** The profile in a saved file or a backup; null when the text is not one. */
function parse(text: string, whole: boolean): Profile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const known = [typeof r.level === 'number', typeof r.rolls === 'number', Array.isArray(r.owned)];
  // A backup must have all three; the saved file may have had one broken by a hand edit.
  return (whole ? known.every(Boolean) : known.some(Boolean)) ? normalizeProfile(r) : null;
}
export const parseBackup = (text: string): Profile | null => parse(text, true);

/** Loads the player's own profile; every screen shows it from then on. */
export async function openProfile(backing: ProfileBacking): Promise<void> {
  let profile: Profile | null = null;
  try {
    const text = await backing.read();
    profile = text === null ? freshProfile() : parse(text, false);
  } catch {
    // Treated as damaged below.
  }
  const opened = { backing, profile: profile ?? freshProfile(), locked: profile === null };
  mine = opened;
  problem = opened.locked ? UNREADABLE : null;
  backing.watch?.((text) => {
    const next = parse(text, false);
    if (mine !== opened || !next) return;
    opened.profile = next;
    tell();
  });
  tell();
}

/** Back to the test profile (tests). */
export function closeProfile(): void {
  mine = null;
  problem = null;
  tell();
}

/** Writes are one after another, and each writes the profile as it is by then. */
function save(): void {
  const opened = mine;
  if (!opened || opened.locked) return;
  writing = writing.then(async () => {
    let next: string | null = null;
    try {
      await opened.backing.write(JSON.stringify(opened.profile, null, 2));
    } catch {
      next = UNSAVED;
    }
    if (mine !== opened || problem === next) return;
    problem = next;
    tell();
  });
}
/** Resolves once everything changed so far has been written, or has failed to be. */
export const saved = (): Promise<void> => writing;

/** Changes whichever profile is being shown. */
function change<T>(edit: (p: Profile) => T): T {
  if (!mine) return changeLocal(edit);
  const before = JSON.stringify(mine.profile);
  const out = edit(mine.profile);
  if (JSON.stringify(mine.profile) !== before) {
    save();
    tell();
  }
  return out;
}

/** Testing screen and demos only: changes the test profile, never the player's own. */
export function changeLocal<T>(edit: (p: Profile) => T): T {
  const p = testProfile();
  const out = edit(p);
  setPref(TEST_KEY, p);
  return out;
}
export const resetLocal = (): void => setPref(TEST_KEY, undefined);

export const profile = (): Profile => mine?.profile ?? testProfile();
export const profileState = (): ProfileState => ({ profile: profile(), test: !mine, problem, unreadable: mine?.locked ?? false });
export const act = (action: ProfileAction): Promise<ActionResult> => Promise.resolve(change((p) => applyAction(p, action, Date.now(), Math.random)));
/** The challenge board is dealt from the deck in use. */
export const useDeck = (deck: DeckProfile): void => change((p) => setDeck(p, deck));

/** Pays a finished game into the profile. Null when it has been paid already. */
export function payGame(result: GameResultMsg): Receipt | null {
  return change((p) => {
    if (p.paidGames.includes(result.gameId)) return null;
    // The app's own reading of the deck, with its name, is better than the server's.
    if (result.deck && !p.deck) setDeck(p, result.deck);
    const receipt = finishGame(p, result.stats, result);
    p.paidGames = [...p.paidGames, result.gameId].slice(-PAID_GAMES_KEPT);
    p.matches = [...p.matches, ...normalizeMatches([{
      id: result.gameId,
      at: Date.now(),
      seconds: result.seconds,
      outcome: result.draw ? 'draw' : result.won ? 'win' : 'loss',
      players: result.players,
      place: result.place,
      deck: p.deck?.name ?? '',
      table: result.table,
      score: receipt.score,
      xp: receipt.totalXp,
      rolls: receipt.rolls,
      stats: result.stats,
      ...(result.mvp ? { mvp: result.mvp } : {}),
    }])].slice(-HISTORY_KEPT);
    return receipt;
  });
}

/** Puts a restored backup in place of the profile. */
export function replaceProfile(next: Profile): void {
  if (!mine) return setPref(TEST_KEY, next);
  mine.profile = next;
  mine.locked = false;
  problem = null;
  save();
  tell();
}

export function onProfile(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

const STORAGE_KEY = 'proxytable:my-profile';

export function browserBacking(): ProfileBacking {
  return {
    read: async () => localStorage.getItem(STORAGE_KEY),
    write: async (text) => localStorage.setItem(STORAGE_KEY, text),
    watch(fn) {
      globalThis.addEventListener?.('storage', (event: StorageEvent) => {
        if (event.key === STORAGE_KEY && event.newValue !== null) fn(event.newValue);
      });
    },
  };
}
