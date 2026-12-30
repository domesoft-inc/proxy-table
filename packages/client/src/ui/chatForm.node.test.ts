// The chat box of someone still seated is never hidden by a style sheet. Styles are not applied in
// the tests' page, so the rules themselves are read.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sheet = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The selectors of every rule that hides something. */
const hiding = (css: string): string[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /display:\s*none/.test(body!)).flatMap(([, selectors]) => selectors!.split(',').map((s) => s.trim()));

describe('the chat box', () => {
  it('is not hidden for having the "View" bar: a player who is out of a rules game has that bar and may still talk', () => {
    const rules = ['./lobby.css', './styles.css', './chatTab.css'].flatMap((name) => hiding(sheet(name))).filter((s) => /\.chat-form\S*$/.test(s));
    expect(rules.filter((s) => s.includes('pov-slot'))).toEqual([]);
    // Only a table that is being watched without a seat puts it away.
    expect(rules).toEqual(['main.table.watching ~ aside.side .chat-form:not(.whisper-only)']);
  });
});
