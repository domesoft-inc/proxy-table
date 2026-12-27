import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKS } from '../store/content/backs.js';
import { asFake, FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { backCss, peeks, playFan, playShuffle } from './cardBacks.js';
import { setMotionLevel, type MotionLevel } from './motion.js';

describe('card backs on the table', () => {
  it('dresses each seat in its own back and leaves the others stock', () => {
    const [one, two] = BACKS as [(typeof BACKS)[number], (typeof BACKS)[number]];
    const css = backCss(new Map([[0, one.id], [2, two.id], [3, 'gone']]));
    expect(css).toContain(`.seat-area[data-seat="0"] .card-back{`);
    expect(css).toContain(`border-color:${two.edge}`);
    expect(css).not.toContain('data-seat="1"');
    expect(css).not.toContain('data-seat="3"');
  });
});

describe('card backs that are easier to see', () => {
  const [one] = BACKS as [(typeof BACKS)[number]];
  const css = backCss(new Map([[1, one.id]]));

  it('follows a card to its owner, wherever it lies face down', () => {
    expect(css).toContain('.card.card[data-owner="1"] .card-back{');
  });

  it("shows on the player's seat in the lobby", () => {
    expect(css).toContain('.ptl-plate[data-seat="1"] .card-back');
  });

  it('knows from the log who is looking through their library', () => {
    const players = [{ seat: 0, name: 'Ann' }, { seat: 1, name: 'Bo' }];
    expect(peeks(['Bo searches their library', 'Ann looks at the top 2 cards of their library'], players)).toEqual([1, 0]);
    expect(peeks(['Ann: Bo searches their library', 'Annie looks at the top card of their library', 'Ann draws a card'], players)).toEqual([]);
  });
});

describe('the shuffle and the fan', () => {
  useFakeDom(true);
  afterEach(() => setMotionLevel(null));

  /** Plays both on a table with one seat; how many were drawn. */
  const played = (level: MotionLevel | null, deviceWantsLess: boolean): number => {
    const area = Object.assign(new FakeElement('section'), { querySelector: () => null });
    const matchMedia = () => ({ matches: deviceWantsLess });
    vi.stubGlobal('matchMedia', matchMedia);
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800, matchMedia });
    Object.assign(document, { querySelector: () => area });
    // The stand-in's styles are a plain object.
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const el = new FakeElement(tag);
      Object.defineProperty(el.style, 'setProperty', { value: () => {} });
      return el;
    }) as never);
    setMotionLevel(level);
    playShuffle(0);
    playFan(0);
    return asFake(document.body).elements().filter((el) => el.className === 'shuffle-fx').length;
  };

  it('play when Motion is Full', () => {
    expect(played('full', false)).toBe(2);
  });
  it('play when Full was chosen on a device that asks for less', () => {
    expect(played('full', true)).toBe(2);
  });
  it.each(['minimal', 'off'] as const)('do not play when Motion is %s', (level) => {
    expect(played(level, false)).toBe(0);
  });
  it('follow the device when nothing was chosen', () => {
    expect(played(null, true)).toBe(0);
  });
});
