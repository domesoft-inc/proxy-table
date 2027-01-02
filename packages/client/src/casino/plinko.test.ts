import { describe, expect, it, vi } from 'vitest';
import { freshProfile, type Profile, type ProfileAction } from '@proxytable/shared';

const held = vi.hoisted(() => ({ profile: undefined as unknown as Profile, pays: 0, drops: 0, asked: 0 }));
vi.mock('../progress/profile.js', async (original) => ({
  ...await original(),
  profile: () => held.profile,
  act: async (action: ProfileAction) => {
    const bet = action.k === 'plinko' ? action.bet : 0;
    held.asked += 1;
    if (held.profile.rolls < bet) return { ok: false, reason: 'Not enough Pizza Rolls for that bet.' };
    held.drops += 1;
    held.profile.rolls += held.pays - bet;
    // A fall long enough that no ball lands during a test.
    return { ok: true, drop: { win: held.pays, slot: 0, path: Array.from({ length: 5000 }, () => ({ x: 1, y: 1, peg: -1 })) } };
  },
}));
vi.mock('./sound.js');

import { setMotionLevel } from '../ui/motion.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { openPlinko } from './plinko.js';

useFakeDom();

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function open(rolls: number, pays: number) {
  held.profile = { ...freshProfile(), rolls };
  held.pays = pays;
  held.drops = 0;
  held.asked = 0;
  const root = document.createElement('div');
  document.body.append(root);
  openPlinko(root, () => {});
  const page = root as unknown as FakeElement;
  const press = async (cls: string, text?: string): Promise<void> => {
    page.find(cls, (x) => x.classList.contains(cls) && (text === undefined || x.textContent === text)).click();
    await settle();
  };
  return { root, page, press };
}

describe('plinko', () => {
  it('does not stake what a falling ball has not yet shown', async () => {
    setMotionLevel('full');
    const t = open(30, 35);
    await t.press('cs-drop');
    await t.press('cs-drop');
    expect(held.drops).toBe(1);
    expect(t.page.textContent).toContain('Not enough Pizza Rolls');
    t.root.replaceChildren();
    setMotionLevel(null);
  });

  it('leaves it to the saved profile whether an empty purse is really empty', async () => {
    setMotionLevel('full');
    const t = open(0, 35);
    await t.press('cs-drop');
    expect(held.asked).toBe(1);
    t.root.replaceChildren();
    setMotionLevel(null);
  });

  it('starts a new count after a batch that ran out of money', async () => {
    setMotionLevel('off');
    const t = open(25, 7);
    await t.press('cs-bet', '5');
    await t.press('cs-drop');
    await settle();
    held.profile.rolls = 25;
    await t.press('cs-bet', '1');
    await t.press('cs-drop');
    expect(t.page.textContent).toContain('7 of your 25 back.');
    setMotionLevel(null);
  });
});
