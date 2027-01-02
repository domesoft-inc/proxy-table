// The app entry: load the player's cards, then into the lobby.
import './ui/styles.css';
// These five are named here only for their place: where two stylesheets say something different
// about the same thing, the later one wins, and the build puts them in the order they are first
// imported. They come before the lobby's and the table's, as they always have.
import './cosmetics/worn.css';
import './store/store.css';
import './store/content/emotes.css';
import './store/wheel.css';
import './progress/progress.css';
import type { CardIndex } from './data/cardIndex.js';
import type { Rescan } from './data/rescan.js';
import { defaultStore } from './data/kvStore.js';
import { loadTokenArt } from './data/tokenArt.js';
import { listenForF11 } from './ui/fullScreen.js';
import { isDesktopApp, setKnownHosts } from './net/serverAddress.js';
import { createSeatStore } from './net/seatStore.js';
import { startCosmetics } from './store/apply.js';
import { draftsWaiting, hasCasino, hasStoreKey, itemEntry } from '@proxytable/shared';
import { browserBacking, onProfile, myPlayerId, noteBotGame, openProfile, payGameSaved, practiceReceipt, profile, profileState, type ProfileBacking } from './progress/profile.js';
import { button, challengeBoard, make, xpBar } from './progress/ui.js';
import { testLevels } from './progress/testLevels.js';
import { onSpectatorResult, shareReceipt } from './progress/social.js';
import './progress/profileSettings.js';
// Listens for decks other players send.
import './ui/deckShare.js';
import { casinoEntrance } from './casino/entrance.js';
import { homeShown } from './ui/roomList.js';
import { deckEditorOpener, openCasinoLayer, openHistoryLayer, openInventoryLayer, showNewsAfterUpdate, showScoreboardLater, showTableResultsLater, storeOpener } from './screens.js';
import { loadFromFolder } from './ui/folderScreen.js';
import { enterLobby } from './ui/lobby.js';
import { Overrides } from './ui/overrides.js';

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

/** The main menu's card (level, XP, Pizza Rolls, inventory), the Store Key and the post-game tally. */
onSpectatorResult((gameId) => void showTableResultsLater(gameId));

export function progression(openShop: () => void, openDeckEditor: () => void) {
  return {
    storeLocked: () => !hasStoreKey(profile()),
    paid(result: Parameters<typeof payGameSaved>[0], done: () => void, index: CardIndex): void {
      // The room tells it again to whoever comes back. Sent again, an old game would be the newest in Drive.
      const again = profile().paidGames.includes(result.gameId);
      // Shown once saved: another open copy of the app may have changed what the game pays, or have paid it.
      void payGameSaved(result).then((receipt) => {
        // An ending that replaces one paid before may pay nothing, and still takes that one's place in Drive.
        const player = receipt || (result.supersedes !== undefined && !again) ? myPlayerId() : undefined;
        if (player && isDesktopApp()) void import('./desktop/statsUpload.js').then((m) => m.saveStats(player, result)).catch(() => {});
        if (!receipt) return;
        shareReceipt(result.gameId, receipt);
        void showScoreboardLater(receipt, done, result, index);
      });
    },
    noted(result: Parameters<typeof payGameSaved>[0], index: CardIndex): void {
      noteBotGame(result);
      // Worked out once: it deals and rolls at random, and the others are to see what this player sees.
      const receipt = practiceReceipt(result);
      shareReceipt(result.gameId, receipt);
      void showScoreboardLater(receipt, () => {}, result, index, true);
    },
    onChange: (fn: () => void) => void onProfile(fn),
    board: (): HTMLElement => challengeBoard(true),
    card(): HTMLElement {
      const card = make('section', 'pg-card pg-head pg-menu');
      const purse = make('b');
      const note = make('p', 'pg-dim');
      const casino = casinoEntrance(openCasinoLayer);
      const say = (): void => {
        const { profile: p, problem } = profileState();
        const items = p.owned.filter((id) => itemEntry(id)).length;
        const waiting = p.chests.length + draftsWaiting(p);
        purse.textContent = `${p.rolls.toLocaleString('en-US')} Pizza Rolls · ${items.toLocaleString('en-US')} items${hasCasino(p) && p.scratchCards?.length ? ` · ${p.scratchCards.length} scratch card${p.scratchCards.length > 1 ? 's' : ''}` : ''}${waiting ? ` · ${waiting} chest${waiting > 1 ? 's' : ''} waiting` : ''}`;
        note.textContent = problem ?? '';
        note.hidden = !problem;
        casino.hidden = !hasCasino(p);
      };
      say();
      const off = onProfile(() => (card.isConnected ? say() : off()));
      const row = make('div', 'pg-head');
      row.append(
        purse,
        button('ptl-btn', 'Inventory', () => openInventoryLayer(openShop, openDeckEditor)),
        button('ptl-btn', 'Match History', openHistoryLayer),
        casino,
      );
      card.append(xpBar(), row, note);
      // Only on the test profile of development pages.
      const tests = testLevels();
      if (tests.length) card.append(make('div', 'pg-head'));
      if (tests.length) card.lastElementChild!.append(...tests);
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
  if (isDesktopApp()) listenForF11();
  const params = new URLSearchParams(location.search);
  const demo = import.meta.env.DEV && params.has('demo');
  // The demo file (demo/fileDemo.ts) says so itself: a file's address cannot be relied on to carry it.
  const fixtures = import.meta.env.DEV && (params.has('fixtures') || 'proxyTableDemo' in globalThis);
  if (import.meta.env.DEV && params.has('workshop')) {
    startCosmetics();
    await (await import('./demo/workshop.js')).startWorkshopDemo();
    return;
  }
  // Set by the desktop workflow on the builds it makes to try (progress/testBuild.ts).
  const testBuild = import.meta.env.VITE_TEST_BUILD === '1';
  // The desktop app looks for a newer version while the cards load; a browser gets the server's copy anyway.
  // First of all, so that a fix can reach a player whose copy fails at anything below.
  // Not a test build: the update would put the released app in its place.
  if (isDesktopApp() && !testBuild) void import('./desktop/update.js').then(async (m) => m.offerUpdate(await m.shellUpdateDeps(), m.updateBar(document.body))).catch(() => {});
  // Loaded before anything is drawn. Demo and fixtures never open it: they show the test profile.
  if (testBuild) {
    const { prepareTestBuild, testBuildBadge } = await import('./progress/testBuild.js');
    prepareTestBuild();
    testBuildBadge(document.body);
  } else if (!demo && !fixtures) await openProfile(await profileBacking());
  // Games played while Drive could not be reached.
  if (isDesktopApp()) void import('./desktop/statsUpload.js').then((m) => m.sendWaitingStats()).catch(() => {});
  try {
    startCosmetics();
  } catch (error) {
    console.error('The theme could not be put on; Proxy Table goes on without it.', error);
  }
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
  // Not waited for: a store that is slow or broken must not hold up the start.
  void loadTokenArt(defaultStore()).catch(() => {});
  const seat = createSeatStore();
  const rejoining = seat.session()?.room;
  const watched = seat.watching();
  let rescanner: Rescan | undefined;
  const onRescan = (rescan: Rescan): void => void (rescanner = rescan);
  // The desktop app keeps its own card folder, kept up to date from the group's shared one; a browser reads the player's Cockatrice folder.
  if (isDesktopApp()) {
    const desktop = await import('./desktop/startScreen.js');
    void import('./desktop/deckFolder.js')
      .then(async (m) => m.keepDeckCopies(defaultStore()))
      .catch(() => {});
    const index = await desktop.prepareLibrary(root, { rejoining, onRescan });
    const library = cardLibrary(index, rescanner);
    const hosting = await import('./desktop/hostCard.js');
    // While this computer hosts, its own server comes first; otherwise the group's hosts in their order.
    const editor = deckEditorOpener(library.cards);
    setKnownHosts(() => [...hosting.ownServer(), ...desktop.savedHosts()]);
    const lobby = enterLobby({ root, index, ...(library.rescan ? { rescan: library.rescan } : {}), overrides, onDeckEditor: editor, onStore: shop, onWorkshop: async () => (await import('./desktop/workshop.js')).openDesktopWorkshop(), progression: progression(shop, editor), hosts: () => [...hosting.ownServer(), ...desktop.savedHosts()], homeExtra: desktop.libraryRow });
    // Not over a game the player is on the way back to, or one they watch: then at the next start.
    if (rejoining === undefined && !watched) void showNewsAfterUpdate(homeShown);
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
