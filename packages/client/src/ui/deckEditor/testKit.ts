// Invented cards and a small index for the deck editor's tests.
import type { CardRef, DeckList } from '@proxytable/shared';
import type { CardIndex, IndexCard } from '../../data/cardIndex.js';
import { createMemoryStore, type KeyValueStore } from '../../data/kvStore.js';
import type { FakeElement } from '../../testing/fakeDom.js';
import { indexCard } from '../../testing/tableKit.js';
import { ImageCache } from '../cardFace.js';
import { RulesReader } from './rulesRead.js';
import { EditorState } from './state.js';

/** Every invented card gets its own collector number, from 101 up, unless it names its printings. */
let nextNumber = 100;
const c = (name: string, typeLine: string, manaCost: string, cmc: number, colors: string, text = '', extra: Partial<IndexCard> = {}): IndexCard =>
  indexCard(name, typeLine, manaCost, text, { cmc, colors: [...colors], colorIdentity: [...colors], printings: [{ set: 'DMO', num: String((nextNumber += 1)), rarity: 'common' }], ...extra });

export const CARDS: IndexCard[] = [
  c('Dawn Recruit', 'Creature — Human Soldier', '{W}', 1, 'W', 'Vigilance', { pt: '1/2', printings: [{ set: 'DMO', num: '12', rarity: 'common' }] }),
  c('Tidecaller Adept', 'Creature — Merfolk Wizard', '{1}{U}{U}', 3, 'U', 'Flying\nWhen Tidecaller Adept enters, draw a card.', { pt: '2/2', printings: [{ set: 'DMO', num: '16', rarity: 'uncommon' }, { set: 'DM2', num: '4', rarity: 'rare' }] }),
  c('Captain Ilsa Vane', 'Legendary Creature — Human Soldier', '{1}{W}{U}', 3, 'WU', 'First strike', { pt: '3/3', printings: [{ set: 'DMO', num: '1', rarity: 'mythic' }] }),
  c('Old Rootmother', 'Legendary Creature — Treefolk', '{3}{G}{G}', 5, 'G', 'Reach', { pt: '4/7', colorIdentity: ['G', 'B'], printings: [{ set: 'DM2', num: '9', rarity: 'rare' }] }),
  c('Stormcrown Titan', 'Creature — Giant', '{5}{R}{R}', 7, 'R', 'Trample, haste', { pt: '8/6' }),
  c('Ember Volley', 'Instant', '{1}{R}', 2, 'R', 'Ember Volley deals 3 damage to any target.'),
  c('Gloom Tithe', 'Sorcery', '{2}{B}', 3, 'B', 'Each opponent discards a card. You draw a card.'),
  c('Amber Idol', 'Artifact', '{2}', 2, '', '{T}: Add one mana of any color.'),
  c('Copper Warden 2', 'Artifact Creature — Golem', '{4}', 4, '', '', { pt: '3/5', mainType: 'Creature' }),
  c('Copper Warden 10', 'Artifact Creature — Golem', '{10}', 10, '', '', { pt: '10/10', mainType: 'Creature' }),
  c('Mirror Sage', 'Legendary Planeswalker — Sage', '{2}{U}{B}', 4, 'UB', '+1: Draw a card.', { loyalty: '4' }),
  c('Twin Paths // Broken Vow', 'Instant // Sorcery', '{1}{G} // {3}{W}', 6, 'GW', 'Search your library for a basic land card.', { layout: 'split' }),
  c("Ilsa's Banner", 'Enchantment — Aura', '{W}', 1, 'W', 'Enchant creature\nEnchanted creature gets +1/+1.'),
  c('Moon Hermit', 'Creature — Human Werewolf', '{1}{G}', 2, 'G', 'At the beginning of each upkeep, transform Moon Hermit.', { pt: '2/2', layout: 'transform', related: [{ name: 'Night Howler', attach: 'transform' }] }),
  c('Night Howler', 'Creature — Werewolf', '', 0, 'G', 'Trample', { pt: '4/4', layout: 'transform', side: 'back' }),
  c('Spirit', 'Token Creature — Spirit', '', 0, 'W', 'Flying', { pt: '1/1', isToken: true, mainType: 'Creature' }),
  c('Plains', 'Basic Land — Plains', '', 0, '', '({T}: Add {W}.)', { colorIdentity: ['W'] }),
  c('Island', 'Basic Land — Island', '', 0, '', '({T}: Add {U}.)', { colorIdentity: ['U'] }),
  c('Forest', 'Basic Land — Forest', '', 0, '', '({T}: Add {G}.)', { colorIdentity: ['G'] }),
  c('Harbor Gate', 'Land', '', 0, '', '{T}: Add {W} or {U}.', { colorIdentity: ['W', 'U'], isCustom: true, printings: [{ set: 'HOME', num: '3', rarity: 'rare' }] }),
];

/** A card index of the invented cards, with one folder deck. */
export function testIndex(cards: IndexCard[] = CARDS, folderDecks: Record<string, DeckList> = {}): CardIndex {
  const byName = new Map(cards.map((card) => [card.name, card]));
  const bySetNum = new Map<string, IndexCard>();
  for (const card of cards) for (const p of card.printings) bySetNum.set(p.set + '/' + p.num, card);
  const index = {
    byName,
    bySetNum,
    customSets: [],
    warnings: [],
    images: null,
    findCard: (ref: CardRef) => (ref.set !== '' ? bySetNum.get(ref.set + '/' + ref.num) : undefined) ?? byName.get(ref.name),
    listDecks: async () => Object.entries(folderDecks).map(([file, list]) => ({ file, name: list.name })),
    loadDeck: async (file: string) => {
      const list = folderDecks[file];
      if (!list) throw new Error('No deck called ' + file);
      return list;
    },
    dispose: () => {},
  };
  return index as unknown as CardIndex;
}

export const cardNamed = (name: string): IndexCard => {
  const card = CARDS.find((x) => x.name === name);
  if (!card) throw new Error('No test card called ' + name);
  return card;
};

/** A clock and timers the test moves by hand. */
export function manualTimers(start = 1000) {
  let now = start;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    set: (fn: () => void, ms: number) => {
      pending.set(next, { at: now + ms, fn });
      return next++;
    },
    clear: (handle: unknown) => void pending.delete(handle as number),
    now: () => now,
    advance(ms: number) {
      now += ms;
      for (const [id, timer] of [...pending]) {
        if (timer.at <= now) {
          pending.delete(id);
          timer.fn();
        }
      }
    },
    get waiting() {
      return pending.size;
    },
  };
}

/** What a panel is handed, on the fake DOM: a memory store, no pictures, toasts kept in a list. */
export function makeCtx(index: CardIndex = testIndex(), store: KeyValueStore = createMemoryStore()) {
  const timers = manualTimers();
  const state = new EditorState(index, store, timers);
  const toasts: string[] = [];
  const downloads: [string, string][] = [];
  const layer = document.createElement('div');
  const ctx = {
    state,
    images: new ImageCache(async () => null),
    reader: new RulesReader(index),
    layer,
    toast: (text: string) => void toasts.push(text),
    folderDecks: index,
    download: async (name: string, text: string) => downloads.push([name, text]) > 0,
  };
  return { ctx, state, timers, toasts, downloads, store, layer: layer as unknown as FakeElement };
}

export const flush = async (): Promise<void> => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
