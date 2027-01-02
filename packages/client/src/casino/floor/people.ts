// The figures on the floor: the other players, and the dealers and the house's own players.
import * as THREE from 'three';
import type { FloorWalker } from '@proxytable/shared';
import { human } from './human/human.js';
import { numberOf } from './human/look.js';
import { fitText, painted } from './paint.js';
import type { Placed } from './plan.js';
import { live } from './play.js';
import { player } from './model/player.js';

export interface Figure {
  group: THREE.Group;
  /** `pace` is in metres a second: how fast the legs go. */
  move(dt: number, pace: number, sitting?: boolean): void;
  /** For one who stays in place: moves them on to a time in seconds. */
  tend(t: number): void;
}

/** A person by their number, the same each time; a dealer stands with the hands over the table. */
export function figure(number: number, dealer = false): Figure {
  const { group, move } = human(number, dealer);
  live(group);
  let was = 0;
  return {
    group, move,
    tend(t) {
      move(Math.max(0, Math.min(0.1, t - was)), 0);
      was = t;
    },
  };
}

function nameTag(name: string, doing: string): THREE.Sprite {
  const map = painted(512, 160, (g) => {
    g.fillStyle = 'rgba(14, 6, 14, 0.82)';
    g.beginPath();
    g.roundRect(6, 6, 500, 148, 40);
    g.fill();
    g.strokeStyle = '#e8b64a';
    g.lineWidth = 5;
    g.stroke();
    g.fillStyle = '#ffe58a';
    fitText(g, name, 256, doing ? 56 : 82, 440, 66);
    g.fillStyle = '#fff4d6';
    if (doing) fitText(g, doing, 256, 116, 440, 38);
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  sprite.scale.set(0.86, 0.27, 1);
  sprite.position.y = 2.08;
  return sprite;
}

/** Whether someone at `x`, `z` hides a machine at `mx`, `mz` from eyes at 0, 0. Those behind it do not. */
export function blocks(x: number, z: number, mx: number, mz: number): boolean {
  if (Math.hypot(x, z) < 0.8) return true;
  const far = Math.hypot(mx, mz) || 1;
  const along = (x * mx + z * mz) / far;
  const beside = Math.abs(x * mz - z * mx) / far;
  return along > 0 && along < far - 0.2 && beside < 0.35 + along * 0.35;
}

export function clear(object: THREE.Object3D): void {
  object.removeFromParent();
  object.traverse((o) => {
    const { geometry, material } = o as Partial<THREE.Mesh>;
    if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
    // Every sprite shares one geometry of the library's own, and the players share theirs among them.
    if (!(o instanceof THREE.Sprite) && !geometry?.userData.shared) geometry?.dispose();
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      if (m.userData.shared) continue;
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
      m.dispose();
    }
  });
}

/** The other players on the floor, each gliding to where they were last heard to be. */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly people = new Map<number, { figure: Pick<Figure, 'group' | 'move'>; tag: THREE.Sprite; now: FloorWalker }>();

  /** `playing` gives a game's name for its kind. */
  constructor(private readonly playing: (kind: string) => string | undefined, private readonly sits: (kind: string) => boolean) {}

  get size(): number {
    return this.people.size;
  }

  put(walker: FloorWalker): void {
    let person = this.people.get(walker.id);
    const doing = (w: FloorWalker): string => {
      const game = w.game && this.playing(w.game);
      return game ? `Playing ${game}` : '';
    };
    if (!person) {
      person = { figure: player(this.looks(walker)), tag: nameTag(walker.name, doing(walker)), now: walker };
      const { group } = person.figure;
      group.add(person.tag);
      group.position.set(walker.x, 0, walker.z);
      group.rotation.y = walker.yaw;
      this.group.add(group);
      this.people.set(walker.id, person);
    } else if (doing(person.now) !== doing(walker)) {
      clear(person.tag);
      person.tag = nameTag(walker.name, doing(walker));
      person.figure.group.add(person.tag);
    }
    person.now = walker;
  }

  /** Everyone has a figure of their own that stays with their profile. Without one it goes by the name, and two of one name do not look like twins. */
  private looks({ id, name, look }: FloorWalker): number {
    if (look !== undefined) return look;
    return [...this.people.values()].some((p) => p.now.name === name) ? numberOf(`${name} ${id}`) : numberOf(name);
  }

  name(id: number): string | undefined {
    return this.people.get(id)?.now.name;
  }

  /** Where the others are who play something. */
  placed(): Placed[] {
    return [...this.people.values()].flatMap(({ now }) => (now.game ? [{ id: now.id, x: now.x, z: now.z, own: now.place === 'own' }] : []));
  }

  drop(id: number): void {
    const person = this.people.get(id);
    if (!person) return;
    clear(person.figure.group);
    this.people.delete(id);
  }

  empty(): void {
    for (const id of [...this.people.keys()]) this.drop(id);
  }

  /** Nobody stands between you and the machine you play at. */
  makeWay(eyes: THREE.Vector3 | null, machine?: { x: number; z: number }): void {
    for (const { figure: f } of this.people.values()) {
      const { x, z } = f.group.position;
      f.group.visible = !eyes || !machine || !blocks(x - eyes.x, z - eyes.z, machine.x - eyes.x, machine.z - eyes.z);
    }
  }

  move(dt: number): void {
    for (const { figure: f, now } of this.people.values()) {
      const { position, rotation } = f.group;
      const dx = now.x - position.x;
      const dz = now.z - position.z;
      const far = Math.hypot(dx, dz);
      // Close the gap in about the time between two messages; a long one at once.
      const part = far > 6 ? 1 : Math.min(1, dt * 9);
      position.x += dx * part;
      position.z += dz * part;
      const turn = Math.atan2(Math.sin(now.yaw - rotation.y), Math.cos(now.yaw - rotation.y));
      rotation.y += turn * Math.min(1, dt * 10);
      f.move(dt, far > 0.02 ? Math.min(7, (far * part) / Math.max(dt, 0.001)) : 0, !!now.game && now.place !== 'stands' && this.sits(now.game));
    }
  }
}
