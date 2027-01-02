// The Gizmo: a contraption that calls for one of its parts, and wants it worked before its patience
// runs out. Handed round, all at once, or a tune to remember.
import { LEVEL, int, pick, range, who, type Random, type TableGame } from './game.js';

/** Its parts, with what it calls out. The later ones come with the add-ons. */
export const PARTS = [
  { id: 'plunger', call: 'Plunge it!' }, { id: 'crank', call: 'Crank it!' }, { id: 'horn', call: 'Honk it!' }, { id: 'chain', call: 'Yank it!' },
  { id: 'dial', call: 'Tune it!' }, { id: 'bellows', call: 'Pump it!' },
  { id: 'switch', call: 'Zap it!' }, { id: 'duck', call: 'Squeak it!' },
] as const;
const READY_MS = 3200;
const REST_MS = 650;
const SLOWEST_MS = 3300;
const QUICKEST_MS = 950;
/** How long each note of a tune lasts. */
export const NOTE_MS = 620;
export type GizmoMode = 'pass' | 'all' | 'tune';
export interface GizmoState {
  mode: GizmoMode;
  parts: number;
  phase: 'ready' | 'call' | 'rest' | 'show' | 'over';
  /** Rises with every change of phase, so that its clock starts anew. */
  beat: number;
  round: number;
  /** What it calls for; of a tune, all its notes. */
  want: number[];
  /** How many notes have been played right. */
  done: number;
  turn: number;
  alive: boolean[];
  points: number[];
  /** When all play: what each has worked, -1 for nothing yet. */
  did: number[];
  /** The part worked last, by whom, and whether it was right. */
  last: { seat: number; part: number; right: boolean } | null;
  bots: number[];
  /** What the computer is about to do, and after how long. */
  plan: { seat: number; part: number; ms: number }[];
  ms: number;
  gone: number;
  won: number[];
  level: number;
  said: string;
}
const left = (s: GizmoState): number[] => range(s.alive.length).filter((i) => s.alive[i]);
function enter(s: GizmoState, phase: GizmoState['phase'], ms: number): void {
  Object.assign(s, { phase, ms, gone: 0, beat: s.beat + 1 });
}
/** Works out what the computer's players will do about this call. */
function plan(s: GizmoState, random: Random): void {
  const want = s.want[s.mode === 'tune' ? s.done : 0]!;
  const slip = [0, 0.05, 0.02, 0.006][s.level]! * (1 + s.round / 9);
  s.plan = (s.mode === 'all' ? left(s) : [s.turn]).filter((i) => s.bots.includes(i)).map((seat) => {
    const wrong = random() < slip;
    return { seat, part: wrong ? int(random, s.parts) : want, ms: Math.round(s.ms * (wrong && random() < 0.4 ? 1.2 : 0.3 + random() * 0.5)) };
  }).filter((p) => p.ms < s.ms).sort((a, b) => a.ms - b.ms);
}
function call(s: GizmoState, random: Random): void {
  s.round += 1;
  s.did = s.alive.map(() => -1);
  s.done = 0;
  if (s.mode === 'tune') {
    s.want.push(int(random, s.parts));
    return enter(s, 'show', 500 + s.want.length * NOTE_MS);
  }
  // Never the same three times running.
  const [was] = s.want;
  s.want = [pick(range(s.parts).filter((i) => i !== was || random() < 0.5), random)];
  enter(s, 'call', Math.round(Math.max(QUICKEST_MS, SLOWEST_MS * 0.955 ** s.round)));
  plan(s, random);
}
function finish(s: GizmoState, winners: number[]): void {
  s.won = winners;
  s.plan = [];
  enter(s, 'over', 0);
  if (s.alive.length === 1) s.said = `${s.points[0]} ${s.points[0] === 1 ? 'call' : 'calls'} answered`;
}
function out(s: GizmoState, seats: number[]): void {
  const before = left(s);
  for (const i of seats) s.alive[i] = false;
  s.said = `${seats.map(who).join(' and ')} ${seats.length > 1 ? 'are' : 'is'} out`;
  const now = left(s);
  if (now.length > 1) return;
  // All who were left went out together: they share it.
  if (before.length === 1 || s.alive.length === 1) finish(s, []);
  else finish(s, now.length ? now : before);
}
const after = (s: GizmoState): void => {
  do s.turn = (s.turn + 1) % s.alive.length; while (!s.alive[s.turn]);
};
/** Everyone has answered, or the time is up. */
function judge(s: GizmoState): void {
  const wrong = left(s).filter((i) => s.did[i] !== s.want[0]);
  s.plan = [];
  s.said = '';
  if (wrong.length) out(s, wrong);
  if (s.phase !== 'over') enter(s, 'rest', REST_MS + (wrong.length ? 900 : 0));
}
function work(s: GizmoState, seat: number, part: number, random: Random): string | void {
  const want = s.want[s.mode === 'tune' ? s.done : 0]!;
  const right = part === want;
  s.last = { seat, part, right };
  if (right) s.points[seat]! += 1;
  if (s.mode === 'all') {
    s.did[seat] = part;
    if (left(s).every((i) => s.did[i]! >= 0)) judge(s);
    return;
  }
  s.plan = [];
  s.said = '';
  if (!right) {
    after2(s, seat);
    return;
  }
  if (s.mode === 'tune' && ++s.done < s.want.length) {
    enter(s, 'call', SLOWEST_MS);
    return plan(s, random);
  }
  after(s);
  enter(s, 'rest', REST_MS);
}
/** One who got it wrong, or too late, goes out, and the next takes over. */
function after2(s: GizmoState, seat: number): void {
  out(s, [seat]);
  if (s.phase === 'over') return;
  after(s);
  if (s.mode === 'tune') s.want = [];
  enter(s, 'rest', REST_MS + 1100);
}
export const GIZMO: TableGame<GizmoState> = {
  kind: 'gizmo',
  name: 'The Gizmo',
  seats: [1, 2, 3, 4, 5, 6],
  options: [
    { id: 'mode', label: 'Play', choices: [{ value: 'pass', label: 'Hand it round' }, { value: 'all', label: 'Everyone at once' }, { value: 'tune', label: 'Remember the tune' }] },
    { id: 'parts', label: 'Parts', choices: [{ value: 4, label: 'Four' }, { value: 6, label: 'Six: the workshop add-on' }, { value: 8, label: 'Eight: the electric add-on too' }] },
    LEVEL,
  ],
  deal: (players, o, random) => ({
    mode: o.mode as GizmoMode, parts: Number(o.parts), phase: 'ready', beat: 0, round: 0, want: [], done: 0, turn: int(random, players), alive: range(players).map(() => true), points: range(players).map(() => 0),
    did: range(players).map(() => -1), last: null, bots: [], plan: [], ms: READY_MS, gone: 0, won: [], level: Number(o.level), said: '',
  }),
  turn: (s) => (s.phase !== 'call' ? [] : s.mode === 'all' ? left(s).filter((i) => s.did[i]! < 0) : [s.turn]),
  play(s, seat, m, random) {
    if (!Number.isInteger(m?.part) || m.part < 0 || m.part >= s.parts) return 'It has no such part.';
    if (s.phase !== 'call') return 'Wait for the call.';
    if (!this.turn(s).includes(seat)) return 'It is not your turn.';
    return work(s, seat, m.part, random);
  },
  bot: (s) => ({ part: s.want[0] ?? 0 }),
  // The thousandth parts tell one clock from the next, and change nothing that can be felt.
  auto: (s) => (s.phase === 'over' ? null : Math.max(1, (s.plan[0]?.ms ?? s.ms) - s.gone) + (s.beat % 2) * 0.25 + s.plan.length * 0.001),
  step(s, random) {
    const next = s.plan[0];
    if (s.phase === 'call' && next) {
      s.plan = s.plan.slice(1);
      s.gone = next.ms;
      // Somebody may have taken the computer's chair since it was planned.
      return s.bots.includes(next.seat) && this.turn(s).includes(next.seat) ? void work(s, next.seat, next.part, random) : undefined;
    }
    if (s.phase === 'call') return s.mode === 'all' ? judge(s) : after2(s, s.turn);
    if (s.phase === 'show') {
      enter(s, 'call', SLOWEST_MS);
      return plan(s, random);
    }
    call(s, random);
  },
  bots(s, seats) {
    s.bots = [...seats];
  },
  // A tune is shown, and then it is only to be remembered.
  see: ({ level: _, plan: __, bots: ___, gone: ____, ...s }) => ({ ...s, want: s.mode === 'tune' && s.phase === 'call' ? [] : s.want, long: s.want.length }),
  over: (s) => (s.phase === 'over' ? s.won : null),
};
