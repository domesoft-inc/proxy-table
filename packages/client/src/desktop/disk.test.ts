import { describe, expect, it, vi } from 'vitest';
import { appDisk, pickedDisk, workshopDisk } from './disk.js';

vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppLocalData: 1 },
  remove: () => Promise.reject(new Error('in use')),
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

describe('listing a folder the player picked', () => {
  it('fails when the folder is there and cannot be read', async () => {
    await expect((await pickedDisk('D:/Picked')).list('')).rejects.toThrow('denied');
    await expect((await appDisk()).list('')).resolves.toEqual([]);
  });
});
