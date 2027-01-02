import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Loop, TrackId } from './music.js';
import { AHEAD_S, createMusic } from './musicPlayer.js';
import { setVolume } from './volumes.js';

interface Source {
  buffer: { length: number } | null;
  loop: boolean;
  started: boolean;
  stopped: boolean;
  offset: number;
  when: number;
  to: { gain: { value: number } } | null;
}

/** Told apart by their length. */
const LENGTHS: Partial<Record<TrackId, number>> = { menu: 10, lobby: 20, calm: 441_000, tense: 441_001, battle: 441_002, heart: 30, heavenCalm: 441_003, heavenTense: 441_004, heavenBattle: 441_005, onslaught: 441_006, heavenOnslaught: 441_007, cataclysm: 441_008, heavenCataclysm: 441_009, ascend: 40 };

/** Only what the player uses of Web Audio; it records the sources and the gains made. */
function setup(options: { fail?: boolean; broken?: ReadonlySet<TrackId>; rolls?: number[]; loop?: Loop } = {}) {
  const rolls = [...(options.rolls ?? [])];
  const sources: Source[] = [];
  const gains: { gain: { value: number } }[] = [];
  /** Every fade: where to, and when it is there on the context's clock. */
  const fades: { to: number; at: number }[] = [];
  const asked: TrackId[] = [];
  const waiting: (() => void)[] = [];
  /** As the worker is stopped: everything still being made comes back as nothing. */
  const unmade: (() => void)[] = [];
  let drops = 0;
  const context = {
    currentTime: 0 as number,
    destination: {},
    createBuffer: (_channels: number, length: number) => ({ length, getChannelData: (_side?: number) => new Float32Array(length) }),
    createGain() {
      // A ramp is taken to be over at once.
      const gain = { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime: (to: number, at: number) => void (fades.push({ to, at }), (gain.value = to)) };
      const node = { gain, connect() {}, disconnect() {} };
      gains.push(node);
      return node;
    },
    createBufferSource() {
      const source: Source & { connect(to: Source['to']): void; start(when: number, offset: number): void; stop(): void } = {
        buffer: null,
        loop: false,
        started: false,
        stopped: false,
        offset: 0,
        when: 0,
        to: null,
        connect: (to) => void (source.to = to),
        start: (when, offset) => void Object.assign(source, { started: true, when, offset }),
        stop: () => void (source.stopped = true),
      };
      sources.push(source);
      return source;
    },
  };
  const music = createMusic({
    context: () => context as unknown as AudioContext,
    pick: () => rolls.shift() ?? 0,
    build: (track) => {
      asked.push(track);
      const length = LENGTHS[track] ?? 441_000;
      return new Promise<Loop | null>((done) => {
        waiting.push(() => done(options.fail || options.broken?.has(track) ? null : options.loop ?? [new Float32Array(length), new Float32Array(length)]));
        unmade.push(() => done(null));
      });
    },
    drop: () => {
      drops += 1;
      waiting.length = 0;
      for (const gone of unmade.splice(0)) gone();
    },
  });
  /** The tracks asked for have been made, and any asked for because of that. */
  const made = async (): Promise<void> => {
    do {
      for (const done of waiting.splice(0)) done();
      await new Promise((r) => setTimeout(r, 0));
    } while (waiting.length > 0);
  };
  /** Only what has been asked for so far, not what that leads to. */
  const madeFirst = async (): Promise<void> => {
    for (const done of waiting.splice(0)) done();
    await new Promise((r) => setTimeout(r, 0));
  };
  /** The first few of those asked for. */
  const madeSome = async (count: number): Promise<void> => {
    for (const done of waiting.splice(0, count)) done();
    await new Promise((r) => setTimeout(r, 0));
  };
  const playing = () => sources.filter((s) => s.started && !s.stopped).map((s) => s.buffer!.length);
  /** The volume in force: the first gain the player makes. */
  const volume = () => gains[0]!.gain.value;
  /** The loudness of each layer running, by the length it was made with. */
  const layers = () => Object.fromEntries(sources.filter((s) => !s.stopped).map((s) => [s.buffer!.length, s.to!.gain.value]));
  return { music, context, sources, fades, asked, made, madeFirst, madeSome, playing, volume, layers, drops: () => drops };
}

// Muted music is not made at all, so no test may inherit another's mute.
beforeEach(() => {
  setVolume('master', { level: 100, muted: false });
  setVolume('music', { level: 50, muted: false });
});

describe('background music', () => {
  it('loops the track asked for', async () => {
    const { music, sources, made, playing } = setup();
    music.play('menu');
    await made();
    expect(playing()).toEqual([10]);
    expect(sources[0]!.loop).toBe(true);
  });

  it('plays the very samples that were made, left and right, and keeps no second copy of them', async () => {
    const loop: Loop = [Float32Array.of(0.1, -0.2, 0.3), Float32Array.of(-0.4, 0.5, -0.6)];
    const wanted = loop.map((channel) => [...channel]);
    const channels = [new Float32Array(3), new Float32Array(3)];
    const { music, context, made } = setup({ loop });
    context.createBuffer = (_channels, length) => ({ length, getChannelData: (side?: number) => channels[side!]! });
    music.play('menu');
    await made();
    expect(channels.map((channel) => [...channel])).toEqual(wanted);
    if ('transfer' in ArrayBuffer.prototype) expect(loop.map((channel) => channel.length)).toEqual([0, 0]);
  });

  it('carries on when the same track is asked for again', async () => {
    const { music, sources, asked, made } = setup();
    music.play('menu');
    await made();
    music.play('menu');
    await made();
    expect(sources).toHaveLength(1);
    expect(asked).toEqual(['menu']);
  });

  it('changes over, stops, and makes each track only once', async () => {
    const { music, asked, made, playing } = setup();
    music.play('menu');
    await made();
    music.play('lobby');
    await made();
    expect(playing()).toEqual([20]);
    music.play(null);
    expect(playing()).toEqual([]);
    music.play('menu');
    await made();
    expect(playing()).toEqual([10]);
    expect(asked).toEqual(['menu', 'lobby']);
  });

  it('does not start a track the player has left before it was made', async () => {
    const { music, made, playing } = setup();
    music.play('menu');
    music.play('lobby');
    music.play(null);
    await made();
    expect(playing()).toEqual([]);
  });

  it('starts once when the player leaves and comes back while it is being made', async () => {
    const { music, sources, made } = setup();
    music.play('menu');
    music.play(null);
    music.play('menu');
    await made();
    expect(sources).toHaveLength(1);
  });

  it('follows the music and master volumes while it plays', async () => {
    const { music, made, volume } = setup();
    setVolume('master', { level: 100 });
    setVolume('music', { level: 50 });
    music.play('menu');
    await made();
    const half = volume();
    expect(half).toBeGreaterThan(0);
    setVolume('music', { level: 100 });
    expect(volume()).toBeCloseTo(half * 2);
    setVolume('music', { muted: true });
    expect(volume()).toBe(0);
    setVolume('music', { muted: false });
    setVolume('master', { muted: true });
    expect(volume()).toBe(0);
  });

  it('asks again for a track that could not be made', async () => {
    const { music, asked, made, playing } = setup({ fail: true });
    music.play('menu');
    await made();
    expect(playing()).toEqual([]);
    music.play(null);
    music.play('menu');
    expect(asked).toEqual(['menu', 'menu']);
  });

  it('does nothing without Web Audio', () => {
    const music = createMusic({ context: () => null, build: () => Promise.reject(new Error('not to be asked')) });
    expect(() => music.play('menu')).not.toThrow();
  });
});

describe('the music of a game', () => {
  const calm = { level: 0, heart: false, heaven: false } as const;
  const [CALM, TENSE, BATTLE, HEART, SKY, ONSLAUGHT, CATACLYSM, ASCEND] = [441_000, 441_001, 441_002, 30, 441_003, 441_006, 441_008, 40];

  it('starts with the calm layer alone, and has another made only when the mood first asks for it', async () => {
    const { music, asked, made, layers } = setup();
    music.play('game');
    await made();
    for (let i = 0; i < 3; i++) music.mix(calm);
    await made();
    expect(asked).toEqual(['calm']);
    expect(layers()).toEqual({ [CALM]: 1 });
    music.mix({ ...calm, level: 1 });
    music.mix({ ...calm, level: 1 });
    expect(asked).toEqual(['calm', 'tense']);
    await made();
    expect(layers()).toEqual({ [CALM]: 1, [TENSE]: 0.7 });
    music.mix({ ...calm, level: 1, heart: true });
    await made();
    expect(asked).toEqual(['calm', 'tense', 'heart']);
    expect(layers()[HEART]).toBe(0.9);
  });

  it('starts a layer that joins late where the others have got to', async () => {
    const { music, context, sources, made } = setup();
    music.play('game');
    await made();
    context.currentTime = 13;
    music.mix({ ...calm, level: 1 });
    await made();
    // A loop here is ten seconds and a sample long, and the first began a little after 0.
    const late = sources.find((s) => s.buffer!.length === TENSE)!;
    expect(late.offset).toBeCloseTo(3, 3);
    // Not in the piece of sound already being worked out: it would be that much behind the others.
    expect(late.when).toBeCloseTo(13 + AHEAD_S);
  });

  it('needs nothing of the page to go on: no timer, no second start, and fades that end by the sound clock', async () => {
    const { music, context, sources, fades, made, layers } = setup();
    music.play('game');
    await made();
    music.mix({ ...calm, level: 2 });
    await made();
    // Half an hour in another window, the table heard of only now and then.
    for (let minute = 1; minute <= 30; minute++) {
      context.currentTime = minute * 60;
      fades.length = 0;
      music.mix({ ...calm, level: minute % 2 === 0 ? 2 : 1 });
      music.mix({ ...calm, level: minute % 2 === 0 ? 2 : 1 });
      await made();
      expect(fades).toHaveLength(1);
      expect(fades[0]!.at).toBeGreaterThan(context.currentTime);
      expect(layers()).toEqual({ [CALM]: 1, [TENSE]: 0.7, [BATTLE]: minute % 2 === 0 ? 0.8 : 0 });
    }
    expect(sources).toHaveLength(3);
    expect(sources.every((s) => s.loop && !s.stopped)).toBe(true);
  });

  it('lets go of a layer not heard for two minutes, and makes it again when it is wanted', async () => {
    const { music, context, asked, made, playing, layers } = setup();
    music.play('game');
    await made();
    music.mix({ ...calm, level: 2 });
    await made();
    music.mix(calm);
    context.currentTime = 119;
    music.mix(calm);
    expect(playing().sort()).toEqual([CALM, TENSE, BATTLE]);
    // Heard again in between: counted afresh from when it last was.
    music.mix({ ...calm, level: 1 });
    context.currentTime = 125;
    music.mix(calm);
    expect(playing().sort()).toEqual([CALM, TENSE]);
    context.currentTime = 244;
    music.mix(calm);
    expect(playing().sort()).toEqual([CALM, TENSE]);
    context.currentTime = 246;
    music.mix(calm);
    expect(playing()).toEqual([CALM]);
    expect(asked).toEqual(['calm', 'tense', 'battle']);
    music.mix({ ...calm, level: 1 });
    await made();
    expect(asked).toEqual(['calm', 'tense', 'battle', 'tense']);
    expect(layers()).toEqual({ [CALM]: 1, [TENSE]: 0.7 });
  });

  it('keeps the calm layer through a long stay in heaven, and lets go of heaven after the return', async () => {
    const { music, context, asked, made, playing } = setup();
    music.play('game');
    await made();
    music.mix({ ...calm, heaven: true });
    await made();
    context.currentTime = 1000;
    music.mix({ ...calm, heaven: true });
    expect(playing()).toContain(CALM);
    music.mix(calm);
    context.currentTime = 1200;
    music.mix(calm);
    expect(playing().filter((n) => n !== ASCEND)).toEqual([CALM]);
    // Dying again: all of it is made afresh, the swell too.
    music.mix({ ...calm, heaven: true });
    await made();
    expect(asked).toEqual(['calm', 'ascend', 'heavenCalm', 'ascend', 'heavenCalm']);
    expect(playing()).toContain(SKY);
  });

  it('stays in heaven while a layer that has just been asked for is made', async () => {
    const { music, sources, made, layers } = setup();
    music.play('game');
    await made();
    music.mix({ ...calm, heaven: true });
    await made();
    music.mix({ level: 2, heart: false, heaven: true });
    expect(layers()).toMatchObject({ [CALM]: 0, [SKY]: 1 });
    await made();
    expect(layers()).toMatchObject({ [CALM]: 0, [SKY]: 1, [SKY + 1]: 0.7, [SKY + 2]: 0.8 });
    expect(sources.filter((s) => s.buffer!.length === ASCEND)).toHaveLength(1);
  });

  it('asks for no more of a game that is being left', async () => {
    const { music, asked, made, playing } = setup();
    music.play('game');
    await made();
    music.play('lobby');
    // The table may still tell of a change while the old music plays on.
    music.mix({ ...calm, level: 3 });
    expect(playing()).toEqual([CALM]);
    await made();
    expect(asked).toEqual(['calm', 'lobby']);
    expect(playing()).toEqual([20]);
  });

  it('brings layers in as the mood rises and takes them out again', async () => {
    const { music, sources, made, layers } = setup();
    music.play('game');
    await made();
    music.mix({ ...calm, level: 2 });
    await made();
    expect(layers()).toEqual({ [CALM]: 1, [TENSE]: 0.7, [BATTLE]: 0.8 });
    // The top tiers only ever add to the battle.
    music.mix({ ...calm, level: 4 });
    await made();
    expect(layers()).toEqual({ [CALM]: 1, [TENSE]: 0.7, [BATTLE]: 0.8, [ONSLAUGHT]: 0.75, [CATACLYSM]: 0.8 });
    const voices = sources.length;
    music.mix(calm);
    expect(layers()).toEqual({ [CALM]: 1, [TENSE]: 0, [BATTLE]: 0, [ONSLAUGHT]: 0, [CATACLYSM]: 0 });
    // Still there for the next fight.
    music.mix({ ...calm, level: 4 });
    expect(layers()[CATACLYSM]).toBe(0.8);
    expect(sources).toHaveLength(voices);
  });

  it('goes up to heaven with a swell, then starts the heavenly song from its first bar', async () => {
    const { music, context, sources, made, layers } = setup();
    music.play('game');
    await made();
    music.mix({ ...calm, level: 1 });
    await made();
    context.currentTime = 12;
    music.mix({ level: 1, heart: false, heaven: true });
    expect(sources.some((s) => s.buffer!.length === ASCEND)).toBe(false);
    await made();
    const swell = sources.find((s) => s.buffer!.length === ASCEND)!;
    expect(swell).toMatchObject({ started: true, loop: false, when: 12 });
    const sky = sources.filter((s) => !s.stopped && s.buffer!.length >= SKY && s.buffer!.length <= SKY + 2);
    expect(sky.map((s) => s.offset)).toEqual([0, 0]);
    // The song waits for the swell to open.
    expect(sky.every((s) => s.when > 13)).toBe(true);
    expect(layers()).toMatchObject({ [CALM]: 0, [TENSE]: 0, [SKY]: 1, [SKY + 1]: 0.7 });
  });

  it('cuts the swell short when the way up is turned back', async () => {
    const { music, context, sources, made } = setup();
    music.play('game');
    await made();
    music.mix({ level: 0, heart: false, heaven: true });
    await made();
    context.currentTime = 0.5;
    music.mix(calm);
    expect(sources.find((s) => s.buffer!.length === ASCEND)!.stopped).toBe(true);
  });

  it('comes back to earth from the first bar too, with no swell', async () => {
    const { music, context, sources, made, layers } = setup();
    music.play('game');
    await made();
    music.mix({ level: 0, heart: false, heaven: true });
    await made();
    context.currentTime = 30;
    music.mix(calm);
    expect(sources.filter((s) => s.buffer!.length === ASCEND)).toHaveLength(1);
    const earth = sources.filter((s) => !s.stopped && s.buffer!.length === CALM);
    expect(earth).toHaveLength(1);
    expect(earth[0]!.offset).toBe(0);
    expect(layers()).toMatchObject({ [CALM]: 1, [SKY]: 0 });
  });

  it('keeps the earthly music going until heaven is ready', async () => {
    const { music, made, madeSome, layers } = setup();
    music.play('game');
    await made();
    music.mix({ ...calm, level: 2 });
    await made();
    music.mix({ level: 2, heart: false, heaven: true });
    expect(layers()).toEqual({ [CALM]: 1, [TENSE]: 0.7, [BATTLE]: 0.8 });
    // The swell and the first of heaven's layers are not enough: all that would be heard is waited for.
    await madeSome(2);
    expect(layers()).toMatchObject({ [CALM]: 1, [TENSE]: 0.7, [BATTLE]: 0.8, [SKY]: 0 });
    await made();
    expect(layers()).toMatchObject({ [CALM]: 0, [TENSE]: 0, [BATTLE]: 0, [SKY]: 1, [SKY + 1]: 0.7, [SKY + 2]: 0.8 });
  });

  it('starts in the mood asked for while it was still being made', async () => {
    const { music, made, layers } = setup();
    music.play('game');
    music.mix({ ...calm, level: 1 });
    await made();
    expect(layers()[TENSE]).toBe(0.7);
  });

  it('stops all of them when the game is left', async () => {
    const { music, made, playing } = setup();
    music.play('game');
    await made();
    music.play(null);
    expect(playing()).toEqual([]);
  });
});

describe('music that cannot be made', () => {
  it('is not tried again at every update of the table, only at the next change of scene', async () => {
    const { music, asked, made } = setup({ fail: true });
    music.play('game');
    await made();
    expect(asked).toEqual(['calm']);
    // The table says 'game' again with every change it draws.
    for (let i = 0; i < 5; i++) {
      music.play('game');
      await made();
    }
    expect(asked).toEqual(['calm']);
    music.play('lobby');
    await made();
    music.play('game');
    await made();
    expect(asked).toEqual(['calm', 'lobby', 'calm@storm']);
  });

  it('is not tried again either when it is a layer the mood asks for; the rest plays on', async () => {
    const broken = new Set<TrackId>(['tense', 'heavenCalm']);
    const { music, asked, made, layers } = setup({ broken });
    music.play('game');
    await made();
    for (let i = 0; i < 3; i++) {
      music.mix({ level: 2, heart: false, heaven: false });
      await made();
    }
    expect(asked).toEqual(['calm', 'tense', 'battle']);
    expect(layers()).toEqual({ 441_000: 1, 441_002: 0.8 });
    // No heaven to go to: the earthly music goes on, and still follows the mood.
    for (let i = 0; i < 3; i++) {
      music.mix({ level: 3, heart: false, heaven: true });
      await made();
    }
    expect(asked.filter((id) => id === 'heavenCalm')).toHaveLength(1);
    expect(layers()).toMatchObject({ 441_000: 1, 441_002: 0.8, 441_006: 0.75 });
  });

  it('does not keep heaven waiting for a layer that cannot be made', async () => {
    const { music, made, layers } = setup({ broken: new Set<TrackId>(['heavenTense']) });
    music.play('game');
    await made();
    music.mix({ level: 1, heart: false, heaven: true });
    await made();
    expect(layers()).toMatchObject({ 441_000: 0, 441_003: 1 });
  });
});

describe('changing the scene', () => {
  it('keeps the old music playing until the new is ready, then crosses over', async () => {
    const { music, made, playing } = setup();
    music.play('lobby');
    await made();
    music.play('game');
    // A game's layers take seconds to make: no silence meanwhile.
    expect(playing()).toEqual([20]);
    await made();
    expect(playing()).not.toContain(20);
    expect(playing()).toContain(441_000);
  });

  it('still stops at once when no music is wanted', async () => {
    const { music, made, playing } = setup();
    music.play('lobby');
    await made();
    music.play(null);
    expect(playing()).toEqual([]);
  });
});

describe('with the music muted', () => {
  it('makes and plays nothing, starts when it is turned up, and stops when it is muted again', async () => {
    const { music, asked, sources, made, playing } = setup();
    setVolume('master', { level: 100, muted: false });
    setVolume('music', { level: 50, muted: true });
    music.play('game');
    await made();
    expect(asked).toEqual([]);
    expect(sources).toHaveLength(0);
    setVolume('music', { muted: false });
    await made();
    expect(playing()).toContain(441_000);
    const first = asked.length;
    setVolume('music', { level: 0 });
    expect(playing()).toEqual([]);
    // A game's layers are not kept for silence: they are made again when it is turned up.
    setVolume('music', { level: 50 });
    await made();
    expect(playing()).toContain(441_000);
    expect(asked.length).toBeGreaterThan(first);
    music.play(null);
  });
});

describe('music still being made when the scene changes', () => {
  it('is given up, so that the next scene does not wait behind it', async () => {
    const { music, asked, made, playing, drops } = setup();
    music.play('game');
    expect(asked).toHaveLength(1);
    music.play('lobby');
    expect(drops()).toBe(1);
    await made();
    expect(playing()).toEqual([20]);
    // What was given up is made afresh when it is wanted again.
    music.play('game');
    await made();
    expect(asked).toEqual(['calm', 'lobby', 'calm@storm']);
    expect(playing()).toEqual([441_000]);
  });

  it('also the layers a game makes after it has started', async () => {
    const { music, madeFirst, drops } = setup();
    music.play('game');
    await madeFirst();
    music.mix({ level: 1, heart: false, heaven: false });
    music.play(null);
    expect(drops()).toBe(1);
  });

  it('gives up nothing when all that was asked for is there', async () => {
    const { music, made, drops } = setup();
    music.play('menu');
    await made();
    music.play('lobby');
    await made();
    music.play(null);
    expect(drops()).toBe(0);
  });
});

describe('the song of a game', () => {
  const songOf = (asked: TrackId[]) => asked.filter((id) => id.startsWith('calm')).at(-1);

  it('is picked at random and is all of one song', async () => {
    const { music, asked, made } = setup({ rolls: [0.2] });
    music.play('game');
    await made();
    music.mix({ level: 1, heart: true, heaven: false });
    await made();
    music.mix({ level: 4, heart: false, heaven: true });
    await made();
    expect(asked).toContain('heavenCataclysm@storm');
    expect(asked).toContain('heart');
    expect(asked.filter((id) => id !== 'heart').every((id) => id.endsWith('@storm'))).toBe(true);
  });

  it('is never the same two games running', async () => {
    const { music, asked, made } = setup({ rolls: [0.99, 0.99, 0, 0.99] });
    const played: unknown[] = [];
    for (let game = 0; game < 4; game++) {
      music.play('game');
      await made();
      played.push(songOf(asked));
      music.play('menu');
      await made();
    }
    expect(played).toEqual(['calm@neon', 'calm@deep', 'calm', 'calm@neon']);
  });

  it('can be chosen by name, for trying them out', async () => {
    const { music, asked, made } = setup();
    music.play('game', 'dunes');
    await made();
    expect(songOf(asked)).toBe('calm@dunes');
  });
});

describe('the song of a room', () => {
  /** What was asked for that belongs to a song: the heartbeat is every song's. */
  const ofSongs = (asked: TrackId[]) => asked.filter((id) => id !== 'heart' && id !== 'lobby');

  it('is not made while the music is muted; turned up, only the song of the room the player is in now is', async () => {
    const { music, asked, made, playing } = setup();
    setVolume('music', { muted: true });
    music.play('game', 'neon');
    music.play('lobby');
    music.play('game', 'tavern');
    await made();
    expect(asked).toEqual([]);
    setVolume('music', { muted: false });
    await made();
    expect(ofSongs(asked)).toContain('calm@tavern');
    expect(ofSongs(asked).every((id) => id.endsWith('@tavern'))).toBe(true);
    expect(playing()).toContain(441_000);
    // Muted and turned up again in the same game: still the room's song.
    setVolume('music', { muted: true });
    setVolume('music', { muted: false });
    await made();
    expect(ofSongs(asked).every((id) => id.endsWith('@tavern'))).toBe(true);
    music.play(null);
  });

  it('is given up while still being made when the player goes on to another room', async () => {
    const { music, asked, made, sources, drops } = setup();
    music.play('game', 'deep');
    music.play('lobby');
    music.play('game', 'ball');
    expect(drops()).toBe(2);
    await made();
    // The first room's song got no further than its first layers, and nothing of it was started.
    expect(asked.filter((id) => id.endsWith('@deep'))).toEqual(['calm@deep']);
    expect(sources).toHaveLength(1);
    music.mix({ level: 4, heart: false, heaven: true });
    await made();
    expect(asked).toContain('heavenCataclysm@ball');
  });

  it('is not tried again at every update of the table when it cannot be made', async () => {
    const { music, asked, made } = setup({ fail: true });
    for (let i = 0; i < 5; i++) {
      music.play('game', 'clockwork');
      await made();
    }
    expect(asked).toEqual(['calm@clockwork']);
  });

  it('lets the waiting room tune go, and still has the menu tune at hand after', async () => {
    const { music, asked, made, playing } = setup();
    music.play('menu');
    await made();
    music.play('lobby');
    await made();
    music.play('game', 'march');
    await made();
    expect(playing()).toEqual([441_000]);
    music.play('menu');
    await made();
    expect(playing()).toEqual([10]);
    music.play('lobby');
    await made();
    expect(playing()).toEqual([20]);
    expect(asked).toEqual(['menu', 'lobby', 'calm', 'lobby']);
  });

  it('takes over from the waiting room tune only once it is ready', async () => {
    const { music, made, madeFirst, playing } = setup();
    music.play('lobby');
    await made();
    music.play('game', 'neon');
    expect(playing()).toEqual([20]);
    await madeFirst();
    expect(playing()).not.toContain(20);
    expect(playing()).toContain(441_000);
  });
});

describe('the casino', () => {
  it('has its own music while it is open, and gives the screen back its own after', async () => {
    const { music, asked, made, playing } = setup();
    music.play('menu');
    await made();
    music.casino(true);
    await made();
    music.casino(false);
    await made();
    expect(asked).toEqual(['menu', 'casino']);
    expect(playing()).toEqual([10]);
  });

  it('plays over the waiting room, which may come while it is open', async () => {
    const { music, asked, made } = setup();
    music.casino(true);
    music.play('lobby');
    await made();
    expect(asked).toEqual(['casino']);
  });
});
