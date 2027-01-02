import { describe, expect, it } from 'vitest';
import { chosenLibrary, pathIn, rememberLibrary } from './library.js';

describe('the card folder the player chose', () => {
  it('is remembered, and forgotten when set back to the app\'s own', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    expect(chosenLibrary(storage)).toBeNull();
    rememberLibrary('D:\\Games\\Proxy Table', storage);
    expect(chosenLibrary(storage)).toBe('D:\\Games\\Proxy Table');
    rememberLibrary(null, storage);
    expect(chosenLibrary(storage)).toBeNull();
    expect(chosenLibrary(null)).toBeNull();
  });

  it.each([
    ['D:\\Cards', 'pics/CUSTOM/Alpha/Ash Wolf.png', 'D:\\Cards\\pics\\CUSTOM\\Alpha\\Ash Wolf.png'],
    ['D:\\Cards\\', 'cards.xml', 'D:\\Cards\\cards.xml'],
    ['D:\\Cards', '', 'D:\\Cards'],
    ['D:\\', '', 'D:\\'],
    ['D:\\', 'Harbor.cod', 'D:\\Harbor.cod'],
    ['/home/ann/cards', 'customsets/Alpha.xml', '/home/ann/cards/customsets/Alpha.xml'],
    ['/home/ann/cards/', '', '/home/ann/cards'],
  ])('%s + %j', (root, relative, full) => {
    expect(pathIn(root, relative)).toBe(full);
  });
});
