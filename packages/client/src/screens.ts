// The screens that open over the home screen: the deck editor, the Store, the Inventory, XP and
// Challenges, Match History, the Casino, the patch notes, and the scoreboard after a game. None of them is needed to get to a
// table, so the code of each is fetched the first time it is opened, not when the app starts.
import { casinoMusic } from './audio/musicPlayer.js';
import type { CardIndex } from './data/cardIndex.js';
import { noteSeen, updated } from './data/seenVersion.js';
import { coverOpen } from './ui/escape.js';
import type { MatchReport } from './progress/scoreboard.js';
import type { payGameSaved } from './progress/profile.js';
import { backOf } from './ui/cardBacks.js';
import { escapeLayer } from './ui/escape.js';

type GameResult = Parameters<typeof payGameSaved>[0];
type Receipt = NonNullable<Awaited<ReturnType<typeof payGameSaved>>>;

/**
 * Puts `layer` over the window and puts the screen in it once the screen's code has arrived:
 * `load` fetches the code and answers with what puts the screen up. Until then the layer says it is
 * loading and can be closed, by its button or with Escape, and code that arrives after that is not
 * put up. If the code cannot be fetched (the server went away, or was updated under an open page),
 * the layer says so and can be closed the same way: nothing else in the app depends on it.
 */
export function openLayer(layer: HTMLElement, load: () => Promise<() => void>, onGone: () => void = () => {}): void {
  let gone = false;
  const close = (): void => {
    if (gone) return;
    gone = true;
    escape.set(false);
    layer.remove();
    onGone();
  };
  // Through the one order of things Escape closes (ui/escape.ts), and only until the screen is up:
  // from then on the keys are the screen's own.
  const escape = escapeLayer(close);
  const say = (text: string): void => {
    const note = document.createElement('p');
    note.textContent = text;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ptl-btn';
    button.textContent = 'Close';
    button.addEventListener('click', close);
    const box = document.createElement('div');
    box.style.cssText = 'padding:24px;display:grid;gap:12px;justify-items:start';
    box.append(note, button);
    layer.replaceChildren(box);
    escape.set(true);
  };
  say('Loading…');
  document.body.append(layer);
  load()
    .then((show) => {
      if (gone) return;
      escape.set(false);
      layer.replaceChildren();
      show();
    })
    .catch((error: unknown) => {
      console.error('A screen could not be loaded.', error);
      if (!gone) say('This screen could not be loaded. Reload the page (F5) and try again.');
    });
}

function layerOf(className: string, cssText = ''): HTMLElement {
  const layer = document.createElement('div');
  layer.className = className;
  if (cssText) layer.style.cssText = cssText;
  return layer;
}

/**
 * The home screen's Deck editor button: the editor opens over the whole window and the home screen,
 * with its live room list, is still there underneath when the player comes back.
 */
export function deckEditorOpener(cards: () => CardIndex): (closed?: () => void) => void {
  let open = false;
  return (closed) => {
    if (open) return;
    open = true;
    const layer = layerOf('deck-editor-layer', 'position:fixed;inset:0;z-index:50;background:var(--pt-bg,#0d1017)');
    const onClose = (): void => {
      layer.remove();
      open = false;
      closed?.();
    };
    openLayer(layer, async () => {
      const { openDeckEditor } = await import('./ui/deckEditor/index.js');
      return () => void openDeckEditor(layer, { index: cards(), onClose });
    }, () => void (open = false));
  };
}

/** The store, over the lobby the same way the deck editor is. */
export function storeOpener(): (show?: 'all' | 'owned') => void {
  let open = false;
  return (show = 'all') => {
    if (open) return;
    open = true;
    const layer = layerOf('store-layer');
    const onClose = (): void => {
      layer.remove();
      open = false;
    };
    openLayer(layer, async () => {
      const { openStore } = await import('./store/store.js');
      return () => void openStore(layer, { show, onClose });
    }, () => void (open = false));
  };
}

export function openInventoryLayer(onShop: () => void, onDeckEditor: () => void): void {
  const layer = layerOf('store-layer');
  openLayer(layer, async () => {
    const { openInventory } = await import('./store/inventory.js');
    return () => void openInventory(layer, { onClose: () => layer.remove(), onShop, onDeckEditor });
  });
}

export function openCasinoLayer(): void {
  const layer = layerOf('store-layer');
  const leave = (): void => {
    casinoMusic(false);
    layer.remove();
  };
  openLayer(
    layer,
    async () => {
      const { openCasino } = await import('./casino/casino.js');
      return () => {
        casinoMusic(true);
        openCasino(layer, leave);
      };
    },
    leave,
  );
}

export function openHistoryLayer(): void {
  const layer = layerOf('store-layer');
  openLayer(layer, async () => {
    const { openHistory } = await import('./progress/history.js');
    return () => openHistory(layer, () => layer.remove());
  });
}

/** The home screen's "What's new" button: the patch notes of every version so far. */
export async function openPatchNotesLater(atHome: () => boolean = () => true): Promise<void> {
  try {
    const notes = await import('./ui/patchNotes.js');
    // Not over a game the player went into meanwhile.
    if (atHome()) notes.openPatchNotes();
  } catch (error) {
    console.error('The patch notes could not be loaded.', error);
  }
}

/** The first start after an update: what is new since the version this player had. Shown once; at the next start when they have left the home screen by then. */
export async function showNewsAfterUpdate(atHome: () => boolean = () => true): Promise<void> {
  let playedBefore = false;
  try {
    // The player's name, kept since long before the last version seen was.
    playedBefore = localStorage.getItem('proxytable:name') !== null;
  } catch {
    // Without storage every start looks like the first: nothing is shown.
  }
  const news = updated(playedBefore);
  if (!news) return;
  try {
    const notes = await import('./ui/patchNotes.js');
    // (Not behind Settings or a question that is open: the next start shows them.)
    if (!atHome() || coverOpen()) return;
    notes.showNews(news.from);
    noteSeen();
  } catch (error) {
    console.error('The patch notes could not be loaded.', error);
  }
}

/**
 * The scoreboard of a game that has been paid. If its code cannot be fetched the player goes on
 * as if they had closed it: the game is already saved.
 */
export async function showScoreboardLater(receipt: Receipt, done: () => void, result: GameResult, index: CardIndex, practice = false): Promise<void> {
  const { stats, advanced, mvp, seconds, table } = result;
  // The backs as they are now: the seats may have changed by the time the code arrives.
  const match: Omit<MatchReport, 'card'> = { stats, ...(advanced ? { advanced } : {}), mvp, seconds, table, backs: table.map((_, seat) => backOf(seat)), ...(result.gameId ? { gameId: result.gameId } : {}), ...(practice ? { practice } : {}) };
  try {
    const [{ showScoreboard }, { mvpCard }] = await Promise.all([import('./progress/scoreboard.js'), import('./progress/mvpCard.js')]);
    showScoreboard(receipt, done, { ...match, card: mvpCard(index, mvp) });
  } catch (error) {
    console.error('The scoreboard could not be loaded.', error);
    done();
  }
}

/** For someone who watched a game to its end: everyone's receipts. */
export async function showTableResultsLater(gameId: string): Promise<void> {
  try {
    const { showTableResults } = await import('./progress/scoreboard.js');
    showTableResults(gameId);
  } catch (error) {
    console.error('The results could not be loaded.', error);
  }
}
