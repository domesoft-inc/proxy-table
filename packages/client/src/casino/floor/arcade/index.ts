// Which machine is built for which of the arcade's games.
import type * as THREE from 'three';
import { isArcade, type ArcadeGame } from '@proxytable/shared';
import type { Kit } from '../kit.js';
import type { Offer } from '../play.js';
import { crossing, swarm, tower } from './cabinets.js';
import { steps } from './steps.js';
import { crypt } from './crypt.js';
import { fishing } from './fishing.js';
import { horses } from './horses.js';
import { bonk, halo, hammer, pusher } from './knocks.js';
import { racing } from './racing.js';
import { alley, gridiron, hoops } from './throws.js';

type Build = (kit: Kit, group: THREE.Group, offer: Offer) => void;
const MACHINES: Record<ArcadeGame | 'horses', Build> = {
  fishing, hoops, gridiron, alley, pusher, bonk, halo, hammer, tower, crypt, steps, crossing, swarm, horses,
  cars: (...at) => racing('cars', ...at),
  bikes: (...at) => racing('bikes', ...at),
  karts: (...at) => racing('karts', ...at),
};
/** Builds an arcade machine into `group`; false for a kind that is none. */
export function arcadeMachine(kind: string, kit: Kit, group: THREE.Group, offer: Offer): boolean {
  if (!isArcade(kind) && kind !== 'horses') return false;
  MACHINES[kind](kit, group, offer);
  return true;
}
