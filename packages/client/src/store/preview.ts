// A live picture of any item, for the store's tiles and its big preview.
import { ATTACKS as AIM, AURAS, BORDERS as FRAMES, ENTRANCES as GROUND } from '../set/index.js';
import type { AimEffect, FrameEffect, GroundEffect, Rect } from '../cosmetics/types.js';
import { backUrl } from './apply.js';
import { previewCard } from './card.js';
import { BACKS } from './content/backs.js';
import { EMOTES } from './content/emotes.js';
import { SOUNDS } from './content/sounds.js';
import { THEMES, themeFailed } from './content/themes.js';
import { mountScene } from './themeStage.js';
import type { StoreItem } from './types.js';

export interface Preview {
  element: HTMLElement;
  /** Draws the next frame; only for previews that move on a canvas. */
  frame?: (now: number, dt: number) => void;
  /** Starts an entrance or an attack again. */
  replay?: () => void;
}

const node = (className: string, text = ''): HTMLDivElement => {
  const el = document.createElement('div');
  el.className = className;
  el.textContent = text;
  return el;
};

/** A canvas filling a `width` by `height` stage, cleared on each call. */
function layer(stage: HTMLElement, width: number, height: number): () => CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * scale;
  canvas.height = height * scale;
  stage.append(canvas);
  const ctx = canvas.getContext('2d')!;
  return () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return ctx;
  };
}

function sampleCard(stage: HTMLElement, rect: Rect): void {
  const card = node('st-card');
  const picture = previewCard();
  if (picture) {
    card.classList.add('own');
    card.style.backgroundImage = `url("${picture}")`;
  } else {
    card.append(node('st-card-name', 'Your Card'), node('st-card-art'), node('st-card-pt', '3/3'));
  }
  Object.assign(card.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  stage.append(card);
}

function canvasPreview(item: StoreItem, width: number, height: number): Preview {
  const element = node('st-stage');
  Object.assign(element.style, { width: `${width}px`, height: `${height}px` });
  const unit = Math.round(width * 0.4);
  const centred: Rect = { x: (width - unit) / 2, y: (height - unit * 1.4) / 2, width: unit, height: unit * 1.4 };

  if (item.category === 'border' || item.category === 'aura') {
    const effect = (item.category === 'border' ? FRAMES : AURAS).find((c) => c.id === item.id)!;
    const under = layer(element, width, height);
    sampleCard(element, centred);
    const over = layer(element, width, height);
    const running: FrameEffect = effect.create(centred);
    let t = 0;
    return {
      element,
      frame(_now, dt) {
        t += dt;
        running.draw(under(), over(), t, dt);
      },
    };
  }

  if (item.category === 'play') {
    const effect = GROUND.find((c) => c.id === item.id)!;
    const small = unit * 0.82;
    const rect: Rect = { x: (width - small) / 2, y: height * 0.56 - small * 0.7, width: small, height: small * 1.4 };
    const under = layer(element, width, height);
    sampleCard(element, rect);
    const over = layer(element, width, height);
    let running: GroundEffect = effect.create(rect);
    let t = 0;
    let rest = 0;
    const replay = (): void => {
      running = effect.create(rect);
      t = 0;
      rest = 0;
    };
    return {
      element,
      replay,
      frame(_now, dt) {
        if (rest > 0) {
          rest -= dt;
          if (rest <= 0) replay();
          return;
        }
        t += dt;
        if (!running.draw(under(), over(), t, dt)) {
          under();
          over();
          rest = 900;
        }
      },
    };
  }

  const effect = AIM.find((c) => c.id === item.id)!;
  const small = unit * 0.62;
  const mine: Rect = { x: width * 0.06, y: height - small * 1.4 - height * 0.06, width: small, height: small * 1.4 };
  const theirs: Rect = { x: width - small - width * 0.06, y: height * 0.08, width: small, height: small * 1.4 };
  sampleCard(element, mine);
  sampleCard(element, theirs);
  const over = layer(element, width, height);
  // The attacks are drawn for a full table: draw them on a bigger one and shrink it.
  const zoom = 0.55;
  const mid = (r: Rect) => ({ x: (r.x + r.width / 2) / zoom, y: (r.y + r.height / 2) / zoom });
  let running: AimEffect | null = null;
  let t = 0;
  let released = false;
  let rest = 0;
  const replay = (): void => {
    running = null;
    rest = 0;
  };
  return {
    element,
    replay,
    frame(_now, dt) {
      if (rest > 0) {
        rest -= dt;
        return;
      }
      if (!running) {
        running = effect.create(() => mid(mine), () => mid(theirs));
        t = 0;
        released = false;
      }
      t += dt;
      if (!released && t > 1100) {
        released = true;
        running.release();
      }
      const ctx = over();
      ctx.scale(zoom, zoom);
      if (!running.draw(ctx, t, dt)) {
        running = null;
        over();
        rest = 500;
      }
    },
  };
}

export function preview(item: StoreItem, width = 190, height = 210): Preview {
  if (item.category === 'border' || item.category === 'aura' || item.category === 'play' || item.category === 'attack') return canvasPreview(item, width, height);
  const element = node('st-stage');
  Object.assign(element.style, { width: `${width}px`, height: `${height}px` });
  if (item.category === 'emote') {
    const face = node('st-emote');
    face.innerHTML = EMOTES.find((e) => e.id === item.id)!.svg;
    element.append(face);
  } else if (item.category === 'back') {
    const back = node('st-back');
    back.style.backgroundImage = backUrl(BACKS.find((b) => b.id === item.id)!.svg);
    element.append(back);
  } else if (item.category === 'sound') {
    element.append(node('st-sound', SOUNDS.find((s) => s.id === item.id)!.icon));
  } else {
    const theme = THEMES.find((t) => t.id === item.id)!;
    const mock = node('st-mock');
    for (const [key, value] of Object.entries(theme.tokens)) mock.style.setProperty(key, value);
    // A theme that failed while the themes were loading has no scene to draw: the ordinary look.
    if (!themeFailed(theme.id)) mountScene(mock, theme);
    const bar = node('st-mock-bar', theme.name);
    bar.style.backgroundImage = 'var(--pt-texture)';
    bar.style.borderTop = '3px solid var(--pt-accent)';
    const cards = node('st-mock-cards');
    cards.append(node('st-mock-card'), node('st-mock-card'), node('st-mock-card'));
    const buttons = node('st-mock-buttons');
    buttons.append(node('st-mock-button primary', 'Pass turn'), node('st-mock-button', 'Undo'));
    mock.append(bar, cards, buttons);
    element.append(mock);
  }
  return { element };
}
