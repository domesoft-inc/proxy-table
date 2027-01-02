// The whole workshop screen over disks in memory.
import { beforeEach, expect, it } from 'vitest';
import { memoryDisk, type Disk } from '../../desktop/disk.js';
import { asFake, FakeText, type FakeElement } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { until } from '../../testing/until.js';
import { createWorkshop } from '../../workshop/store.js';
import { card, setFile } from '../../workshop/testKit.js';
import { openWorkshop } from './workshop.js';

useFakeDom();
beforeEach(() => {
  Object.assign(document, { createTextNode: (data: string) => new FakeText(data) });
  Object.assign(window, { setTimeout, clearTimeout });
});

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const sleep = (): Promise<void> => new Promise((done) => setTimeout(done, 20));
const rows = (): FakeElement[] => asFake(document.body).elements().filter((e) => e.classList.contains('ws-row'));

/** The bar over the list that says what is wrong with the set's files. */
const alert = (): FakeElement => asFake(document.body).find('the bar', (e) => e.classList.contains('ws-conflict') && e.attributes.get('role') === 'alert');
const saysDamaged = (): boolean => !alert().hidden && alert().textContent.includes('damaged');

async function screen(library: Disk, work = memoryDisk()): Promise<FakeElement> {
  // The list shows only Card Anvil cards, so every card here is marked as one.
  const anvil = ['alpha ox', 'beta imp', 'gamma elk'];
  for (const set of ['A', 'B', 'Test']) await work.write(`groups/${set}.xml.json`, bytes(JSON.stringify({ names: [], of: {}, anvil })));
  openWorkshop({ workshop: createWorkshop(library, work), library, showUploads: async () => '', copyCurrent: async () => '' });
  await until(() => rows().length > 0, 'the list of cards');
  return asFake(document.body);
}

it('says that a set file has a card that is not closed, and only then', async () => {
  const library = memoryDisk({
    'customsets/A.xml': bytes(setFile(card('Alpha Ox').replace('</card>', ''), card('Beta Imp'))),
    'customsets/B.xml': bytes(setFile(card('Gamma Elk'))),
  });
  const root = await screen(library);
  expect([alert().hidden, alert().textContent.includes('not written properly')]).toEqual([false, true]);
  root.button('B').click();
  await until(() => rows().some((r) => r.textContent.includes('Gamma Elk')), 'the other set');
  expect(alert().hidden).toBe(true);
});

it('looks for a picture in one listing, and reads it only to show it', async () => {
  const files = { 'customsets/Test.xml': bytes(setFile(card('Alpha Ox'), card('Beta Imp'), card('Gamma Elk'))), 'pics/CUSTOM/Test/Alpha Ox.png': bytes('a'), 'pics/CUSTOM/Test/Beta Imp.png': bytes('b') };
  const library = memoryDisk(files);
  const listed: string[] = [];
  const read: string[] = [];
  const root = await screen({
    ...library,
    list: (dir) => (dir.startsWith('pics') && listed.push(dir), library.list(dir)),
    read: (path) => (path.startsWith('pics') && read.push(path), library.read(path)),
  });
  const pick = (name: string): void => rows().find((r) => r.textContent.includes(name))!.click();
  const has = (label: string): boolean => root.elements().some((e) => e.tagName === 'button' && e.textContent === label);
  const photo = (): FakeElement | undefined => root.elements().find((e) => e.tagName === 'img');

  await until(() => has('Picture'), 'the picture of the first card');
  pick('Beta Imp');
  await until(() => has('Picture'), 'the picture of the second card');
  pick('Gamma Elk');
  // It has none: every name it could have is looked for, in both folders.
  await until(() => listed.includes('pics/CUSTOM/Test/Test'), 'the second folder');
  await sleep();
  expect(has('Picture')).toBe(false);
  expect(read).toEqual([]);
  expect(listed).toEqual(['pics/CUSTOM/Test', 'pics/CUSTOM/Test/Test']);

  pick('Alpha Ox');
  await until(() => has('Picture'), 'the picture of the first card again');
  root.button('Picture').click();
  await until(() => photo()?.alt === 'Alpha Ox', 'the photo');
  expect(read).toEqual(['pics/CUSTOM/Test/Alpha Ox.png']);
  // Left on, the next card shows its own.
  pick('Beta Imp');
  await until(() => photo()?.alt === 'Beta Imp', 'the next photo');
  expect(read).toEqual(['pics/CUSTOM/Test/Alpha Ox.png', 'pics/CUSTOM/Test/Beta Imp.png']);
  root.button('Live card').click();
  expect(photo()).toBeUndefined();
});

it('takes the button away when the picture cannot be read', async () => {
  const library = memoryDisk({ 'customsets/Test.xml': bytes(setFile(card('Alpha Ox'))), 'pics/CUSTOM/Test/Alpha Ox.png': bytes('a') });
  const root = await screen({ ...library, read: (path) => (path.startsWith('pics') ? Promise.reject(new Error('in use')) : library.read(path)) });
  const has = (): boolean => root.elements().some((e) => e.tagName === 'button' && e.textContent === 'Picture');
  await until(has, 'the button');
  root.button('Picture').click();
  await until(() => !has(), 'the button to go');
  expect(root.textContent).toContain('Alpha Ox');
});

it('says so too when a waiting rename saved the set before it was shown, once', async () => {
  const work = memoryDisk({
    "upload/XML's/B.xml": bytes(setFile(card('Gamma Elk', { extra: '<related>Ox</related>' }))),
    'base/B.xml': bytes(setFile(card('Beta Imp', { extra: '<related>Ox</related>' }))),
    'state/B.xml.json': bytes('{"ori'),
    'renames/pending.json': bytes(JSON.stringify([{ from: 'Ox', to: 'Yak', files: ['B.xml'] }])),
  });
  const library = memoryDisk({ 'customsets/A.xml': bytes(setFile(card('Alpha Ox'))), 'customsets/B.xml': work.files.get('base/B.xml')! });
  const root = await screen(library, work);
  const go = async (set: string, holds: string): Promise<void> => {
    root.button(set).click();
    await until(() => rows().some((r) => r.textContent.includes(holds)), holds);
  };
  expect(new TextDecoder().decode(work.files.get("upload/XML's/B.xml"))).toContain('<related>Yak</related>');
  expect(saysDamaged()).toBe(false);
  await go('B', 'Gamma Elk');
  expect([alert().hidden, alert().textContent.includes('damaged')]).toEqual([false, true]);
  // The rename wrote a sound record, so having been said once is enough.
  await go('A', 'Alpha Ox');
  await go('B', 'Gamma Elk');
  expect(saysDamaged()).toBe(false);
});

it('says so too when a waiting rename left the set as the shared one is', async () => {
  const work = memoryDisk({
    "upload/XML's/B.xml": bytes(setFile(card('Gamma Elk', { extra: '<related>Ox</related>' }))),
    'base/B.xml': bytes(setFile(card('Gamma Elk', { extra: '<related>Yak</related>' }))),
    'state/B.xml.json': bytes('{"ori'),
    'renames/pending.json': bytes(JSON.stringify([{ from: 'Ox', to: 'Yak', files: ['B.xml'] }])),
  });
  const library = memoryDisk({ 'customsets/A.xml': bytes(setFile(card('Alpha Ox'))), 'customsets/B.xml': work.files.get('base/B.xml')! });
  const root = await screen(library, work);
  const go = async (set: string, holds: string): Promise<void> => {
    root.button(set).click();
    await until(() => rows().some((r) => r.textContent.includes(holds)), holds);
  };
  // Nothing is left to upload, so the copy is gone.
  expect([...work.files.keys()].filter((path) => path.startsWith('upload'))).toEqual([]);
  expect(saysDamaged()).toBe(false);
  await go('B', 'Gamma Elk');
  expect([alert().hidden, alert().textContent.includes('damaged')]).toEqual([false, true]);
  await go('A', 'Alpha Ox');
  await go('B', 'Gamma Elk');
  expect(saysDamaged()).toBe(false);
});

it('says that the record of a set was damaged, and only then', async () => {
  const library = memoryDisk({ 'customsets/Test.xml': bytes(setFile(card('Alpha Ox'))) });
  await screen(library);
  expect(saysDamaged()).toBe(false);
  asFake(document.body).replaceChildren();
  const work = memoryDisk({ "upload/XML's/Test.xml": bytes(setFile(card('Gamma Elk'))), 'base/Test.xml': bytes(setFile(card('Alpha Ox'))), 'state/Test.xml.json': bytes('{"ori') });
  const root = await screen(library, work);
  expect([alert().hidden, alert().textContent.includes('damaged')]).toEqual([false, true]);
  expect(rows().map((r) => r.textContent).join()).toContain('Gamma Elk');
});

it('looks up keywords: the group\'s own of every set first, as the set on screen is now', async () => {
  const library = memoryDisk({
    'customsets/A.xml': bytes(setFile(card('Alpha Ox', { text: 'Gloomstep (Whenever this creature attacks, draw a card.)' }))),
    'customsets/B.xml': bytes(setFile(card('Beta Imp', { text: 'Flying, gloomstep' }))),
  });
  const root = await screen(library);
  const dialog = (): FakeElement | undefined => root.elements().find((e) => e.attributes.get('aria-label') === 'Keywords' && e.attributes.get('role') === 'dialog');
  const shown = (): string[] => dialog()!.elements().filter((e) => e.classList.contains('ws-keyword')).map((e) => e.textContent);
  root.button('Keywords').click();
  await until(() => dialog() !== undefined, 'the list of keywords');
  const own = shown().find((t) => t.startsWith('Gloomstep'))!;
  expect(own).toContain('2 cards in A, B');
  expect(own).toContain('draw a card.');
  expect(shown().indexOf(own)).toBeLessThan(shown().findIndex((t) => t.startsWith('Absorb')));

  const search = dialog()!.find('the search box', (e) => e.tagName === 'input');
  search.value = 'reach';
  search.dispatch('input');
  expect(shown()[0]).toMatch(/^Reach/);
  search.value = 'no such words';
  search.dispatch('input');
  expect(shown()).toEqual([]);
  expect(dialog()!.textContent).toContain('No keyword has that');
  // What is behind it is out of the keyboard's reach while it is open.
  const behind = (): boolean[] => dialog()!.parentNode!.childNodes.filter((n) => n !== dialog()).map((n) => (n as unknown as HTMLElement).inert);
  expect(behind().every(Boolean)).toBe(true);
  const layer = dialog()!.parentNode!;
  dialog()!.button('Close').click();
  expect(dialog()).toBeUndefined();
  expect(layer.childNodes.some((n) => (n as unknown as HTMLElement).inert)).toBe(false);
});

it('keeps the keyboard in the list of keywords, and lists every set for a click made before the sets were read', async () => {
  const library = memoryDisk({
    'customsets/A.xml': bytes(setFile(card('Alpha Ox', { text: 'Gloomstep (Whenever this creature attacks, draw a card.)' }))),
    'customsets/B.xml': bytes(setFile(card('Beta Imp', { text: 'Flying, gloomstep' }))),
  });
  const work = memoryDisk();
  for (const set of ['A', 'B']) await work.write(`groups/${set}.xml.json`, bytes(JSON.stringify({ names: [], of: {}, anvil: ['alpha ox', 'beta imp'] })));
  openWorkshop({ workshop: createWorkshop(library, work), library, showUploads: async () => '', copyCurrent: async () => '' });
  const root = asFake(document.body);
  // No waiting for the sets: the click comes first.
  root.button('Keywords').click();
  const dialog = (): FakeElement | undefined => root.elements().find((e) => e.attributes.get('aria-label') === 'Keywords' && e.attributes.get('role') === 'dialog');
  await until(() => dialog() !== undefined, 'the list of keywords');
  expect(dialog()!.elements().filter((e) => e.classList.contains('ws-keyword')).map((e) => e.textContent).find((t) => t.startsWith('Gloomstep'))).toContain('2 cards in A, B');

  const search = dialog()!.find('the search box', (e) => e.tagName === 'input');
  const close = dialog()!.button('Close');
  const went: string[] = [];
  search.focus = () => void went.push('search');
  close.focus = () => void went.push('close');
  let stopped = 0;
  const tab = (target: FakeElement, shiftKey: boolean): void => dialog()!.dispatch('keydown', { key: 'Tab', shiftKey, target, preventDefault: () => void stopped++ });
  tab(close, false);
  tab(search, true);
  expect(went).toEqual(['search', 'close']);
  // Inside the dialog the key does what it always does.
  tab(search, false);
  tab(close, true);
  expect(went).toHaveLength(2);
  expect(stopped).toBe(2);
});

it('closes the list of keywords with Escape, and the keyboard is back on its button', async () => {
  const root = await screen(memoryDisk({ 'customsets/A.xml': bytes(setFile(card('Alpha Ox'))) }));
  const button = root.button('Keywords');
  let focused = 0;
  button.focus = () => void focused++;
  button.click();
  const dialog = (): FakeElement | undefined => root.elements().find((e) => e.attributes.get('aria-label') === 'Keywords' && e.attributes.get('role') === 'dialog');
  await until(() => dialog() !== undefined, 'the list of keywords');
  const search = dialog()!.find('the search box', (e) => e.tagName === 'input');
  let passedOn = true;
  dialog()!.dispatch('keydown', { key: 'a', target: search });
  expect([dialog() !== undefined, focused]).toEqual([true, 0]);
  dialog()!.dispatch('keydown', { key: 'Escape', target: search, stopPropagation: () => void (passedOn = false) });
  expect(dialog()).toBeUndefined();
  expect(focused).toBe(1);
  // The workshop behind it does not close with it.
  expect(passedOn).toBe(false);
});

it('says which set the keywords leave out when its file cannot be read', async () => {
  const library = memoryDisk({ 'customsets/A.xml': bytes(setFile(card('Alpha Ox'))), 'customsets/B.xml': bytes(setFile(card('Beta Imp'))) });
  let broken = false;
  const root = await screen({ ...library, read: (path) => (broken && path.endsWith('B.xml') ? Promise.reject(new Error('in use')) : library.read(path)) });
  broken = true;
  root.button('Keywords').click();
  const dialog = (): FakeElement | undefined => root.elements().find((e) => e.attributes.get('aria-label') === 'Keywords' && e.attributes.get('role') === 'dialog');
  await until(() => dialog() !== undefined, 'the list of keywords');
  expect(dialog()!.textContent).toContain('could not be read: B.');
});
