// The whole workshop screen over disks in memory.
import { beforeEach, expect, it } from 'vitest';
import { memoryDisk } from '../../desktop/disk.js';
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
const rows = (): FakeElement[] => asFake(document.body).elements().filter((e) => e.classList.contains('ws-row'));

async function screen(library: ReturnType<typeof memoryDisk>, work = memoryDisk()): Promise<FakeElement> {
  openWorkshop({ workshop: createWorkshop(library, work), library, showUploads: async () => '' });
  await until(() => rows().length > 0, 'the list of cards');
  return asFake(document.body);
}

it('says that the record of a set was damaged, and only then', async () => {
  const library = memoryDisk({ 'customsets/Test.xml': bytes(setFile(card('Alpha Ox'))) });
  expect((await screen(library)).textContent).not.toContain('damaged');
  asFake(document.body).replaceChildren();
  const work = memoryDisk({ "upload/XML's/Test.xml": bytes(setFile(card('Gamma Elk'))), 'base/Test.xml': bytes(setFile(card('Alpha Ox'))), 'state/Test.xml.json': bytes('{"ori') });
  const root = await screen(library, work);
  expect(root.textContent).toContain('damaged');
  expect(rows().map((r) => r.textContent).join()).toContain('Gamma Elk');
});
