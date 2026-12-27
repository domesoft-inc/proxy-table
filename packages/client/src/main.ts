// The app entry: load the player's cards, then into the lobby.
import './ui/styles.css';
import type { CardIndex } from './data/cardIndex.js';
import type { Rescan } from './data/rescan.js';
import { defaultStore } from './data/kvStore.js';
import { isDesktopApp } from './net/serverAddress.js';
import { createSeatStore } from './net/seatStore.js';
import { openDeckEditor } from './ui/deckEditor/index.js';
import { startCosmetics } from './store/apply.js';
import { openStore } from './store/store.js';
import { openInventory } from './store/inventory.js';
import { openHistory } from './progress/history.js';
import { hasStoreKey, itemEntry } from '@proxytable/shared';
import { browserBacking, onProfile, openProfile, payGame, profile, profileState, useDeck, type ProfileBacking } from './progress/profile.js';
import { button, challengeBoard, make, xpBar } from './progress/ui.js';
import './progress/profileSettings.js';
import { mvpCard } from './progress/mvpCard.js';
import { showScoreboard } from './progress/scoreboard.js';
import { backOf } from './ui/cardBacks.js';
import { loadFromFolder } from './ui/folderScreen.js';
import { enterLobby } from './ui/lobby.js';
import { Overrides } from './ui/overrides.js';

/**
 * The home screen's Deck editor button: the editor opens over the whole window and the home screen,
 * with its live room list, is still there underneath when the player comes back.
 */
function deckEditorOpener(cards: () => CardIndex): () => void {
  let open = false;
  return () => {
    if (open) return;
    open = true;
    const layer = document.createElement('div');
    layer.className = 'deck-editor-layer';
    layer.style.cssText = 'position:fixed;inset:0;z-index:50;background:var(--pt-bg,#0d1017)';
    document.body.append(layer);
    openDeckEditor(layer, {
      index: cards(),
      onClose: () => {
        layer.remove();
        open = false;
      },
    });
  };
}

/**
 * The cards of this run, which "Re-scan cards" on the home screen replaces: the lobby gets the
 * re-scan, and whatever is opened later asks for the newest ones.
 */
function cardLibrary(first: CardIndex, rescan: Rescan | undefined): { cards: () => CardIndex; rescan?: Rescan } {
  let index = first;
  if (!rescan) return { cards: () => index };
  return {
    cards: () => index,
    async rescan(current, ui) {
      const result = await rescan(current, ui);
      if (result) index = result.index;
      return result;
    },
  };
}

/** The store, over the lobby the same way the deck editor is. */
function storeOpener(): (show?: 'all' | 'owned') => void {
  let open = false;
  return (show = 'all') => {
    if (open) return;
    open = true;
    const layer = document.createElement('div');
    layer.className = 'store-layer';
    document.body.append(layer);
    openStore(layer, {
      show,
      onClose: () => {
        layer.remove();
        open = false;
      },
    });
  };
}

/** The main menu's card (level, XP, Pizza Rolls, inventory), the Store Key and the post-game tally. */
function progression(openShop: () => void, openDeckEditor: () => void) {
  return {
    storeLocked: () => !hasStoreKey(profile()),
    deck: useDeck,
    paid(result: Parameters<typeof payGame>[0], done: () => void, index: CardIndex): void {
      const receipt = payGame(result);
      const { stats, mvp, seconds, table } = result;
      if (receipt) showScoreboard(receipt, done, { stats, mvp, seconds, table, card: mvpCard(index), backs: table.map((_, seat) => backOf(seat)) });
    },
    onChange: (fn: () => void) => void onProfile(fn),
    board: (): HTMLElement => challengeBoard(true),
    card(): HTMLElement {
      const card = make('section', 'pg-card pg-head');
      const purse = make('b');
      const note = make('p', 'pg-dim');
      const say = (): void => {
        const { profile: p, problem } = profileState();
        const items = p.owned.filter((id) => itemEntry(id)).length;
        const waiting = p.chests.length + p.drafts.length;
        purse.textContent = `${p.rolls.toLocaleString('en-US')} Pizza Rolls · ${items.toLocaleString('en-US')} items${waiting ? ` · ${waiting} chest${waiting > 1 ? 's' : ''} waiting` : ''}`;
        note.textContent = problem ?? '';
        note.hidden = !problem;
      };
      say();
      const off = onProfile(() => (card.isConnected ? say() : off()));
      card.append(
        xpBar(),
        purse,
        button('ptl-btn', 'Inventory', () => {
          const layer = make('div', 'store-layer');
          document.body.append(layer);
          openInventory(layer, { onClose: () => layer.remove(), onShop: openShop, onDeckEditor: openDeckEditor });
        }),
        button('ptl-btn', 'Match History', () => {
          const layer = make('div', 'store-layer');
          document.body.append(layer);
          openHistory(layer, () => layer.remove());
        }),
        note,
      );
      return card;
    },
  };
}

/** Where this player's profile is kept: a file in the desktop app, else this browser. */
async function profileBacking(): Promise<ProfileBacking> {
  if (!isDesktopApp()) return browserBacking();
  try {
    return await (await import('./desktop/profileFile.js')).profileFile();
  } catch (error) {
    const fail = (): Promise<never> => Promise.reject(error);
    return { read: fail, write: fail };
  }
}

export async function startApp(root: HTMLElement): Promise<void> {
  const params = new URLSearchParams(location.search);
  const demo = import.meta.env.DEV && params.has('demo');
  const fixtures = import.meta.env.DEV && params.has('fixtures');
  // Loaded before anything is drawn. Demo and fixtures never open it: they show the test profile.
  if (!demo && !fixtures) await openProfile(await profileBacking());
  startCosmetics();
  // The desktop app looks for a newer version while the cards load; a browser gets the server's copy anyway.
  if (isDesktopApp()) void import('./desktop/update.js').then(async (m) => m.offerUpdate(await m.shellUpdateDeps(), m.updateBar(document.body))).catch(() => {});
  // Demo and fixtures exist only on the dev server; production builds leave them out.
  if (demo) {
    const { startDemo } = await import('./demo/demo.js');
    startDemo(root, { lobby: params.get('demo') === 'lobby', rules: params.get('demo') === 'rules', playtest: params.get('demo') === 'playtest', duel: params.get('demo') === 'duel' });
    return;
  }
  if (fixtures) {
    // The real lobby and game server, with invented cards and decks instead of a Cockatrice folder.
    const { fixtureServices } = await import('./demo/fixtures.js');
    const services = fixtureServices(root);
    const shop = storeOpener();
    const editor = deckEditorOpener(() => services.index);
    enterLobby({ ...services, onDeckEditor: editor, onStore: shop, progression: progression(shop, editor) });
    return;
  }
  const shop = storeOpener();
  const overrides = await Overrides.load(defaultStore());
  const rejoining = createSeatStore().session()?.room;
  let rescanner: Rescan | undefined;
  const onRescan = (rescan: Rescan): void => void (rescanner = rescan);
  // The desktop app keeps its own card folder, kept up to date from the group's shared one; a browser reads the player's Cockatrice folder.
  if (isDesktopApp()) {
    const desktop = await import('./desktop/startScreen.js');
    const index = await desktop.prepareLibrary(root, { rejoining, onRescan });
    const library = cardLibrary(index, rescanner);
    const hosting = await import('./desktop/hostCard.js');
    // While this computer hosts, its own server comes first; otherwise the group's hosts in their order.
    const editor = deckEditorOpener(library.cards);
    const lobby = enterLobby({ root, index, ...(library.rescan ? { rescan: library.rescan } : {}), overrides, onDeckEditor: editor, onStore: shop, progression: progression(shop, editor), hosts: () => [...hosting.ownServer(), ...desktop.savedHosts()], homeExtra: desktop.libraryRow });
    let hostingNow = false;
    const host = hosting.theHosting(desktop.savedHosts);
    host.onChange(() => {
      const on = host.state.step === 'on';
      if (on !== hostingNow) lobby.findServer();
      hostingNow = on;
    });
    return;
  }
  const index = await loadFromFolder(root, { rejoining, onRescan });
  const library = cardLibrary(index, rescanner);
  const editor = deckEditorOpener(library.cards);
  enterLobby({ root, index, ...(library.rescan ? { rescan: library.rescan } : {}), overrides, onDeckEditor: editor, onStore: shop, progression: progression(shop, editor) });
}

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app element');
void startApp(root);
