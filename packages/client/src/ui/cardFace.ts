// Card faces: the image when there is one, a text face built from the card data otherwise, and a
// plain back for hidden cards. Image results are cached here per card, because the resolver does
// not remember errors and a re-render must never reload or flicker an image.
import type { Card, CardRef } from '@proxytable/shared';
import type { PictureSize } from '../data/shrinkImage.js';
import { h, manaCostEl } from './dom.js';
import { initialOf, isLandCard, refKey } from './viewModel.js';

/** `size`: 'table' for a card on the table; 'full' to read it by. */
export type ImageProvider = (ref: CardRef, size: PictureSize) => Promise<string | null>;

const keyOf = (ref: CardRef, size: PictureSize): string => (size === 'full' ? refKey(ref) : `${size}:${refKey(ref)}`);

export interface ImageCacheOptions {
  /** The clock, in ms. Default: Date.now. */
  now?: () => number;
  /** How long a failed picture shows the text face before it is asked for again. Doubles on each failure, up to 5 minutes. Default 10 s. */
  retryAfterMs?: number;
}

const MAX_RETRY_WAIT_MS = 5 * 60 * 1000;

interface Result {
  url: string | null;
  /** Failures in a row; 0 once a picture loaded. */
  failures: number;
  /** For a null result: when it is asked for again. */
  retryAt: number;
}

export class ImageCache {
  private readonly results = new Map<string, Result>();
  private readonly pending = new Map<string, Promise<string | null>>();
  private readonly failures = new Map<string, number>();
  private readonly now: () => number;
  private readonly retryAfterMs: number;

  constructor(
    private readonly provider: ImageProvider,
    options: ImageCacheOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.retryAfterMs = options.retryAfterMs ?? 10_000;
  }

  /** A null result older than its wait is forgotten, so the card asks again. */
  private current(key: string): Result | undefined {
    const known = this.results.get(key);
    if (known && known.url === null && known.retryAt <= this.now()) {
      this.results.delete(key);
      return undefined;
    }
    return known;
  }

  private record(key: string, url: string | null): void {
    if (url !== null) {
      // Not a success yet: the <img> may still fail to load it (`markBroken`), so the count stays.
      this.results.set(key, { url, failures: this.failures.get(key) ?? 0, retryAt: 0 });
      return;
    }
    const failures = (this.failures.get(key) ?? 0) + 1;
    this.failures.set(key, failures);
    const wait = Math.min(MAX_RETRY_WAIT_MS, this.retryAfterMs * 2 ** Math.min(failures - 1, 20));
    this.results.set(key, { url: null, failures, retryAt: this.now() + wait });
  }

  /**
   * The known result: a URL, null (draw the text face), or undefined (not resolved yet, or a failed
   * one whose wait is over). A card that peeks undefined asks for the picture with `load`.
   */
  peek(ref: CardRef, size: PictureSize = 'full'): string | null | undefined {
    return this.current(keyOf(ref, size))?.url;
  }

  load(ref: CardRef, size: PictureSize = 'full'): Promise<string | null> {
    const key = keyOf(ref, size);
    const known = this.current(key);
    if (known) return Promise.resolve(known.url);
    let job = this.pending.get(key);
    if (!job) {
      job = this.provider(ref, size)
        .catch(() => null)
        .then((url) => {
          this.record(key, url);
          this.pending.delete(key);
          return url;
        });
      this.pending.set(key, job);
    }
    return job;
  }

  /** An <img> showed this picture: later failures start from the short wait again. */
  markLoaded(ref: CardRef, size: PictureSize = 'full'): void {
    this.failures.delete(keyOf(ref, size));
  }

  /** An <img> failed to load this URL: draw the text face, and try again after a wait. */
  markBroken(ref: CardRef, size: PictureSize = 'full'): void {
    this.record(keyOf(ref, size), null);
  }
}

/**
 * The colour of a text face's frame: the card's one colour, gold for several, grey for none, and
 * brown for a colourless land. Colours come from the card data, else from the symbols in its cost.
 */
export type Frame = 'W' | 'U' | 'B' | 'R' | 'G' | 'M' | 'C' | 'L';

export function frameOf(data: Pick<Card, 'colors' | 'colorIdentity' | 'manaCost' | 'mainType' | 'typeLine' | 'text'> | undefined): Frame {
  if (!data) return 'C';
  const land = isLandCard(data);
  const pick = (letters: readonly string[]): string[] => letters.map((c) => c.toUpperCase()).filter((c) => 'WUBRG'.includes(c));
  // A land has no colour of its own: it wears the colours it makes.
  const known = pick(land ? data.colorIdentity : data.colors);
  const read = land ? [...data.text.matchAll(/\{([WUBRG])\}/gi)].map((m) => m[1]!) : (data.manaCost.match(/[WUBRG]/gi) ?? []);
  const colours = new Set(known.length > 0 ? known : pick(read));
  if (colours.size > 1) return 'M';
  const [one] = colours;
  if (one) return one as Frame;
  return land ? 'L' : 'C';
}

/** How much room the rules text needs: 'l' for a line or two, down to 'xs' for a wall of text. */
export type TextSize = 'l' | 'm' | 's' | 'xs';

export function textSize(text: string): TextSize {
  // A line break costs about as much room as a short line of text.
  const weight = text.length + (text.match(/\n/g)?.length ?? 0) * 18;
  return weight <= 70 ? 'l' : weight <= 150 ? 'm' : weight <= 270 ? 's' : 'xs';
}

/**
 * A face drawn from card data, used wherever a card has no picture: a frame in the card's colour,
 * a name bar with the cost, an art window, the type line, the rules text sized to fit and a P/T box.
 * On a small card only the name bar (and P/T) shows: see `.text-face` in styles.css.
 */
export function textFace(data: Card | undefined, ref: CardRef): HTMLElement {
  const stats = data?.pt ?? (data?.loyalty ? `◆${data.loyalty}` : '');
  const text = data?.text ?? '';
  const face = h(
    'div.text-face',
    { dataset: { frame: frameOf(data), size: textSize(text) } },
    h('div.tf-bar.tf-head', null, h('span.tf-name', null, data?.name ?? ref.name), data?.manaCost ? manaCostEl(data.manaCost) : null),
    h('div.tf-art', null, h('span.tf-glyph', { ariaHidden: 'true' }, initialOf(data?.name ?? ref.name))),
    h('div.tf-bar.tf-type', null, data?.typeLine ?? (data ? '' : 'Unknown card')),
    h('div.tf-text', { class: text ? '' : 'empty' }, text),
    stats ? h('div.tf-pt', null, stats) : null,
  );
  if (!data) face.dataset.missing = 'true';
  return face;
}

export function cardBack(): HTMLElement {
  return h('div.card-back', null, h('span', null, 'PT'));
}

/**
 * The art area for a known card: the cached image if there is one, else the text face, swapped
 * to the image once it resolves. A card missing from the index gets a "missing" tag. `size`: 'table'
 * where the card is drawn no larger than on the table.
 */
export function cardArt(ref: CardRef, data: Card | undefined, images: ImageCache, alt?: string, size: PictureSize = 'full'): HTMLElement {
  const art = h('div.card-art');
  const face = textFace(data, ref);
  // A printing its owner has and this player cannot get: any picture of the card is better than none.
  const plain: CardRef | null = ref.set || ref.num ? { name: ref.name, set: '', num: '' } : null;
  const showOther = (): void => {
    if (plain) void images.load(plain, size).then((url) => url && showImage(url, plain));
  };
  const showImage = (url: string, of: CardRef = ref): void => {
    const img = h('img', { alt: alt ?? data?.name ?? ref.name, draggable: false, decoding: 'async' });
    img.onerror = () => {
      images.markBroken(of, size);
      img.remove();
      if (!face.isConnected) art.prepend(face);
      if (of === ref) showOther();
    };
    img.onload = () => {
      face.remove();
      images.markLoaded(of, size);
    };
    img.src = url;
    art.prepend(img);
  };
  const known = images.peek(ref, size);
  if (typeof known === 'string') showImage(known);
  else {
    art.append(face);
    if (known === undefined) {
      void images.load(ref, size).then((url) => {
        if (url) showImage(url);
        else showOther();
      });
    } else showOther();
  }
  // On a compact battlefield a picture is cropped to its art: this strip names it.
  art.append(h('span.art-name', { ariaHidden: 'true' }, data?.name ?? ref.name));
  if (!data) art.append(h('div.missing-tag', { title: 'This card is not in your card database. Update your Cockatrice sets.' }, h('span.missing-icon', null, 'i'), h('span.missing-text', null, 'Not in your card database')));
  return art;
}
