// The background music at the Music volume of the Sound settings. The screens say which scene
// (ui/lobby.ts); in a game the mood says which layers are heard (audio/musicFeature.ts). A layer is
// some twelve megabytes and takes a second or two to make, so it is made when the mood first asks for
// it and let go of when it has not been heard for a while. The layers of a scene all run from the same
// moment, so they stay in step and only their volume changes. A browser keeps it all silent until the first click, which audio/register.ts already listens for.
import { onPref } from '../prefs.js';
import { createBuilder } from '../store/sound/builder.js';
import { MUSIC_LATENCY_S, musicContext } from './context.js';
import type { Mood } from './mood.js';
import type { GameLayer, Loop, TrackId } from './music.js';
import { MUSIC_RATE, SONGS, type SongId } from './songList.js';
import { gainFor, VOLUMES_KEY } from './volumes.js';

export type Scene = 'menu' | 'lobby' | 'casino' | 'game';
/** The scenes that are one loop each, not layers. */
type Single = Exclude<Scene, 'game'>;
const isSingle = (track: string): track is Single => track === 'menu' || track === 'lobby' || track === 'casino';

/** Music sits under the game's sounds. */
const LEVEL = 0.6;
/** Fading between scenes, and a layer coming in; it goes out more slowly. */
const FADE_S = 0.6;
const RISE_S = 1.5;
const FALL_S = 5;
/**
 * A loop is told to start this far ahead. The music is worked out a piece at a time
 * (`MUSIC_LATENCY_S`): a start inside a piece already made happens a whole piece late, and the layer
 * would stay that much behind the others.
 */
export const AHEAD_S = 2 * MUSIC_LATENCY_S;

/** A layer of the game's song, or the heartbeat, which every song shares. */
type Layer = GameLayer | 'heart';
/** The swell played once on the way up to heaven. */
type Once = 'ascend';

/** In the order they are made. */
const EARTH: readonly Layer[] = ['calm', 'heart', 'tense', 'battle', 'onslaught', 'cataclysm'];
/** The way up waits for as many of these as the mood asks for. */
const HEAVEN: readonly Layer[] = ['heavenCalm', 'heavenTense', 'heavenBattle'];
/** The top tiers only add to what is playing, so they can arrive after it has started. */
const HEAVEN_TOP: readonly Layer[] = ['heavenOnslaught', 'heavenCataclysm'];
const LAYERS: readonly Layer[] = [...EARTH, ...HEAVEN, ...HEAVEN_TOP];
/** How long a layer is kept that is not heard. The calm one always is: the music starts with it and comes back to it. */
const KEEP_S = 120;
/** How long the old music takes to clear on the way up or down, and how long before the new one starts. */
const CLEAR_S = 1.2;
const ASCEND_S = 2.4;
const DESCEND_S = 1;
const isHeavenly = (layer: Layer | Single): boolean => layer.startsWith('heaven');
const CALM: Mood = { level: 0, heart: false, heaven: false };

/** How loud a layer is in this mood. */
function heard(layer: Layer | Single, mood: Mood): number {
  const earth = !mood.heaven;
  if (layer === 'calm') return earth ? 1 : 0;
  if (layer === 'tense') return earth && mood.level >= 1 ? 0.7 : 0;
  if (layer === 'battle') return earth && mood.level >= 2 ? 0.8 : 0;
  if (layer === 'onslaught') return earth && mood.level >= 3 ? 0.75 : 0;
  if (layer === 'cataclysm') return earth && mood.level === 4 ? 0.8 : 0;
  if (layer === 'heavenCalm') return earth ? 0 : 1;
  if (layer === 'heavenTense') return !earth && mood.level >= 1 ? 0.7 : 0;
  if (layer === 'heavenBattle') return !earth && mood.level >= 2 ? 0.8 : 0;
  if (layer === 'heavenOnslaught') return !earth && mood.level >= 3 ? 0.75 : 0;
  if (layer === 'heavenCataclysm') return !earth && mood.level === 4 ? 0.8 : 0;
  if (layer === 'heart') return mood.heart ? 0.9 : 0;
  return 1;
}

/**
 * Gives a copied channel's memory back at once: left to the browser, the copies of several layers
 * pile up until it next tidies the page. Older browsers cannot, and do just that.
 */
const giveBack = (channel: Float32Array): void => void (channel.buffer as { transfer?(size: number): unknown }).transfer?.(0);

/**
 * How long the music's worker is kept with nothing to make. It holds a hundred megabytes or more it has
 * finished with, and starting another takes a few hundredths of a second, next to a second or more for a layer.
 */
const WORKER_IDLE_MS = 1000;

export interface MusicDeps {
  context(): AudioContext | null;
  build(track: TrackId): Promise<Loop | null>;
  /** Gives up whatever `build` was asked for and has not made yet: each comes back as null. */
  drop?(): void;
  /** From 0 up to 1: which song a game gets. Default: at random. */
  pick?(): number;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  to: number;
  /** Since when it has not been heard; null: it is, or is still to be. */
  quiet: number | null;
}

interface Playing {
  fade: GainNode;
  /** When its loops started, on the context's clock. */
  since: number;
  voices: Map<Layer | Single, Voice>;
  /** Whether the heavenly song is the one playing. */
  heaven: boolean;
  ascend: AudioBuffer | null;
  /** The swell while it is sounding, to be cut short if the way up is turned back. */
  swell: AudioBufferSourceNode | null;
  /** The change of scene (`turn`) it was started for. Only a game has more layers made as it goes. */
  turn: number;
  game: boolean;
  /** Asked for since it started, so that none is asked for twice, not even one that cannot be made. */
  asked: Set<Layer | Once>;
  failed: Set<Layer | Once>;
}

export interface Music {
  /** `song`: that one for a game, instead of one picked at random. */
  play(scene: Scene | null, song?: SongId): void;
  mix(mood: Mood): void;
  /** `by`: who asks; it is silent for as long as anyone does. */
  duck(on: boolean, by?: string): void;
  /** In the casino its own music plays over the menu's and the waiting room's, never over a game's. */
  casino(inside: boolean): void;
}

export function createMusic({ context, build, drop, pick = Math.random }: MusicDeps): Music {
  let wanted: Scene | null = null;
  let song: SongId | null = null;
  const trackOf = (layer: Layer | Once | Single): TrackId =>
    layer === 'menu' || layer === 'lobby' || layer === 'casino' || layer === 'heart' || song === null || song === 'march' ? layer : `${layer}@${song}`;
  /** Any song but the one just played. */
  const nextSong = (): SongId => {
    const choices = SONGS.filter((s) => s !== song);
    return choices[Math.min(choices.length - 1, Math.floor(pick() * choices.length))]!;
  };
  let playing: Playing | null = null;
  let volume: GainNode | null = null;
  let mood = CALM;
  const made = new Map<TrackId, Promise<AudioBuffer | null>>();
  const level = (): number => gainFor('music') * LEVEL;
  const ducks = new Set<string>();
  const heardAt = (): number => (ducks.size ? 0 : level());
  /** Muted or at nothing: the scene asked for is remembered, and nothing is made or played for it. */
  let silent = level() <= 0;
  onPref(VOLUMES_KEY, () => {
    if (volume) volume.gain.value = heardAt();
    if (level() <= 0 === silent) return;
    silent = !silent;
    if (silent) hush();
    else if (wanted !== null) begin(wanted);
  });

  /** The tracks being made now. */
  const making = new Set<Promise<AudioBuffer | null>>();

  /**
   * The scene has changed: what is still being made was for the one before. Tracks are made one
   * after another, each taking a second or more, so the new scene's would wait behind all of them.
   */
  const abandon = (): void => {
    if (making.size === 0) return;
    for (const [track, found] of [...made]) if (making.has(found)) made.delete(track);
    making.clear();
    drop?.();
  };

  const bufferOf = (ctx: AudioContext, track: TrackId): Promise<AudioBuffer | null> => {
    let found = made.get(track);
    if (!found) {
      const mine: Promise<AudioBuffer | null> = build(track)
        .catch(() => null)
        .then((loop) => {
          making.delete(mine);
          if (!loop) {
            // Not kept, so that it is asked for again next time; unless it has been asked for again already.
            if (made.get(track) === mine) made.delete(track);
            return null;
          }
          const buffer = ctx.createBuffer(2, loop[0].length, MUSIC_RATE);
          loop.forEach((channel, side) => {
            buffer.getChannelData(side).set(channel);
            giveBack(channel);
          });
          return buffer;
        });
      found = mine;
      making.add(mine);
      made.set(track, found);
    }
    return found;
  };

  const ramp = (ctx: AudioContext, gain: AudioParam, to: number, seconds: number): void => {
    gain.cancelScheduledValues(ctx.currentTime);
    gain.setValueAtTime(gain.value, ctx.currentTime);
    gain.linearRampToValueAtTime(to, ctx.currentTime + seconds);
  };

  /** Whether the heavenly song can take over: the swell and what would be heard of it at once. A layer that cannot be made is not waited for. */
  const heavenReady = (on: Playing): boolean =>
    on.ascend !== null && on.voices.has('heavenCalm') && HEAVEN.every((layer) => heard(layer, { ...mood, heaven: true }) === 0 || on.voices.has(layer) || on.failed.has(layer));

  /** The mood as it can be played: the earthly layers carry on until the heavenly ones are there. */
  const playable = (on: Playing): Mood => ({ ...mood, heaven: mood.heaven && (on.heaven || heavenReady(on)) });

  /** A source looping from `since`: as soon as can be if that is past, part-way through its loop. */
  const loopFrom = (ctx: AudioContext, gain: GainNode, buffer: AudioBuffer, since: number): AudioBufferSourceNode => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    const when = Math.max(ctx.currentTime + AHEAD_S, since);
    source.start(when, (when - since) % (buffer.length / MUSIC_RATE));
    return source;
  };

  /**
   * Between earth and heaven the two songs do not blend: the one playing clears quickly, a swell
   * leads the way up, and the other starts from its first bar.
   */
  const crossOver = (ctx: AudioContext, on: Playing, to: Mood): void => {
    on.heaven = to.heaven;
    on.swell?.stop();
    on.swell = null;
    on.since = ctx.currentTime + (to.heaven ? ASCEND_S : DESCEND_S);
    if (to.heaven && on.ascend) {
      const swell = ctx.createBufferSource();
      swell.buffer = on.ascend;
      swell.connect(on.fade);
      swell.start(ctx.currentTime);
      on.swell = swell;
    }
    for (const [layer, voice] of on.voices) {
      if (layer === 'heart') continue;
      const level = heard(layer, to);
      if (isHeavenly(layer) !== to.heaven) {
        if (voice.to !== 0) ramp(ctx, voice.gain.gain, 0, CLEAR_S);
        voice.to = 0;
        continue;
      }
      voice.source.stop(ctx.currentTime);
      // A new gain: the old one may still be on its way down.
      voice.gain.disconnect();
      voice.gain = ctx.createGain();
      voice.gain.connect(on.fade);
      voice.gain.gain.value = 0;
      voice.gain.gain.setValueAtTime(0, on.since);
      voice.gain.gain.linearRampToValueAtTime(level, on.since + 0.5);
      voice.source = loopFrom(ctx, voice.gain, voice.source.buffer!, on.since);
      voice.to = level;
    }
  };

  const settle = (ctx: AudioContext, on: Playing): void => {
    const now = playable(on);
    if (now.heaven !== on.heaven) crossOver(ctx, on, now);
    for (const [track, voice] of on.voices) {
      const to = heard(track, now);
      if (to === voice.to) continue;
      ramp(ctx, voice.gain.gain, to, to > voice.to ? RISE_S : FALL_S);
      voice.to = to;
    }
    if (!on.game || on.turn !== turn) return;
    letGo(ctx, on);
    makeMissing(ctx, on);
  };

  /** Lets go of the layers that have not been heard for a while. Looked at when the table changes: no hurry. */
  const letGo = (ctx: AudioContext, on: Playing): void => {
    for (const [layer, voice] of on.voices) {
      if (voice.to !== 0 || layer === 'calm') {
        voice.quiet = null;
        continue;
      }
      voice.quiet ??= ctx.currentTime;
      if (ctx.currentTime - voice.quiet < KEEP_S) continue;
      voice.source.stop(ctx.currentTime);
      voice.gain.disconnect();
      on.voices.delete(layer);
      forget(on, layer as Layer);
      if (layer !== 'heavenCalm') continue;
      on.ascend = null;
      forget(on, 'ascend');
    }
  };
  const forget = (on: Playing, layer: Layer | Once): void => {
    on.asked.delete(layer);
    made.delete(trackOf(layer));
  };

  /** Has the layers made that the mood asks for and that are not there yet; each joins in when it is ready. */
  const makeMissing = (ctx: AudioContext, on: Playing): void => {
    const noHeaven = on.failed.has('ascend') || on.failed.has('heavenCalm');
    const wants = { ...mood, heaven: mood.heaven && !noHeaven };
    const layers: (Layer | Once)[] = LAYERS.filter((layer) => heard(layer, wants) > 0);
    if (wants.heaven) layers.unshift('ascend');
    for (const layer of layers) {
      if (on.asked.has(layer)) continue;
      on.asked.add(layer);
      void bufferOf(ctx, trackOf(layer))
        .then((buffer) => {
          if (on !== playing || on.turn !== turn) return;
          if (!buffer) on.failed.add(layer);
          else if (layer === 'ascend') on.ascend = buffer;
          else addVoice(ctx, on, layer, buffer, 0);
          settle(ctx, on);
        })
        .catch(() => {});
    }
  };

  const addVoice = (ctx: AudioContext, on: Playing, track: Layer | Single, buffer: AudioBuffer, to: number): void => {
    const gain = ctx.createGain();
    gain.gain.value = to;
    gain.connect(on.fade);
    // Joining late, it starts where the others have got to.
    on.voices.set(track, { source: loopFrom(ctx, gain, buffer, on.since), gain, to, quiet: null });
  };

  const stop = (ctx: AudioContext): void => {
    if (!playing) return;
    const { fade, voices } = playing;
    playing = null;
    ramp(ctx, fade.gain, 0, FADE_S);
    for (const { source } of voices.values()) source.stop(ctx.currentTime + FADE_S);
  };

  /** Counts the changes, so that music made after the player moved on is not started. */
  let turn = 0;

  const start = (ctx: AudioContext, scene: Scene, track: Layer | Single, buffer: AudioBuffer): void => {
    if (!volume) {
      volume = ctx.createGain();
      volume.connect(ctx.destination);
    }
    volume.gain.value = heardAt();
    const fade = ctx.createGain();
    fade.gain.value = 0;
    ramp(ctx, fade.gain, 1, FADE_S);
    fade.connect(volume);
    playing = { fade, since: ctx.currentTime + AHEAD_S, voices: new Map(), heaven: false, ascend: null, swell: null, turn, game: scene === 'game', asked: new Set(['calm']), failed: new Set() };
    addVoice(ctx, playing, track, buffer, 1);
    settle(ctx, playing);
  };

  /** Music is a nicety: never let it disturb the game. */
  const quietly = (fn: (ctx: AudioContext) => void): void => {
    try {
      const ctx = context();
      if (ctx) fn(ctx);
    } catch {
      // No sound here.
    }
  };

  /** A game's layers are big: not kept once it is left, or while the music is muted. */
  const forgetGame = (): void => {
    for (const track of [...made.keys()]) if (!isSingle(track)) made.delete(track);
  };

  /** Stops what plays and whatever was on its way. */
  const hush = (): void => {
    turn += 1;
    abandon();
    forgetGame();
    quietly(stop);
  };

  /** Has the scene's music made, and starts it. */
  const begin = (scene: Scene): void => {
    const mine = ++turn;
    abandon();
    quietly((ctx) => {
      // A game starts with its calm layer; the mood brings in the others.
      const track = scene === 'game' ? 'calm' : scene;
      void bufferOf(ctx, trackOf(track))
        .then((buffer) => {
          if (mine !== turn) return;
          // Only now: what was playing carried on while this was made (seconds, for a game), and
          // the two fade across each other. If it could not be made, the old still goes.
          stop(ctx);
          // It stays the scene asked for: asked again with every update of the table, it would be
          // made again every time. The next change of scene tries afresh.
          if (buffer) start(ctx, scene, track, buffer);
        })
        .catch(() => {});
    });
  };

  /** The screen the app is on, and whether the casino is open over it. */
  let screen: Scene | null = null;
  let inCasino = false;
  const change = (chosen?: SongId): void => {
    const scene = inCasino && screen !== 'game' ? 'casino' : screen;
    if (scene === wanted) return;
    wanted = scene;
    if (scene !== 'game') mood = CALM;
    else song = chosen ?? nextSong();
    if (scene !== 'game') forgetGame();
    // Some twenty megabytes a game has no use for. The menu's is kept: that is where a game is left to.
    else for (const track of ['lobby', 'casino'] as const) made.delete(track);
    silent = level() <= 0;
    if (scene === null || silent) hush();
    else begin(scene);
  };

  return {
    play(scene, chosen) {
      screen = scene;
      change(chosen);
    },
    casino(inside) {
      inCasino = inside;
      change();
    },
    duck(on, by = 'screen') {
      if (on) ducks.add(by);
      else ducks.delete(by);
      if (volume) volume.gain.value = heardAt();
    },
    mix(next) {
      mood = next;
      quietly((ctx) => {
        if (!playing) return;
        settle(ctx, playing);
      });
    },
  };
}

// A worker of its own: a track takes seconds to make, and the table's sounds must not wait for it.
// Without one it goes without: a song takes many seconds to make, and the page would stand still.
const buildInWorker = createBuilder({ onPage: false, idleMs: WORKER_IDLE_MS });
const music = createMusic({ context: musicContext, build: (track) => buildInWorker({ kind: 'music', track }), drop: () => buildInWorker.drop() });

export const playMusic = (scene: Scene | null, song?: SongId): void => music.play(scene, song);
export const casinoMusic = (inside: boolean): void => music.casino(inside);
export const mixMusic = (mood: Mood): void => music.mix(mood);
/** Silences the background music, for a screen that plays its own, and brings it back. */
export const duckMusic = (on: boolean, by?: string): void => music.duck(on, by);
