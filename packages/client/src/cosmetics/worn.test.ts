import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeCanvas } from '../testing/fakeCanvas.js';
import { asElement, fakeGlobals, FakeElement } from '../testing/fakeDom.js';

/** Which of the invented cosmetics throw, and how often each has been drawn. */
const bad = new Set<string>();
const drawn: Record<string, number> = {};
/** How far into its life each effect was when it was drawn. */
const times: number[] = [];
const draw = (id: string) => (_under: unknown, _over: unknown, t: number): boolean => {
  times.push(t);
  if (bad.has(id)) throw new Error(`${id} is broken`);
  drawn[id] = (drawn[id] ?? 0) + 1;
  return true;
};
const item = (id: string) => ({
  id,
  create: () => {
    if (bad.has(`${id} at the start`)) throw new Error(`${id} is broken`);
    return { draw: draw(id), release: () => {} };
  },
});
vi.mock('../set/index.js', () => ({
  BORDERS: [item('frame-a'), item('frame-b')],
  AURAS: [item('aura-a')],
  ENTRANCES: [item('ground-a')],
  ATTACKS: [item('aim-a')],
}));

let body: FakeElement;
let frames: ((now: number) => void)[];
let now = 0;
let worn: typeof import('./worn.js');
const errors = vi.fn();

/** One frame of the screen; by default one long enough that dressed cards are painted in it. */
const frame = (ms = 40): void => {
  now += ms;
  for (const fn of frames.splice(0)) fn(now);
};
const canvases = (el: FakeElement): number => el.elements().filter((c) => c.tagName === 'canvas').length;
const box = (): { x: number; y: number; width: number; height: number; right: number; bottom: number; top: number; left: number } => ({ x: 0, y: 0, width: 60, height: 84, top: 0, left: 0, right: 60, bottom: 84 });
function card(): FakeElement {
  const el = new FakeElement('div');
  Object.assign(el, { clientWidth: 60, clientHeight: 84, getBoundingClientRect: box });
  body.append(el);
  return el;
}

beforeEach(async () => {
  bad.clear();
  for (const id of Object.keys(drawn)) delete drawn[id];
  frames = [];
  errors.mockClear();
  const globals = fakeGlobals();
  body = globals.document.body;
  globals.document.createElement = (tag: string) => Object.assign(new FakeElement(tag), { getContext: () => fakeCanvas().ctx });
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => frames.push(fn));
  now = 0;
  vi.stubGlobal('performance', { now: () => now });
  vi.spyOn(console, 'error').mockImplementation(errors);
  vi.resetModules();
  worn = await import('./worn.js');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a cosmetic that throws', () => {
  it('is taken off alone, on every card, while the rest keep moving', () => {
    const [one, two, three] = [card(), card(), card()];
    worn.dress(asElement(one), { border: 'frame-a', aura: 'aura-a' });
    worn.dress(asElement(two), { border: 'frame-a' });
    worn.dress(asElement(three), { border: 'frame-b' });
    frame();
    expect([one, two, three].map(canvases)).toEqual([4, 2, 2]);
    bad.add('frame-a');
    frame();
    const before = { ...drawn };
    frame();
    expect(drawn['aura-a']).toBe(before['aura-a']! + 1);
    expect(drawn['frame-b']).toBe(before['frame-b']! + 1);
    expect([one, two, three].map(canvases)).toEqual([2, 0, 2]);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0]![0])).toContain('frame-a');
  });

  it('stays off a card dressed later, and one that cannot even start is left out', () => {
    bad.add('frame-a at the start');
    const [one, two] = [card(), card()];
    worn.dress(asElement(one), { border: 'frame-a', aura: 'aura-a' });
    frame();
    worn.dress(asElement(two), { border: 'frame-a' });
    frame();
    frame();
    expect([one, two].map(canvases)).toEqual([2, 0]);
    expect(drawn['aura-a']).toBe(3);
    expect(errors).toHaveBeenCalledTimes(1);
  });

  it('is taken off a tile that stands still, which is not drawn again', () => {
    const [tile, other, moving] = [card(), card(), card()];
    worn.dress(asElement(tile), { border: 'frame-a', aura: 'aura-a' }, { still: true });
    worn.dress(asElement(other), { border: 'frame-b' }, { still: true });
    frame();
    expect([tile, other].map(canvases)).toEqual([4, 2]);
    bad.add('frame-a');
    worn.dress(asElement(moving), { border: 'frame-a' });
    frame();
    frame();
    expect([tile, other, moving].map(canvases)).toEqual([2, 2, 0]);
  });

  it('stops an entrance and an attack already under way, and no other', () => {
    const [from, to] = [card(), card()];
    worn.playEntrance(asElement(from), 'ground-a');
    worn.playAttack(asElement(from), asElement(to), 'aim-a');
    frame();
    frame();
    // The two cards, and the two pictures over the window that the entrance and the attack share.
    expect(body.childNodes).toHaveLength(4);
    bad.add('ground-a at the start');
    worn.playEntrance(asElement(to), 'ground-a');
    frame();
    const before = { ...drawn };
    frame();
    // The picture for what goes under a card is gone with the entrance; the attack goes on in the other.
    expect(body.childNodes).toHaveLength(3);
    expect(drawn['ground-a']).toBe(before['ground-a']);
    expect(drawn['aim-a']).toBe(before['aim-a']! + 1);
  });

  it.each(['', ' at the start'])('leaves no picture over the window when an entrance or attack fails%s', (when) => {
    const [from, to] = [card(), card()];
    worn.dress(asElement(from), { border: 'frame-b' });
    bad.add(`ground-a${when}`).add(`aim-a${when}`);
    worn.playEntrance(asElement(from), 'ground-a');
    expect(() => worn.playAttack(asElement(from), asElement(to), 'aim-a')).not.toThrow();
    for (let i = 0; i < 4; i++) frame();
    expect(body.childNodes).toHaveLength(2);
    expect(drawn['frame-b']).toBeGreaterThan(2);
    expect(errors).toHaveBeenCalledTimes(2);
  });
});

describe('how often dressed cards are painted', () => {
  it('paints a border thirty times a second on a screen that shows sixty or more', () => {
    for (const [hz, frameMs] of [[60, 1000 / 60], [144, 1000 / 144]] as const) {
      const el = card();
      worn.dress(asElement(el), { border: 'frame-a' });
      frame(frameMs);
      const before = drawn['frame-a']!;
      for (let i = 0; i < hz; i++) frame(frameMs);
      const inOneSecond = drawn['frame-a']! - before;
      expect(inOneSecond).toBeGreaterThanOrEqual(28);
      expect(inOneSecond).toBeLessThanOrEqual(31);
      el.remove();
      frame();
    }
  });

  it('draws a card the moment it is dressed, between two paintings', () => {
    const first = card();
    worn.dress(asElement(first), { border: 'frame-a' });
    frame();
    const second = card();
    worn.dress(asElement(second), { border: 'frame-b' });
    const before = drawn['frame-a']!;
    frame(5);
    expect(canvases(second)).toBe(2);
    expect(drawn['frame-b']).toBe(1);
    expect(drawn['frame-a']).toBe(before);
  });

  it('moves only so many cards at once, draws the rest once, and moves one of them when there is room', () => {
    const extra = 5;
    const cards = Array.from({ length: worn.MOVING_AT_ONCE + extra }, card);
    for (const el of cards) worn.dress(asElement(el), { border: 'frame-a' });
    frame();
    // Every card has its picture.
    expect(cards.map(canvases).every((n) => n === 2)).toBe(true);
    expect(drawn['frame-a']).toBe(cards.length);
    frame();
    frame();
    expect(drawn['frame-a']).toBe(cards.length + 2 * worn.MOVING_AT_ONCE);
    // Most of the moving ones leave: all that are left fit, and all of them move.
    for (const el of cards.slice(0, worn.MOVING_AT_ONCE - 1)) el.remove();
    frame();
    const before = drawn['frame-a']!;
    frame();
    expect(drawn['frame-a']).toBe(before + extra + 1);
  });

  it('gives a card whose only cosmetic failed no place among those that move', () => {
    bad.add('frame-a at the start');
    const failed = Array.from({ length: worn.MOVING_AT_ONCE }, card);
    for (const el of failed) worn.dress(asElement(el), { border: 'frame-a' });
    frame();
    const healthy = card();
    worn.dress(asElement(healthy), { border: 'frame-b' });
    frame();
    const before = drawn['frame-b']!;
    frame();
    frame();
    expect(drawn['frame-b']).toBe(before + 2);
  });

  it('still counts a card that lost one cosmetic and keeps another', () => {
    bad.add('frame-a at the start');
    const kept = Array.from({ length: worn.MOVING_AT_ONCE }, card);
    for (const el of kept) worn.dress(asElement(el), { border: 'frame-a', aura: 'aura-a' });
    frame();
    const late = card();
    worn.dress(asElement(late), { border: 'frame-b' });
    frame();
    frame();
    frame();
    // Drawn once and standing still: the sixteen auras before it have the places.
    expect(drawn['frame-b']).toBe(1);
    expect(drawn['aura-a']).toBe(4 * worn.MOVING_AT_ONCE);
  });

  it('asks for no more frames once nothing moves', () => {
    const el = card();
    worn.dress(asElement(el), { border: 'frame-a' }, { still: true });
    frame();
    frame();
    expect(frames).toHaveLength(0);
    expect(drawn['frame-a']).toBe(1);
  });

  it('gives up on cards that came and went while no frame was drawn', () => {
    for (let i = 0; i < 50; i++) worn.dress(asElement(new FakeElement('div')), { border: 'frame-a' });
    // One put on the page a little later is still dressed.
    const late = new FakeElement('div');
    Object.assign(late, { clientWidth: 60, clientHeight: 84, getBoundingClientRect: box });
    worn.dress(asElement(late), { border: 'frame-b' }, { still: true });
    for (let i = 0; i < 100; i++) frame();
    body.append(late);
    for (let i = 0; i < worn.LOOKED_FOR; i++) frame();
    expect(canvases(late)).toBe(2);
    expect(frames).toHaveLength(0);
  });
});

describe('a tile that has left', () => {
  const tile = (): FakeElement => Object.assign(new FakeElement('div'), { clientWidth: 60, clientHeight: 84, getBoundingClientRect: box });

  it('is let go of also when it was never on the screen, and asks for no more frames', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      worn.dress(asElement(tile()), { border: 'frame-a' });
      frame();
      expect(frames).toHaveLength(1);
      now += worn.FORGET_MS;
      vi.advanceTimersByTime(worn.FORGET_MS);
      frame();
      expect(frames).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is waited for while it may still be put on the screen', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const early = card();
      worn.dress(asElement(early), { border: 'frame-b' });
      now += worn.FORGET_MS - 1000;
      const late = tile();
      worn.dress(asElement(late), { border: 'frame-a' });
      now += 1000;
      vi.advanceTimersByTime(worn.FORGET_MS);
      body.append(late);
      frame();
      expect(canvases(late)).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('loses its effects when they are taken off, also when it was let go of in between', () => {
    const el = card();
    worn.dress(asElement(el), { border: 'frame-a' });
    frame();
    expect(canvases(el)).toBe(2);
    el.remove();
    frame();
    worn.dress(asElement(el), undefined);
    expect(canvases(el)).toBe(0);
  });

  it('is drawn once, not twice over, when it comes back', () => {
    const el = card();
    worn.dress(asElement(el), { border: 'frame-a' });
    frame();
    el.remove();
    frame();
    body.append(el);
    worn.dress(asElement(el), { border: 'frame-a' });
    frame();
    expect(canvases(el)).toBe(2);
  });
});

describe('the pictures over the window', () => {
  const overWindow = (): FakeElement[] => body.elements().filter((c) => c.tagName === 'canvas' && c.parentNode === body);

  it('are two for any number of entrances and attacks at once, each the size of the window', () => {
    const cards = Array.from({ length: 6 }, card);
    for (const el of cards) worn.playEntrance(asElement(el), 'ground-a');
    for (const el of cards) worn.playAttack(asElement(el), asElement(cards[0]!), 'aim-a');
    frame();
    frame();
    expect(overWindow()).toHaveLength(2);
    expect(overWindow().map((c) => [(c as unknown as HTMLCanvasElement).width, (c as unknown as HTMLCanvasElement).height])).toEqual([[1280, 800], [1280, 800]]);
    const before = { ...drawn };
    frame();
    // Every one of them is still drawn on each frame.
    expect(drawn['ground-a']).toBe(before['ground-a']! + 6);
    expect(drawn['aim-a']).toBe(before['aim-a']! + 6);
  });

  it('is one while only attacks play, and none once the last has ended', () => {
    const cards = Array.from({ length: 4 }, card);
    for (const el of cards) worn.playAttack(asElement(el), asElement(cards[0]!), 'aim-a');
    frame();
    expect(overWindow()).toHaveLength(1);
    // An attack that never ends by itself is stopped after four seconds.
    for (let i = 0; i < 110; i++) frame();
    expect(overWindow()).toHaveLength(0);
    expect(frames).toHaveLength(0);
  });

  it('lose the lower one when the last entrance ends while an attack goes on', () => {
    const [from, to] = [card(), card()];
    worn.playEntrance(asElement(from), 'ground-a');
    frame();
    worn.playAttack(asElement(to), asElement(from), 'aim-a');
    frame();
    expect(overWindow()).toHaveLength(2);
    from.remove();
    frame();
    frame();
    expect(overWindow()).toHaveLength(1);
  });

  it('are made again when the window changes size', () => {
    const el = card();
    worn.playAttack(asElement(el), asElement(el), 'aim-a');
    frame();
    const first = overWindow()[0];
    Object.assign(window, { innerWidth: 900 });
    frame();
    expect(overWindow()).toHaveLength(1);
    expect(overWindow()[0]).not.toBe(first);
    expect((overWindow()[0] as unknown as HTMLCanvasElement).width).toBe(900);
  });
});

describe('an app nobody is looking at', () => {
  let page: { hidden: boolean };
  const told: Record<string, () => void> = {};
  const show = (shown: boolean): void => {
    page.hidden = !shown;
    told.visibilitychange!();
  };
  const SIXTIETH = 1000 / 60;
  const second = (): number => {
    const before = drawn['frame-a'] ?? 0;
    for (let i = 0; i < 60; i++) frame(SIXTIETH);
    return (drawn['frame-a'] ?? 0) - before;
  };

  beforeEach(async () => {
    page = Object.assign(document as unknown as { hidden: boolean }, { hidden: false, addEventListener: (type: string, fn: () => void) => (told[type] = fn) });
    Object.assign(window, { addEventListener: (type: string, fn: () => void) => (told[type] = fn) });
    vi.resetModules();
    worn = await import('./worn.js');
    times.length = 0;
  });

  it('is not painted for while it is hidden, and goes on from where it stood', () => {
    worn.dress(asElement(card()), { border: 'frame-a' });
    second();
    const stood = times.at(-1)!;
    expect(frames).toHaveLength(1);
    show(false);
    expect(body.classList.contains('pt-hidden')).toBe(true);
    expect(second()).toBe(0);
    expect(frames).toHaveLength(0);
    now += 60_000;
    show(true);
    expect(body.classList.contains('pt-hidden')).toBe(false);
    expect(frames).toHaveLength(1);
    expect(second()).toBeGreaterThanOrEqual(28);
    expect(times.find((t) => t > stood)! - stood).toBeLessThanOrEqual(50);
  });

  it('keeps one clock when the browser held back a frame asked for before it was hidden', () => {
    worn.dress(asElement(card()), { border: 'frame-a' });
    second();
    const stood = times.at(-1)!;
    show(false);
    now += 60_000;
    show(true);
    expect(frames).toHaveLength(1);
    second();
    expect(frames).toHaveLength(1);
    expect(times.find((t) => t > stood)! - stood).toBeLessThanOrEqual(50);
  });

  it('draws what was dressed and played while it was hidden once it is shown', () => {
    show(false);
    const el = card();
    worn.dress(asElement(el), { border: 'frame-a' });
    expect(frames).toHaveLength(0);
    // An entrance waits a frame of its own for the card to have a size.
    worn.playEntrance(asElement(el), 'ground-a');
    frame();
    expect(frames).toHaveLength(0);
    expect(drawn).toEqual({});
    show(true);
    frame();
    frame();
    expect(drawn['frame-a']).toBeGreaterThan(0);
    expect(drawn['ground-a']).toBeGreaterThan(0);
  });

  it('is painted ten times a second behind another window, at the same pace, and as often as ever in front', () => {
    worn.dress(asElement(card()), { border: 'frame-a' });
    second();
    const from = times.at(-1)!;
    told.blur!();
    const behind = second();
    expect(behind).toBeGreaterThanOrEqual(9);
    expect(behind).toBeLessThanOrEqual(10);
    // Fewer pictures of the same movement: it is not slowed down.
    expect(times.at(-1)! - from).toBeGreaterThan(890);
    expect(body.classList.contains('pt-hidden')).toBe(false);
    told.focus!();
    expect(second()).toBeGreaterThanOrEqual(28);
  });
});
