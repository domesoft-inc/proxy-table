// What comes into the hall only after it has opened. One of each is shown to warm.ts, so that the hall
// does not stand still when the first of them appears.
import * as THREE from 'three';
import { player } from './model/player.js';
import { CRUST } from './motion.js';
import { painted } from './paint.js';
import { quick, screenOf } from './screen.js';

export function later(): THREE.Group {
  const shape = new THREE.PlaneGeometry(1, 1);
  return new THREE.Group().add(
    // The name over a player, and over a place at a table.
    new THREE.Sprite(new THREE.SpriteMaterial({ map: painted(4, 4, () => {}), transparent: true, depthWrite: false })),
    // Another player. They all share these materials.
    player(1).group,
    // A machine's screen with a game on it.
    new THREE.Mesh(shape, screenOf(quick(painted(4, 4, () => {})))),
    // The pizza rolls that fly out of one.
    new THREE.InstancedMesh(shape, CRUST, 1),
  );
}
