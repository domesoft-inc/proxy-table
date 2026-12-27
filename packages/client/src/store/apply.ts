// Puts the equipped theme on the app. Card backs are per seat: see ui/cardBacks.ts.
import { skinCss } from './content/themeSkin.js';
import { THEMES, themeFailed } from './content/themes.js';
import { mountScene, SCENE_CSS } from './themeStage.js';
import { equipped, onWallet } from './wallet.js';

export const backUrl = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

export function cosmeticCss(themeId: string | undefined): string {
  let css = SCENE_CSS;
  const theme = THEMES.find((t) => t.id === themeId);
  // A theme that failed while the themes were loading has no colours: the ordinary look.
  if (theme && !themeFailed(theme.id)) {
    const tokens = Object.entries(theme.tokens).map(([k, v]) => `${k}:${v};`).join('');
    css += `:root:root{${tokens}}${skinCss(theme.tier)}`;
  }
  return css;
}

export function startCosmetics(doc: Document = document): void {
  const style = doc.createElement('style');
  style.id = 'pt-cosmetics';
  let shown: string | undefined;
  /** Themes that threw: the app has its ordinary look instead, and can still be used and updated. */
  const broken = new Set<string>();
  const apply = (): void => {
    const worn = equipped('theme')[0];
    // One that failed while loading was reported then, and is not tried.
    const themeId = worn !== undefined && (broken.has(worn) || themeFailed(worn)) ? undefined : worn;
    try {
      put(themeId);
    } catch (error) {
      if (themeId === undefined) throw error;
      broken.add(themeId);
      console.error(`The theme ${themeId} failed and is turned off until Proxy Table is started again.`, error);
      put(undefined);
    }
  };
  const put = (themeId: string | undefined): void => {
    style.textContent = cosmeticCss(themeId);
    // The scene is only redrawn when the theme changes: a moving one would start over.
    if (themeId === shown) return;
    shown = themeId;
    doc.getElementById('pt-scene')?.remove();
    const theme = THEMES.find((t) => t.id === themeId);
    if (!theme) return;
    const holder = doc.createElement('div');
    holder.id = 'pt-scene';
    mountScene(holder, theme);
    doc.body.prepend(holder);
  };
  apply();
  // Appended to the body so it comes after every stylesheet in the head.
  doc.body.append(style);
  onWallet(apply);
}
