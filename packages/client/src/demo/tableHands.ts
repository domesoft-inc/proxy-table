// The demo's hands on its own local room: keeps every opening hand, then puts cards where a
// playtest wants them with the players' own manual corrections. A real client cannot do this.
import type { Action, FixOp, GameState as EngineState } from '@proxytable/rules';
import { viewFor } from '@proxytable/rules';
import type { LocalRulesRoom } from './localRulesRoom.js';
import { defaultMove } from './rulesDemo.js';

interface Host {
  game: { state: EngineState; lib: Parameters<typeof viewFor>[1] };
  act(seat: number, m: object): void;
}

export function tableHands(room: LocalRulesRoom) {
  const inside = room.game as unknown as { g: { rules: Host; logLines: string[] }; takeAllMessages(seat: number): unknown };
  const host = inside.g.rules;
  const seats = host.game.state.zones.hand.map((_, seat) => seat);
  const act = (seat: number, action: Action): void => host.act(seat, { v: host.game.state.v, action });
  for (let i = 0; i < 12; i++) {
    const asked = seats.map((seat) => ({ seat, v: viewFor(host.game.state, host.game.lib, seat) })).find((x) => x.v.myPrompt && x.v.stage !== 'playing');
    if (!asked) break;
    act(asked.seat, defaultMove(asked.v)!);
  }
  const fix = (seat: number, op: FixOp): void => act(seat, { t: 'fix', op });
  const nameOf = (id: string): string | undefined => {
    const { objects, cards } = host.game.state;
    return cards[objects[id]?.card ?? '']?.def.split('/')[1];
  };
  const move = (seat: number, obj: string, to: 'hand' | 'battlefield' | 'library'): void =>
    fix(seat, { op: 'move', obj, to, pos: to === 'library' ? 'bottom' : 'top', controller: to === 'battlefield' ? seat : null, tapped: false });
  /** Only cards a player can see may be moved by hand: draw the deck, place, put the rest back. */
  const lay = (seat: number, field: string[], hand: string[]): void => {
    fix(seat, { op: 'draw', seat, n: host.game.state.zones.library[seat]!.length });
    const held = (name: string, not: readonly string[] = []): string | undefined =>
      host.game.state.zones.hand[seat]!.find((id) => nameOf(id) === name.toLowerCase() && !not.includes(id));
    for (const name of field) {
      const id = held(name);
      if (id) move(seat, id, 'battlefield');
    }
    const keep: string[] = [];
    for (const name of hand) {
      const id = held(name, keep);
      if (id) keep.push(id);
    }
    for (const id of [...host.game.state.zones.hand[seat]!]) if (!keep.includes(id)) move(seat, id, 'library');
  };
  /** Empties the log, so it starts from what happens next. */
  const clearLog = (): void => {
    inside.g.logLines.length = 0;
    for (const seat of seats) inside.takeAllMessages(seat);
  };
  return { fix, lay, clearLog };
}
