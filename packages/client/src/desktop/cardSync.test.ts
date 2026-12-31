import { describe, expect, it } from 'vitest';
import { downloadUrl, inLayout, parseManifest, planSummary, planSync, removalQuestion, removesTooMuch, safeName, type Manifest } from './cardSync.js';

const ID = (n: number): string => `file-id-${String(n).padStart(4, '0')}`;
const MD5 = (c: string): string => c.repeat(32);
const manifest = (): Manifest => ({
  version: 1,
  sets: {
    Alpha: {
      xml: { name: 'Alpha.xml', id: ID(1), md5: MD5('a'), size: 1000 },
      cards: [
        { name: 'Ash Wolf.png', id: ID(2), md5: MD5('b'), size: 2_000_000 },
        { name: "Brine's Edge.jpg", id: ID(3), md5: MD5('c'), size: 500_000 },
      ],
    },
  },
});

describe('planSync', () => {
  it('fetches everything on a first run', () => {
    const plan = planSync(manifest(), {});
    expect(plan.download.map((d) => d.path)).toEqual(['customsets/Alpha.xml', 'pics/CUSTOM/Alpha/Ash Wolf.png', "pics/CUSTOM/Alpha/Brine's Edge.jpg"]);
    expect(plan).toMatchObject({ remove: [], unchanged: 0, bytes: 2_501_000, skipped: [] });
  });

  it('fetches only what is new or changed, removes what is gone, and leaves the rest', () => {
    const plan = planSync(manifest(), {
      'customsets/Alpha.xml': { md5: MD5('a') },
      'pics/CUSTOM/Alpha/Ash Wolf.png': { md5: MD5('0') },
      'pics/CUSTOM/Alpha/Cut Card.png': { md5: MD5('d') },
      'pics/CUSTOM/Gone/Old.png': { md5: MD5('e') },
    });
    expect(plan.download).toEqual([
      { path: 'pics/CUSTOM/Alpha/Ash Wolf.png', id: ID(2), md5: MD5('b'), size: 2_000_000 },
      { path: "pics/CUSTOM/Alpha/Brine's Edge.jpg", id: ID(3), md5: MD5('c'), size: 500_000 },
    ]);
    expect(plan.remove).toEqual(['pics/CUSTOM/Alpha/Cut Card.png', 'pics/CUSTOM/Gone/Old.png']);
    expect(plan.unchanged).toBe(1);
  });

  it('does nothing when everything matches', () => {
    const local = { 'customsets/Alpha.xml': { md5: MD5('a') }, 'pics/CUSTOM/Alpha/Ash Wolf.png': { md5: MD5('b') }, "pics/CUSTOM/Alpha/Brine's Edge.jpg": { md5: MD5('c') } };
    const plan = planSync(manifest(), local);
    expect(plan).toMatchObject({ download: [], remove: [], unchanged: 3, bytes: 0 });
    expect(planSummary(plan)).toBe('Your cards are up to date.');
  });

  it('never turns a name from the list into a path outside the card folder', () => {
    const m = manifest();
    m.sets.Alpha!.cards.push(
      { name: '../../evil.png', id: ID(4), md5: MD5('1'), size: 1 },
      { name: 'sub/dir.png', id: ID(5), md5: MD5('2'), size: 1 },
      { name: 'back\\slash.png', id: ID(6), md5: MD5('3'), size: 1 },
      { name: 'CON.png', id: ID(7), md5: MD5('4'), size: 1 },
      { name: 'q?.png', id: ID(8), md5: MD5('5'), size: 1 },
    );
    m.sets['..'] = { xml: { name: '...xml', id: ID(9), md5: MD5('6'), size: 1 }, cards: [{ name: 'x.png', id: ID(10), md5: MD5('7'), size: 1 }] };
    const plan = planSync(m, {});
    expect(plan.download.map((d) => d.path)).toEqual(['customsets/Alpha.xml', 'pics/CUSTOM/Alpha/Ash Wolf.png', "pics/CUSTOM/Alpha/Brine's Edge.jpg"]);
    expect(plan.skipped).toHaveLength(6);
    for (const d of plan.download) expect(d.path).toMatch(/^(customsets\/[^/\\]+|pics\/CUSTOM\/[^/\\]+\/[^/\\]+)$/);
  });

  it('skips what has no checksum, a set with no set file, and a second file of the same name', () => {
    const m = manifest();
    m.sets.Alpha!.cards.push({ name: 'Notes', id: ID(4), md5: null, size: 0 }, { name: 'ash wolf.PNG', id: ID(5), md5: MD5('9'), size: 1 });
    m.sets.Beta = { xml: null, cards: [{ name: 'Lone.png', id: ID(6), md5: MD5('8'), size: 10 }] };
    const plan = planSync(m, {});
    expect(plan.skipped).toEqual(['pics/CUSTOM/Alpha/Notes: not an ordinary file', 'pics/CUSTOM/Alpha/ash wolf.PNG: listed twice', 'set "Beta": has pictures but no Beta.xml']);
    expect(plan.download.map((d) => d.path)).toContain('pics/CUSTOM/Beta/Lone.png');
  });

  it('sums up what is to come', () => {
    expect(planSummary(planSync(manifest(), { 'pics/CUSTOM/Alpha/Old.png': { md5: MD5('f') } }))).toBe('Cards: 3 to download (2.4 MB), 1 to remove.');
  });
});

describe('parseManifest', () => {
  it('reads the list the script gives and drops what is malformed', () => {
    const read = parseManifest({
      version: 1,
      generated: '2026-12-23T00:00:00Z',
      sets: { Alpha: { xml: { name: 'Alpha.xml', id: ID(1), md5: MD5('A'), size: 5, modified: 'x' }, cards: [{ name: 'A.png', id: ID(2), md5: 'short', size: -1 }, { name: 7, id: ID(3) }, { name: 'B.png', id: 'bad id!' }] } },
      extra: [{ name: 'hosts.txt', id: ID(4), md5: MD5('b'), size: 40 }],
    });
    expect(read).toEqual({
      version: 1,
      sets: { Alpha: { xml: { name: 'Alpha.xml', id: ID(1), md5: MD5('a'), size: 5 }, cards: [{ name: 'A.png', id: ID(2), md5: null, size: 0 }] } },
      extra: [{ name: 'hosts.txt', id: ID(4), md5: MD5('b'), size: 40 }],
    });
  });

  it.each([null, 'text', [], { version: 2, sets: {} }, { version: 1 }])('refuses %j', (json) => {
    expect(parseManifest(json)).toBeNull();
  });
});

describe('names and addresses', () => {
  it.each(['Ash Wolf.png', "Brine's Edge.jpg", 'Akatosh, Dragon God of Time.png', 'a-10c thunderbolt.jpg', 'Ünïcode.png'])('accepts %s', (name) => {
    expect(safeName(name)).toBe(true);
  });
  it.each(['', ' lead.png', 'trail.png ', '..', '.', 'a/b.png', 'a\\b.png', 'c:d.png', 'what?.png', 'star*.png', 'nul', 'COM1.txt', 'dot.', 'tab\t.png', 'nul .png', 'com¹.png', 'CONIN$', 'a\u202egnp.exe', 'a\u0085b', 'x'.repeat(201)])('refuses %j', (name) => {
    expect(safeName(name)).toBe(false);
  });
  it('takes every place it plans itself for one of the layout, however long the names', () => {
    const f = (name: string) => ({ name, id: 'file-id-0001', md5: 'a'.repeat(32), size: 1 });
    const long = 'x'.repeat(200);
    const plan = planSync({ version: 1, sets: { [long]: { xml: f('x.xml'), cards: [f(long)] } } }, {});
    expect(plan.download.map((d) => [d.path, inLayout(d.path)])).toEqual([[`customsets/${long}.xml`, true], [`pics/CUSTOM/${long}/${long}`, true]]);
    expect([`customsets/${long}x.xml`, 'customsets/.xml', 'customsets/nul.xml'].map(inLayout)).toEqual([false, false, false]);
  });
  it('downloads by file id only', () => {
    expect(downloadUrl('abc-DEF_123')).toBe('https://drive.usercontent.google.com/download?id=abc-DEF_123&export=download&confirm=t');
  });
});

describe('the stock card lists', () => {
  const f = (name: string, n: number) => ({ name, id: `stock-file-id-${n}`, md5: String(n).repeat(32).slice(0, 32), size: 1000 * n });
  it('are kept at the top of the card folder, whether the shared folder has them among the set files or beside the folders', () => {
    const among = planSync({ version: 1, sets: { cards: { xml: f('cards.xml', 1), cards: [] }, Tokens: { xml: f('Tokens.xml', 2), cards: [] } } }, {});
    expect(among.download.map((d) => d.path)).toEqual(['cards.xml', 'tokens.xml']);
    const beside = planSync({ version: 1, sets: {}, extra: [f('Cards.xml', 1), f('hosts.txt', 3)] }, { 'cards.xml': { md5: f('', 1).md5 } });
    expect(beside).toMatchObject({ download: [], remove: [], unchanged: 1 });
  });
});

describe('removesTooMuch', () => {
  it('tells a broken list from upkeep, as the shell does (sync_tests.rs has the same cases)', () => {
    const cases: [number, number, boolean][] = [[0, 0, false], [0, 50, false], [1, 1, true], [3, 3, true], [2, 3, false], [9, 12, false], [10, 20, false], [10, 19, true], [11, 21, true], [400, 1000, false], [501, 1000, true]];
    for (const [remove, held, much] of cases) expect(removesTooMuch(remove, held), `${remove} of ${held}`).toBe(much);
  });

  it('is put to the player in numbers', () => {
    expect(removalQuestion(501, 1000)).toBe("The group's card folder no longer lists 501 of the 1000 card files it gave this computer.");
    expect(removalQuestion(1, 1)).toBe("The group's card folder no longer lists the one card file it gave this computer.");
  });
});
