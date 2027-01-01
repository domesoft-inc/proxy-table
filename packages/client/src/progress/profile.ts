// The player's profile: one, kept on their own computer. A browser keeps it in its own storage, the
// desktop app in a file (desktop/profileFile.ts). Until openProfile() has run, which is so on the
// testing screen and in demos, the screens show a separate test profile that is free to change.
import { dropCards,
  HISTORY_KEPT, PAID_GAMES_KEPT, applyAction, finishGame, freshProfile, nameDrafts, normalizeMatches, normalizeProfile, setDeck,
  type ActionResult, type Profile, type ProfileAction, type Receipt, type ServerMsg,
} from '@proxytable/shared';
import { getPref, onPref, setPref } from '../prefs.js';

/** What a finished rules game sends each player. */
export type GameResultMsg = Extract<ServerMsg, { t: 'gameResult' }>;

/** Where the player's own profile is kept. */
export interface ProfileBacking {
  /** null: nothing saved yet. Throws when there is something that cannot be read. */
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  /** Calls `fn` when something else (another tab, another open copy of the app) may have saved. */
  watch?(fn: () => void): void;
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

/** A change that is not saved yet. */
interface Unsaved {
  /** Makes the same change to a newer profile. */
  redo(p: Profile): unknown;
  /** Replaces the whole profile (a restored backup), whatever is saved. */
  whole?: true;
}

/** The player's own, once opened. */
interface Mine {
  backing: ProfileBacking;
  profile: Profile;
  /** What is saved is unreadable, so it is not written over. */
  locked: boolean;
  /** What was saved when last read or written; anything else there now is another copy's work. */
  text: string | null;
  unsaved: Unsaved[];
}
let mine: Mine | null = null;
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
  let text: string | null = null;
  try {
    text = await backing.read();
    profile = text === null ? freshProfile() : parse(text, false);
  } catch {
    // Treated as damaged below.
  }
  const opened: Mine = { backing, profile: profile ?? freshProfile(), locked: profile === null, text, unsaved: [] };
  mine = opened;
  problem = opened.locked ? UNREADABLE : null;
  backing.watch?.(() => {
    writing = writing.then(async () => {
      if (mine !== opened) return;
      // What cannot be read now is read again before the next write.
      await catchUp(opened).catch(() => undefined);
      if (opened.unsaved.length > 0) save();
    });
  });
  tell();
}

/** Back to the test profile (tests). */
export function closeProfile(): void {
  mine = null;
  problem = null;
  tell();
}

/**
 * Takes over what another open copy of the app has saved since, and makes this copy's unsaved
 * changes again on top of it: neither copy's work is lost. (Two copies saving in the same few
 * milliseconds can still miss each other.)
 */
async function catchUp(opened: Mine): Promise<void> {
  const text = await opened.backing.read();
  if (text === null || text === opened.text || opened.unsaved[0]?.whole) return;
  const theirs = parse(text, false);
  if (!theirs) return;
  for (const change of opened.unsaved) change.redo(theirs);
  opened.profile = theirs;
  opened.text = text;
  if (opened.locked) problem = null;
  opened.locked = false;
  if (mine === opened) tell();
}

/** Writes are one after another, and each writes the profile as it is by then. */
function save(): void {
  const opened = mine;
  if (!opened || opened.locked) return;
  writing = writing.then(async () => {
    let next: string | null = null;
    try {
      await catchUp(opened).catch((error: unknown) => {
        // A backup is put over a file that cannot be read.
        if (!opened.unsaved[0]?.whole) throw error;
      });
      const now = [...opened.unsaved];
      const text = JSON.stringify(opened.profile, null, 2);
      if (now.length > 0) {
        await opened.backing.write(text);
        opened.text = text;
        opened.unsaved = opened.unsaved.filter((change) => !now.includes(change));
      }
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
    mine.unsaved.push({ redo: edit });
    save();
    tell();
  }
  return out;
}

/**
 * A change whose outcome the caller goes on to show. It is made at once, and this resolves when it
 * has been saved (or could not be), to what it came to on the profile that was saved: what another
 * open copy saved first can make that different from what it came to here.
 */
function settled<T>(edit: (p: Profile) => T, refused?: (out: T) => boolean): Promise<T> {
  let last!: T;
  const make = (p: Profile): T => (last = edit(p));
  change(make);
  const opened = mine;
  if (!opened) return Promise.resolve(last);
  // Refused on the profile this copy has, which changed nothing and so read nothing: another open
  // copy may have saved what it lacked (Pizza Rolls, a chest, an item). Looked for once, and tried again.
  if (refused?.(last)) {
    writing = writing.then(async () => {
      if (mine !== opened) return;
      const text = opened.text;
      await catchUp(opened).catch(() => undefined);
      if (mine === opened && opened.text !== text) change(make);
    });
  }
  const done = async (): Promise<T> => {
    // The second try queues a write of its own.
    for (let queue; queue !== writing;) await (queue = writing);
    return last;
  };
  return done();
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
export const act = (action: ProfileAction): Promise<ActionResult> => {
  // Made again on a newer profile, it must come out the same: the same draws from the same chest,
  // and an item put on stays on if the other copy put it on too.
  const now = Date.now();
  const draws: number[] = [];
  let on: boolean | null = null;
  /** The id of the draft chosen from; null: there was none there. */
  let offer: string | null | undefined;
  return settled((p) => {
    let at = 0;
    const random = (): number => (draws[at++] ??= Math.random());
    if (action.k === 'pickDraft') {
      // From the offer the player chose from, by its id, wherever it is by now: not from another
      // that has moved up to its place since the other copy took it, however alike.
      const ids = nameDrafts(p);
      if (offer === undefined) offer = ids[action.index] ?? null;
      return applyAction(p, { ...action, index: offer === null ? -1 : ids.indexOf(offer) }, now, random);
    }
    if (action.k === 'equip') {
      const is = Object.values(p.equipped).some((ids) => ids.includes(action.item));
      if (on === is) return { ok: true };
      on = !is;
    }
    return applyAction(p, action, now, random);
  }, (result) => !result.ok);
};

/**
 * The last game paid, with the profile as it was just before and just after: enough to take the
 * payment back exactly, as long as nothing else has happened to the profile since.
 */
let lastPaid: { gameId: string; before: Profile; after: string } | null = null;

/** How the game went and what was counted in it, as the history keeps it. */
const told = (result: GameResultMsg) => ({
  seconds: result.seconds,
  outcome: result.draw ? 'draw' as const : result.won ? 'win' as const : 'loss' as const,
  players: result.players,
  place: result.place,
  table: result.table,
  stats: result.stats,
});

/**
 * Pays a finished game into the profile. Null when it has been paid already.
 *
 * A result that replaces one paid before (`supersedes`, `replaces`: the players took that ending
 * back and the game ended again) is never paid on top of it. If the old game was the last thing to happen to the
 * profile, its payment is taken back whole and the new result is paid in its place. Otherwise what
 * it gave (XP, levels and their chests, Pizza Rolls, challenge progress) can no longer be told apart
 * from what came after, so it stands: the history entry is put right, a streak ends if the game was
 * in fact not won, and nothing more is paid.
 */
export const payGame = (result: GameResultMsg): Receipt | null => change(pay(result));
/** The same, resolving once it is saved to what was paid in the end: null too when another open copy turns out to have paid it. */
export const payGameSaved = (result: GameResultMsg): Promise<Receipt | null> => settled(pay(result));

function pay(result: GameResultMsg): (p: Profile) => Receipt | null {
  return (p) => {
    if (p.paidGames.includes(result.gameId)) return null;
    // The newest of the earlier endings that was paid here: away for more than one correction, that
    // is not the one just before (`supersedes`, all an older server names).
    const earlier = [...(result.replaces ?? []), ...(result.supersedes === undefined ? [] : [result.supersedes])];
    const old = earlier.reverse().find((id) => p.paidGames.includes(id));
    if (old !== undefined) {
      if (lastPaid?.gameId === old && JSON.stringify(p) === lastPaid.after) {
        // What the old payment added is not there to be written over: it goes first.
        for (const key of Object.keys(p) as (keyof Profile)[]) if (!(key in lastPaid.before)) delete p[key];
        Object.assign(p, structuredClone(lastPaid.before));
        // Absent from a profile with no draft waiting, so not put back by the line above.
        nameDrafts(p);
        // Still remembered as paid, should the old result ever arrive again.
        p.paidGames = [...p.paidGames, old];
      } else {
        p.paidGames = [...p.paidGames, result.gameId].slice(-PAID_GAMES_KEPT);
        // The old entry's standout card goes with the old ending, also when the real one has none.
        p.matches = normalizeMatches(p.matches.map((m) => {
          if (m.id !== old) return m;
          const { mvp: _gone, ...rest } = m;
          return { ...rest, ...told(result), id: result.gameId, ...(result.mvp ? { mvp: result.mvp } : {}) };
        }));
        if (!result.won || result.draw) p.streak = 0;
        return null;
      }
    }
    const before = structuredClone(p);
    // The deck it was played with (the lobby puts the app's own reading of it, with its name, in
    // the server's place), taken up only here: never for a game that is not paid.
    if (result.deck) setDeck(p, result.deck);
    const receipt = finishGame(p, result.stats, result);
    // Nothing for a game nobody played, and no winner's cards for one a fix decided.
    receipt.cards = receipt.unearned && receipt.unearned !== 'byHand' ? 0 : dropCards(p, result.gameId, receipt.score, receipt.won && !receipt.unearned, Math.random);
    p.paidGames = [...p.paidGames, result.gameId].slice(-PAID_GAMES_KEPT);
    p.matches = [...p.matches, ...normalizeMatches([{
      id: result.gameId,
      at: Date.now(),
      ...told(result),
      deck: p.deck?.name ?? '',
      ...(p.deck?.id ? { deckId: p.deck.id } : {}),
      score: receipt.score,
      xp: receipt.totalXp,
      rolls: receipt.rolls,
      ...(result.mvp ? { mvp: result.mvp } : {}),
    }])].slice(-HISTORY_KEPT);
    lastPaid = { gameId: result.gameId, before, after: JSON.stringify(p) };
    return receipt;
  };
}

/**
 * Notes a game with a computer player in it, for the record of its deck alone: no XP, no rolls, no
 * streak. One that replaces an ending told before takes its place.
 */
export const noteBotGame = (result: GameResultMsg): void =>
  void change((p) => {
    if (p.botMatches.some((m) => m.id === result.gameId)) return null;
    const gone = new Set([result.supersedes, ...(result.replaces ?? [])]);
    p.botMatches = [...p.botMatches.filter((m) => !gone.has(m.id)), ...normalizeMatches([{
      id: result.gameId,
      at: Date.now(),
      ...told(result),
      deck: result.deck?.name ?? '',
      ...(result.deck?.id ? { deckId: result.deck.id } : {}),
      score: 0,
      xp: 0,
      rolls: 0,
      ...(result.mvp ? { mvp: result.mvp } : {}),
    }])].slice(-HISTORY_KEPT);
    return true;
  });

/** What a game against the computer would have been worth, worked out on a copy: nothing is kept. */
export function practiceReceipt(result: GameResultMsg): Receipt {
  const copy = structuredClone(profile());
  if (result.deck) setDeck(copy, result.deck);
  // Nothing is handed over by a game that does not count.
  const { unlocks: _, ...receipt } = finishGame(copy, result.stats, result);
  return receipt;
}

/** A new player id. getRandomValues works over plain http, unlike randomUUID. */
const newPlayerId = (): string => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * The id this player is known by at a table, made the first time it is asked for. None on the testing
 * screen and in demos, nor with a saved profile that cannot be read.
 */
export function myPlayerId(): string | undefined {
  if (!mine || mine.locked) return undefined;
  if (!mine.profile.id) {
    const id = newPlayerId();
    // Another open copy may have made one first: theirs stays.
    change((p) => void (p.id ??= id));
  }
  return mine.profile.id;
}

/** Puts a restored backup in place of the profile. */
export function replaceProfile(next: Profile): void {
  if (!mine) return setPref(TEST_KEY, next);
  // A backup from before there were ids is still this player's.
  if (!next.id && mine.profile.id) next = { ...next, id: mine.profile.id };
  mine.profile = next;
  mine.locked = false;
  mine.unsaved = [{ redo: () => undefined, whole: true }];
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
        if (event.key === STORAGE_KEY && event.newValue !== null) fn();
      });
    },
  };
}
