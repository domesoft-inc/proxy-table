// The UI themes. Each is one of forty places (worlds/places.ts), drawn in the style its rarity earns,
// from crayon on sugar paper to a painting that moves, with the colours the whole app takes from it.
// All are dark, because parts of the app assume light text.
import type { SetTheme } from './spec.js';
import { THEME_LIST, type ThemeEntry } from './uiThemeList.js';
import { H, W } from './worlds/kit.js';
import { PLACES } from './worlds/places.js';
import { draw, mix, motes, pieces, Scene, type Piece, type Style } from './worlds/scene.js';

export interface Theme extends ThemeEntry {
  tokens: Record<string, string>;
}

const skies = new Map<string, Scene['sky']>();
function skyOf(theme: SetTheme, place: number, when: number): Scene['sky'] {
  const key = `${theme}${place}.${when}`;
  let sky = skies.get(key);
  if (!sky) {
    const scene = new Scene(W, H);
    PLACES[theme][place]!.build(scene, when);
    skies.set(key, (sky = scene.sky));
  }
  return sky;
}

const FONTS: Record<SetTheme, string> = {
  hoops: "'Bahnschrift', 'Arial Narrow', system-ui, sans-serif",
  scrolls: "'Palatino Linotype', 'Book Antiqua', Georgia, serif",
  usa: "'Franklin Gothic Medium', 'Bahnschrift', system-ui, sans-serif",
  magic: "Cambria, Georgia, 'Times New Roman', serif",
};
const fontOf = (theme: SetTheme, tier: number): string =>
  tier === 0 ? "'Comic Sans MS', 'Comic Neue', cursive"
  : tier === 1 ? "'Segoe Print', 'Ink Free', cursive"
  : tier === 3 ? "'Cascadia Mono', Consolas, 'Courier New', monospace"
  : tier === 2 ? "'Segoe UI', system-ui, sans-serif"
  : FONTS[theme];

/** Small repeating marks for the panels: paper, ruled lines, weave, pixels, brushed metal, glass. */
const tile = (w: number, h: number, body: string): string => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)}")`;
const textureOf = (tier: number, accent: string): string =>
  [
    tile(60, 40, `<path d="M4 20q10 -14 18 0t18 0t18 -4" fill="none" stroke="${accent}" stroke-width="3" opacity="0.12" stroke-linecap="round"/>`),
    tile(22, 22, `<path d="M0 21.5H22M21.5 0V22" stroke="#8fb4ff" opacity="0.14"/>`),
    tile(14, 14, `<path d="M0 14L14 0" stroke="${accent}" opacity="0.08"/>`),
    tile(8, 8, `<path fill="${accent}" opacity="0.1" d="M0 0h4v4H0zM4 4h4v4H4z"/>`),
    'linear-gradient(115deg, rgb(255 255 255 / 9%) 0%, transparent 28%, rgb(255 255 255 / 4%) 52%, transparent 74%, rgb(0 0 0 / 22%) 100%)',
    'linear-gradient(115deg, rgb(255 255 255 / 12%) 0%, transparent 30%, rgb(255 255 255 / 5%) 60%, transparent 100%)',
  ][tier]!;

/** Dark ink on a light accent, white on a deep one. */
function inkOn(color: string): string {
  const v = parseInt(color.slice(1), 16);
  return 0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255) > 135 ? '#15100a' : '#ffffff';
}

function tokensOf({ flavour, tier, place, when }: ThemeEntry): Record<string, string> {
  const { accent, second } = PLACES[flavour][place]!;
  const [top, middle] = skyOf(flavour, place, when);
  const base = (share: number): string => mix(mix(middle, accent, 0.08), '#090a12', share);
  const text = mix('#f7f8fc', accent, 0.05);
  const radius = [6, 4, 10, 0, 9, 14][tier]!;
  // The last two digits of a colour are how solid it is, so the scene shows through the panels.
  return {
    '--pt-bg': mix(top, '#06070c', 0.55),
    '--pt-felt': `${base(0.55)}5c`,
    '--pt-surface': `${base(0.7)}d6`,
    '--pt-surface-2': `${base(0.56)}e0`,
    '--pt-surface-3': `${base(0.38)}ee`,
    '--pt-border': mix(accent, base(0.6), 0.62),
    '--pt-text': text,
    '--pt-text-dim': mix(text, middle, 0.3),
    '--pt-accent': accent,
    '--pt-accent-2': second,
    '--pt-accent-ink': inkOn(accent),
    '--pt-radius': `${radius}px`,
    '--pt-radius-sm': `${Math.round(radius * 0.6)}px`,
    '--pt-font': fontOf(flavour, tier),
    '--pt-texture': textureOf(tier, accent),
  };
}

/** Themes whose colours could not be worked out while this file was loading, each with why. */
const failed = new Map<string, unknown>();
/** Whether this theme failed while the themes were loading: the app keeps its ordinary look for it. */
export const themeFailed = (id: string | undefined): boolean => id !== undefined && failed.has(id);

/**
 * The colours are worked out as this file loads, for all the themes at once. One that throws must
 * not stop the file loading, or no theme at all could be worn or shown in the store.
 */
function tokensOrNone(entry: ThemeEntry): Record<string, string> {
  try {
    return tokensOf(entry);
  } catch (error) {
    failed.set(entry.id, error);
    return {};
  }
}

export const THEMES: readonly Theme[] = THEME_LIST.map((entry) => ({ ...entry, tokens: tokensOrNone(entry) }));
if (failed.size > 0) console.error(`${failed.size} of the themes failed while loading and keep the ordinary look: ${[...failed.keys()].join(', ')}.`, failed.values().next().value);

const dataUrl = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(svg)}`;

function sceneOf(theme: Theme): Scene {
  const scene = new Scene(W, H);
  PLACES[theme.flavour][theme.place]!.build(scene, theme.when);
  return scene;
}

/** Drawn when first asked for (there are too many to draw beforehand), then kept. */
function once<T>(make: (theme: Theme) => T): (theme: Theme) => T {
  const made = new Map<string, T>();
  return (theme) => {
    if (!made.has(theme.id)) made.set(theme.id, make(theme));
    return made.get(theme.id)!;
  };
}

/** The theme's picture, standing still. */
export const themePicture = once((theme) => dataUrl(draw(sceneOf(theme), theme.tier as Style, theme.place * 17 + theme.when + 3)));

/** The top tier's picture in moving pieces, or nothing for the themes that stand still. */
export const themePieces = once((theme): (Omit<Piece, 'svg'> & { src: string })[] | undefined => {
  if (theme.tier < 5) return undefined;
  const scene = sceneOf(theme);
  return [...pieces(scene), motes(scene)].map(({ svg, ...rest }) => ({ ...rest, src: dataUrl(svg) }));
});
