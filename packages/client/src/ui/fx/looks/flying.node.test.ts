// The wings of a flying card move all the time (the wing flaps, its tips fold), and there may be a
// board full of them. Nothing that moves may sit under a filter: the browser would work the filter
// out again on every frame.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { markup } from './flying.js';

const css = readFileSync(new URL('./flying.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));

describe('the wings of a flying card', () => {
  it('have no filter on the layer, the wing, the svg or anything in it', () => {
    const filtered = rules.filter((r) => /(^|[;\s])(backdrop-)?filter\s*:/.test(r.body) && /\.fx-flying|\.ang-/.test(r.selector));
    expect(filtered.map((r) => r.selector)).toEqual([]);
  });
  it('still animate the wing and its tips', () => {
    expect(rules.find((r) => r.selector === '.fx-flying .ang-wing')?.body).toContain('ang-flap');
    expect(rules.find((r) => r.selector === '.fx-flying .ang-tips')?.body).toContain('ang-fold');
  });
  it('draw their shadow into the wing instead: under the feathers, and turning with the tips', () => {
    const wing = markup.slice(markup.indexOf('<svg'), markup.indexOf('</svg>'));
    const groups = [...wing.matchAll(/<g class="([^"]+)">/g)].map((m) => m[1]);
    expect(groups).toEqual(['ang-tips ang-shade', 'ang-shade', 'ang-tips']);
    // One dark outline for each feather and one for the arm, and no shafts among them.
    const feathers = (wing.match(/class="f[1-4]"/g) ?? []).length;
    expect((wing.match(/class="sh"/g) ?? []).length).toBe(feathers + 1);
    const shades = wing.slice(0, wing.indexOf('<g class="ang-tips">'));
    expect(shades).not.toContain('shaft');
    expect(rules.find((r) => r.selector === '.fx-flying svg .ang-shade path')?.body).toContain('fill: #000');
  });
});
