// The screens that open over the home screen: the deck editor, the Store, the Inventory, XP and
// Challenges, Match History, and the scoreboard after a game. None of them is needed to get to a
// table, so the code of each is fetched the first time it is opened, not when the app starts.
import type { CardIndex } from './data/cardIndex.js';
import type { MatchReport } from './progress/scoreboard.js';
import type { payGameSaved } from './progress/profile.js';
import { backOf } from './ui/cardBacks.js';

type GameResult = Parameters<typeof payGameSaved>[0];
type Receipt = NonNullable<Awaited<ReturnType<typeof payGameSaved>>>;

/**
 * Puts `layer` over the window and fills it once the screen's code has arrived. If the code
 * cannot be fetched (the server went away, or was updated under an open page), the layer says so
 * and can be closed: nothing else in the app depends on it.
 */
export function openLayer(layer: HTMLElement, fill: () => Promise<void>, onGone: () => void = () => {}): void {
  document.body.append(layer);
  fill().catch((error: unknown) => {
    console.error('A screen could not be loaded.', error);
    const note = document.createElement('p');
    note.textContent = 'This screen could not be loaded. Reload the page (F5) and try again.';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ptl-btn';
    close.textContent = 'Close';
    close.addEventListener('click', () => {
      layer.remove();
      onGone();
    });
    const box = document.createElement('div');
    box.style.cssText = 'padding:24px;display:grid;gap:12px;justify-items:start';
    box.append(note, close);
    layer.replaceChildren(box);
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
export function deckEditorOpener(cards: () => CardIndex): () => void {
  let open = false;
  return () => {
    if (open) return;
    open = true;
    const layer = layerOf('deck-editor-layer', 'position:fixed;inset:0;z-index:50;background:var(--pt-bg,#0d1017)');
    const onClose = (): void => {
      layer.remove();
      open = false;
    };
    openLayer(layer, async () => void (await import('./ui/deckEditor/index.js')).openDeckEditor(layer, { index: cards(), onClose }), () => void (open = false));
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
    openLayer(layer, async () => void (await import('./store/store.js')).openStore(layer, { show, onClose }), () => void (open = false));
  };
}

export function openInventoryLayer(onShop: () => void, onDeckEditor: () => void): void {
  const layer = layerOf('store-layer');
  openLayer(layer, async () => void (await import('./store/inventory.js')).openInventory(layer, { onClose: () => layer.remove(), onShop, onDeckEditor }));
}

export function openHubLayer(): void {
  const layer = layerOf('store-layer');
  openLayer(layer, async () => (await import('./progress/hub.js')).openHub(layer, () => layer.remove()));
}

export function openHistoryLayer(): void {
  const layer = layerOf('store-layer');
  openLayer(layer, async () => (await import('./progress/history.js')).openHistory(layer, () => layer.remove()));
}

/**
 * The scoreboard of a game that has been paid. If its code cannot be fetched the player goes on
 * as if they had closed it: the game is already saved.
 */
export async function showScoreboardLater(receipt: Receipt, done: () => void, result: GameResult, index: CardIndex): Promise<void> {
  const { stats, mvp, seconds, table } = result;
  // The backs as they are now: the seats may have changed by the time the code arrives.
  const match: Omit<MatchReport, 'card'> = { stats, mvp, seconds, table, backs: table.map((_, seat) => backOf(seat)) };
  try {
    const [{ showScoreboard }, { mvpCard }] = await Promise.all([import('./progress/scoreboard.js'), import('./progress/mvpCard.js')]);
    showScoreboard(receipt, done, { ...match, card: mvpCard(index) });
  } catch (error) {
    console.error('The scoreboard could not be loaded.', error);
    done();
  }
}
