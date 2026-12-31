// ImageCache: a picture that failed to load is tried again after a delay, not shown as text all session.
import { describe, expect, it } from 'vitest';
import { asFake } from '../testing/fakeDom.js';
import { indexCard, useFakeDom } from '../testing/tableKit.js';
import { cardArt, frameOf, ImageCache, textFace, textSize } from './cardFace.js';

const REF = { name: 'Sol Ring', set: 'Thicket', num: '232' };

function setup(results: (string | null | Error)[], retryAfterMs = 1000) {
  let time = 0;
  let calls = 0;
  const cache = new ImageCache(
    async () => {
      const next = results[Math.min(calls++, results.length - 1)];
      if (next instanceof Error) throw next;
      return next ?? null;
    },
    { now: () => time, retryAfterMs },
  );
  return { cache, calls: () => calls, advance: (ms: number) => (time += ms) };
}

describe('cardArt', () => {
  useFakeDom();
  it('shows another picture of the card when its printing has none here', async () => {
    const asked: string[] = [];
    const cache = new ImageCache(async (r) => (asked.push(r.set), r.set ? null : 'blob:any'));
    const art = asFake(cardArt(REF, indexCard('Sol Ring', 'Artifact', '{1}', ''), cache));
    for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(asked).toEqual(['Thicket', '']);
    expect(art.elements().some((el) => el.tagName === 'img')).toBe(true);
  });
});

describe('ImageCache', () => {
  it('remembers a picture, and shares one request between callers that ask together', async () => {
    const { cache, calls } = setup(['blob:a']);
    expect(await Promise.all([cache.load(REF), cache.load(REF)])).toEqual(['blob:a', 'blob:a']);
    expect(cache.peek(REF)).toBe('blob:a');
    expect(await cache.load(REF)).toBe('blob:a');
    expect(calls()).toBe(1);
  });

  it('keeps the sizes apart, whatever a card is called', async () => {
    const cache = new ImageCache(async (ref, size) => `blob:${ref.name}/${size}`);
    const plain = { name: 'Lantern Moth', set: 'TST', num: '1' };
    const odd = { ...plain, name: 'table:Lantern Moth' };
    await cache.load(plain, 'table');
    expect(cache.peek(odd)).toBeUndefined();
    expect(await cache.load(odd)).toBe('blob:table:Lantern Moth/full');
  });

  it('keeps a failed picture as the text face until the delay has passed, then asks again', async () => {
    const { cache, calls, advance } = setup([null, 'blob:late']);
    expect(await cache.load(REF)).toBeNull();
    expect(cache.peek(REF)).toBeNull();
    advance(500);
    expect(cache.peek(REF)).toBeNull();
    expect(await cache.load(REF)).toBeNull();
    expect(calls()).toBe(1);
    advance(600);
    expect(cache.peek(REF)).toBeUndefined(); // due: the card asks again
    expect(await cache.load(REF)).toBe('blob:late');
    expect(cache.peek(REF)).toBe('blob:late');
    advance(1_000_000);
    expect(cache.peek(REF)).toBe('blob:late');
  });

  it('treats a provider that throws as a failure to retry', async () => {
    const { cache, advance } = setup([new Error('boom'), 'blob:ok']);
    expect(await cache.load(REF)).toBeNull();
    advance(1001);
    expect(await cache.load(REF)).toBe('blob:ok');
  });

  it('retries an <img> that failed to load, with a longer wait each time', async () => {
    const { cache, calls, advance } = setup(['blob:bad']);
    await cache.load(REF);
    cache.markBroken(REF);
    expect(cache.peek(REF)).toBeNull();
    advance(1001);
    expect(cache.peek(REF)).toBeUndefined();
    await cache.load(REF);
    cache.markBroken(REF);
    advance(1001); // the second wait is longer than the first
    expect(cache.peek(REF)).toBeNull();
    advance(1001);
    expect(cache.peek(REF)).toBeUndefined();
    expect(calls()).toBe(2);
  });

  it('starts from the short wait again once a picture has shown', async () => {
    const { cache, advance } = setup(['blob:ok']);
    await cache.load(REF);
    cache.markBroken(REF);
    advance(1001);
    await cache.load(REF);
    cache.markLoaded(REF);
    cache.markBroken(REF);
    advance(1001);
    expect(cache.peek(REF)).toBeUndefined();
  });

  it('caps the wait', async () => {
    const { cache, advance } = setup([null], 1000);
    for (let i = 0; i < 30; i++) {
      await cache.load(REF);
      advance(10 * 60 * 1000);
    }
    expect(cache.peek(REF)).toBeUndefined();
  });
});

describe('the text face (a card with no picture)', () => {
  useFakeDom();
  const moth = indexCard('Lantern Moth', 'Creature — Insect', '{1}{U}', 'Flying', { pt: '1/3', colors: ['U'] });
  const ref = { name: 'Lantern Moth', set: 'TST', num: '1' };
  const part = (face: ReturnType<typeof asFake>, cls: string) => face.find(cls, (e) => e.classList.contains(cls));

  it('draws a frame, a name bar with the cost, an art window, the type line, the text and a P/T box', () => {
    const face = asFake(textFace(moth, ref));
    expect(face.className).toBe('text-face');
    expect(face.dataset).toMatchObject({ frame: 'U', size: 'l' });
    expect(part(face, 'tf-head').textContent).toBe('Lantern Moth1U');
    expect(part(face, 'tf-name').textContent).toBe('Lantern Moth');
    expect(part(face, 'tf-art').textContent).toBe('L'); // the initial, drawn faintly in the art window
    expect(part(face, 'tf-type').textContent).toBe('Creature — Insect');
    expect(part(face, 'tf-text').textContent).toBe('Flying');
    expect(part(face, 'tf-pt').textContent).toBe('1/3');
    expect(face.dataset.missing).toBeUndefined();
  });

  it('takes the frame from the colours, the cost, or for a land the mana it makes', () => {
    expect(frameOf(indexCard('Ember Volley', 'Instant', '{1}{R}', '', { colors: ['R'] }))).toBe('R');
    // No colours in the data: the cost says.
    expect(frameOf(indexCard('Twin Paths', 'Sorcery', '{1}{W}{B}'))).toBe('M');
    expect(frameOf(indexCard('Amber Idol', 'Artifact', '{2}'))).toBe('C');
    expect(frameOf(indexCard('Plains', 'Basic Land — Plains', '', '{T}: Add {W}.'))).toBe('W');
    expect(frameOf(indexCard('Old Quarry', 'Land', '', '{T}: Add {C}.'))).toBe('L');
    expect(frameOf(indexCard('Delta Spire', 'Land', '', '', { colorIdentity: ['U', 'B'] }))).toBe('M');
    expect(frameOf(undefined)).toBe('C');
  });

  it('sizes the rules text to its length, line breaks counting as room', () => {
    expect(textSize('Flying')).toBe('l');
    expect(textSize('x'.repeat(120))).toBe('m');
    expect(textSize('x'.repeat(200))).toBe('s');
    expect(textSize('x'.repeat(400))).toBe('xs');
    expect(textSize('x'.repeat(60) + '\n'.repeat(3))).toBe('m');
  });

  it('marks a card missing from the database calmly: a dashed frame, "Unknown card" and a quiet note', () => {
    const images = new ImageCache(async () => null);
    const art = asFake(cardArt(ref, undefined, images));
    const face = art.find('text face', (e) => e.className === 'text-face');
    expect(face.dataset.missing).toBe('true');
    expect(part(face, 'tf-type').textContent).toBe('Unknown card');
    expect(art.find('note', (e) => e.className === 'missing-tag').textContent).toBe('iNot in your card database');
    // The strip that names a picture on a compact battlefield is there for every card.
    expect(art.find('name strip', (e) => e.className === 'art-name').textContent).toBe('Lantern Moth');
  });

  it('leaves out the empty parts: no text box without text, no P/T box without stats', () => {
    const face = asFake(textFace(indexCard('Amber Idol', 'Artifact', '{2}'), { name: 'Amber Idol', set: 'TST', num: '1' }));
    expect(part(face, 'tf-text').classList.contains('empty')).toBe(true);
    expect(face.elements().some((e) => e.classList.contains('tf-pt'))).toBe(false);
  });
});
