import { describe, expect, it, vi } from 'vitest';
import { appDisk, pickedDisk, workshopDisk } from './disk.js';

const shell = vi.hoisted(() => ({ files: new Map<string, unknown>(), removed: [] as string[], fail: false }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppLocalData: 1 },
  mkdir: () => Promise.resolve(),
  writeFile: (path: string, bytes: unknown) => Promise.resolve(void shell.files.set(path, bytes)),
  rename: (from: string, to: string) => {
    if (shell.fail) return Promise.reject(new Error('in the way'));
    shell.files.set(to, shell.files.get(from));
    shell.files.delete(from);
    return Promise.resolve();
  },
  remove: (path: string) => (path.endsWith('.tmp') ? Promise.resolve(void shell.removed.push(path)) : Promise.reject(new Error('in use'))),
  exists: (path: string) => Promise.resolve(path.endsWith('held.xml') || path === 'D:/Picked/'),
  readDir: () => Promise.reject(new Error('denied')),
}));
vi.mock('./library.js', () => ({ chosenLibrary: () => null, pathIn: (a: string, b: string) => `${a}/${b}` }));

describe('removing from the workshop folder', () => {
  it('fails when the file is still there, and not when it is gone', async () => {
    const disk = await workshopDisk();
    await expect(disk.remove('held.xml')).rejects.toThrow('in use');
    await expect(disk.remove('gone.xml')).resolves.toBeUndefined();
    await expect((await appDisk()).remove('held.xml')).resolves.toBeUndefined();
  });
});

describe('writing where the player picked', () => {
  it('leaves a .tmp file of the player\'s own alone, and nothing behind when it fails', async () => {
    const disk = await pickedDisk('D:/Picked');
    shell.fail = false;
    shell.files.set('D:/Picked/Harbor.cod.tmp', 'mine');
    await disk.write('Harbor.cod', new Uint8Array([1]));
    expect([...shell.files.keys()].sort()).toEqual(['D:/Picked/Harbor.cod', 'D:/Picked/Harbor.cod.tmp']);
    expect(shell.files.get('D:/Picked/Harbor.cod.tmp')).toBe('mine');
    shell.fail = true;
    await expect(disk.write('Hearth.cod', new Uint8Array([1]))).rejects.toThrow('in the way');
    expect(shell.removed).toHaveLength(1);
    expect(shell.removed[0]).toMatch(/Hearth\.cod\..+\.tmp$/);
  });
});

describe('listing a folder the player picked', () => {
  it('fails when the folder is there and cannot be read', async () => {
    await expect((await pickedDisk('D:/Picked')).list('')).rejects.toThrow('denied');
    await expect((await appDisk()).list('')).resolves.toEqual([]);
  });
});
