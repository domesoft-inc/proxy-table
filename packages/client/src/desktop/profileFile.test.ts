import { describe, expect, it } from 'vitest';
import { profileFileIn, type ProfileFs } from './profileFile.js';

const ROOT = 'C:\\Data';
const at = (name: string): string => `${ROOT}\\${name}`;

function fakeFs() {
  const files = new Map<string, string>();
  const get = (path: string): string => {
    const text = files.get(path);
    if (text === undefined) throw new Error(`No such file: ${path}`);
    return text;
  };
  const fs: ProfileFs = {
    list: async (dir) => [...files.keys()].map((path) => path.slice(dir.length + 1)),
    readTextFile: async (path) => get(path),
    writeTextFile: async (path, text) => void files.set(path, text),
    copyFile: async (from, to) => void files.set(to, get(from)),
    rename: async (from, to) => {
      files.set(to, get(from));
      files.delete(from);
    },
  };
  return { fs, files };
}

describe('the profile file', () => {
  it('is null before anything is written', async () => {
    expect(await profileFileIn(fakeFs().fs, ROOT).read()).toBeNull();
  });

  it('keeps what was written, and the one before it', async () => {
    const { fs, files } = fakeFs();
    const profile = profileFileIn(fs, ROOT);
    await Promise.all([profile.write('1'), profile.write('2')]);
    expect(await profile.read()).toBe('2');
    expect(Object.fromEntries(files)).toEqual({ [at('profile.json')]: '2', [at('profile.json.bak')]: '1' });
  });

  it('keeps the profile as it was when the app started, however often it is saved', async () => {
    const { fs, files } = fakeFs();
    files.set(at('profile.json'), '1');
    const profile = profileFileIn(fs, ROOT);
    for (const text of ['2', '3', '4']) await profile.write(text);
    expect(files.get(at('profile.json.start'))).toBe('1');
    expect(files.get(at('profile.json.bak'))).toBe('3');
  });

  it('does not mix up the writes of two open copies of the app', async () => {
    const { fs, files } = fakeFs();
    const [a, b] = [profileFileIn(fs, ROOT), profileFileIn(fs, ROOT)];
    await Promise.all([a.write('"a"'), b.write('"b"')]);
    expect(['"a"', '"b"']).toContain(files.get(at('profile.json')));
    expect([...files.keys()].filter((path) => path.endsWith('.tmp'))).toEqual([]);
  });

  it('sets a damaged file aside and keeps the good copy', async () => {
    const { fs, files } = fakeFs();
    const profile = profileFileIn(fs, ROOT);
    await profile.write('1');
    await profile.write('2');
    files.set(at('profile.json'), '{oops');
    await profile.write('3');
    expect(files.get(at('profile.json.bak'))).toBe('1');
    expect(files.get(at('profile.json.damaged'))).toBe('{oops');
  });

  it('throws, and does not answer "no profile", when the file is there but cannot be read', async () => {
    const { fs, files } = fakeFs();
    files.set(at('profile.json'), 'one');
    const profile = profileFileIn({ ...fs, readTextFile: async () => Promise.reject(new Error('in use')) }, ROOT);
    await expect(profile.read()).rejects.toThrow('in use');
  });

  it('keeps the old profile when a write fails part way, and writes again after', async () => {
    const { fs, files } = fakeFs();
    files.set(at('profile.json'), 'one');
    let broken = true;
    const profile = profileFileIn({ ...fs, rename: async (from, to) => (broken ? Promise.reject(new Error('stopped')) : fs.rename(from, to)) }, ROOT);
    await expect(profile.write('two')).rejects.toThrow('stopped');
    expect(await profile.read()).toBe('one');
    broken = false;
    await profile.write('three');
    expect(await profile.read()).toBe('three');
  });
});
