// Behaviour a code review found wrong at the table and in the lobby, one test each.
import type { MirrorNode, MirrorPanel } from '@proxytable/shared';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../data/kvStore.js';
import { createMyDecks, deckListToStored } from '../data/myDecks.js';
import { asFake } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { cardInfo } from './cards.js';
import { nameLinker } from './logNames.js';
import { MirrorLayer, capture } from './mirror.js';

useFakeDom();

describe('the copy of a player’s windows', () => {
  it('leaves whispers out', () => {
    const el = (className: string, textContent: string, ...children: object[]): object => ({
      tagName: 'DIV', className, textContent, hidden: false, dataset: {}, childNodes: children, children,
      classList: { contains: (c: string) => className.split(' ').includes(c) },
      scrollTop: 0, scrollHeight: 0, clientHeight: 0,
      getBoundingClientRect: () => ({ top: 0, bottom: 100, left: 0, width: 100, height: 100 }),
      closest: () => null, contains: () => true, querySelectorAll: () => [], querySelector: () => null,
    });
    const panel = el('look-panel', '', el('ct-line ct-whisper', 'zz secret'), el('ct-line', 'zz aloud'));
    vi.stubGlobal('getComputedStyle', () => ({ overflowY: 'visible', paddingTop: '0px' }));
    const sent: { node: MirrorNode }[] = capture({ querySelectorAll: () => [panel] } as unknown as Document, { width: 800, height: 600 });
    vi.unstubAllGlobals();
    expect(JSON.stringify(sent)).toContain('zz aloud');
    expect(JSON.stringify(sent)).not.toContain('zz secret');
  });
});

describe('what a player types to say', () => {
  const input = (className: string, value: string, placeholder = ''): object => ({
    tagName: 'INPUT', type: 'text', className, value, placeholder, hidden: false, dataset: {}, childNodes: [], children: [],
    classList: { contains: (c: string) => className.split(' ').includes(c) },
    scrollTop: 0, scrollHeight: 0, clientHeight: 0,
    getBoundingClientRect: () => ({ top: 0, bottom: 20, left: 0, width: 100, height: 20 }),
    closest: () => null, contains: () => true, querySelectorAll: () => [], querySelector: () => null,
  });
  const copyOf = (...fields: object[]): string => {
    const panel = {
      tagName: 'DIV', className: 'rail-body', textContent: '', hidden: false, dataset: {}, childNodes: fields, children: fields,
      classList: { contains: (c: string) => c === 'rail-body' },
      scrollTop: 0, scrollHeight: 0, clientHeight: 0,
      getBoundingClientRect: () => ({ top: 0, bottom: 100, left: 0, width: 100, height: 100 }),
      closest: () => null, contains: () => true, querySelectorAll: () => [], querySelector: () => null,
    };
    vi.stubGlobal('getComputedStyle', () => ({ overflowY: 'visible', paddingTop: '0px' }));
    const sent = JSON.stringify(capture({ querySelectorAll: () => [panel] } as unknown as Document, { width: 800, height: 600 }));
    return sent;
  };

  it('is never in the copy of their windows: a whisper is typed in the same box as chat', () => {
    const sent = copyOf(input('chat-input', '/w Bob zz secret plan', 'Say something…'), input('wsp-text', 'zz for one person'), input('r-bug-note', 'zz my note'));
    expect(sent).not.toContain('zz');
    // The box itself is still drawn for the watcher, empty.
    expect(sent).toContain('chat-input');
    expect(sent).toContain('Say something');
  });

  it('leaves an empty text box with its hint on the watcher’s copy, not a checkbox', () => {
    const layer = new MirrorLayer();
    layer.show(JSON.parse(copyOf(input('chat-input', 'zz secret plan', 'Say something…'))) as MirrorPanel[], 'Ann', () => document.createElement('div'));
    const box = asFake(layer.element).find('the chat box', (el) => el.className === 'chat-input') as unknown as HTMLInputElement;
    expect([box.type, box.value, box.placeholder]).toEqual(['text', '', 'Say something…']);
  });

  it('while what they search or choose in a window still is', () => {
    expect(copyOf(input('search', 'zz bear'))).toContain('zz bear');
  });
});

describe('My decks', () => {
  it('keeps both entries when two parts of the app save at once', async () => {
    const store = createMemoryStore();
    const deck = (name: string) => deckListToStored({ name, format: '', comments: '', entries: [] }, { now: 1, name });
    await Promise.all([createMyDecks(store).save(deck('one')), createMyDecks(store).save(deck('two'))]);
    expect((await createMyDecks(store).list()).map((d) => d.name).sort()).toEqual(['one', 'two']);
  });
});

describe('card names in the log', () => {
  it('credits a card to the whole name of its player, and not to a name inside a card', () => {
    const card = (set: string) => ({ iid: set, ref: { name: 'Zz Bear', set, num: '1' }, faceDown: false });
    const players = [
      { seat: 0, name: 'Ann', zones: { battlefield: [card('AAA')] } },
      { seat: 1, name: 'JoAnn', zones: { battlefield: [card('BBB')] } },
      { seat: 2, name: 'Drake', zones: { battlefield: [] } },
    ];
    const link = nameLinker({ view: { players }, index: { byName: new Map([['Lantern Drake', {}]]) } } as never);
    const setOf = (line: string) => cardInfo(link(line).filter((p) => typeof p !== 'string').at(-1) as HTMLElement)!.card.ref!.set;
    expect(setOf('JoAnn casts Zz Bear.')).toBe('BBB');
    expect(setOf('Ann mills Lantern Drake, Zz Bear')).toBe('AAA');
  });
});
