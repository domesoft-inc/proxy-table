// Plays sound slots: the player's files when there are any, the built-in cue otherwise. Without
// Web Audio (tests, old browsers) every call does nothing.
import { buildSound } from '../store/sound/builder.js';
import { RATE } from '../store/sound/dsp.js';
import { audioContext } from './context.js';
import { SoundLibrary } from './library.js';
import { pickIndex, Throttle } from './policy.js';
import { slotInfo, type SlotId } from './slots.js';
import { gainFor } from './volumes.js';

/**
 * Sounds start this far apart, so each can be heard: those of one change, and those of several
 * changes that arrive together (Windows lets a hidden page work only now and then).
 */
const STAGGER_S = 0.13;
/** A sound that would have to wait longer than this for the ones before it is left out. */
const MAX_WAIT_S = 0.4;
/** Nor is one heard that took longer than this to be fetched or made: what it was for is past. */
const LATE_MS = 2000;
/** A file longer than this is cut off. */
const MAX_PLAY_S = 6;
/** How long a sound holds one of the voices: its hit, not the whole tail of its room. */
const VOICE_S = 0.7;

export class AudioManager {
  private context: AudioContext | null = null;
  private readonly throttle = new Throttle();
  private readonly lastPick = new Map<SlotId, number>();
  private readonly decoded = new Map<SlotId, Promise<AudioBuffer[]>>();
  private readonly builtIn = new Map<SlotId, Promise<AudioBuffer | null>>();
  /** When the next sound may start, on the context's clock. */
  private free = 0;
  /** Everything goes through one limiter, so that big sounds landing together do not clip. */
  private bus: AudioNode | null = null;

  constructor(
    readonly library: SoundLibrary = new SoundLibrary(),
    private readonly create: () => AudioContext | null = audioContext,
  ) {
    library.onChange((slot) => {
      this.decoded.delete(slot);
      this.lastPick.delete(slot);
    });
  }

  /** Call from a user gesture: browsers keep audio off until then. True once it is running. */
  unlock(): boolean {
    const ctx = this.ensure();
    if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => {});
    return ctx?.state === 'running';
  }

  /** The built-in sound of a slot, made (off the page) the first time it is needed, then kept. */
  private own(ctx: AudioContext, slot: SlotId): Promise<AudioBuffer | null> {
    let found = this.builtIn.get(slot);
    if (!found) {
      found = buildSound({ kind: 'slot', slot }).then((made) => {
        if (!made) return null;
        const buffer = ctx.createBuffer(2, made[0].length, RATE);
        buffer.getChannelData(0).set(made[0]);
        buffer.getChannelData(1).set(made[1]);
        return buffer;
      });
      this.builtIn.set(slot, found);
    }
    return found;
  }

  private output(ctx: AudioContext): AudioNode {
    if (this.bus) return this.bus;
    if (typeof ctx.createDynamicsCompressor !== 'function') return (this.bus = ctx.destination);
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -8;
    limit.knee.value = 6;
    limit.ratio.value = 8;
    limit.attack.value = 0.003;
    limit.release.value = 0.2;
    limit.connect(ctx.destination);
    return (this.bus = limit);
  }

  play(slots: readonly SlotId[]): void {
    for (const slot of slots) void this.start(slot, false);
  }

  /** The settings button: no cooldown, and the click itself unlocks audio. */
  test(slot: SlotId): void {
    this.unlock();
    void this.start(slot, true);
  }

  private ensure(): AudioContext | null {
    try {
      return (this.context ??= this.create());
    } catch {
      return null;
    }
  }

  private async start(slot: SlotId, forced: boolean): Promise<void> {
    const asked = Date.now();
    try {
      const { group } = slotInfo(slot);
      const ctx = this.ensure();
      if (!ctx || gainFor(group) <= 0) return;
      // Nothing is queued while audio is locked: it would all sound at once on the first click.
      if (!forced && ctx.state !== 'running') return;
      const buffers = await this.buffers(ctx, slot);
      const index = pickIndex(buffers.length, this.lastPick.get(slot));
      const file = buffers[index];
      const buffer = file ?? (await this.own(ctx, slot));
      // Read again: it may have been muted while the sound was being made.
      const gain = gainFor(group);
      if (!buffer || gain <= 0) return;
      const seconds = Math.min(MAX_PLAY_S, buffer.duration);
      const at = forced ? ctx.currentTime : Math.max(ctx.currentTime, this.free);
      if (!forced) {
        const now = Date.now();
        const wait = at - ctx.currentTime;
        if (now - asked > LATE_MS || wait > MAX_WAIT_S) return;
        if (!this.throttle.take(slot, now + wait * 1000, Math.min(VOICE_S, seconds) * 1000)) return;
        this.free = at + STAGGER_S;
      }

      const out = ctx.createGain();
      // Squared, so the slider sounds even across its range.
      out.gain.value = gain * gain;
      out.connect(this.output(ctx));
      if (file) this.lastPick.set(slot, index);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(out);
      source.start(at);
      source.stop(at + seconds);
    } catch {
      // Sound is a nicety: never let it disturb the game.
    }
  }

  private buffers(ctx: AudioContext, slot: SlotId): Promise<AudioBuffer[]> {
    let found = this.decoded.get(slot);
    if (!found) {
      found = this.library.files(slot).then(async (files) => {
        // decodeAudioData empties the buffer it is given, hence the copy. A bad file is skipped.
        const all = await Promise.all(files.map((f) => ctx.decodeAudioData(f.data.slice(0)).catch(() => null)));
        return all.filter((b): b is AudioBuffer => b !== null);
      });
      this.decoded.set(slot, found);
    }
    return found;
  }
}

let shared: AudioManager | undefined;

export function audio(): AudioManager {
  return (shared ??= new AudioManager());
}
