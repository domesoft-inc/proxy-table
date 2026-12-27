import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeCanvas } from '../testing/fakeCanvas.js';
import { asElement, fakeGlobals, FakeElement } from '../testing/fakeDom.js';

/** Which of the invented cosmetics throw, and how often each has been drawn. */
const bad = new Set<string>();
const drawn: Record<string, number> = {};
const draw = (id: string) => (): boolean => {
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
    expect(body.childNodes).toHaveLength(5);
    bad.add('ground-a at the start');
    worn.playEntrance(asElement(to), 'ground-a');
    frame();
    const before = { ...drawn };
    frame();
    // The entrance's two pictures are gone; the attack's one goes on.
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

  it('asks for no more frames once nothing moves', () => {
    const el = card();
    worn.dress(asElement(el), { border: 'frame-a' }, { still: true });
    frame();
    frame();
    expect(frames).toHaveLength(0);
    expect(drawn['frame-a']).toBe(1);
  });
});
