// Behaviour a code review found wrong in the deck editor, one test each.
import { describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../../data/kvStore.js';
import { CACHE_VERSION } from '../../data/cardIndex.js';
import { tokenArt } from '../../data/tokenArt.js';
import { FakeElement, asFake } from '../../testing/fakeDom.js';
import { indexCard, useFakeDom } from '../../testing/tableKit.js';
import { heatmap } from './charts.js';
import { CompareView } from './compareView.js';
import { DbView } from './dbView.js';
import { buildReport, type ReportRow } from './deckReport.js';
import { DeckView } from './deckView.js';
import { importDeckFiles } from './dialogs.js';
import { MAIN, SIDE, MAYBE, commandersOf, entryKey } from './model.js';
import { RecordView } from './recordView.js';
import { SampleHand, handSummary } from './sampleHand.js';
import { CARDS, cardNamed, flush, makeCtx, testIndex } from './testKit.js';

useFakeDom();

const made_ = (name: string, typeLine: string, extra: Parameters<typeof indexCard>[4] = {}, cost = '', text = '') => indexCard(name, typeLine, cost, text, extra);
const row = (card: ReportRow['card'], count: number, extra: Partial<ReportRow> = {}): ReportRow => ({ card, set: '', num: '', count, ...extra });
const all = (root: FakeElement, cls: string): FakeElement[] => root.elements().filter((e) => e.classList.contains(cls));
const pick = (select: FakeElement, value: string): void => {
  (select as unknown as { value: string }).value = value;
  select.dispatch('change');
};

it('restores the chosen token art with the settings', async () => {
  const store = createMemoryStore();
  await store.set('deckeditor:prefs', { tokenArt: { Spirit: { set: 'ZZB', num: '2' } } });
  await makeCtx(testIndex(), store).state.loadPrefs();
  expect(tokenArt('Spirit')).toEqual({ set: 'ZZB', num: '2' });
});

it('opens a table cell from a button', () => {
  const open = vi.fn();
  const table = asFake(heatmap('', ['1'], [{ head: ['W'], cells: [{ text: '3', strength: 1, title: 'Three cards', open }] }], { tip: () => {}, drill: () => {} }));
  table.button('3').click();
  expect(open).toHaveBeenCalledOnce();
});

it('keeps comparing with the same version after another change', async () => {
  const made = makeCtx();
  made.state.add(cardNamed('Plains'), MAIN);
  made.state.add(cardNamed('Dawn Recruit'), MAIN);
  const view = new CompareView(made.ctx);
  await view.refresh();
  const picker = asFake(view.element).find('picker', (x) => x.tagName === 'select');
  const chosen = () => picker.elements().find((o) => o.tagName === 'option' && (o as unknown as { value: string }).value === (picker as unknown as { value: string }).value)?.textContent;
  const before = chosen();
  made.state.add(cardNamed('Island'), MAIN);
  await view.refresh();
  expect(chosen()).toBe(before);
});

it('counts commander-color mana as ramp when comparing', async () => {
  const signet = made_('Zz Signet', 'Artifact', {}, '{2}', "{T}: Add one mana of any color in your commander's color identity.");
  const made = makeCtx(testIndex([...CARDS, signet]));
  made.state.addAsCommander(cardNamed('Captain Ilsa Vane'));
  made.state.add(signet, MAIN);
  const view = new CompareView(made.ctx);
  await view.refresh();
  const ramp = asFake(view.element).elements().find((e) => e.tagName === 'tr' && e.textContent.startsWith('Ramp'));
  expect(ramp?.textContent).toBe('Ramp10+1');
});

it('takes out a commander the other deck does not have', async () => {
  const made = makeCtx();
  made.state.add(cardNamed('Plains'), MAIN);
  made.state.addAsCommander(cardNamed('Captain Ilsa Vane'));
  const view = new CompareView(made.ctx);
  await view.refresh();
  asFake(view.element).button('Take out').click();
  expect(commandersOf(made.state.deck)).toEqual([]);
});

it('lets a maybeboard copy be taken out from the database', () => {
  const made = makeCtx();
  made.state.add(cardNamed('Plains'), MAYBE);
  made.state.setPref('dbView', 'Table');
  const view = new DbView(made.ctx, { viewportHeight: () => 2000 });
  const less = asFake(view.element).byTitle('Take out a copy of Plains');
  expect(less.disabled).toBe(false);
});

it('shows lands from the shortcut even with a mana value picked', () => {
  const made = makeCtx();
  made.state.setPref('dbRefine', true);
  made.state.add(cardNamed('Dawn Recruit'), MAIN);
  const view = new DbView(made.ctx, { viewportHeight: () => 2000 });
  const el = asFake(view.element);
  el.find('mana value 2', (x) => x.getAttribute('aria-label') === 'Mana value 2').click();
  el.find('lands', (x) => x.classList.contains('de-db-need') && x.textContent.startsWith('Lands')).click();
  expect(view.results.map((c) => c.name)).toContain('Plains');
});

it('finds a printing whatever the case and leading zeros', () => {
  const two = made_('Zz Twice', 'Instant', { printings: [{ set: 'A', num: '1', rarity: 'common' }, { set: 'B', num: '2', rarity: 'rare' }] });
  expect([...buildReport([row(two, 1, { set: 'b', num: '0002' })]).rarities.keys()]).toEqual(['rare']);
  expect([...buildReport([row(two, 1, { set: 'B' })]).rarities.keys()]).toEqual(['rare']);
});

it('lists a spell held in two rows once', () => {
  const card = cardNamed('Stormcrown Titan');
  expect(buildReport([row(card, 1), row(card, 2)]).costliest).toEqual([{ name: card.name, cmc: 7, count: 3 }]);
});

it('counts a land creature among the creatures', () => {
  const arbor = made_('Zz Arbor', 'Land Creature — Forest Dryad', { pt: '1/1' });
  expect(buildReport([row(arbor, 1)]).creatures.count).toBe(1);
});

it('leaves a variable power and toughness out of the averages', () => {
  const goyf = made_('Zz Goyf', 'Creature — Lhurgoyf', { pt: '1+*/1+*' });
  expect(buildReport([row(goyf, 1)]).creatures).toMatchObject({ totalPower: 0, grid: new Map() });
});

it('finds the median of a very large deck', () => {
  const [one, seven] = [cardNamed('Dawn Recruit'), cardNamed('Stormcrown Titan')];
  expect(buildReport([row(one, 2), row(seven, 2)]).medianManaValue).toBe(4);
  expect(buildReport([row(one, 1_000_000_000), row(seven, 1)]).medianManaValue).toBe(1);
});

it('offers to move a maybeboard card to the maindeck', () => {
  const made = makeCtx();
  made.state.add(cardNamed('Plains'), MAYBE);
  const view = new DeckView(made.ctx);
  made.state.setCurrentRow(entryKey(made.state.deck.entries[0]!));
  view.draw();
  expect(asFake(view.element).button('Move to maindeck').disabled).toBe(false);
});

it('folds one of two zones that share a name', () => {
  const made = makeCtx();
  made.state.add(cardNamed('Plains'), { zone: 'main', customZone: 'Extras' });
  made.state.add(cardNamed('Island'), { zone: 'side', customZone: 'Extras' });
  const view = new DeckView(made.ctx);
  view.draw();
  asFake(view.element).find('a zone heading', (x) => x.classList.contains('de-fold') && x.textContent.startsWith('Extras')).click();
  view.draw();
  expect(all(asFake(view.element), 'de-stack-groups').map((g) => g.hidden)).toEqual([true, false]);
});

it('switches decks once for a bulk import, and reports a failed save as one', async () => {
  const made = makeCtx();
  const file = (name: string) => ({ name, text: async () => '1 Plains' });
  let switches = 0;
  made.state.onDeck(() => switches++);
  await importDeckFiles(made.ctx, [file('a.txt'), file('b.txt')]);
  await flush();
  expect(switches).toBe(1);
  made.state.decks.save = async () => {
    throw new Error('the disk is full');
  };
  await importDeckFiles(made.ctx, [file('c.txt')]);
  await flush();
  expect(made.layer.textContent).toContain('Decks that could not be savedc.txt: the disk is full');
});

it('finds the games of a padded or unnamed deck', () => {
  for (const [deck, recorded] of [[' A ', ' A '], ['', 'Untitled deck']] as const) {
    const made = makeCtx();
    made.state.deck = { ...made.state.deck, name: deck };
    const game = { id: '1', at: 1, seconds: 60, outcome: 'win', players: 2, place: 1, deck: recorded, table: [], score: 0, xp: 0, rolls: 0, stats: { played: {}, ownTurns: 1 } };
    const view = new RecordView(made.ctx, () => ({ people: [game as never], bots: [] }));
    view.setVisible(true);
    expect(asFake(view.element).textContent).toContain('1 won');
  }
});

it('does not ask for the other color of a hybrid cost', () => {
  const ref = { name: '', set: '', num: '' };
  const hand = [
    { ref, card: cardNamed('Island') },
    { ref, card: made_('Zz Hybrid', 'Instant', {}, '{W/U}') },
    { ref, card: made_('Zz Phyrexian', 'Instant', {}, '{B/P}') },
  ];
  expect(handSummary(hand).missing).toEqual([]);
});

it('draws from the deck that is open', async () => {
  const made = makeCtx();
  for (let i = 0; i < 12; i++) made.state.add(cardNamed('Plains'), MAIN);
  const view = new SampleHand(made.ctx, () => 0.5);
  view.setVisible(true);
  view.setVisible(false);
  await made.state.newDeck();
  for (let i = 0; i < 12; i++) made.state.add(cardNamed('Island'), MAIN);
  view.setVisible(true);
  asFake(view.element).button('Draw a card').click();
  const names = all(asFake(view.element), 'de-hand-card').map((t) => t.textContent);
  expect(names.join(' ')).not.toContain('Plains');
});

it('keeps the keyboard on the card it marked', () => {
  const made = makeCtx();
  for (let i = 0; i < 20; i++) made.state.add(cardNamed('Plains'), MAIN);
  made.state.deck = { ...made.state.deck, format: 'modern' };
  const view = new SampleHand(made.ctx, () => 0.5);
  view.setVisible(true);
  const el = asFake(view.element);
  el.button('Mulligan').click();
  const focused: unknown[] = [];
  const spy = vi.spyOn(FakeElement.prototype, 'focus').mockImplementation(function (this: FakeElement) {
    focused.push(this);
  });
  all(el, 'de-hand-card')[0]!.dispatch('keydown', { key: 'Enter', preventDefault: () => {} });
  expect(focused).toEqual([all(el, 'de-hand-card')[0]]);
  spy.mockRestore();
});

it('lights no land bar for a hand of one', () => {
  const made = makeCtx();
  for (let i = 0; i < 20; i++) made.state.add(cardNamed('Plains'), MAIN);
  const view = new SampleHand(made.ctx, () => 0.5);
  view.setVisible(true);
  const el = asFake(view.element);
  const size = el.find('size', (x) => x.getAttribute('aria-label') === 'Sample hand size');
  (size as unknown as { value: string }).value = '1';
  size.dispatch('input');
  el.button('Draw a new sample hand').click();
  expect(el.textContent).not.toContain('This one’s count is lit');
});

it('tells the views of a printing chosen for a card not in the deck', () => {
  const { state } = makeCtx();
  let told = 0;
  state.onDeck(() => told++);
  state.choosePrinting(cardNamed('Tidecaller Adept'), { name: 'Tidecaller Adept', set: 'DM2', num: '4' });
  expect(told).toBe(1);
  expect(state.history.canUndo).toBe(false);
});

it('takes a sideboard copy out though the maindeck has another printing', () => {
  const { state } = makeCtx();
  const card = cardNamed('Tidecaller Adept');
  state.add(card, MAIN, { name: card.name, set: 'DM2', num: '4' });
  state.add(card, SIDE, { name: card.name, set: 'DMO', num: '16' });
  expect(state.decrement(card, SIDE)).toBe(true);
  expect(state.deck.entries.map((e) => e.zone)).toEqual(['main']);
});

it('does not reuse card files parsed before tokens knew their makers', () => {
  expect(CACHE_VERSION).toBeGreaterThan(1);
});
