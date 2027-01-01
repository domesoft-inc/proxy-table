// What the others' machines show. One machine shows one game: that of whoever sat down to it first. Two
// at the same billiards table play one game, told by its `id`; then the one who is aiming is followed.
import type { FloorShow } from '@proxytable/shared';

export interface Look {
  id?: unknown;
  aim?: unknown;
  /** The friends' table played at, for another to sit down to. */
  table?: unknown;
}

export class Shows {
  private readonly shown = new Map<number, { station: number; look: Look }>();

  /** `changed` is told what a machine shows now; null for its own picture. */
  constructor(private readonly changed: (station: number, look: Look | null) => void) {}

  put(walker: number, show: FloorShow | null): void {
    const before = this.shown.get(walker)?.station;
    if (!show) this.shown.delete(walker);
    else {
      try {
        const look = JSON.parse(show.look) as Look | null;
        if (look && typeof look === 'object') this.shown.set(walker, { station: show.station, look });
      } catch {
        return;
      }
    }
    if (before !== undefined && before !== show?.station) this.changed(before, this.at(before));
    if (show) this.changed(show.station, this.at(show.station));
  }

  at(station: number): Look | null {
    const here = [...this.shown.values()].filter((s) => s.station === station).map((s) => s.look);
    const first = here[0];
    if (!first) return null;
    return here.find((look) => look.id !== undefined && look.id === first.id && look.aim) ?? first;
  }

  /** Every game at a machine, the first to sit down first. */
  all(station: number): Look[] {
    return [...this.shown.values()].flatMap((s) => (s.station === station ? [s.look] : []));
  }

  /** The walkers who play at a machine, the first to sit down first. */
  who(station: number): number[] {
    return [...this.shown].flatMap(([walker, show]) => (show.station === station ? [walker] : []));
  }

  empty(): void {
    const stations = new Set([...this.shown.values()].map((s) => s.station));
    this.shown.clear();
    for (const station of stations) this.changed(station, null);
  }
}
