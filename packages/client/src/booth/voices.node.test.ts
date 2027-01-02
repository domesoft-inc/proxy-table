// The voices of the booth: there is a recording of every sentence without a name in it, it is found
// again, and what there is none of is left out.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toRecord } from '@proxytable/rules/booth';
import { openFile, script, type Pack } from './voices.js';

const files = Object.fromEntries((['jarvis', 'veronica'] as const).map((who) => [who, new Uint8Array(readFileSync(new URL(`./${who}.bin`, import.meta.url)))]));
const books = Object.fromEntries(Object.entries(files).map(([who, bytes]) => [who, openFile(bytes.buffer)]));
const pack: Pack = (who, text) => books[who]!(text);

describe('the recordings', () => {
  it('have all that can be said without a name: run scripts/booth-voices when a line has changed', () => {
    expect(toRecord().filter(({ who, text }) => pack(who, text) === null).map((c) => c.text)).toEqual([]);
  });
  it('are Ogg files, each where the list says', () => {
    for (const { who, text } of toRecord()) expect(new TextDecoder().decode(pack(who, text)!.slice(0, 4))).toBe('OggS');
  });
  it('have none of what nobody wrote', () => {
    for (const text of ['Ann wins.', 'constructor', '']) expect(pack('jarvis', text)).toBeNull();
  });
  it('stay small enough to ship', () => {
    expect(Object.values(files).reduce((sum, bytes) => sum + bytes.length, 0)).toBeLessThan(6_000_000);
  });
});

describe('a line', () => {
  it('leaves out the sentences with a name, and waits there for a moment', () => {
    const parts = script({ who: 'jarvis', text: 'And here comes the boss. Ann brings out Ox. This is what the whole deck is about.' }, pack);
    expect(parts).toHaveLength(2);
    expect(parts[0]!.before).toBe(0);
    expect(parts[1]!.before).toBeGreaterThan(600);
  });
  it('says hers in one piece', () => {
    expect(script({ who: 'veronica', text: 'That was the plan. That was the whole plan.' }, pack)).toHaveLength(1);
  });
  it('has nothing to say when nobody recorded it', () => {
    expect(script({ who: 'jarvis', text: 'Ann. Bob.' }, pack)).toEqual([]);
  });
});
