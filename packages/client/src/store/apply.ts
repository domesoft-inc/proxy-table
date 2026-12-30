// Puts the equipped theme on the app. Card backs are per seat: see ui/cardBacks.ts.
//
// The themes (their colours and their forty places) are not part of what the app starts with: they
// are fetched the first time one is worn. If that fails, the app keeps its ordinary look and can
// still be used and updated.
import { boxOpacity, boxTokens, onBoxOpacity } from './boxOpacity.js';
import type { Theme } from './content/themes.js';
import { SCENE_CSS } from './sceneCss.js';
import { equipped, onWallet } from './wallet.js';

export const backUrl = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/** The themes and what hangs their scene, once fetched. */
export interface ThemeKit {
  THEMES: readonly Theme[];
  themeFailed(id: string | undefined): boolean;
  mountScene(host: HTMLElement, theme: Theme): void;
  /** How the app is dressed at a tier, over the theme's colours. */
  skinCss(tier: number): string;
}

async function fetchThemes(): Promise<ThemeKit> {
  const [themes, stage, skin] = await Promise.all([import('./content/themes.js'), import('./themeStage.js'), import('./content/themeSkin.js')]);
  return { THEMES: themes.THEMES, themeFailed: themes.themeFailed, mountScene: stage.mountScene, skinCss: skin.skinCss };
}

/**
 * A loader of the themes that asks once and never fails: when they cannot be fetched or their file
 * throws while loading, it says so once in the console and gives nothing, for the ordinary look.
 */
export function guardedThemes(fetch: () => Promise<ThemeKit> = fetchThemes): () => Promise<ThemeKit | undefined> {
  let asked: Promise<ThemeKit | undefined> | undefined;
  return () =>
    (asked ??= Promise.resolve().then(fetch).then(
      (kit) => kit,
      (error: unknown) => {
        console.error('The themes could not be loaded; Proxy Table keeps its ordinary look until it is started again.', error);
        return undefined;
      },
    ));
}

/** The themes, fetched on the first call. */
export const loadThemes = guardedThemes();

/** kit: the themes when they are loaded; without them, the ordinary look. */
export function cosmeticCss(themeId: string | undefined, kit: ThemeKit | undefined): string {
  let css = SCENE_CSS;
  const theme = kit?.THEMES.find((t) => t.id === themeId);
  // A theme that failed while the themes were loading has no colours: the ordinary look.
  if (kit && theme && !kit.themeFailed(theme.id)) {
    const tokens = Object.entries(boxTokens(theme.tokens, boxOpacity())).map(([k, v]) => `${k}:${v};`).join('');
    css += `:root:root{${tokens}}${kit.skinCss(theme.tier)}`;
  }
  return css;
}

/** Returns what stops it following the profile. */
export function startCosmetics(doc: Document = document, load: () => Promise<ThemeKit | undefined> = loadThemes): () => void {
  const style = doc.createElement('style');
  style.id = 'pt-cosmetics';
  let shown: string | undefined;
  /** Themes that threw: the app has its ordinary look instead, and can still be used and updated. */
  const broken = new Set<string>();
  let kit: ThemeKit | undefined;
  let asked = false;
  const apply = (): void => {
    const worn = equipped('theme')[0];
    // Fetched when a theme is first worn; it goes on when they arrive. Never when they do not.
    if (worn !== undefined && !asked) {
      asked = true;
      void load().then((loaded) => {
        if (!loaded) return;
        kit = loaded;
        apply();
      });
    }
    // One that failed while loading was reported then, and is not tried.
    const themeId = worn !== undefined && kit && !broken.has(worn) && !kit.themeFailed(worn) ? worn : undefined;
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
    style.textContent = cosmeticCss(themeId, kit);
    // The scene is only redrawn when the theme changes: a moving one would start over.
    if (themeId === shown) return;
    shown = themeId;
    doc.getElementById('pt-scene')?.remove();
    const theme = kit?.THEMES.find((t) => t.id === themeId);
    if (!kit || !theme) return;
    const holder = doc.createElement('div');
    holder.id = 'pt-scene';
    kit.mountScene(holder, theme);
    doc.body.prepend(holder);
  };
  apply();
  // Appended to the body so it comes after every stylesheet in the head.
  doc.body.append(style);
  const stops = [onWallet(apply), onBoxOpacity(apply)];
  return () => stops.forEach((stop) => stop());
}
