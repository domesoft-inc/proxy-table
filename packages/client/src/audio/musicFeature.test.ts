import { undoLine, type PlayerView } from '@proxytable/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emitServerMessage } from '../net/serverBus.js';
import type { TableFeature } from '../ui/tableFeatures.js';
import type { Ui } from '../ui/uiTypes.js';
import type { Mood } from './mood.js';
import { createMusicFeature } from './musicFeature.js';

const player = (seat: number, name: string, life: number) => ({
  seat, name, life, counters: {}, zones: { battlefield: [], graveyard: [], exile: [] },
});

/** A three-player table as `seat` is shown it. */
const view = (seat: number, life: [number, number, number]): PlayerView =>
  ({ started: true, seat, log: [], players: [player(0, 'Ann', life[0]), player(1, 'Bob', life[1]), player(2, 'Cam', life[2])] }) as unknown as PlayerView;

const attack = (to: number): void => emitServerMessage({ t: 'cue', cue: 'attack', from: 2, to }, () => false);

interface Watcher {
  spectating?: boolean;
  pov?: { name: string; shared: boolean };
  view: PlayerView;
}

function setup(start: PlayerView, watcher: Partial<Watcher> = {}) {
  const moods: Mood[] = [];
  const ui: Watcher = { view: start, ...watcher };
  const feature: TableFeature = createMusicFeature(ui as unknown as Ui, (mood) => moods.push(mood));
  let previous: PlayerView | null = null;
  const update = (next: PlayerView): void => {
    ui.view = next;
    feature.update!(next, previous);
    previous = next;
  };
  update(start);
  return { feature, ui, update, mood: () => moods.at(-1)! };
}

const FULL: [number, number, number] = [40, 40, 40];
const POV = { name: 'Ann', shared: false };

describe('the music of a rules game', () => {
  const creature = { id: 'a1', target: { player: 0 } };
  const rules = (status: string[], attackers: unknown[]) =>
    ({ seat: 0, view: { players: status.map((s) => ({ status: s })), turn: {}, combat: { attackers } } });
  /** A four-player table on the given turn. */
  const at = (number: number, log: string[] = []): PlayerView =>
    ({
      started: true, seat: 0, log, turn: { number, phase: 'Main1', activeSeat: 0 }, settings: { startingLife: 40 },
      players: [0, 1, 2, 3].map((seat) => player(seat, 'P' + seat, 40)),
    }) as unknown as PlayerView;
  const table = (status = ['playing', 'playing', 'playing', 'playing']) => {
    const t = setup(at(1));
    const play = (next: PlayerView, attackers: unknown[]): void => {
      (t.ui as unknown as { rules: unknown }).rules = rules(status, attackers);
      t.update(next);
    };
    return { ...t, play };
  };
  const three = [1, 2, 3].map((n) => ({ ...creature, id: 'a' + n }));

  it('does not count attackers again when an undo brings them back', () => {
    const t = table();
    t.play(at(1), [creature]);
    const once = t.mood().level;
    for (let i = 0; i < 5; i++) {
      t.play(at(1), []);
      t.play(at(1, Array(i + 1).fill(undoLine('P0'))), [creature]);
    }
    expect(t.mood().level).toBe(once);
    t.feature.destroy!();
  });

  it('cools by the players still in the game', () => {
    const four = table();
    const two = table(['playing', 'playing', 'lost', 'lost']);
    for (const t of [four, two]) {
      t.play(at(1), three);
      t.play(at(4), []);
    }
    expect(two.mood().level).toBeLessThan(four.mood().level);
    four.feature.destroy!();
    two.feature.destroy!();
  });
});

describe('the music of someone watching', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] }));
  afterEach(() => void vi.useRealTimers());

  /** Bob is attacked over and over and left nearly dead; Ann is left alone. */
  const maulBob = (table: ReturnType<typeof setup>, seat: number): void => {
    for (let i = 0; i < 5; i++) attack(1);
    table.update(view(seat, [40, 4, 40]));
  };

  it('is what the watched player hears', () => {
    const bob = setup(view(1, FULL));
    maulBob(bob, 1);
    const own = bob.mood();
    bob.feature.destroy!();

    const watching = setup(view(1, FULL), { spectating: true, pov: POV });
    maulBob(watching, 1);
    expect(watching.mood()).toEqual(own);
    expect(own).toMatchObject({ heart: true });
    expect(own.level).toBeGreaterThanOrEqual(2);
    watching.feature.destroy!();
  });

  it('takes on the new player at once on a change of side, with what happened before it', () => {
    const watching = setup(view(0, FULL), { spectating: true, pov: POV });
    maulBob(watching, 0);
    expect(watching.mood()).toMatchObject({ heart: false });
    const onAnn = watching.mood().level;

    watching.update(view(1, [40, 4, 40]));
    expect(watching.mood()).toMatchObject({ heart: true });
    expect(watching.mood().level).toBeGreaterThan(onAnn);

    watching.update(view(0, [40, 4, 40]));
    expect(watching.mood()).toEqual({ level: onAnn, heart: false, heaven: false });
    watching.feature.destroy!();
  });

  it('follows a watched player past dying', () => {
    const watching = setup(view(0, FULL), { spectating: true, pov: POV });
    watching.update(view(0, [40, -3, 40]));
    expect(watching.mood().heaven).toBe(false);
    watching.update(view(1, [40, -3, 40]));
    expect(watching.mood().heaven).toBe(true);
    watching.feature.destroy!();
  });

  it('is nobody in particular over the whole table', () => {
    const watching = setup(view(-1, FULL), { spectating: true });
    maulBob(watching, -1);
    expect(watching.mood()).toMatchObject({ heart: false, heaven: false });
    watching.feature.destroy!();
  });
});
