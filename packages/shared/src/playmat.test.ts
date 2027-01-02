import { describe, expect, it } from 'vitest';
import { isPlaymatImage, parsePlaymat, PLAYMAT_LIMITS } from './playmat.js';
import { animatedWebpUrl, gifUrl, jpegUrl, pngUrl, webpUrl } from './playmatSamples.js';

describe('playmat validation', () => {
  it('accepts the three picture types and the presets', () => {
    for (const url of [pngUrl(1600, 900), jpegUrl(1600, 900), webpUrl(1600, 900)]) expect(isPlaymatImage(url)).toBe(true);
    expect(parsePlaymat({ kind: 'preset', id: 'ocean', fit: 'contain' })).toEqual({ kind: 'preset', id: 'ocean', fit: 'contain' });
  });

  it('rebuilds the mat from checked fields only', () => {
    const data = pngUrl(10, 10);
    expect(parsePlaymat({ kind: 'image', data, fit: 'cover', extra: 'x' })).toEqual({ kind: 'image', data, fit: 'cover' });
  });

  it.each([
    ['an unknown preset', { kind: 'preset', id: 'nope', fit: 'cover' }],
    ['a bad fit', { kind: 'preset', id: 'ocean', fit: 'stretch' }],
    ['no kind', { fit: 'cover' }],
    ['a web address', { kind: 'image', data: 'https://example.com/a.png', fit: 'cover' }],
    ['another type', { kind: 'image', data: 'data:image/svg+xml;base64,PHN2Zz4=', fit: 'cover' }],
    ['CSS after the data', { kind: 'image', data: `${pngUrl(1, 1)}"), url("https://example.com/x`, fit: 'cover' }],
    ['the wrong magic bytes', { kind: 'image', data: jpegUrl(5, 5).replace('jpeg', 'png'), fit: 'cover' }],
    ['huge dimensions', { kind: 'image', data: pngUrl(30000, 30000), fit: 'cover' }],
    ['too many bytes', { kind: 'image', data: pngUrl(10, 10, PLAYMAT_LIMITS.maxImageBytes + 1), fit: 'cover' }],
  ])('rejects %s', (_, value) => {
    expect(parsePlaymat(value)).toBeNull();
  });

  it('holds a moving picture to 1080 pixels a side, and a still one to more', () => {
    for (const make of [gifUrl, animatedWebpUrl]) {
      expect(isPlaymatImage(make(1080, 1080))).toBe(true);
      expect(isPlaymatImage(make(1081, 100))).toBe(false);
      expect(isPlaymatImage(make(100, 1081))).toBe(false);
    }
    expect(isPlaymatImage(webpUrl(1600, 1600))).toBe(true);
  });

  it('takes a picture of exactly the size limit, which fits in one message', () => {
    const data = pngUrl(10, 10, PLAYMAT_LIMITS.maxImageBytes);
    expect(isPlaymatImage(data)).toBe(true);
    const message = JSON.stringify({ t: 'playmat', mat: { kind: 'image', data, fit: 'contain' }, hideOthers: false });
    expect(message.length).toBeLessThanOrEqual(PLAYMAT_LIMITS.maxMessageBytes);
  });
});
