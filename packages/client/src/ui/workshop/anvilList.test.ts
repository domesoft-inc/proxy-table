// The workshop screen itself, on the fake DOM: the list shows only Card Anvil cards, so cards can
// come into it and leave it while one of them is being edited.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memoryDisk } from '../../desktop/disk.js';
import { asFake, FakeElement, FakeText } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { linkFaces } from '../../workshop/faces.js';
import { cardBlocks } from '../../workshop/setFile.js';
import { createWorkshop } from '../../workshop/store.js';
import { card, setFile } from '../../workshop/testKit.js';
import { openWorkshop } from './workshop.js';

useFakeDom();
beforeEach(() => {
  Object.assign(document, { createTextNode: (data: string) => new FakeText(data) });
  vi.stubGlobal('window', { setTimeout, clearTimeout });
});

// Closed after each test: the screen goes on reading cards on a timer.
let close: () => Promise<boolean>;
afterEach(async () => {
  await close();
  await wait();
});

// What the screen needs of the DOM beyond the shared stand-in.
Object.defineProperties(FakeElement.prototype, {
  children: { configurable: true, get(this: FakeElement) { return this.childNodes; } },
  lastElementChild: { configurable: true, get(this: FakeElement) { return this.childNodes.at(-1) ?? null; } },
});
Object.assign(FakeElement.prototype, {
  querySelectorAll(this: FakeElement, selector: string) {
    const names = selector.split(',').map((s) => s.trim().slice(1));
    return this.elements().filter((el) => names.some((n) => el.classList.contains(n)));
  },
  scrollIntoView() {},
  before(this: FakeElement, ...items: FakeElement[]) {
    for (const item of items) this.parentNode!.insertBefore(item, this);
  },
});

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const wait = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

/** `edited`: the workshop's own copy, whose cards after those of `file` count as new. */
async function open(file: string, anvil: string[], edited?: string) {
  const library = memoryDisk({ 'customsets/Test.xml': encode(file) });
  const work = memoryDisk({ 'groups/Test.xml.json': encode(JSON.stringify({ names: [], of: {}, anvil })) });
  if (edited !== undefined) {
    work.files.set("upload/XML's/Test.xml", encode(edited));
    work.files.set('base/Test.xml', encode(file));
  }
  close = openWorkshop({ workshop: createWorkshop(library, work), library, showUploads: async () => '', copyCurrent: async () => 'Copied.' });
  await wait();
  const root = asFake(document.body);
  const rows = (): FakeElement[] => root.elements().filter((el) => el.classList.contains('ws-row'));
  const under = (cls: string, tag: string): FakeElement => root.find(`.${cls}`, (el) => el.classList.contains(cls)).find(tag, (el) => el.tagName === tag);
  return {
    root,
    listed: (): string[] => rows().map((r) => r.find('name', (el) => el.className === 'ws-row-name').textContent),
    row: (name: string): FakeElement => rows().find((r) => r.textContent.startsWith(name))!,
    under,
    type(cls: string, tag: string, value: string): void {
      const box = under(cls, tag);
      box.value = value;
      box.dispatch('change');
    },
    saved: (): string[] => cardBlocks(new TextDecoder().decode(work.files.get("upload/XML's/Test.xml")!)).map((b) => b.xml),
  };
}

it('goes on editing the same card when a rename brings a hidden one into the list', async () => {
  const screen = await open(setFile(card('Heron'), card('Ox')), ['ox']);
  expect(screen.listed()).toEqual(['Ox']);
  screen.type('ws-name', 'input', 'Heron');
  screen.type('ws-text', 'textarea', 'Reach');
  await wait();
  expect(screen.saved()[0]).toContain('<text>Vigilance</text>');
  expect(screen.saved()[1]).toContain('<text>Reach</text>');
});

it('keeps XML that was typed while the set files were being copied', async () => {
  const screen = await open(setFile(card('Heron'), card('Ox')), ['ox']);
  screen.root.button('Copy current XMLs').click();
  const box = screen.root.find('XML box', (el) => el.classList.contains('ws-xml'));
  box.value = 'typed meanwhile';
  box.dispatch('input');
  await wait();
  expect(screen.listed()).toEqual(['Heron', 'Ox']);
  expect(screen.root.find('XML box', (el) => el.classList.contains('ws-xml')).value).toBe('typed meanwhile');
  // Or closing would stop to ask about it.
  screen.root.button('Discard what I typed').click();
});

const twoFaced = linkFaces(setFile(card('Day'), card('Night'), card('Heron')), 0, 1, 'Test');

it('lists the back face of a Card Anvil card, so that it can be edited', async () => {
  const screen = await open(twoFaced, ['day']);
  expect(screen.listed()).toEqual(['Day', 'Night']);
  screen.root.button('Edit the other face').click();
  expect(screen.row('Night').classList.contains('chosen')).toBe(true);
});

it('keeps a back face on screen when it is unlinked', async () => {
  const unlinked = await open(twoFaced, ['day']);
  unlinked.row('Night').click();
  unlinked.root.button('Unlink faces').click();
  unlinked.root.button('Unlink').click();
  expect(unlinked.row('Night').classList.contains('chosen')).toBe(true);
});

it('keeps a deleted back face listed, so that it can be brought back', async () => {
  const screen = await open(twoFaced, ['day']);
  screen.row('Night').click();
  screen.root.button('Delete card').click();
  expect(screen.listed()).toEqual(['Day', 'Night']);
});

it('does not take a commented-out link for a face', async () => {
  const day = card('Day', { extra: '<!-- <related attach="transform">Heron</related> -->' });
  const screen = await open(setFile(day, card('Heron')), ['day']);
  expect(screen.listed()).toEqual(['Day']);
});

it('does not move a picked new card\'s selection onto another when one is deleted', async () => {
  const screen = await open(setFile(card('Day')), ['day', 'ox', 'elk', 'imp'], setFile(card('Day'), card('Ox'), card('Elk'), card('Imp')));
  screen.row('Ox').click();
  screen.row('Elk').click({ ctrlKey: true });
  screen.root.button('Delete card').click();
  expect(screen.listed()).toEqual(['Day', 'Elk', 'Imp']);
  expect(screen.row('Imp').classList.contains('picked')).toBe(false);
});
