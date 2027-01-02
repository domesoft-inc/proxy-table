// The casino floor's own line to the game server: says where you are and what
// your machine shows, and hears it of the others.
// With no server, or one from before there was a floor, you walk alone.
import { versionProtocol, FLOOR_LOOK_MAX, FLOOR_TVS, type FloorClientMsg, type FloorServerMsg, type FloorVideo, type FloorWalker, type ScoreCard } from '@proxytable/shared';
import { findServer } from '../../net/serverAddress.js';
import type { Crowd } from './people.js';
import type { Shows } from './shows.js';
import type { Spot } from './plan.js';

const RETRY_MS = 5000;
/** How often your place is told while you move. */
const TELL_MS = 100;

export interface FloorLink {
  /** Your number in the hall, while you are together. */
  readonly me: number;
  /** Whether a server has let you in. */
  readonly together: boolean;
  /** Tells your place, if it changed and was not just told. */
  tell(at: Spot, game: string | null, place?: FloorWalker['place']): void;
  /** Asks for a spin of the machine's shared wheel; false when no server would answer. */
  spin(station: number): boolean;
  /** What the machine you play at shows; null when you leave it. Told as often as your place is. */
  show(station: number, look: object | null): void;
  /** Your numbers for the monitors. */
  scores(card: ScoreCard): void;
  /** Puts a video on one of the TVs for everyone, or turns off the one that is on; false without a server. */
  tv(which: number, video: { v: string; title: string } | null, on?: string): boolean;
  close(): void;
}

/** `look` is the number of your own figure, where you have one. */
export function joinFloor(name: string, look: number | undefined, where: () => Spot, crowd: Crowd, shows: Shows, changed: () => void, spun: (station: number, msg: { ms?: number; at?: number }) => void, video: (it: FloorVideo | null, which: number) => void, scored: (walker: FloorWalker, card: ScoreCard) => void = () => {}): FloorLink {
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let inside = false;
  const known = new Map<number, FloorWalker>();
  let card: ScoreCard | null = null;
  let me = 0;
  let told = '';
  let toldAt = 0;
  let toldGame: string | null = null;
  let toldPlace: FloorWalker['place'];
  let showing: { station: number; look: object } | null = null;
  let shown = '';
  let shownAt = 0;
  const round = (x: number): number => Math.round(x * 100) / 100;
  const spot = (at: Spot): Spot => ({ x: round(at.x), z: round(at.z), yaw: round(Math.atan2(Math.sin(at.yaw), Math.cos(at.yaw))) });
  const say = (msg: FloorClientMsg): void => void (socket && socket.readyState !== 0 && socket.send(JSON.stringify(msg)));

  function again(): void {
    if (!closed) retry = setTimeout(() => void connect(), RETRY_MS);
  }

  async function connect(): Promise<void> {
    const url = await findServer().catch(() => null);
    if (closed) return;
    if (!url) return again();
    const ws = new WebSocket(url, versionProtocol());
    socket = ws;
    let refused = false;
    ws.onopen = () => say({ t: 'floor', a: 'enter', name, ...(look === undefined ? {} : { look }), ...spot(where()) });
    ws.onmessage = (event) => {
      if (ws !== socket || typeof event.data !== 'string') return;
      let msg: FloorServerMsg | { t: 'error' };
      try {
        msg = JSON.parse(event.data) as typeof msg;
      } catch {
        return;
      }
      if (msg.t === 'floorIn') {
        inside = true;
        me = msg.you;
        told = shown = '';
        for (const walker of msg.walkers) crowd.put(walker);
        for (const walker of msg.walkers) known.set(walker.id, walker);
        if (card) say({ t: 'floor', a: 'scores', scores: card });
      } else if (msg.t === 'floorAt') {
        crowd.put(msg.walker);
        known.set(msg.walker.id, msg.walker);
      } else if (msg.t === 'floorScores') {
        const walker = known.get(msg.id);
        if (walker) scored(walker, msg.scores);
      }
      else if (msg.t === 'floorShow') shows.put(msg.id, msg.show);
      else if (msg.t === 'floorBets') spun(msg.station, { ms: msg.ms });
      else if (msg.t === 'floorSpun') spun(msg.station, { at: msg.at });
      else if (msg.t === 'floorTv') video(msg.video, msg.n ?? 0);
      else if (msg.t === 'floorOut') {
        crowd.drop(msg.id);
        known.delete(msg.id);
        shows.put(msg.id, null);
      }
      else if (!inside) {
        // A server that has no floor, or no room on it: asking again would get the same answer.
        refused = true;
        ws.close();
      }
      changed();
    };
    ws.onclose = () => {
      if (ws !== socket) return;
      socket = null;
      inside = false;
      crowd.empty();
      known.clear();
      shows.empty();
      for (let i = 0; i < FLOOR_TVS; i++) video(null, i);
      changed();
      if (!refused) again();
    };
  }
  void connect();

  function tellShow(now: number): void {
    if (showing ? now - shownAt < TELL_MS : !shown) return;
    const look = showing ? JSON.stringify(showing.look) : '';
    const text = showing ? `${showing.station} ${look}` : '';
    if (text === shown || look.length > FLOOR_LOOK_MAX) return;
    shown = text;
    shownAt = now;
    say({ t: 'floor', a: 'show', show: showing && { station: showing.station, look } });
  }

  return {
    get me() {
      return me;
    },
    get together() {
      return inside;
    },
    tell(at, game, place) {
      if (!inside || socket?.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      tellShow(now);
      // Sitting down to a game is told at once: nothing more is told until you get up.
      if (now - toldAt < TELL_MS && game === toldGame && place === toldPlace) return;
      const here = { ...spot(at), game, ...(place ? { place } : {}) };
      const text = JSON.stringify(here);
      if (text === told) return;
      told = text;
      toldAt = now;
      toldGame = game;
      toldPlace = place;
      say({ t: 'floor', a: 'at', ...here });
    },
    spin(station) {
      if (!inside || socket?.readyState !== WebSocket.OPEN || !shown) return false;
      say({ t: 'floor', a: 'spin', station });
      return true;
    },
    tv(which, it, on = '') {
      if (!inside || socket?.readyState !== WebSocket.OPEN) return false;
      say(it ? { t: 'floor', a: 'tv', n: which, video: it } : { t: 'floor', a: 'tvOff', n: which, v: on });
      return true;
    },
    scores(to) {
      card = to;
      if (inside) say({ t: 'floor', a: 'scores', scores: to });
    },
    show: (station, look) => void (showing = look && { station, look }),
    close() {
      closed = true;
      clearTimeout(retry);
      const ws = socket;
      socket = null;
      ws?.close();
    },
  };
}
