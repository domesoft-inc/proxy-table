// How solid the boxes are under a worn UI theme.
import { describe, expect, it } from 'vitest';
import { setPref } from '../prefs.js';
import { skinCss } from './content/themeSkin.js';
import { BOX_OPACITY, boxOpacity, boxTokens } from './boxOpacity.js';

const tokens = { '--pt-surface': '#112233d6', '--pt-surface-2': '#223344e0', '--pt-surface-3': '#334455ee', '--pt-felt': '#4455665c' };

describe('boxTokens', () => {
  it('leaves the theme as it is when the player has not chosen', () => {
    expect(boxTokens(tokens, undefined)).toEqual(tokens);
  });

  it('makes the boxes solid at 100, and leaves the table felt alone', () => {
    expect(boxTokens(tokens, 100)).toEqual({ '--pt-surface': '#112233ff', '--pt-surface-2': '#223344ff', '--pt-surface-3': '#334455ff', '--pt-felt': '#4455665c' });
  });

  it('keeps the steps between the three surfaces when turned down', () => {
    expect(boxTokens(tokens, 50)).toMatchObject({ '--pt-surface': '#11223380', '--pt-surface-2': '#2233448a', '--pt-surface-3': '#33445598' });
  });
});

describe('boxOpacity', () => {
  it('reads back what the slider stored, down to fully clear', () => {
    expect(boxOpacity()).toBeUndefined();
    setPref(BOX_OPACITY, 0);
    expect(boxOpacity()).toBe(0);
    setPref(BOX_OPACITY, 100);
    expect(boxOpacity()).toBe(100);
    setPref(BOX_OPACITY, undefined);
  });
});

describe('the skin', () => {
  it('fills the menu boxes, whose own background its texture replaces', () => {
    for (let tier = 0; tier < 6; tier++) expect(skinCss(tier)).toContain('body .ptl .ptl-card,body .ptl .ptl-dialog{background-color:var(--pt-surface);}');
  });
});
