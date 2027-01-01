// Where the pieces of the table meet in CSS: the rules game's arrows lie under every floating panel,
// and classes one piece puts on a seat's area are not styled by another piece's rules for a
// different element of the same class.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const rulesCss = readFileSync(new URL('./rules/rules.css', import.meta.url), 'utf8');
const styles = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

const editorCss = readFileSync(new URL('./deckEditor/deckEditor.css', import.meta.url), 'utf8');

const uncommented = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The z-index of the first rule whose selector list contains this selector exactly. */
function zIndex(css: string, selector: string): number {
  for (const m of uncommented(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1]!.split(',').map((s) => s.trim());
    if (!selectors.includes(selector)) continue;
    const z = /z-index:\s*(\d+)/.exec(m[2]!);
    if (z) return Number(z[1]);
  }
  throw new Error('no z-index for ' + selector);
}

/** Every selector of every rule, comments left out. */
const selectorsOf = (css: string): string[] =>
  [...uncommented(css).matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',').map((s) => s.trim()));

describe('layers', () => {
  it('draws the arrows under the floating panels, the folded rail, the refusal pill and the menus', () => {
    const arrows = zIndex(rulesCss, '.r-arrows');
    expect(arrows).toBeLessThan(zIndex(styles, '.overlays'));
    expect(arrows).toBeLessThan(zIndex(styles, '.pt-root.rail-collapsed aside.side'));
    expect(arrows).toBeLessThan(zIndex(rulesCss, '.r-refusal'));
    expect(arrows).toBeLessThan(zIndex(styles, '.menu'));
    expect(arrows).toBeLessThan(zIndex(rulesCss, '.fix-panel'));
  });
});

describe('the small labels on a card', () => {
  it('let the pointer through to the card, but for those whose tooltip has the whole number', () => {
    const body = (selector: string): string => [...uncommented(styles).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.trim() === selector).map((m) => m[2]!).join(';');
    expect(body('.badges')).toContain('pointer-events: none');
    expect(body('.badge[data-exact]')).toContain('pointer-events: auto');
  });
});

describe('the refusal pill', () => {
  it('sits over the top of the hand, not above it on the battlefield\'s lowest row', () => {
    const rule = /\.r-refusal \{([^}]*)\}/.exec(uncommented(rulesCss))![1]!;
    expect(rule).toMatch(/top:\s*\d+px/);
    expect(rule).not.toMatch(/bottom:\s*calc\(100%/);
  });
});

describe('one class, one look', () => {
  it('styles the dock\'s "waiting" words only in the dock: the seat areas carry r-waiting too', () => {
    const bare = selectorsOf(rulesCss).filter((s) => /^\.r-waiting\b/.test(s));
    expect(bare).toEqual([]);
  });

  it('styles a seat that can be picked in one place, like a card that can be picked', () => {
    const seat = (css: string) => selectorsOf(css).filter((s) => /seat-area\.r-(candidate|selected)$/.test(s));
    expect(seat(styles)).toEqual([]);
    expect(seat(rulesCss).length).toBe(2);
  });
});

describe('a stack of cards in the deck editor', () => {
  it('never lifts a card over the ones stacked on it, selected or under the mouse: they could not be clicked', () => {
    const lifting = [...uncommented(editorCss).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /\.de-stack-card[^,{]*(:hover|\.current)/.test(m[1]!) && /z-index/.test(m[2]!))
      .map((m) => m[1]!.trim());
    expect(lifting).toEqual([]);
  });
});

describe('the watcher\'s cursors', () => {
  it('keep their styles off the see-through buttons, which are called ghost too', () => {
    const themes = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');
    expect(selectorsOf(themes)).toContain('.btn.ghost');
    expect(selectorsOf(styles).filter((s) => /(^|\s)\.ghost(?![\w-])/.test(s))).toEqual([]);
  });
});

describe('a card held up large', () => {
  it('is sized through --card-w, so that its height follows its width', () => {
    const css = uncommented(readFileSync(new URL('./bigPlays.css', import.meta.url), 'utf8'));
    const rule = /\.big-play-card\s*\{([^}]*)\}/.exec(css)![1]!;
    expect(rule).toMatch(/--card-w:/);
    // .card (styles.css) works its height out from --card-w: a width of its own would squash it.
    expect(rule).not.toMatch(/(^|;)\s*(width|aspect-ratio):/);
  });
});

describe('a card crossing to another mat', () => {
  it('is not cut off by the battlefield or the mats it is leaving', () => {
    const css = uncommented(readFileSync(new URL('./fx/fx.css', import.meta.url), 'utf8'));
    const open = /([^{}]*)\{\s*overflow:\s*visible;\s*\}/.exec(css)![1]!;
    for (const holder of ['.bf', '.opp', '.opponents']) expect(open).toContain(holder + ':has(.fx-moving)');
  });
});
