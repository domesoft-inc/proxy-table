// A UI theme redraws panel frames, buttons and fields with `body .x` rules (store/content/themeSkin.ts).
// The app's own finish for the pop-ups and the zone windows has to give way to it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const rules = [read('./styles.css'), read('./rules/rules.css')].flatMap((css) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, body]) =>
    selectors!
      .split(/,(?![^()]*\))/)
      .map((s) => ({ selector: s.trim(), props: body!.split(';').map((d) => d.split(':')[0]!.trim()) })),
  ),
);

/** Classes, attributes and pseudo-classes, and element names; what is inside :where() counts for nothing. */
function weight(selector: string): [number, number] {
  const counted = selector.replace(/:where\([^()]*\)/g, '').replace(/::[\w-]+/g, '').replace(/:not\(([^()]*)\)/g, '$1');
  return [(counted.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+/g) ?? []).length, (counted.match(/(^|[\s>+~])[a-z][\w-]*/g) ?? []).length];
}

/** What the rule styles: the last part of its selector. */
const subject = (selector: string): string => selector.split(/[\s>+~]+(?![^()]*\))/).at(-1)!;
const isFrame = (selector: string): boolean => /\.float-panel\b|\.r-prompt(?![\w-])|\.menu(:where\(\.center\)|\.center)/.test(subject(selector));
const SKINNED = ['border', 'border-color', 'border-radius', 'box-shadow', 'background-image'];

describe('the pop-ups and zone windows under a UI theme', () => {
  const frames = rules.filter((r) => isFrame(r.selector));

  it('finds the frames it guards', () => {
    expect(frames.filter((r) => r.props.includes('background-image')).length).toBeGreaterThanOrEqual(3);
  });

  it('let the theme redraw their frame', () => {
    const stronger = frames.filter((r) => r.props.some((p) => SKINNED.includes(p)) && weight(r.selector)[0] > 1);
    expect(stronger.map((r) => r.selector)).toEqual([]);
  });

  it('keep a solid colour under the picture a theme puts on them', () => {
    // The `background` shorthand would clear the colour, and a theme replaces only the picture.
    const shorthand = frames.filter((r) => r.props.includes('background'));
    expect(shorthand.map((r) => r.selector)).toEqual([]);
  });

  it('take the chosen opacity once: a picture that had it too would add to the colour under it', () => {
    const doubled = [read('./styles.css'), read('./rules/rules.css')].flatMap((css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /background-color:[^;]*--popup-alpha/.test(body!) && /background-image:[^;]*--popup-alpha/.test(body!)).map(([, selector]) => selector!.trim()));
    expect(doubled).toEqual([]);
  });

  it('let the theme shape the buttons and filter box inside the zone windows', () => {
    const inside = rules.filter((r) => /pile-viewer|look-panel/.test(r.selector) && /\.mini\b|\.btn\b|\.float-close\b|input|\.search\b/.test(subject(r.selector)));
    // A theme's button rule weighs one class and one element; its field rule, one attribute and two.
    const stronger = inside.filter((r) => {
      if (!r.props.some((p) => SKINNED.includes(p) || p === 'background')) return false;
      const [classes, elements] = weight(r.selector);
      const pseudo = (r.selector.match(/:(hover|focus-visible|not)\b/g) ?? []).length;
      return classes - pseudo > 1 || (/input|\.search/.test(subject(r.selector)) && elements > 1);
    });
    expect(stronger.map((r) => r.selector)).toEqual([]);
  });
});
