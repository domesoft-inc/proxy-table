import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAction, freshProfile, type ClientMsg, type Profile } from '@proxytable/shared';

const held = vi.hoisted(() => ({ profile: undefined as unknown as Profile, saving: undefined as Promise<void> | undefined }));
vi.mock('../progress/profile.js', async (original) => ({
  ...await original(),
  profile: () => held.profile,
  profileState: () => ({ test: false }),
  // Made at once, and told once it is saved.
  act: async (action: Parameters<typeof applyAction>[1]) => {
    const came = applyAction(held.profile, action, 1000, Math.random);
    await held.saving;
    return came;
  },
}));

import { demoIndex } from '../demo/demoCards.js';
import { FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { createBookieZone, type ZoneState } from './zone.js';

useFakeDom();

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const all = (el: FakeElement): FakeElement[] => el.childNodes.flatMap((c) => (c instanceof FakeElement ? [c, ...all(c)] : []));

function open(change: Partial<ZoneState> = {}) {
  const sent: ClientMsg[] = [];
  const zone = createBookieZone({ index: demoIndex(), send: (m) => void sent.push(m), onBack() {}, onLeave() {} });
  const state: ZoneState = {
    room: 'QWER', names: ['Ann', 'Bo', 'Robot'], mine: 0, startingLife: 40, rules: true, bots: [2], connected: true, log: [], scouts: [null, null, null],
    seats: [0, 1, 2].map(() => ({ commanders: [], away: false, streak: 0 })), zone: { until: Date.now() + 60_000, locked: [], skipped: [] }, ...change,
  };
  zone.update(state);
  const root = zone.element as unknown as FakeElement;
  return {
    zone, state, sent,
    text: () => root.textContent ?? '',
    labels: () => all(root).map((e) => e.getAttribute('aria-label') ?? ''),
    press: (words: string) => {
      const found = all(root).find((e) => e.tagName.toLowerCase() === 'button' && `${e.textContent}`.startsWith(words));
      if (!found) throw new Error(`No button "${words}"`);
      (found as unknown as HTMLElement).click();
    },
  };
}

describe('the Bookie Zone screen', () => {
  beforeEach(() => {
    held.profile = { ...freshProfile(), rolls: 1000, unlocked: ['sportsbook'] };
    held.saving = undefined;
  });

  it('places two picks as one parlay, and gives it back to somebody who will not gamble', async () => {
    const at = open();
    at.press('Bo33%');
    at.press('9 to 12');
    at.press('Place parlay');
    await settle();
    expect(held.profile.wagers).toMatchObject([{ kind: 'parlay', amount: 25, legs: [{ kind: 'winner', seat: 1 }, { kind: 'rounds' }] }]);
    expect(held.profile.rolls).toBe(975);
    at.press('Play without betting');
    await settle();
    expect(held.profile.wagers ?? []).toHaveLength(0);
    expect(held.profile.rolls).toBe(1000);
    expect(at.sent).toContainEqual({ t: 'bookie', op: 'skip' });
    at.zone.destroy();
  });

  it('shows who is on a win streak', () => {
    const at = open({ seats: [0, 3, 0].map((streak) => ({ commanders: [], away: false, streak })) });
    expect(at.text().match(/Win streak: \d+/g)).toEqual(['Win streak: 3']);
    expect(at.labels().filter((l) => l.includes('win streak'))).toEqual(['Bets on Bo, win streak 3']);
    at.zone.destroy();
  });

  it('grays out what is about the same thing as a pick, in a parlay only', () => {
    const at = open();
    const button = (words: string) => all(at.zone.element as unknown as FakeElement).find((e) => e.tagName.toLowerCase() === 'button' && `${e.textContent}`.startsWith(words))! as unknown as HTMLButtonElement;
    at.press('Players');
    at.press('exactly 20');
    expect(button('21 to 40').disabled).toBe(true);
    expect(button('21 to 40').title).toContain('Ann ends on exactly 20 life');
    expect(at.text()).toContain('Gray: already settled by your pick');
    // The pick itself can still be taken off, and singles may overlap.
    expect(button('exactly 20').disabled).toBe(false);
    at.press('Singles');
    expect(button('21 to 40').disabled).toBe(false);
    at.zone.destroy();
  });

  it('lets a pick take the place of another only when it goes with the rest of the slip', () => {
    const at = open();
    const button = (words: string) => all(at.zone.element as unknown as FakeElement).find((e) => e.tagName.toLowerCase() === 'button' && `${e.textContent}`.startsWith(words))! as unknown as HTMLButtonElement;
    at.press('Ann (you)33%');
    expect(button('Bo33%').disabled).toBe(false);
    at.press('Players');
    at.press('Bo');
    at.press('out of life');
    at.press('The match');
    expect(button('Ann (you)33%').disabled).toBe(false);
    expect(button('Bo33%').disabled).toBe(true);
    at.zone.destroy();
  });

  /** Two single bets sent off together, the first of them still being saved. */
  function placing() {
    const at = open();
    at.press('Bo33%');
    at.press('9 to 12');
    at.press('Singles');
    let saved!: () => void;
    held.saving = new Promise((resolve) => (saved = resolve));
    at.press('Place 2 bets');
    expect(held.profile.wagers).toHaveLength(1);
    return { at, saved };
  }

  it('places no more of a batch once the player skips, or once betting closes', async () => {
    for (const end of ['skip', 'close'] as const) {
      held.profile = { ...freshProfile(), rolls: 1000, unlocked: ['sportsbook'] };
      const { at, saved } = placing();
      if (end === 'skip') at.press('Play without betting');
      else at.zone.destroy();
      saved();
      await settle();
      expect(held.profile.wagers ?? [], end).toHaveLength(end === 'skip' ? 0 : 1);
      if (end === 'skip') at.zone.destroy();
    }
  });

  it('does not tell a later room that the player skipped, once it is closed', async () => {
    const at = open();
    at.press('Bo33%');
    at.press('9 to 12');
    at.press('Place parlay');
    await settle();
    let saved!: () => void;
    held.saving = new Promise((resolve) => (saved = resolve));
    at.press('Play without betting');
    at.zone.destroy();
    saved();
    await settle();
    expect(at.sent).not.toContainEqual({ t: 'bookie', op: 'skip' });
  });

  it('stakes the same on each, whatever is typed meanwhile', async () => {
    const { at, saved } = placing();
    at.press('+100');
    saved();
    await settle();
    expect(held.profile.wagers!.map((w) => w.amount)).toEqual([25, 25]);
    at.zone.destroy();
  });

  it('takes every bet back at once from somebody who skips', async () => {
    const { at, saved } = placing();
    saved();
    await settle();
    expect(held.profile.wagers).toHaveLength(2);
    held.saving = new Promise(() => {});
    at.press('Play without betting');
    expect(held.profile.wagers ?? []).toHaveLength(0);
    at.zone.destroy();
  });

  it('warns once of picks that were not placed, then locks in', () => {
    const at = open();
    at.press('Bo33%');
    at.press('Lock in my bets');
    expect(at.sent).toEqual([]);
    expect(at.text()).toContain('you have not placed');
    at.press('Lock in my bets');
    expect(at.sent).toEqual([{ t: 'bookie', op: 'lock' }]);
    at.zone.destroy();
  });

  it('waits for people and not for computer players or watchers', () => {
    const at = open({ mine: -1 });
    expect(at.text()).toContain('0 of 2 locked in');
    expect(() => at.press('Lock in my bets')).toThrow();
    at.zone.update({ ...at.state, zone: { ...at.state.zone, locked: [0], skipped: [1] } });
    expect(at.text()).toContain('2 of 2 locked in');
    expect(at.text()).toContain('Refused to gamble');
    at.zone.destroy();
  });

  it('offers a free table no bets that only the rules can count', () => {
    const at = open({ rules: false });
    at.press('Battle stats');
    expect(at.text()).toContain('counted at rules tables only');
    at.zone.destroy();
  });
});
