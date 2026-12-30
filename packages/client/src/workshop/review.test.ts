// One test for each thing the pull request review found.
import { describe, expect, it } from 'vitest';
import { card, setFile } from './testKit.js';
import { readFields, writeFields } from './fields.js';

it('reads and replaces single-quoted set attributes', () => {
  const block = "<card><name>A</name><set rarity='common' num='1'>Test</set></card>";
  const was = readFields(block, 'Test');
  expect([was.rarity, was.number]).toEqual(['common', '1']);
  expect(writeFields(block, { ...was, number: '2' }, 'Test')).toContain('<set rarity="common" num="2">Test</set>');
});

it('adds the set element a printing field needs', () => {
  const bare = '<card><name>A</name></card>';
  expect(writeFields(bare, { ...readFields(bare, 'Test'), number: '2' }, 'Test')).toContain('<set num="2">Test</set>');
});

it('adds an element outside a commented-out property block', () => {
  const block = '<card><name>A</name><!-- <prop>old</prop> --><prop><type>Creature</type></prop></card>';
  expect(writeFields(block, { ...readFields(block, ''), layout: 'saga' }, '')).toContain('<!-- <prop>old</prop> -->');
  expect(readFields(writeFields(block, { ...readFields(block, ''), layout: 'saga' }, ''), '').layout).toBe('saga');
});

it('takes an adventure\'s colors from its first half', () => {
  const block = card('A', { mana: '2G // 1U' }).replace('<colors>W</colors>', '<colors>G</colors>').replace('<layout>normal</layout>', '<layout>adventure</layout>');
  expect(writeFields(block, { ...readFields(block, 'Test'), manaCost: '2R // 1U' }, 'Test')).toContain('<colors>R</colors>');
});
import { insertBlock, setCode } from './setFile.js';
import { validateXml } from '@proxytable/shared';

it('appends to a set file written on one line', () => {
  const file = '<cockatrice_carddatabase version="4"><cards><card><name>A</name></card></cards></cockatrice_carddatabase>';
  expect(validateXml(insertBlock(file, 1, '<card><name>B</name></card>'))).toBeNull();
});

it('decodes the set code', () => {
  expect(setCode(setFile(card('A')).replace('<name>Test</name>', '<name>&#84;est</name>'))).toBe('Test');
});
import { otherFaces } from './faces.js';

it('decodes the name in a face link', () => {
  const file = setFile(card('A', { extra: '<related attach="transform">Night &quot;Owl&quot;</related>' }), card('Night "Owl"'));
  expect(otherFaces(file, 0)).toEqual(['Night "Owl"']);
});
import { summarize } from './clashes.js';

it('ignores commented-out colors', () => {
  expect(summarize(setFile(card('A').replace('<colors>W</colors>', '<!-- <colors>R</colors> --><colors>W</colors>')))[0]!.colors).toBe('W');
});
import { shapeText } from './shape.js';

it('reads a class level with any cost the game knows', () => {
  for (const cost of ['{1}{S}', '{W/P}']) expect(shapeText(`${cost}: Level 2\nDraw a card.`, 'Enchantment — Class')[0]).toMatchObject({ kind: 'level', level: '2' });
});
import { deleteCard, editCard, freshDoc, rebase, undoCard, cardList } from './doc.js';
import { cardBlocks } from './setFile.js';

it('undoes the right one of two same-named cards after a rebase', () => {
  const file = setFile(card('Ox', { text: 'first' }), card('Ox', { text: 'second' }));
  let doc = freshDoc('a.xml', file);
  doc = editCard(doc, 1, cardBlocks(doc.xml)[1]!.xml.replace('second', 'changed'));
  doc = rebase(deleteCard(doc, 0), file.replace('<name>Test</name>', '<name>Test</name><!-- synced -->'));
  const left = cardList(doc).find((e) => e.index !== null)!;
  expect(cardBlocks(undoCard(doc, left).xml)[0]!.xml).toContain('second');
});
import { renameOwnText, renameReferences } from './mentions.js';

const textOf = (block: string): string => /<text>([^<]*)<\/text>/.exec(block)![1]!;

it('tells a literal &amp; in a name from an ampersand', () => {
  const block = card('A', { text: 'A card named Ox.' });
  expect(textOf(renameReferences(block, 'Ox', 'B &amp; C'))).toBe('A card named B &amp;amp; C.');
  expect(textOf(renameReferences(block, 'Ox', 'B & C'))).toBe('A card named B &amp; C.');
});

it('matches a name however the file spells it', () => {
  const block = card('A', { text: 'Search for a card named Frog&apos;s Friend.' });
  expect(textOf(renameReferences(block, "Frog's Friend", 'Pip'))).toBe('Search for a card named Pip.');
});

it('renames both halves in one pass', () => {
  const block = card('A', { text: 'Ember hits. Frost taps.', type: 'Instant' });
  expect(textOf(renameOwnText(block, 'Ember // Frost', 'Frost // Ice'))).toBe('Frost hits. Ice taps.');
});

it('does not rename the start of a longer name', () => {
  const block = card('A', { text: 'Search for a card named Ox Warrior or a card named Ox.' });
  expect(textOf(renameReferences(block, 'Ox', 'Bull', ['Ox Warrior']))).toBe('Search for a card named Ox Warrior or a card named Bull.');
});
import { relinkXml } from './links.js';

it('follows a link spelled with a numeric reference', () => {
  const file = setFile(card('A', { extra: '<related>Frog&#39;s Friend</related>' }));
  expect(relinkXml(file, "Frog's Friend", 'Pip').xml).toContain('<related>Pip</related>');
});
import { addFromAnvil, matchHeld, readPasted } from './anvil.js';

const token = (name: string, more: object = {}): string => JSON.stringify({ name, type_line: 'Token Creature - Ox', power: '1', toughness: '1', ...more });
const tokenBlock = (name: string, pt: string): string => card(name, { type: 'Token Creature — Ox' }).replace('<pt>2/2</pt>', `<pt>${pt}</pt>`).replace('<tablerow>', '<token>1</token>\n      <tablerow>');

it('matches the token with the same spaces at the end', () => {
  const doc = freshDoc('a.xml', setFile(tokenBlock('Ox', '1/1'), tokenBlock('Ox ', '2/2')));
  const pasted = readPasted(token('Ox ', { power: '3', toughness: '3' }));
  expect(pasted[0]!.fields.name).toBe('Ox ');
  expect(matchHeld(doc, pasted, 'Test')).toEqual([1]);
});

it('reads printed colors apart from color identity', () => {
  const [read] = readPasted(token('Elk', { colors: ['W'], color_identity: ['W', 'G'], oracle_text: '{T}: Add {G}.' }));
  expect([read!.fields.colors, read!.fields.identity]).toEqual(['W', 'WG']);
});

it('refuses to add a card whose name would be empty', () => {
  const doc = freshDoc('a.xml', setFile(card('A')));
  expect(() => addFromAnvil(doc, readPasted('{"name":"\\u0001"}'), 'Test')).toThrow('name');
});

it('gives every imported token its own name', () => {
  const two = token('Ox', { color_identity: ['W'] });
  const names = readPasted([two, two, token('White 11 Ox 1')].join(',')).map((c) => c.fields.name);
  expect(new Set(names).size).toBe(3);
});
import { memoryDisk } from '../desktop/disk.js';
import { relinkSets } from './links.js';
import { createWorkshop } from './store.js';

it('finishes a rename that failed part way, before the next one', async () => {
  const enc = (x: string): Uint8Array => new TextEncoder().encode(x);
  const library = memoryDisk({ 'customsets/B.xml': enc(setFile(card('X', { extra: '<related>Ox</related>' }))) });
  const work = memoryDisk();
  let broken = true;
  const workshop = createWorkshop(library, { ...work, write: (path, bytes) => (broken && path.startsWith('upload') ? Promise.reject(new Error('full')) : work.write(path, bytes)) });
  await expect(relinkSets(workshop, ['B.xml'], 'Ox', 'Elk')).rejects.toThrow();
  broken = false;
  await relinkSets(createWorkshop(library, work), ['B.xml'], 'Elk', 'Yak');
  expect((await createWorkshop(library, work).open('B.xml')).doc.xml).toContain('<related>Yak</related>');
});

const enc = (x: string): Uint8Array => new TextEncoder().encode(x);
const shared = (): ReturnType<typeof memoryDisk> => memoryDisk({ 'customsets/T.xml': enc(setFile(card('A'), card('B'))) });

it('keeps a deleted card\'s edits when a later save fails', async () => {
  const library = shared();
  const work = memoryDisk();
  let broken = false;
  const workshop = createWorkshop(library, { ...work, write: (path, bytes) => (broken && path.startsWith('upload') ? Promise.reject(new Error('full')) : work.write(path, bytes)) });
  let doc = (await workshop.open('T.xml')).doc;
  doc = deleteCard(editCard(doc, 0, card('A', { text: 'Edited' })), 0);
  await workshop.save(doc);
  broken = true;
  await expect(workshop.save(editCard(doc, 0, card('C')))).rejects.toThrow('full');
  const again = (await createWorkshop(library, work).open('T.xml')).doc;
  expect(undoCard(again, cardList(again).find((e) => e.state === 'deleted')!).xml).toContain('Edited');
});

it('keeps the edit when the second copy cannot be put back', async () => {
  const library = shared();
  const work = memoryDisk();
  const copies = memoryDisk();
  let broken = false;
  const workshop = createWorkshop(library, work, { ...copies, write: (path, bytes) => (broken ? Promise.reject(new Error('open elsewhere')) : copies.write(path, bytes)) });
  await workshop.save(editCard((await workshop.open('T.xml')).doc, 0, card('C')));
  broken = true;
  await expect(workshop.discard('T.xml')).rejects.toThrow('Documents');
  expect((await workshop.open('T.xml')).doc.xml).toContain('<name>C</name>');
});
import { engineReader } from './reading.js';

it('rereads a card whose linked face changed', () => {
  const front = card('Day', { extra: '<related attach="transform">Night</related>' });
  const back = (text: string): string => card('Night', { text }).replace('<side>front</side>', '<side>back</side>');
  const read = (text: string): string => JSON.stringify(engineReader(setFile(front, back(text)))(front)?.report);
  expect(read('Flying')).not.toBe(read('Everyone swaps chairs.'));
});

it('leaves a set that is being edited for later', async () => {
  const enc = (x: string): Uint8Array => new TextEncoder().encode(x);
  const workshop = createWorkshop(memoryDisk({ 'customsets/B.xml': enc(setFile(card('X', { extra: '<related>Ox</related>' }))) }), memoryDisk());
  await relinkSets(workshop, ['B.xml'], 'Ox', 'Elk', 'B.xml');
  expect((await workshop.renames())[0]?.files).toEqual(['B.xml']);
  await finishRenames(workshop);
  expect((await workshop.open('B.xml')).doc.xml).toContain('<related>Elk</related>');
});
import { finishRenames } from './links.js';

it('matches a same-named token by name before its size', () => {
  const doc = freshDoc('a.xml', setFile(tokenBlock('Ox', '1/1'), tokenBlock('Ox ', '2/2')));
  expect(matchHeld(doc, readPasted(token('Ox ', { oracle_text: 'Vigilance', color_identity: ['W'] })), 'Test')).toEqual([1]);
});

it('decodes color letters', () => {
  expect(summarize(setFile(card('A').replace('<colors>W</colors>', '<colors>&#87;</colors>')))[0]!.colors).toBe('W');
});

it('does not read an attribute out of another one', () => {
  const block = '<card><name>A</name><set note=" num=\'keep\'" num=\'1\'>Test</set></card>';
  const was = readFields(block, 'Test');
  expect(was.number).toBe('1');
  expect(writeFields(block, { ...was, number: '2' }, 'Test')).toContain('<set num="2" note=" num=\'keep\'">Test</set>');
});

it('keeps a rename for a set it cannot read', async () => {
  const library = memoryDisk({ 'customsets/B.xml': new Uint8Array([0xff, 0xfe, 0xff]) });
  const workshop = createWorkshop(library, memoryDisk());
  await relinkSets(workshop, ['B.xml', 'Gone.xml'], 'Ox', 'Elk');
  expect((await workshop.renames())[0]?.files).toEqual(['B.xml']);
});

it('keeps CDATA and comments in rules text', () => {
  const block = card('A', { text: '<![CDATA[A card named Ox.]]><!-- named Ox --> &amp; a card named Ox.' });
  expect(renameReferences(block, 'Ox', 'Bull')).toContain('<text><![CDATA[A card named Bull.]]><!-- named Ox --> &amp; a card named Bull.</text>');
});

it('reads a set code with a comment in it', () => {
  expect(setCode(setFile(card('A')).replace('<name>Test</name>', '<name>T<!-- x -->est</name>'))).toBe('Test');
});

it('fails the save that undoes an edit when the second copy cannot be reset', async () => {
  const work = memoryDisk();
  const copies = memoryDisk();
  let broken = false;
  const workshop = createWorkshop(shared(), work, { ...copies, write: (path, bytes) => (broken ? Promise.reject(new Error('open elsewhere')) : copies.write(path, bytes)) });
  const first = (await workshop.open('T.xml')).doc;
  await workshop.save(editCard(first, 0, card('C')));
  broken = true;
  await expect(workshop.save(first)).rejects.toThrow('Documents');
  expect((await workshop.open('T.xml')).doc.xml).toContain('<name>C</name>');
});

it('keeps deleted edits through two failed saves after a new base', async () => {
  const library = shared();
  const work = memoryDisk();
  let broken = false;
  const workshop = createWorkshop(library, { ...work, write: (path, bytes) => (broken && path.startsWith('upload') ? Promise.reject(new Error('full')) : work.write(path, bytes)) });
  const doc = deleteCard(editCard((await workshop.open('T.xml')).doc, 0, card('A', { text: 'Edited' })), 0);
  await workshop.save(doc);
  await library.write('customsets/T.xml', enc(setFile(card('A'), card('B'), card('D'))));
  broken = true;
  const next = editCard(rebase(doc, setFile(card('A'), card('B'), card('D'))), 0, card('E'));
  await expect(workshop.save(next)).rejects.toThrow('full');
  await expect(workshop.save(next)).rejects.toThrow('full');
  const again = (await createWorkshop(library, work).open('T.xml')).doc;
  expect(undoCard(again, cardList(again).find((e) => e.state === 'deleted')!).xml).toContain('Edited');
});

it('keeps the mana value of a creature with a land on its back', () => {
  const block = card('A // B', { type: 'Creature — Beast // Land' }).replace('<layout>normal<', '<layout>modal_dfc<');
  const was = readFields(block, 'Test');
  expect(writeFields(block, { ...was, manaCost: '3R' }, 'Test')).toContain('<cmc>4</cmc>');
});

it('leaves a related element that is only in a comment or CDATA', () => {
  const inert = '<!-- <related>Ox</related> --><![CDATA[<related>Ox</related>]]>';
  const file = setFile(card('A').replace('</name>', `</name>${inert}`));
  expect(relinkXml(file, 'Ox', 'Elk')).toEqual({ xml: file, cards: [] });
});

it('splits a CDATA terminator in a new name', () => {
  const block = card('A', { text: '<![CDATA[A card named Ox.]]>' });
  expect(renameReferences(block, 'Ox', 'Bull]]>tail')).toContain('<![CDATA[A card named Bull]]]]><![CDATA[>tail.]]>');
});

it('takes an empty color list as colorless, not as missing', () => {
  const [read] = readPasted(token('Golem', { colors: [], color_identity: ['G'] }));
  expect([read!.fields.colors, read!.fields.identity]).toEqual(['', 'G']);
});

it('renames a name that an earlier rename split over CDATA sections', () => {
  const block = card('A', { text: '<![CDATA[A card named Ox.]]>' });
  const once = renameReferences(block, 'Ox', 'Bull]]>tail');
  expect(renameReferences(once, 'Bull]]>tail', 'Elk')).toContain('<text><![CDATA[A card named Elk.]]></text>');
});
