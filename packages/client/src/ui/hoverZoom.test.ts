import { describe, expect, it } from 'vitest';
import { asElement, asFake, FakeElement } from '../testing/fakeDom.js';
import { cardView, indexCard, lookup, useFakeDom } from '../testing/tableKit.js';
import { setPref } from '../prefs.js';
import { badgeEl } from './badges.js';
import { ImageCache } from './cardFace.js';
import { buildPreview, canMagnify, hoverZoomPref, placePreview, previewSize, takeTooltips } from './hoverZoom.js';
import type { Ui } from './uiTypes.js';

function card(classes: string, art = 'card-art'): HTMLElement {
  const el = new FakeElement('div');
  el.className = `card ${classes}`;
  const child = new FakeElement('div');
  child.className = art;
  el.append(child);
  return asElement(el);
}

describe('canMagnify', () => {
  it('allows face-up cards and the viewer own cards, never another player hidden card', () => {
    expect(canMagnify(card(''))).toBe(true);
    expect(canMagnify(card('facedown mine', 'card-back'))).toBe(true);
    expect(canMagnify(card('facedown', 'card-back'))).toBe(false);
    expect(canMagnify(card('', 'card-back'))).toBe(false);
  });
});

describe('previewSize', () => {
  it('follows the card size, within what is readable and what the window holds', () => {
    const window = { width: 1920, height: 1080 };
    expect(previewSize(100, window)).toEqual({ width: 320, height: 448 });
    expect(previewSize(120, window).width).toBeGreaterThan(previewSize(100, window).width);
    expect(previewSize(40, window).width).toBe(220); // never too small to read
    expect(previewSize(400, window).width).toBe(440);
    const short = previewSize(132, { width: 1366, height: 400 });
    expect(short.height).toBeLessThanOrEqual(400 - 16);
  });
});

describe('placePreview', () => {
  const window = { width: 1000, height: 600 };
  const size = { width: 300, height: 420 };
  const inside = (at: { left: number; top: number }): void => {
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.top).toBeGreaterThanOrEqual(0);
    expect(at.left + size.width).toBeLessThanOrEqual(window.width);
    expect(at.top + size.height).toBeLessThanOrEqual(window.height);
  };

  it('goes to the right of the card, level with its middle', () => {
    const at = placePreview({ left: 200, top: 250, width: 80, height: 112 }, size, window);
    expect(at).toEqual({ left: 200 + 80 + 12, top: 250 + 56 - 210 });
  });

  it('goes to the left when there is no room on the right, and never covers the card', () => {
    const anchor = { left: 850, top: 100, width: 80, height: 112 };
    const at = placePreview(anchor, size, window);
    expect(at.left + size.width).toBeLessThanOrEqual(anchor.left);
    inside(at);
  });

  it('stays inside the window at every corner', () => {
    for (const left of [0, 460, 920]) for (const top of [0, 244, 488]) inside(placePreview({ left, top, width: 80, height: 112 }, size, window));
    // A window too narrow for either side: still wholly on screen.
    const narrow = { width: 500, height: 600 };
    const at = placePreview({ left: 210, top: 300, width: 80, height: 112 }, size, narrow);
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.left + size.width).toBeLessThanOrEqual(500);
  });

  it('goes above a card in the hand when there is room, else beside it', () => {
    const tall = { width: 1000, height: 900 };
    const hand = { left: 400, top: 760, width: 100, height: 140 };
    expect(placePreview(hand, size, tall, 'above')).toEqual({ left: 300, top: 760 - 12 - 420 });
    // No room above in a short window: beside the card instead.
    const beside = placePreview({ ...hand, top: 300 }, size, window, 'above');
    expect(beside.left).toBe(400 + 100 + 12);
    inside(beside);
  });
});

describe('the enlarged card', () => {
  useFakeDom();
  const index = lookup([indexCard('Lantern Moth', 'Creature — Insect', '{1}{U}', 'Flying\nWhen Lantern Moth enters, draw a card.', { pt: '1/3' })]);
  const ui = (url: string | null) => ({ index, images: new ImageCache(async () => url) }) as unknown as Pick<Ui, 'index' | 'images'>;
  const size = { width: 300, height: 420 };

  it('writes the card out when it has no picture: name, cost, type, text, power and toughness', async () => {
    const images = ui(null);
    const moth = cardView('Lantern Moth');
    await images.images.load(moth.ref!); // the table already knows there is no picture
    const el = asFake(buildPreview(images, moth, size));
    const face = el.find('text face', (e) => e.className === 'text-face');
    expect(el.elements().some((e) => e.tagName === 'img')).toBe(false);
    expect(face.find('name', (e) => e.className === 'tf-name').textContent).toBe('Lantern Moth');
    expect(face.find('cost', (e) => e.className === 'mana-cost').textContent).toBe('1U');
    expect(face.find('type', (e) => e.classList.contains('tf-type')).textContent).toBe('Creature — Insect');
    expect(face.find('text', (e) => e.classList.contains('tf-text')).textContent).toBe('Flying\nWhen Lantern Moth enters, draw a card.');
    // A blue card gets a blue frame; two short lines of text are drawn at the largest size.
    expect(face.dataset).toMatchObject({ frame: 'U', size: 'l' });
    expect(face.find('stats', (e) => e.className === 'tf-pt').textContent).toBe('1/3');
    expect(el.find('card box', (e) => e.className === 'card hover-card').style).toMatchObject({ width: '300px', height: '420px' });
  });

  it('shows the picture when the table has one', async () => {
    const images = ui('blob:moth');
    const moth = cardView('Lantern Moth');
    await images.images.load(moth.ref!);
    const el = asFake(buildPreview(images, moth, size));
    expect(el.find('picture', (e) => e.tagName === 'img').src).toBe('blob:moth');
  });

  it('writes out a card the database lacks by its name, and draws a hidden card as a back', () => {
    const unknown = asFake(buildPreview(ui(null), cardView('Nameless Thing'), size));
    expect(unknown.find('name', (e) => e.className === 'tf-name').textContent).toBe('Nameless Thing');
    const hidden = asFake(buildPreview(ui(null), cardView('x', { ref: null, faceDown: true }), size));
    expect(hidden.elements().some((e) => e.className === 'card-back')).toBe(true);
    expect(hidden.textContent).not.toContain('x');
  });

  it('is the card and nothing else: no rules text, notes or hints under it', () => {
    const el = asFake(buildPreview(ui(null), cardView('Lantern Moth', { tapped: true, token: true, counters: { '+1/+1': 2 } }), size));
    expect(el.childNodes.map((n) => (n as FakeElement).className)).toEqual(['card hover-card']);
  });
});

describe('the card\'s tooltips while it is enlarged', () => {
  useFakeDom();

  const element = (cls: string, title = '', ...children: FakeElement[]): FakeElement => {
    const el = new FakeElement('div');
    el.className = cls;
    el.title = title;
    el.append(...children);
    return el;
  };

  it('are taken off the card and its badges, so nothing pops up over the preview', () => {
    const sick = element('badge r-sick', 'Summoning sick: it cannot attack');
    const card = element('card mine', 'Lantern Moth: castable', sick);
    element('pile', 'Graveyard: click to look through it', card);
    takeTooltips(asElement(card));
    expect([card.title, sick.title]).toEqual(['', '']);
  });

  it('stay on a badge that shortens a number, which is nowhere else in full', () => {
    const badge = asFake(badgeEl({ cls: 'r-pt', title: 'Power/toughness: 123456/234567', text: '123K/234K', exact: true }));
    const card = element('card', 'Lantern Moth', badge);
    takeTooltips(asElement(card));
    expect([card.title, badge.title]).toEqual(['', 'Power/toughness: 123456/234567']);
  });

  it('come back when the preview goes, unless the table has written new ones meanwhile', () => {
    const badge = element('badge', 'Loyalty');
    const card = element('card', 'Lantern Moth: castable', badge);
    const restore = takeTooltips(asElement(card));
    card.title = 'Lantern Moth: needs {U}';
    restore();
    expect([card.title, badge.title]).toEqual(['Lantern Moth: needs {U}', 'Loyalty']);
  });
});

describe('the setting', () => {
  it('is on by default, and its size is the card size setting (an old stored size is ignored)', () => {
    setPref('hoverZoom', undefined);
    expect(hoverZoomPref()).toEqual({ on: true });
    setPref('hoverZoom', { on: false, scale: 9 });
    expect(hoverZoomPref()).toEqual({ on: false });
    setPref('hoverZoom', undefined);
  });
});
