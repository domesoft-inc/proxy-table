import { describe, expect, it } from 'vitest';
import { memoryDisk } from '../desktop/disk.js';
import { relinkSets, relinkXml } from './links.js';
import { createWorkshop } from './store.js';
import { card, setFile } from './testKit.js';

const maker = card('Maker', { extra: '<related count="2">Frog &amp; Co</related>\r\n      <related attach="transform">Other</related>' });
const token = card('Frog &amp; Co', { extra: '<reverse-related>Maker</reverse-related>' });

describe('links to a renamed card', () => {
  it('follow it, keeping their attributes, and touch nothing else', () => {
    const file = setFile(maker, token);
    expect(relinkXml(file, 'Frog & Co', 'Toad <2>')).toEqual({ xml: file.replace('>Frog &amp; Co</related>', '>Toad &lt;2&gt;</related>'), cards: ['Maker'] });
    expect(relinkXml(file, 'Maker', 'Builder').xml).toBe(file.replace('<reverse-related>Maker<', '<reverse-related>Builder<'));
    expect(relinkXml(file, 'Nobody', 'Someone')).toEqual({ xml: file, cards: [] });
  });

  it('follow it in the other sets too, in the workshop copy only', async () => {
    const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
    const library = memoryDisk({ 'customsets/A.xml': bytes(setFile(maker)), 'customsets/B.xml': bytes(setFile(card('Alpha Ox'))) });
    const work = memoryDisk();
    const workshop = createWorkshop(library, work);
    const before = new Map(library.files);
    expect(await relinkSets(workshop, ['A.xml', 'B.xml'], 'Frog & Co', 'Toad')).toEqual(['Maker']);
    expect((await workshop.open('A.xml')).doc.xml).toContain('>Toad</related>');
    expect([...work.files.keys()].some((k) => k.endsWith('B.xml'))).toBe(false);
    expect(library.files).toEqual(before);
  });
});
