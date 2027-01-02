// The host's controls for the computer player: seating it, the deck it is given, its level and its
// remarks, and the button on the home screen.
import { DEFAULT_SETTINGS, type BotInfo, type BotMsg, type PlayerView } from '@proxytable/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asFake, type FakeElement } from '../testing/fakeDom.js';
import { deckIndex, makeView, playerSummary, settle, SOLDIERS, useFakeDom } from '../testing/tableKit.js';
import { recentDecks, type OwnDeck } from './botDecks.js';
import { BOT_NAME, createBotPanel, type BotMatMsg } from './botPanel.js';
import { summaryEvil } from './evilShare.js';
import { selectDeck, type DeckSelection } from './lobbyModel.js';
import { createRoomList } from './roomList.js';

useFakeDom();

const byClass = (root: FakeElement, name: string): FakeElement => root.find(name, (el) => el.className.split(' ').includes(name));

const index = deckIndex(async () => SOLDIERS);

function view(names: string[], seat = 0): PlayerView {
  return makeView({ seat, started: false, turn: null, settings: DEFAULT_SETTINGS, players: names.map((name, i) => playerSummary(i, {}, { name, hasDeck: false, connected: true })) });
}
const bot = (seat: number, more: Partial<BotInfo> = {}): BotInfo => ({ seat, level: 'steady', quiet: false, ...more });

function panel(mine: DeckSelection | null = null, own: () => Promise<OwnDeck | null> = async () => null) {
  const sent: BotMsg[] = [];
  const mats: BotMatMsg[] = [];
  const state = { mine };
  const p = createBotPanel({ index, mine: () => state.mine, send: (m) => void (m.t === 'bot' ? sent.push(m) : mats.push(m)), own, mat: async () => ({ kind: 'preset', id: 'ocean', fit: 'cover' }) });
  return { mats, p, root: asFake(p.element), sent, state };
}
/** Until his search for a deck is over: it lets the page draw first. */
const searched = async (): Promise<void> => {
  await new Promise((done) => setTimeout(done, 40));
  await settle();
};
const given = (sent: BotMsg[]) => sent.filter((m) => m.op === 'give');

afterEach(() => vi.unstubAllGlobals());

describe('the computer player box', () => {
  it('is for the host of a rules room on a server that has one', () => {
    const { p, root } = panel();
    p.update(view(['Ann']), undefined, true);
    expect(root.hidden).toBe(true);
    p.update(view(['Bob', 'Ann'], 1), [], true);
    expect(root.hidden).toBe(true);
    p.update(view(['Ann']), [], true);
    expect(root.hidden).toBe(false);
  });

  it('asks for one, up to a full table, and only with a connection', () => {
    const { p, root, sent } = panel();
    const add = (): FakeElement => byClass(root, 'ptl-bot-add');
    p.update(view(['Ann']), [], false);
    expect(add().disabled).toBe(true);
    p.update(view(['Ann']), [], true);
    add().click();
    expect(sent).toEqual([{ t: 'bot', op: 'add' }]);
    p.update(view(['Ann', 'Bob', 'Cat', BOT_NAME]), [bot(3)], true);
    expect(add().hidden).toBe(true);
  });

  it('has him bring his own deck, says which, and finds another when asked', async () => {
    const deck = await selectDeck(index, 'Soldiers.cod');
    let n = 0;
    const { p, root, sent } = panel(deck, async () => ({ selection: { ...deck }, about: `deck number ${++n}`, key: String(n) }));
    const v = view(['Ann', BOT_NAME]);
    const say = (): string => root.textContent;
    p.update(v, [bot(1)], true);
    expect(say()).toContain('Choosing his deck');
    expect(given(sent)).toEqual([]);
    // (On a busy computer the search takes longer than the usual wait.)
    await vi.waitFor(() => expect(say()).toContain('Playing deck number 1'), 5000);
    const first = given(sent).length;
    expect(first).toBeGreaterThan(1);
    p.update(v, [bot(1)], true);
    expect(given(sent)).toHaveLength(first);
    byClass(root, 'ptl-bot-own').click();
    await vi.waitFor(() => expect(say()).toContain('Playing deck number 2'), 5000);
    expect(given(sent)).toHaveLength(first * 2);
  });

  it('says how evil each deck it gives him is, whatever the host shares of their own', async () => {
    const deck = await selectDeck(index, 'Soldiers.cod');
    const { p, root, sent } = panel(deck, async () => ({ selection: { ...deck }, about: 'a deck', key: 'A' }));
    p.update(view(['Ann', BOT_NAME]), [bot(1)], true);
    await searched();
    byClass(root, 'ptl-bot-copy').click();
    const decks = given(sent).filter((m) => m.msg.t === 'deck');
    expect(decks.length).toBe(2);
    const { score } = summaryEvil(deck.summary, deck.commanders, index);
    expect(decks.map((m) => m.evil)).toEqual([score, score]);
  });

  it('tells the room the choices saved here, and nothing else that was written with them', () => {
    const saved = (text: string): BotMsg[] => {
      vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'proxytable.botOptions' ? text : null), setItem: () => {} });
      const { p, sent } = panel();
      p.update(view(['Ann']), [], true, { personalities: true, chat: true, cosmetics: true });
      return sent;
    };
    expect(saved('{"chat":false}')).toEqual([{ t: 'bot', op: 'options', chat: false }]);
    expect(saved('{"chat":false,"cosmetics":"no","op":"remove","t":"leave","seat":1}')).toEqual([{ t: 'bot', op: 'options', chat: false }]);
    // Nothing of use saved: nothing to say.
    for (const text of ['{}', 'null', '7', '{"chat":"off"}', '{"chat":true}', 'not json']) expect(saved(text)).toEqual([]);
  });

  it('remembers as played only the deck he keeps', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    const deck = await selectDeck(index, 'Soldiers.cod');
    let n = 0;
    const { p, root } = panel(deck, async () => ({ selection: { ...deck }, about: `deck number ${++n}`, key: `Deck ${n}` }));
    const v = view(['Ann', BOT_NAME]);
    p.update(v, [bot(1)], true);
    await searched();
    expect(recentDecks()).toEqual(['Deck 1']);
    // Turned down for another: the first was never played.
    byClass(root, 'ptl-bot-own').click();
    await searched();
    expect(recentDecks()).toEqual(['Deck 2']);
    // Nor is the one he had when the host gives him a copy of theirs, or sends him away.
    byClass(root, 'ptl-bot-copy').click();
    expect(recentDecks()).toEqual([]);
    byClass(root, 'ptl-bot-own').click();
    await searched();
    expect(recentDecks()).toEqual(['Deck 3']);
    p.update(view(['Ann']), [], true);
    expect(recentDecks()).toEqual([]);
    // Nor one found after the host stopped waiting for it: given a copy, or sent away, mid-search.
    p.update(v, [bot(1)], true);
    byClass(root, 'ptl-bot-copy').click();
    await searched();
    expect(recentDecks()).toEqual([]);
    expect(root.textContent).toContain('Playing a copy of your deck');
    byClass(root, 'ptl-bot-own').click();
    p.update(view(['Ann']), [], true);
    await searched();
    expect(recentDecks()).toEqual([]);
  });

  it('offers another again once a search the host did not wait for is over', async () => {
    const deck = await selectDeck(index, 'Soldiers.cod');
    const { p, root } = panel(deck, async () => ({ selection: { ...deck }, about: 'a deck', key: 'A' }));
    p.update(view(['Ann', BOT_NAME]), [bot(1)], true);
    byClass(root, 'ptl-bot-copy').click();
    expect(byClass(root, 'ptl-bot-own').disabled).toBe(true);
    await searched();
    expect(byClass(root, 'ptl-bot-own').disabled).toBe(false);
  });

  it('sends nothing found after the waiting room is gone', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    const deck = await selectDeck(index, 'Soldiers.cod');
    const { p, sent, mats } = panel(deck, async () => ({ selection: { ...deck }, about: 'a deck', key: 'A' }));
    p.update(view(['Ann', BOT_NAME]), [bot(1, { open: false })], true);
    p.destroy();
    await searched();
    expect(given(sent)).toEqual([]);
    expect(mats).toEqual([]);
    expect(recentDecks()).toEqual([]);
  });

  it('drops what it finds once the game has started, before the table is drawn', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    const deck = await selectDeck(index, 'Soldiers.cod');
    const { p, sent, mats } = panel(deck, async () => ({ selection: { ...deck }, about: 'a deck', key: 'A' }));
    const v = view(['Ann', BOT_NAME]);
    p.update(v, [bot(1, { open: false })], true);
    p.update({ ...v, started: true }, [bot(1, { open: false })], true);
    await searched();
    expect(given(sent)).toEqual([]);
    expect(mats).toEqual([]);
    expect(recentDecks()).toEqual([]);
  });

  it('says so when he can make no deck, and leaves one he already has alone', async () => {
    const a = panel();
    a.p.update(view(['Ann', BOT_NAME]), [bot(1)], true);
    await searched();
    expect(a.root.textContent).toContain('Choose one for him');
    let asked = 0;
    const b = panel(null, async () => (asked++, null));
    const v = makeView({ seat: 0, started: false, turn: null, settings: DEFAULT_SETTINGS, players: [playerSummary(0, {}, { name: 'Ann' }), playerSummary(1, {}, { name: BOT_NAME, hasDeck: true })] });
    b.p.update(v, [bot(1)], true);
    await searched();
    expect(asked).toBe(0);
    expect(b.sent).toEqual([]);
  });

  it('says so when what looks for his deck could not be loaded, and can look again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const deck = await selectDeck(index, 'Soldiers.cod');
    const own = vi.fn<() => Promise<OwnDeck | null>>().mockRejectedValueOnce(new Error('not fetched')).mockResolvedValue({ selection: deck, about: 'Soldiers', key: 'Soldiers' });
    const { p, root, sent } = panel(null, own);
    p.update(view(['Ann', BOT_NAME]), [bot(1)], true);
    await vi.waitFor(() => expect(root.textContent).toContain('could not be loaded. Choose one for him.'), 5000);
    expect(given(sent)).toEqual([]);
    byClass(root, 'ptl-bot-own').click();
    await vi.waitFor(() => expect(root.textContent).toContain('Playing Soldiers'), 5000);
    vi.restoreAllMocks();
  });

  it('gives a deck he already had up for another of his own, a copy or a chosen one, and leaves his mat', async () => {
    const deck = await selectDeck(index, 'Soldiers.cod');
    const seated = makeView({ seat: 0, started: false, turn: null, settings: DEFAULT_SETTINGS, players: [playerSummary(0, {}, { name: 'Ann' }), playerSummary(1, {}, { name: BOT_NAME, hasDeck: true })] });
    for (const button of ['ptl-bot-own', 'ptl-bot-copy']) {
      const { p, root, sent, mats } = panel(deck, async () => ({ selection: { ...deck }, about: 'a deck of his', key: 'A' }));
      p.update(seated, [bot(1, { open: false })], true);
      expect(root.textContent).toContain(BOT_NAME + ' has a deck.');
      byClass(root, button).click();
      await searched();
      expect(root.textContent).toContain(button === 'ptl-bot-own' ? 'Playing a deck of his' : 'Playing a copy of your deck');
      expect(given(sent).filter((m) => m.op === 'give' && m.msg.t === 'deck')).toHaveLength(1);
      // The same deck does not go twice, and the mat he sat down with is his still.
      p.update(seated, [bot(1, { open: false })], true);
      await settle();
      expect(given(sent).filter((m) => m.op === 'give' && m.msg.t === 'deck')).toHaveLength(1);
      expect(mats).toEqual([]);
    }
  });

  it('after a server that lost him: keeps saying what it said of a deck left alone, and gives a replaced one again with a mat', async () => {
    const deck = await selectDeck(index, 'Soldiers.cod');
    const seated = makeView({ seat: 0, started: false, turn: null, settings: DEFAULT_SETTINGS, players: [playerSummary(0, {}, { name: 'Ann' }), playerSummary(1, {}, { name: BOT_NAME, hasDeck: true })] });
    const bare = view(['Ann', BOT_NAME]);
    const decks = (sent: BotMsg[]) => given(sent).filter((m) => m.op === 'give' && m.msg.t === 'deck');
    const left = panel(deck);
    left.p.update(seated, [bot(1, { open: false })], true);
    left.p.update(bare, [bot(1, { open: false })], false);
    left.p.update(bare, [bot(1, { open: false })], true);
    await searched();
    expect(left.sent).toEqual([]);
    expect(left.mats).toEqual([]);

    const copied = panel(deck);
    copied.p.update(seated, [bot(1, { open: false })], true);
    byClass(copied.root, 'ptl-bot-copy').click();
    expect(decks(copied.sent)).toHaveLength(1);
    copied.p.update(bare, [bot(1, { open: false })], false);
    copied.p.update(bare, [bot(1, { open: false })], true);
    await settle();
    expect(decks(copied.sent)).toHaveLength(2);
    expect(copied.mats).toHaveLength(1);
  });

  it('lays him a mat once, where the server can', async () => {
    const { p, mats } = panel();
    const v = view(['Ann', BOT_NAME]);
    p.update(v, [bot(1)], true);
    await settle();
    expect(mats).toEqual([]);
    for (let i = 0; i < 2; i++) p.update(v, [bot(1, { open: false })], true);
    await settle();
    expect(mats).toEqual([{ t: 'playmat', seat: 1, mat: { kind: 'preset', id: 'ocean', fit: 'cover' } }]);
  });

  it('opens his hand to watchers, where the server can', () => {
    const { p, root, sent } = panel();
    const v = view(['Ann', BOT_NAME]);
    p.update(v, [bot(1)], true);
    expect(byClass(root, 'ptl-bot-open').hidden).toBe(true);
    p.update(v, [bot(1, { open: false })], true);
    const label = byClass(root, 'ptl-bot-open');
    expect(label.hidden).toBe(false);
    const box = label.find('box', (el) => el.tagName === 'input');
    (box as unknown as { checked: boolean }).checked = true;
    box.dispatch('change');
    expect(sent.at(-1)).toEqual({ t: 'bot', op: 'set', seat: 1, open: true });
  });

  it('gives it a copy of the host\'s deck when asked, and again when the host changes deck', async () => {
    const deck = await selectDeck(index, 'Soldiers.cod');
    const { p, root, sent, state } = panel();
    const v = view(['Ann', BOT_NAME]);
    p.update(v, [bot(1)], true);
    byClass(root, 'ptl-bot-copy').click();
    expect(sent).toEqual([]);
    state.mine = deck;
    p.update(v, [bot(1)], true);
    p.update(v, [bot(1)], true);
    const first = given(sent);
    expect(first[0]).toMatchObject({ seat: 1, msg: { t: 'rulesCards', reset: true } });
    expect(first.at(-1)).toMatchObject({ seat: 1, msg: { t: 'deck' } });
    expect(first.filter((m) => m.op === 'give' && m.msg.t === 'deck')).toHaveLength(1);
    // Nothing of the player's own goes with it.
    expect(JSON.stringify(first)).not.toMatch(/looks/);
    state.mine = { ...deck };
    p.update(v, [bot(1)], true);
    expect(given(sent)).toHaveLength(first.length * 2);
  });

  it('gives a deck once the connection is back when it went before the deck was on its way', async () => {
    vi.resetModules();
    const fresh = await import('./botPanel.js');
    const sent: BotMsg[] = [];
    const p = fresh.createBotPanel({ index, mine: () => deck, send: (m) => void (m.t === 'bot' && sent.push(m)), own: async () => null, mat: async () => ({ kind: 'preset', id: 'ocean', fit: 'cover' }) });
    const deck = await selectDeck(index, 'Soldiers.cod');
    const v = view(['Ann', BOT_NAME]);
    const evil = await import('../data/evilList.js');
    expect(evil.evilKnown()).toBe(false);
    p.update(v, [bot(1)], true);
    byClass(asFake(p.element), 'ptl-bot-copy').click();
    p.update(v, [bot(1)], false);
    await evil.loadEvil();
    await settle();
    expect(given(sent)).toEqual([]);
    p.update(v, [bot(1)], true);
    await settle();
    expect(given(sent).at(-1)).toMatchObject({ seat: 1, msg: { t: 'deck' } });
  });

  it('keeps a deck chosen for it when the host changes theirs, until "Copy my deck"', async () => {
    const deck = await selectDeck(index, 'Soldiers.cod');
    const { p, root, sent, state } = panel(deck);
    const v = view(['Ann', BOT_NAME]);
    p.update(v, [bot(1)], true);
    const box = root.find('decks', (el) => el.tagName === 'details');
    (box as unknown as { open: boolean }).open = true;
    box.dispatch('toggle');
    await settle();
    root.find('a deck', (el) => el.tagName === 'button' && el.dataset.file === 'Soldiers.cod').click();
    await settle();
    const n = given(sent).length;
    state.mine = { ...deck };
    p.update(v, [bot(1)], true);
    expect(given(sent)).toHaveLength(n);
    byClass(root, 'ptl-bot-copy').click();
    expect(given(sent).length).toBeGreaterThan(n);
  });

  it('changes level and remarks, and removes it, at the seat it has now', () => {
    const { p, root, sent } = panel();
    p.update(view(['Ann', 'Bob', BOT_NAME]), [bot(2)], true);
    p.update(view(['Ann', BOT_NAME]), [bot(1, { quiet: true })], true);
    const level = root.find('level', (el) => el.tagName === 'select');
    level.value = 'gentle';
    level.dispatch('change');
    byClass(root, 'ptl-bot-remove').click();
    expect(sent).toEqual([{ t: 'bot', op: 'set', seat: 1, level: 'gentle' }, { t: 'bot', op: 'remove', seat: 1 }]);
    p.update(view(['Ann']), [], true);
    expect(root.elements().some((el) => el.className === 'ptl-bot')).toBe(false);
  });
});

it('the home screen offers a game against it once there is a name', () => {
  const asked: string[] = [];
  const screen = createRoomList({ cardsReady: 1, name: '', hasSeatKey: () => false, onCreate: () => {}, onJoin: () => {}, onWatch: () => {}, onVersus: (name) => asked.push(name) });
  const root = asFake(screen.element);
  const button = byClass(root, 'ptl-versus');
  expect(button.disabled).toBe(true);
  const name = root.find('name', (el) => el.className === 'name-input');
  name.value = 'Ann';
  name.dispatch('input');
  button.click();
  expect(asked).toEqual(['Ann']);
  screen.destroy();
});
