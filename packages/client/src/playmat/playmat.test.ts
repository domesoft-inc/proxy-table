import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMsg, Playmat, PlayerView } from '@proxytable/shared';
import { animatedWebpUrl, gifUrl, pngUrl, webpUrl } from '../../../shared/src/playmatSamples.js';
import { createMemoryStore } from '../data/kvStore.js';
import { setPref } from '../prefs.js';
import { asElement, FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { encodePlaymat, PlaymatError, type DecodedImage } from './encode.js';
import { createPlaymatFeature } from './feature.js';
import { movingUrl, onStill, useStillMaker } from './moving.js';
import { paintMat } from './paint.js';
import { createPlaymatStore } from './store.js';
import { setMotionLevel } from '../ui/motion.js';
import { createPlaymatSync, SEND_GAP_MS } from './sync.js';

const preset: Playmat = { kind: 'preset', id: 'forest', fit: 'cover' };
const picture: Playmat = { kind: 'image', data: pngUrl(8, 8), fit: 'contain' };

useFakeDom(true);
beforeEach(() => {
  for (const key of ['playmat', 'playmat:dim', 'playmat:hide']) setPref(key, undefined);
});

async function setup() {
  const kv = createMemoryStore();
  const store = createPlaymatStore(kv);
  const sync = createPlaymatSync(store);
  const sent: Extract<ClientMsg, { t: 'playmat' }>[] = [];
  const send = (m: ClientMsg) => {
    if (m.t === 'playmat') sent.push(m);
    return true;
  };
  const seat = async () => {
    sync.onServerMessage({ t: 'seat', seat: 1, seatKey: 'k' }, send);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { kv, store, sync, sent, send, seat };
}

describe('playmat store', () => {
  it('brings an uploaded picture back after a reload', async () => {
    const kv = createMemoryStore();
    createPlaymatStore(kv).choose(picture);
    const again = createPlaymatStore(kv);
    await again.ready;
    expect(again.mat).toEqual(picture);
  });

  it('forgets a removed picture and ignores a tampered one', async () => {
    const kv = createMemoryStore();
    const store = createPlaymatStore(kv);
    store.choose(picture);
    store.choose(null);
    expect(await kv.get('playmat:image')).toBeUndefined();
    setPref('playmat', { kind: 'image', fit: 'cover' });
    await kv.set('playmat:image', 'x"), url("https://example.com');
    const again = createPlaymatStore(kv);
    await again.ready;
    expect(again.mat).toBeNull();
  });
});

describe('playmat sync', () => {
  it('sends the own mat on every join, then only changes, no more often than the gap', async () => {
    const t = await setup();
    t.store.choose(preset);
    expect(t.sent).toEqual([]);
    await t.seat();
    expect(t.sent).toEqual([{ t: 'playmat', mat: preset, hideOthers: false }]);
    t.store.setDim(0.5); // only this screen
    t.store.setFit('contain');
    t.store.setFit('cover');
    t.store.setFit('contain');
    expect(t.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(SEND_GAP_MS);
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]!.mat).toEqual({ ...preset, fit: 'contain' });
    await t.seat(); // rejoin: the server may have restarted
    expect(t.sent).toHaveLength(3);
    expect(t.sent[2]!.mat).toEqual({ ...preset, fit: 'contain' });
  });

  it('counts a refused send as not sent, and sends on the next join', async () => {
    const t = await setup();
    t.store.choose(preset);
    t.sync.onServerMessage({ t: 'seat', seat: 1, seatKey: 'k' }, () => false);
    await vi.advanceTimersByTimeAsync(0);
    await t.seat();
    expect(t.sent).toEqual([{ t: 'playmat', mat: preset, hideOthers: false }]);
  });

  it('takes only acceptable mats, and follows seats that move', async () => {
    const t = await setup();
    await t.seat();
    t.sync.onServerMessage({ t: 'playmat', seat: 2, mat: preset }, t.send);
    t.sync.onServerMessage({ t: 'playmat', seat: 3, mat: { kind: 'image', data: 'javascript:x', fit: 'cover' } }, t.send);
    expect(t.sync.remote(2)).toEqual(preset);
    expect(t.sync.remote(3)).toBeNull();
    t.sync.onServerMessage({ t: 'playmat', seat: 0, mat: null, removed: true }, t.send);
    expect(t.sync.remote(1)).toEqual(preset);
    expect(t.sync.remote(2)).toBeNull();
  });

  it('tells the server about hiding, without sending the mat again', async () => {
    const t = await setup();
    await t.seat();
    t.sync.onServerMessage({ t: 'playmat', seat: 0, mat: preset }, t.send);
    await vi.advanceTimersByTimeAsync(SEND_GAP_MS);
    t.store.setHideOthers(true);
    expect(t.sent.at(-1)).toEqual({ t: 'playmat', hideOthers: true });
    expect(t.sync.remote(0)).toBeNull();
  });
});

describe('playmats on the table', () => {
  it('paints each battlefield, dimmed, and can leave the others bare', async () => {
    const t = await setup();
    await t.seat();
    const area = () => {
      const outer = new FakeElement('section');
      const bf = Object.assign(new FakeElement('div'), { className: 'bf' });
      outer.append(bf);
      return { outer, bf };
    };
    const [own, opp] = [area(), area()];
    const feature = createPlaymatFeature(
      { own: asElement(own.outer), opponentArea: (seat: number) => (seat === 0 ? asElement(opp.outer) : undefined) } as never,
      t.store,
      t.sync,
    );
    feature.update!({ seat: 1, players: [{ seat: 0 }, { seat: 1 }] } as PlayerView, null);
    expect(own.bf.style.backgroundImage).toBeUndefined();
    t.store.choose(picture);
    t.sync.onServerMessage({ t: 'playmat', seat: 0, mat: preset }, t.send);
    expect(own.bf.style.backgroundImage).toContain(`url("${picture.kind === 'image' ? picture.data : ''}")`);
    expect(own.bf.style.backgroundImage).toContain('rgba(0, 0, 0, 0.35)');
    expect(own.bf.style.backgroundSize).toContain('contain');
    expect(opp.bf.style.backgroundImage).toContain('data:image/svg+xml');
    t.store.setHideOthers(true);
    expect(opp.bf.style.backgroundImage).toBe('');
    expect(own.bf.style.backgroundImage).not.toBe('');
  });
});

describe('playmats for someone watching a rules game', () => {
  it("never paints the watcher's own mat on the seat they watch from", async () => {
    const t = await setup();
    await t.seat();
    const area = () => {
      const outer = new FakeElement('section');
      const bf = Object.assign(new FakeElement('div'), { className: 'bf' });
      outer.append(bf);
      return { outer, bf };
    };
    const [below, opp] = [area(), area()];
    const feature = createPlaymatFeature(
      { own: asElement(below.outer), opponentArea: (seat: number) => (seat === 0 ? asElement(opp.outer) : undefined) } as never,
      t.store,
      t.sync,
      () => true,
    );
    t.store.choose(picture);
    feature.update!({ seat: 1, players: [{ seat: 0 }, { seat: 1 }] } as PlayerView, null);
    // The area below is the watched player's: bare until that player's own mat arrives.
    expect(below.bf.style.backgroundImage ?? '').toBe('');
    t.sync.onServerMessage({ t: 'playmat', seat: 1, mat: preset }, t.send);
    expect(below.bf.style.backgroundImage).toContain('data:image/svg+xml');
  });
});

describe('playmat upload', () => {
  /** A file that starts like `head`; `size` is what it claims to weigh. */
  const file = (type: string, size = 100, head = '') => {
    const bytes = new Uint8Array(32);
    bytes.set([...head].map((c) => c.charCodeAt(0)));
    return { type, size, slice: () => new Blob([bytes]) } as unknown as Blob;
  };
  /** A real file holding what the data: URL holds. */
  const real = (url: string, type: string) => new Blob([Uint8Array.from(atob(url.split(',')[1]!), (c) => c.charCodeAt(0))], { type });
  /** A decoder whose encoder writes PNG pictures of `bytes(width)` bytes. */
  const fake = (width: number, height: number, bytes: (w: number) => number) => {
    const widths: number[] = [];
    const decoded: DecodedImage = {
      width,
      height,
      encode: (w, h) => {
        widths.push(w);
        return pngUrl(w, h, bytes(w));
      },
      close: () => {},
    };
    return { widths, decode: async () => decoded };
  };

  it('scales to 1600 wide and keeps shrinking until it fits', async () => {
    const { widths, decode } = fake(4000, 2000, (w) => (w > 1000 ? 300 * 1024 : 1000));
    await expect(encodePlaymat(file('image/png'), decode)).resolves.toMatch(/^data:image\/png/);
    expect(widths[0]).toBe(1600);
    expect(widths.at(-1)).toBe(900);
  });

  it('gives a readable reason for files it cannot use', async () => {
    const never = fake(10, 10, () => 300 * 1024);
    await expect(encodePlaymat(file('image/bmp'), never.decode)).rejects.toThrow(/PNG, JPG, WEBP or GIF/);
    await expect(encodePlaymat(file('image/gif', 5 * 1024 * 1024, 'GIF89a'), never.decode)).rejects.toThrow(/4 MB/);
    await expect(encodePlaymat(file('image/png', 30 * 1024 * 1024), never.decode)).rejects.toThrow(/20 MB/);
    await expect(encodePlaymat(file('image/png'), () => Promise.reject(new Error('bad')))).rejects.toThrow(/damaged/);
    await expect(encodePlaymat(file('image/png'), never.decode)).rejects.toThrow(PlaymatError);
  });

  it('keeps a moving picture exactly as it is, even when the folder gives it no type', async () => {
    const { widths, decode } = fake(100, 100, () => 1000);
    for (const [url, type] of [[gifUrl(100, 100, 600 * 1024), 'image/gif'], [animatedWebpUrl(100, 100, 600 * 1024), 'image/webp'], [gifUrl(10, 10), '']] as const) {
      const sent = await encodePlaymat(real(url, type), decode);
      expect(sent === url).toBe(true);
    }
    expect(widths).toEqual([]);
  });

  it('says how big a moving picture is when it is too big', async () => {
    const { decode } = fake(1920, 1080, () => 1000);
    await expect(encodePlaymat(real(gifUrl(1920, 1080), 'image/gif'), decode)).rejects.toThrow(/1920 by 1080 pixels. The most is 1080 by 1080/);
  });

  it('redraws a still WebP', async () => {
    const { widths, decode } = fake(100, 100, () => 1000);
    await encodePlaymat(real(webpUrl(100, 100), 'image/webp'), decode);
    expect(widths).toEqual([100]);
  });
});

describe('playmats for a spectator', () => {
  it('are asked for once the room says we are watching', async () => {
    const { sync, sent, send } = await setup();
    sync.onServerMessage({ t: 'spectator', room: 'ABCD' }, send);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.hideOthers).toBe(false);
    sync.onServerMessage({ t: 'playmat', seat: 0, mat: preset }, send);
    expect(sync.remote(0)).toEqual(preset);
  });
});

describe('a moving mat and the Motion setting', () => {
  const moving: Playmat = { kind: 'image', data: gifUrl(8, 8), fit: 'cover' };
  const element = () => new FakeElement('div');
  const shown = (e: FakeElement) => String(e.style.backgroundImage);

  it('moves on Full, and shows one still frame otherwise', async () => {
    const made: string[] = [];
    useStillMaker(async (data) => {
      made.push(data);
      return 'data:image/png;base64,c3RpbGw=';
    });
    const ready = vi.fn();
    const off = onStill(ready);
    setMotionLevel('full');
    const full = element();
    paintMat(asElement(full), moving, 0);
    expect(shown(full)).toMatch(/url\("blob:/);

    setMotionLevel('off');
    paintMat(asElement(full), moving, 0);
    expect(shown(full)).not.toMatch(/blob:|image\/gif/);
    await vi.advanceTimersByTimeAsync(0);
    expect(ready).toHaveBeenCalledTimes(1);
    paintMat(asElement(full), moving, 0);
    expect(shown(full)).toContain('data:image/png;base64,c3RpbGw=');
    expect(made).toEqual([moving.kind === 'image' ? moving.data : '']);
    off();
    setMotionLevel(null);
  });
});

describe('still frames that finish late', () => {
  it('are not kept once newer mats have taken their place', async () => {
    const waiting: (() => void)[] = [];
    let made = 0;
    useStillMaker(() => new Promise((resolve) => {
      made += 1;
      waiting.push(() => resolve('data:image/png;base64,c3RpbGw='));
    }));
    setMotionLevel('off');
    const mats = Array.from({ length: 9 }, (_, i) => gifUrl(20 + i, 20));
    for (const data of mats) movingUrl(data);
    for (const finish of waiting) finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(movingUrl(mats[0]!)).toBeNull();
    expect(made).toBe(10);
    setMotionLevel(null);
  });
});
