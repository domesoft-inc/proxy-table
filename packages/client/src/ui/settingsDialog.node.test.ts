// The Settings window's styles: what a test with no browser can hold them to.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe("the Settings window's look", () => {
  const css = readFileSync(new URL('./settingsDialog.css', import.meta.url), 'utf8');
  const rule = (selector: string): string => css.match(new RegExp(`\\n\\${selector} \\{([^}]*)\\}`))![1]!;

  it('lets the tray shrink, so a long tab scrolls when the menu is on top', () => {
    expect(rule('.settings-tray')).toContain('min-height: 0');
  });

  it('takes the chosen opacity once', () => {
    const frame = rule('.settings-panel');
    expect(frame.slice(frame.indexOf('background-image'))).not.toContain('--popup-alpha');
  });
});
