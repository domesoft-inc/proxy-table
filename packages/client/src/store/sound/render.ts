// Makes one finished sound from its design. Tens to hundreds of milliseconds of plain arithmetic, so
// the page never calls this itself: see builder.ts.
import { renderDefault } from '../../audio/defaults.js';
import { renderTrack, type TrackId } from '../../audio/music.js';
import type { SlotId } from '../../audio/slots.js';
import { Mix } from './dsp.js';
import { RECIPES, VOICE_RECIPES } from './recipes.js';

/** Left and right, at RATE samples a second (music: MUSIC_RATE). */
export type Take = [Float32Array, Float32Array];

export type SoundRequest =
  /** A built-in sound of the table. */
  | { kind: 'slot'; slot: SlotId }
  /** A soundboard sound by its name, or an emote's voice by its id. */
  | { kind: 'recipe'; key: string }
  /** A background track, one loop of it, at MUSIC_RATE (audio/music.ts). */
  | { kind: 'music'; track: TrackId };

/** Null when there is no such sound. */
export function render(request: SoundRequest): Take | null {
  if (request.kind === 'slot') {
    const { left, right } = renderDefault(request.slot);
    return [left, right];
  }
  if (request.kind === 'music') return renderTrack(request.track);
  const cue = RECIPES[request.key] ?? VOICE_RECIPES[request.key];
  if (!cue) return null;
  const mix = new Mix();
  cue(mix);
  return mix.render();
}
